import { Spinner } from '@lp/ui';
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react';
import { useTranslation } from 'react-i18next';
import { createBrowserRouter, Outlet } from 'react-router';
import { Register } from '../auth/Register.js';
import { SignIn } from '../auth/SignIn.js';
import { ForgotPassword, ResetPassword } from '../auth/PasswordReset.js';
import { VerifyEmail } from '../auth/VerifyEmail.js';
import { AcceptInvitation } from '../auth/AcceptInvitation.js';
import { BusinessChooser, GuestOnly, Home, NotFound, RequireAuth } from './guards.js';
import { Shell } from './Shell.js';

// Feature screens load as separate chunks (plan §20: ≤ 250 KB initial JS, lazy route chunks).
const CategoryStep = lazy(() => import('../onboarding/NewBusiness.js').then((m) => ({ default: m.CategoryStep })));
const BusinessStep = lazy(() => import('../onboarding/NewBusiness.js').then((m) => ({ default: m.BusinessStep })));
const OnboardingResume = lazy(() => import('../onboarding/TenantOnboarding.js').then((m) => ({ default: m.OnboardingResume })));
const DetailsStep = lazy(() => import('../onboarding/TenantOnboarding.js').then((m) => ({ default: m.DetailsStep })));
const PlanStep = lazy(() => import('../onboarding/TenantOnboarding.js').then((m) => ({ default: m.PlanStep })));
const FinishStep = lazy(() => import('../onboarding/TenantOnboarding.js').then((m) => ({ default: m.FinishStep })));
const TenantHome = lazy(() => import('../features/home/TenantHome.js').then((m) => ({ default: m.TenantHome })));
const Settings = lazy(() => import('../features/settings/Settings.js').then((m) => ({ default: m.Settings })));
const Locations = lazy(() => import('../features/locations/Locations.js').then((m) => ({ default: m.Locations })));
const ServicesStep = lazy(() => import('../onboarding/OnboardingSteps.js').then((m) => ({ default: m.ServicesStep })));
const TeamStep = lazy(() => import('../onboarding/OnboardingSteps.js').then((m) => ({ default: m.TeamStep })));
const LoyaltyStep = lazy(() => import('../onboarding/OnboardingSteps.js').then((m) => ({ default: m.LoyaltyStep })));
const LoyaltySettings = lazy(() => import('../features/loyalty/LoyaltySettings.js').then((m) => ({ default: m.LoyaltySettings })));
const Services = lazy(() => import('../features/services/Services.js').then((m) => ({ default: m.Services })));
const Team = lazy(() => import('../features/team/Team.js').then((m) => ({ default: m.Team })));
const CategoryChange = lazy(() => import('../features/settings/CategoryChange.js').then((m) => ({ default: m.CategoryChange })));
const Customers = lazy(() => import('../features/customers/Customers.js').then((m) => ({ default: m.Customers })));
const RegisterCustomer = lazy(() => import('../features/customers/RegisterCustomer.js').then((m) => ({ default: m.RegisterCustomer })));
const CustomerProfile = lazy(() => import('../features/customers/CustomerProfile.js').then((m) => ({ default: m.CustomerProfile })));
const Scanner = lazy(() => import('../features/scanner/Scanner.js').then((m) => ({ default: m.Scanner })));
const Visits = lazy(() => import('../features/visits/Visits.js').then((m) => ({ default: m.Visits })));
const Rewards = lazy(() => import('../features/rewards/Rewards.js').then((m) => ({ default: m.Rewards })));
const Billing = lazy(() => import('../features/billing/Billing.js').then((m) => ({ default: m.Billing })));
const BillingReturn = lazy(() => import('../features/billing/Billing.js').then((m) => ({ default: m.BillingReturn })));
const Audit = lazy(() => import('../features/audit/Audit.js').then((m) => ({ default: m.Audit })));

function Loading() {
  const { t } = useTranslation();
  return <Spinner label={t('common.loading')} />;
}

const page = (C: LazyExoticComponent<ComponentType>) => (
  <Suspense fallback={<Loading />}>
    <C />
  </Suspense>
);

const authed = (
  <RequireAuth>
    <Outlet />
  </RequireAuth>
);

export const router = createBrowserRouter([
  { path: '/sign-in', element: <GuestOnly><SignIn /></GuestOnly> },
  { path: '/register', element: <GuestOnly><Register /></GuestOnly> },
  { path: '/verify-email', element: <VerifyEmail /> },
  { path: '/forgot-password', element: <ForgotPassword /> },
  { path: '/reset-password', element: <ResetPassword /> },
  { path: '/accept-invitation', element: <AcceptInvitation /> },
  {
    element: authed,
    children: [
      { path: '/', element: <Home /> },
      { path: '/businesses', element: <BusinessChooser /> },
      { path: '/onboarding', element: page(CategoryStep) },
      { path: '/onboarding/business', element: page(BusinessStep) },
      {
        path: '/t/:slug',
        element: <Shell />,
        children: [
          { index: true, element: page(TenantHome) },
          { path: 'onboarding', element: page(OnboardingResume) },
          { path: 'onboarding/details', element: page(DetailsStep) },
          { path: 'onboarding/services', element: page(ServicesStep) },
          { path: 'onboarding/plan', element: page(PlanStep) },
          { path: 'onboarding/loyalty', element: page(LoyaltyStep) },
          { path: 'onboarding/team', element: page(TeamStep) },
          { path: 'onboarding/finish', element: page(FinishStep) },
          { path: 'settings', element: page(Settings) },
          { path: 'settings/locations', element: page(Locations) },
          { path: 'settings/category', element: page(CategoryChange) },
          { path: 'services', element: page(Services) },
          { path: 'loyalty', element: page(LoyaltySettings) },
          { path: 'team', element: page(Team) },
          { path: 'scan', element: page(Scanner) },
          { path: 'visits', element: page(Visits) },
          { path: 'rewards', element: page(Rewards) },
          { path: 'audit', element: page(Audit) },
          { path: 'billing', element: page(Billing) },
          { path: 'billing/return', element: page(BillingReturn) },
          { path: 'customers', element: page(Customers) },
          { path: 'customers/new', element: page(RegisterCustomer) },
          { path: 'customers/:id', element: page(CustomerProfile) },
        ],
      },
    ],
  },
  { path: '*', element: <NotFound /> },
]);
