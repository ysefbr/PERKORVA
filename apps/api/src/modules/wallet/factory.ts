import type { Kysely } from 'kysely';
import type { KeyRings } from '../../core/crypto/key-rings.js';
import type { Logger } from 'pino';
import type { TokenKeys } from '../../core/crypto/tokens.js';
import type { Database } from '../../core/db/schema.js';
import type { JobQueue } from '../../core/jobs/boss.js';
import type { WalletDeps } from './deps.js';
import { AppleWalletProvider } from './providers/apple/apple-provider.js';
import { FakeWalletProvider } from './providers/fake-provider.js';
import { GoogleWalletProvider } from './providers/google/google-provider.js';
import type { WalletProvider, WalletProviderId } from './providers/wallet-provider.js';

/** The wallet part of the environment (validated in config/env.ts). */
export interface WalletEnv {
  APP_ENV: string;
  WALLET_PROVIDERS: 'live' | 'fake';
  APPLE_PASS_TYPE_ID?: string | undefined;
  APPLE_TEAM_ID?: string | undefined;
  APPLE_PASS_CERT_PEM_B64?: string | undefined;
  APPLE_PASS_KEY_PEM_B64?: string | undefined;
  APPLE_PASS_KEY_PASSPHRASE?: string | undefined;
  APPLE_WWDR_PEM_B64?: string | undefined;
  APPLE_PASS_AUTH_KEY_V1?: string | undefined;
  /** Versioned keys from loadEnv (APPLE_PASS_AUTH_KEY_V{n}, §12.4); V1 alone when absent (tests). */
  keyRings?: KeyRings;
  APNS_ORIGIN: string;
  GOOGLE_WALLET_ISSUER_ID?: string | undefined;
  GOOGLE_WALLET_SERVICE_ACCOUNT_B64?: string | undefined;
  GOOGLE_WALLET_LOGO_URL?: string | undefined;
  GOOGLE_WALLET_API_ORIGIN: string;
  WALLET_ASSETS_DIR?: string | undefined;
  PRODUCT_NAME: string;
  WALLET_TICKET_KEY?: string | undefined;
  CARD_APP_URL?: string | undefined;
  PUBLIC_API_URL: string;
}

const pem = (b: string) => Buffer.from(b, 'base64').toString('utf8');
const key = (b: string) => Buffer.from(b, 'base64').subarray(0, 32);
export const FAKE_PASS_TYPE_ID = 'pass.dev.fake.loyalty';

export function walletFromEnv(env: WalletEnv, base: { db: Kysely<Database>; tokens: TokenKeys; jobs?: JobQueue; logger?: Logger }): WalletDeps {
  const providers: Partial<Record<WalletProviderId, WalletProvider>> = {};
  const deps: WalletDeps = { ...base, providers, publicApiUrl: env.PUBLIC_API_URL };
  if (env.WALLET_TICKET_KEY) deps.ticketKey = key(env.WALLET_TICKET_KEY);

  if (env.WALLET_PROVIDERS === 'fake') {
    if (env.APP_ENV === 'production') throw new Error('fake wallet providers are not allowed in production');
    providers.apple = new FakeWalletProvider('apple');
    providers.google = new FakeWalletProvider('google');
    const ring = env.keyRings?.APPLE_PASS_AUTH_KEY;
    deps.appleAuth = ring ? { keys: ring.keys, version: ring.current } : { keys: new Map([[1, env.APPLE_PASS_AUTH_KEY_V1 ? key(env.APPLE_PASS_AUTH_KEY_V1) : Buffer.alloc(32, 7)]]), version: 1 };
    deps.applePassTypeId = FAKE_PASS_TYPE_ID;
    deps.ticketKey ??= Buffer.alloc(32, 11);
    return deps;
  }

  if (env.APPLE_PASS_TYPE_ID && env.APPLE_TEAM_ID && env.APPLE_PASS_CERT_PEM_B64 && env.APPLE_PASS_KEY_PEM_B64 && env.APPLE_WWDR_PEM_B64 && (env.keyRings?.APPLE_PASS_AUTH_KEY || env.APPLE_PASS_AUTH_KEY_V1)) {
    const ring = env.keyRings?.APPLE_PASS_AUTH_KEY;
    const authKeys: ReadonlyMap<number, Buffer> = ring ? ring.keys : new Map([[1, key(env.APPLE_PASS_AUTH_KEY_V1!)]]);
    const authKeyVersion = ring ? ring.current : 1;
    providers.apple = new AppleWalletProvider({
      passTypeId: env.APPLE_PASS_TYPE_ID,
      teamId: env.APPLE_TEAM_ID,
      signerCert: pem(env.APPLE_PASS_CERT_PEM_B64),
      signerKey: pem(env.APPLE_PASS_KEY_PEM_B64),
      ...(env.APPLE_PASS_KEY_PASSPHRASE ? { signerKeyPassphrase: env.APPLE_PASS_KEY_PASSPHRASE } : {}),
      wwdr: pem(env.APPLE_WWDR_PEM_B64),
      authKeys,
      authKeyVersion,
      webServiceUrl: `${env.PUBLIC_API_URL}/api/v1/wallet/apple`,
      apnsOrigin: env.APNS_ORIGIN,
      productName: env.PRODUCT_NAME,
      ...(env.WALLET_ASSETS_DIR ? { assetsDir: env.WALLET_ASSETS_DIR } : {}),
    });
    deps.appleAuth = { keys: authKeys, version: authKeyVersion };
    deps.applePassTypeId = env.APPLE_PASS_TYPE_ID;
  }
  if (env.GOOGLE_WALLET_ISSUER_ID && env.GOOGLE_WALLET_SERVICE_ACCOUNT_B64 && env.GOOGLE_WALLET_LOGO_URL) {
    const sa = JSON.parse(pem(env.GOOGLE_WALLET_SERVICE_ACCOUNT_B64)) as { client_email: string; private_key: string };
    providers.google = new GoogleWalletProvider({
      issuerId: env.GOOGLE_WALLET_ISSUER_ID,
      serviceAccount: { client_email: sa.client_email, private_key: sa.private_key },
      apiOrigin: env.GOOGLE_WALLET_API_ORIGIN,
      cardOrigin: env.CARD_APP_URL ? new URL(env.CARD_APP_URL).origin : '',
      programLogoUrl: env.GOOGLE_WALLET_LOGO_URL,
      issuerName: env.PRODUCT_NAME,
    });
  }
  return deps;
}
