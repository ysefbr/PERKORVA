import { useEffect, useState } from 'react';
import { useTenantDetails } from './outlet.js';
import { useBranches } from './queries.js';

/**
 * The counter's current location (B-04 "Location: Main ▾"), remembered per business on this
 * device. Restricted members only see their own locations (branch scope, §6.4).
 */
export function useCurrentBranch() {
  const d = useTenantDetails();
  const branches = useBranches(d.tenant.slug);
  const key = `lp.branch.${d.tenant.slug}`;
  const allowed = (branches.data?.items ?? []).filter((b) => b.status === 'active' && (d.membership.branchIds.length === 0 || d.membership.branchIds.includes(b.id)));
  const [branchId, setBranchId] = useState<string | null>(() => localStorage.getItem(key));
  useEffect(() => {
    if (allowed.length && !allowed.some((b) => b.id === branchId)) setBranchId(allowed[0]!.id);
  }, [allowed, branchId]);
  const choose = (id: string) => {
    localStorage.setItem(key, id);
    setBranchId(id);
  };
  return { branchId: allowed.some((b) => b.id === branchId) ? branchId : (allowed[0]?.id ?? null), branches: allowed, choose, loading: branches.isPending };
}
