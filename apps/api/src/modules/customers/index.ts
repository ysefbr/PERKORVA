/** Public surface of the customers module (plan §3.3 rule 1). */
export { customersRouter, exportsRouter, qrRouter } from './customers.routes.js';
export { activeQrValue, cardLinkUrl, LAST_USED_GRANULARITY_MS, type CredentialDeps } from './credentials.js';
export { countActiveCustomers, customerView, insertCustomer, phoneOwner, type CustomerDeps } from './customers.service.js';
export { runCustomerExport } from './exports.service.js';
export { rotateTenantCredentials, tenantsWithStaleCredentials, type RotationDeps } from './rotation.service.js';
