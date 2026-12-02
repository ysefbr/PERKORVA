import { useOutletContext } from 'react-router';
import type { TenantDetails } from './types.js';

/** Tenant details loaded by the shell (GET /t/{slug}). */
export const useTenantDetails = () => useOutletContext<TenantDetails>();
