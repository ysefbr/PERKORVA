/** Public surface of the wallet module (plan §3.3 rule 1, §18). */
export { walletAccess, walletButtons, providerHealth, setHealth, PROVIDERS, type WalletDeps } from './deps.js';
export { walletFromEnv, FAKE_PASS_TYPE_ID, type WalletEnv } from './factory.js';
export { buildPassContent, contentHash, type PassContent } from './pass-content.js';
export { issuePass, issueTicket } from './passes.service.js';
export { passkitRouter, walletDownloadRouter, walletStaffRouter } from './wallet.routes.js';
export {
  certCheck,
  classSync,
  customerChanged,
  reconcileTenant,
  rotateAppleAuth,
  runPassJob,
  tenantChanged,
  tenantsWithPasses,
  tenantsWithStaleAppleAuth,
  WalletRetryError,
} from './wallet-update.service.js';
export { FakeWalletProvider } from './providers/fake-provider.js';
export type { WalletProvider, WalletProviderId, SyncResult } from './providers/wallet-provider.js';
