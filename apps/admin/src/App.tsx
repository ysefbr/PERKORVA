import { Spinner } from '@lp/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { Shell, SignIn, can, canBilling, canPlans, useMe } from './Shell.js';

const Subscriptions = lazy(() => import('./pages/Subscriptions.js').then((m) => ({ default: m.Subscriptions })));
const Plans = lazy(() => import('./pages/Plans.js').then((m) => ({ default: m.Plans })));
const Payments = lazy(() => import('./pages/Payments.js').then((m) => ({ default: m.Payments })));
const Invoices = lazy(() => import('./pages/Invoices.js').then((m) => ({ default: m.Invoices })));
const Dashboard = lazy(() => import('./pages/Dashboard.js').then((m) => ({ default: m.Dashboard })));
const Tenants = lazy(() => import('./pages/Tenants.js').then((m) => ({ default: m.Tenants })));
const TenantDetail = lazy(() => import('./pages/TenantDetail.js').then((m) => ({ default: m.TenantDetail })));
const Categories = lazy(() => import('./pages/Categories.js').then((m) => ({ default: m.Categories })));
const CategoryEditor = lazy(() => import('./pages/Categories.js').then((m) => ({ default: m.CategoryEditor })));
const LoyaltyMonitor = lazy(() => import('./pages/Ops.js').then((m) => ({ default: m.LoyaltyMonitor })));
const Approvals = lazy(() => import('./pages/Ops.js').then((m) => ({ default: m.Approvals })));
const Support = lazy(() => import('./pages/Ops.js').then((m) => ({ default: m.Support })));
const Users = lazy(() => import('./pages/Ops.js').then((m) => ({ default: m.Users })));
const AuditLog = lazy(() => import('./pages/Ops.js').then((m) => ({ default: m.AuditLog })));
const Operations = lazy(() => import('./pages/Ops.js').then((m) => ({ default: m.Operations })));
const Config = lazy(() => import('./pages/Ops.js').then((m) => ({ default: m.Config })));

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

const page = (C: LazyExoticComponent<ComponentType>) => (
  <Suspense fallback={<Spinner label="…" />}>
    <C />
  </Suspense>
);

/** First screen the role can use (A-05 for billing, A-06 for super admins). */
function Landing() {
  const me = useMe();
  if (can(me, 'platform:analytics')) return <Navigate to="/dashboard" replace />;
  if (canBilling(me)) return <Navigate to="/subscriptions" replace />;
  if (canPlans(me)) return <Navigate to="/plans" replace />;
  return null;
}

const router = createBrowserRouter([
  { path: '/sign-in', element: <SignIn /> },
  {
    path: '/',
    element: <Shell />,
    children: [
      { index: true, element: <Landing /> },
      { path: 'subscriptions', element: page(Subscriptions) },
      { path: 'plans', element: page(Plans) },
      { path: 'payments', element: page(Payments) },
      { path: 'invoices', element: page(Invoices) },
      { path: 'dashboard', element: page(Dashboard) },
      { path: 'tenants', element: page(Tenants) },
      { path: 'tenants/:id', element: page(TenantDetail) },
      { path: 'categories', element: page(Categories) },
      { path: 'categories/:id', element: page(CategoryEditor) },
      { path: 'loyalty-monitor', element: page(LoyaltyMonitor) },
      { path: 'approvals', element: page(Approvals) },
      { path: 'support', element: page(Support) },
      { path: 'users', element: page(Users) },
      { path: 'audit', element: page(AuditLog) },
      { path: 'operations', element: page(Operations) },
      { path: 'config', element: page(Config) },
    ],
  },
]);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
