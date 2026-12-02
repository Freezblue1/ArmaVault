import { useState, type ReactNode } from 'react';
import { HashRouter, Outlet, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Repositories } from '../core/repo';
import { RepoProvider } from './repo-context';
import { Sidebar } from './shell/Sidebar';
import { CardView } from './card/CardView';
import { ToastProvider } from './card/UndoToast';
import { useCards } from './queries';

export function AppProviders(props: { repos: Repositories; children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <RepoProvider repos={props.repos}>{props.children}</RepoProvider>
    </QueryClientProvider>
  );
}

function Shell() {
  return (
    <ToastProvider>
      <div className="shell">
        <Sidebar />
        <main className="main">
          <Outlet />
        </main>
      </div>
    </ToastProvider>
  );
}

function Home() {
  const any = useCards({ limit: 1 }).data ?? [];
  return (
    <div className="empty-main">
      {any.length === 0
        ? <p>Create your first card with <strong>New card</strong>: a tank, an aircraft, or a gun, engine or conflict they refer to.</p>
        : <p>Pick a card on the left, or create one with <strong>New card</strong>.</p>}
    </div>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Home />} />
        <Route path="card/:id" element={<CardView />} />
      </Route>
    </Routes>
  );
}

export function App(props: { repos: Repositories }) {
  return (
    <AppProviders repos={props.repos}>
      <HashRouter>
        <AppRoutes />
      </HashRouter>
    </AppProviders>
  );
}
