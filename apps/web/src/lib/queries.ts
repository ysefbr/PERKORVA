import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, isApiError, setCsrfToken } from './api.js';
import type { Branch, Category, ChecklistItem, Me, Plan, TenantDetails } from './types.js';

/** Query keys: tenant data starts with ['t', slug] so switching business can drop it (plan §20). */
export const keys = {
  me: ['me'] as const,
  categories: (locale: string) => ['categories', locale] as const,
  plans: ['plans'] as const,
  tenant: (slug: string, locale: string) => ['t', slug, 'tenant', locale] as const,
  onboarding: (slug: string) => ['t', slug, 'onboarding'] as const,
  branches: (slug: string) => ['t', slug, 'branches'] as const,
};

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: async () => {
      try {
        const me = await api<Me>('/auth/me');
        setCsrfToken(me.csrfToken);
        return me;
      } catch (e) {
        if (isApiError(e, 'UNAUTHENTICATED')) return null;
        throw e;
      }
    },
    staleTime: 60_000,
  });
}

export function useCategories() {
  const { i18n } = useTranslation();
  return useQuery({
    queryKey: keys.categories(i18n.language),
    queryFn: () => api<{ items: Category[] }>(`/categories?locale=${i18n.language}`),
    staleTime: 3_600_000,
  });
}

export const usePlans = () => useQuery({ queryKey: keys.plans, queryFn: () => api<{ items: Plan[] }>('/plans'), staleTime: 300_000 });

export function useTenant(slug: string) {
  const { i18n } = useTranslation();
  return useQuery({
    queryKey: keys.tenant(slug, i18n.language),
    queryFn: () => api<TenantDetails>(`/t/${slug}?locale=${i18n.language}`),
    retry: (count, e) => !isApiError(e) && count < 2,
  });
}

export const useOnboarding = (slug: string) =>
  useQuery({ queryKey: keys.onboarding(slug), queryFn: () => api<{ step: string; status: string; checklist: ChecklistItem[] }>(`/t/${slug}/onboarding`) });

export const useBranches = (slug: string) =>
  useQuery({ queryKey: keys.branches(slug), queryFn: () => api<{ items: Branch[] }>(`/t/${slug}/branches`) });

/** Drops every other business's cached data when switching (plan §20). */
export function forgetOtherTenants(qc: QueryClient, slug: string) {
  qc.removeQueries({ predicate: (q) => q.queryKey[0] === 't' && q.queryKey[1] !== slug });
}

export function useInvalidateTenant(slug: string) {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ['t', slug] }), qc.invalidateQueries({ queryKey: keys.me })]);
}

export const can = (details: TenantDetails | undefined, permission: string) => details?.membership.permissions.includes(permission) ?? false;
