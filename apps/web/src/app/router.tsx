import { Spinner } from '@lp/ui';
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react';
import { useTranslation } from 'react-i18next';
import { createBrowserRouter, Outlet } from 'react-router';
import { Register } from '../auth/Register.js';
import { SignIn } from '../auth/SignIn.js';
import { ForgotPassword, ResetPassword } from '../auth/PasswordReset.js';
import { VerifyEmail } from '../auth/VerifyEmail.js';
import { BusinessChooser, Home, NotFound, RequireAuth } from './guards.js';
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
  { path: '/sign-in', element: <SignIn /> },
  { path: '/register', element: <Register /> },
  { path: '/verify-email', element: <VerifyEmail /> },
  { path: '/forgot-password', element: <ForgotPassword /> },
  { path: '/reset-password', element: <ResetPassword /> },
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
          { path: 'onboarding/plan', element: page(PlanStep) },
          { path: 'onboarding/finish', element: page(FinishStep) },
          { path: 'settings', element: page(Settings) },
          { path: 'settings/locations', element: page(Locations) },
        ],
      },
    ],
  },
  { path: '*', element: <NotFound /> },
]);
