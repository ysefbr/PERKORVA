import { Spinner } from '@lp/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { Shell, SignIn, canBilling, canPlans, useMe } from './Shell.js';

const Subscriptions = lazy(() => import('./pages/Subscriptions.js').then((m) => ({ default: m.Subscriptions })));
const Plans = lazy(() => import('./pages/Plans.js').then((m) => ({ default: m.Plans })));
const Payments = lazy(() => import('./pages/Payments.js').then((m) => ({ default: m.Payments })));
const Invoices = lazy(() => import('./pages/Invoices.js').then((m) => ({ default: m.Invoices })));

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

const page = (C: LazyExoticComponent<ComponentType>) => (
  <Suspense fallback={<Spinner label="…" />}>
    <C />
  </Suspense>
);

/** First screen the role can use (A-05 for billing, A-06 for super admins). */
function Landing() {
  const me = useMe();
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
