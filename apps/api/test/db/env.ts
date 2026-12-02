/** Test database URLs. Defaults match docker-compose.yml (dev-only credentials); CI overrides them. */
export const TEST_DB = {
  admin: process.env.TEST_DATABASE_ADMIN_URL ?? 'postgres://postgres:dev_superuser_pw@localhost:54329/postgres',
  owner: process.env.TEST_DATABASE_OWNER_URL ?? 'postgres://lp_owner:dev_owner_pw@localhost:54329/loyalty_test',
  app: process.env.TEST_DATABASE_APP_URL ?? 'postgres://lp_app:dev_app_pw@localhost:54329/loyalty_test',
  platform:
    process.env.TEST_DATABASE_PLATFORM_URL ?? 'postgres://lp_platform:dev_platform_pw@localhost:54329/loyalty_test',
  name: process.env.TEST_DATABASE_NAME ?? 'loyalty_test',
};
