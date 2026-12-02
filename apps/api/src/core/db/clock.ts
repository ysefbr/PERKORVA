/**
 * Business clock (plan §3.5). In production the "now" of a transaction is PostgreSQL's now(), read
 * once at the start of the transaction, so application server clock skew never matters. Tests
 * install a fixed override to exercise expiry, trials, grace periods and renewals deterministically.
 */
let override: Date | null = null;

export const clock = {
  get override(): Date | null {
    return override;
  },
  setOverride(at: Date | null): void {
    override = at;
  },
};
