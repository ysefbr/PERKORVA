# Apple Pass Type ID certificate renewal

The Pass Type ID certificate signs every `.pkpass` and authenticates APNs pushes. It is valid for about a
year. The worker checks it daily (`wallet.cert_check`) and raises `certificate_expiring` under 30 days
([alerts](alerts.md)); admin → Operations shows the days left. **An expired certificate hides the Apple
Wallet button and pauses Apple updates** (syncs wait as `retry`, they are not lost).

## Steps (start at the 30-day alert; the Apple Developer account holder does step 1)

1. Apple Developer → Certificates → "+" → **Pass Type ID Certificate** for the same Pass Type ID
   (`APPLE_PASS_TYPE_ID`). Create the CSR on a trusted machine:
   `openssl req -new -newkey rsa:2048 -nodes -keyout pass.key -out pass.csr -subj "/CN=<pass type id>"`.
   Download the certificate (`pass.cer`).
2. Convert and encode:
   `openssl x509 -inform der -in pass.cer -out pass.pem`, then base64 of `pass.pem` and of `pass.key`
   (and the current Apple WWDR intermediate if it changed).
3. In the secret store of **api and worker**, replace `APPLE_PASS_CERT_PEM_B64`,
   `APPLE_PASS_KEY_PEM_B64` (and `APPLE_PASS_KEY_PASSPHRASE` if the key is encrypted,
   `APPLE_WWDR_PEM_B64` if updated). Deploy both.
4. Verify: the worker logs `wallet provider health` with the new expiry at boot; admin → Operations
   shows the new date; download one pass on staging and open it on an iPhone.
5. Delete the local key and CSR files. Record the new expiry date in the team calendar (alert again at 30 days).

The Pass Type ID, the team ID and `APPLE_PASS_AUTH_KEY_V{n}` do not change, so issued passes keep working.
