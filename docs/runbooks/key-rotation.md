# Key rotation

Plan §12.4. Keys are versioned in the environment: `NAME_V1`, `NAME_V2`, … (32 random bytes, base64:
`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`). Every configured version
is accepted on read; new values are written with the **current** version: the highest one, unless
`NAME_CURRENT=<n>` says otherwise. Rotate on schedule (yearly) or at once after a suspected leak
([incident response](incident-response.md)).

Always roll a new key out in **two deploys**, so no replica writes with a key another replica does not have yet:

1. Add `NAME_V{n+1}` **and** `NAME_CURRENT=<n>` to every service that uses the key. Deploy. (Nothing changes yet.)
2. Remove `NAME_CURRENT` (or set it to `n+1`). Deploy. New values now use `V{n+1}`.

| Key | Services | What happens after step 2 | When the old version can be removed |
| --- | --- | --- | --- |
| `TOKEN_PEPPER` | api, worker | QR credentials are re-hashed by the worker (`security.rotate_credentials`, at boot and nightly; the QR value does not change). Card links are re-hashed the first time they are used | QR: when the query below shows none left. Card links: after 180 days; links still on the old version stop working, so list them first (below) and tell their businesses to send new cards |
| `QR_DERIVATION_KEY` | api, worker | The worker re-issues every customer's QR credential, 200 customers per transaction per business, and revokes the old one (`key_rotation`). Cards show the new QR at their next online load; cached old QRs stop resolving at once; wallet passes are updated | When the query below shows none left (normally after the next worker run) |
| `MFA_ENCRYPTION_KEY` | api, admin-api | A user's TOTP secret is re-encrypted with the new key at their next successful TOTP sign-in or re-authentication | When no user remains on the old version (query below). Users who never sign in again: reset their MFA (admin → Users) before removing the key |
| `APPLE_PASS_AUTH_KEY` | api, worker | The worker (`security.rotate_credentials`) stores each active Apple pass's new token as pending and pushes an update. The device fetches it with its old token and receives the new one; its first request with the new token promotes it and the old token stops working. Passes never re-fetched keep the old token, which still verifies (stored hashes need no key) | As soon as the worker has run (`credentials rotated` with `handedOver`); verification never needs the key, only new tokens do |
| `CSRF_SECRET` | api, admin-api | Single value: replacing it signs everyone's CSRF tokens anew; open browser tabs need a reload | Immediately |
| `WALLET_TICKET_KEY` | api | Single value; download tickets live 60 seconds | Immediately |

## Checks (run as `lp_platform`, or as the superuser on a restored copy)

```sql
-- QR credentials not yet migrated (expect 0 after the worker run)
select count(*) from customer_credentials
 where kind = 'qr' and status = 'active'
   and (hash_key_version <> :current_pepper or derivation_key_version <> :current_qr);

-- Card links still on an old pepper, per business (to contact before removing the old pepper)
select t.name, count(*) from customer_credentials k join tenants t on t.id = k.tenant_id
 where k.kind = 'card_link' and k.status = 'active' and k.hash_key_version <> :current_pepper
 group by t.name order by 2 desc;

-- Apple passes still holding the old token (pending hand-over or never re-fetched)
select auth_key_version, pending_auth_key_version, count(*) from wallet_passes
 where provider = 'apple' and status = 'active' group by 1, 2;

-- Users whose TOTP secret is still encrypted with an old key
select mfa_key_version, count(*) from users where mfa_key_version is not null group by 1;
```

Worker logs: `credential rotation fan-out` (businesses found) and `credentials rotated` (per business,
`reissued` and `rehashed`). Audit: `security.qr_credentials_rotated` per batch.
