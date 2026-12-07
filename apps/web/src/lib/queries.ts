import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { api, isApiError, setCsrfToken } from './api.js';
import type {
  AttributeDefinition,
  Branch,
  Category,
  CategoryTemplates,
  ChecklistItem,
  Invitation,
  LoyaltyProgram,
  LoyaltyTemplate,
  Me,
  Member,
  Plan,
  Service,
  StaffMember,
  TenantDetails,
} from './types.js';

/** Query keys: tenant data starts with ['t', slug] so switching business can drop it (plan §20). */
export const keys = {
  me: ['me'] as const,
  categories: (locale: string) => ['categories', locale] as const,
  plans: ['plans'] as const,
  tenant: (slug: string, locale: string) => ['t', slug, 'tenant', locale] as const,
  onboarding: (slug: string) => ['t', slug, 'onboarding'] as const,
  branches: (slug: string) => ['t', slug, 'branches'] as const,
  services: (slug: string, locale: string) => ['t', slug, 'services', locale] as const,
  roster: (slug: string) => ['t', slug, 'roster'] as const,
  members: (slug: string) => ['t', slug, 'members'] as const,
  invitations: (slug: string) => ['t', slug, 'invitations'] as const,
  customers: (slug: string) => ['t', slug, 'customers'] as const,
  templates: (code: string, locale: string) => ['templates', code, locale] as const,
  program: (slug: string, locale: string) => ['t', slug, 'loyalty', 'program', locale] as const,
  loyaltyTemplates: (slug: string, locale: string) => ['t', slug, 'loyalty', 'templates', locale] as const,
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
  useQuery({ queryKey: keys.onboarding(slug), queryFn: () => api<{ step: string; status: string; trialAvailable: boolean; paymentPending: boolean; checklist: ChecklistItem[] }>(`/t/${slug}/onboarding`) });

export const useBranches = (slug: string) =>
  useQuery({ queryKey: keys.branches(slug), queryFn: () => api<{ items: Branch[] }>(`/t/${slug}/branches`) });

export function useServices(slug: string) {
  const { i18n } = useTranslation();
  return useQuery({
    queryKey: keys.services(slug, i18n.language),
    queryFn: () => api<{ items: Service[]; attributeDefinitions: AttributeDefinition[] }>(`/t/${slug}/services?locale=${i18n.language}`),
  });
}

export const useRoster = (slug: string, enabled = true) =>
  useQuery({ queryKey: keys.roster(slug), queryFn: () => api<{ items: StaffMember[] }>(`/t/${slug}/staff-members`), enabled });

export const useMembers = (slug: string, enabled = true) =>
  useQuery({ queryKey: keys.members(slug), queryFn: () => api<{ items: Member[] }>(`/t/${slug}/members`), enabled });

export const useInvitations = (slug: string, enabled = true) =>
  useQuery({ queryKey: keys.invitations(slug), queryFn: () => api<{ items: Invitation[] }>(`/t/${slug}/invitations`), enabled });

export function useCategoryTemplates(code: string) {
  const { i18n } = useTranslation();
  return useQuery({
    queryKey: keys.templates(code, i18n.language),
    queryFn: () => api<CategoryTemplates>(`/categories/${code}/templates?locale=${i18n.language}`),
    staleTime: 3_600_000,
  });
}

export function useProgram(slug: string) {
  const { i18n } = useTranslation();
  return useQuery({ queryKey: keys.program(slug, i18n.language), queryFn: () => api<LoyaltyProgram>(`/t/${slug}/loyalty/program?locale=${i18n.language}`) });
}

export function useLoyaltyTemplates(slug: string) {
  const { i18n } = useTranslation();
  return useQuery({
    queryKey: keys.loyaltyTemplates(slug, i18n.language),
    queryFn: () => api<{ items: LoyaltyTemplate[]; allowedModels: string[] }>(`/t/${slug}/loyalty/templates?locale=${i18n.language}`),
  });
}

/** Drops every other business's cached data when switching (plan §20). */
export function forgetOtherTenants(qc: QueryClient, slug: string) {
  qc.removeQueries({ predicate: (q) => q.queryKey[0] === 't' && q.queryKey[1] !== slug });
}

export function useInvalidateTenant(slug: string) {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: ['t', slug] }), qc.invalidateQueries({ queryKey: keys.me })]);
}

export const can = (details: TenantDetails | undefined, permission: string) => details?.membership.permissions.includes(permission) ?? false;

/** Signs out the current tenant session, clears cached tenant/auth state, and routes back to sign-in. */
export function useLogout(redirectTo = '/sign-in') {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: () => api('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      setCsrfToken(null);
      qc.clear();
      qc.setQueryData(keys.me, null);
      void navigate(redirectTo, { replace: true });
    },
  });
}
