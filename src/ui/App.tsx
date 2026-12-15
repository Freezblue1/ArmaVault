import { useState, type ReactNode } from 'react';
import { HashRouter, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router';
import { ErrorBoundary } from './ErrorBoundary';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Repositories } from '../core/repo';
import { RepoProvider } from './repo-context';
import { Sidebar } from './shell/Sidebar';
import { CardView } from './card/CardView';
import { ToastProvider } from './card/UndoToast';
import { CollectionPage, LibraryHome, SmartPage, TagPage } from './library/routes';
import { SettingsView } from './settings/SettingsView';
import { TypesPage } from './settings/types/TypesPage';
import { TypeEditorPage } from './settings/types/TypeEditorPage';
import { ListsPage } from './settings/lists/ListsPage';
import { ListEditorPage } from './settings/lists/ListEditorPage';
import { LineagePage } from './lineage/LineagePage';
import { GraphPage } from './graph/GraphPage';
import { TimelinePage } from './timeline/TimelinePage';
import { SourcePage, SourcesPage } from './citations/SourcesPage';
import { QuickSearch } from './search/QuickSearch';
import { ComparePage } from './compare/ComparePage';
import { WikiImportPage } from './wiki/WikiImportPage';
import { TrashPage } from './trash/TrashPage';
import { ServicesProvider, type PlatformServices } from './services';
import { useThemeSync } from './theme';
import { StartupNotices } from './settings/LibrarySection';

export function AppProviders(props: { repos: Repositories; services?: PlatformServices; children: ReactNode }) {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <RepoProvider repos={props.repos}>
        <ServicesProvider {...(props.services ? { services: props.services } : {})}>{props.children}</ServicesProvider>
      </RepoProvider>
    </QueryClientProvider>
  );
}

function Shell() {
  useThemeSync();
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <ToastProvider>
      <div className="shell">
        <Sidebar />
        <main className="main">
          <ErrorBoundary key={location.pathname} onReset={() => void navigate('/', { replace: true })}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
      <QuickSearch />
      <StartupNotices />
    </ToastProvider>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<LibraryHome />} />
        <Route path="collection/:id" element={<CollectionPage />} />
        <Route path="smart/:id" element={<SmartPage />} />
        <Route path="tag/:id" element={<TagPage />} />
        <Route path="card/:id" element={<CardView />} />
        <Route path="settings" element={<SettingsView />} />
        <Route path="settings/types" element={<TypesPage />} />
        <Route path="settings/types/:key" element={<TypeEditorPage />} />
        <Route path="settings/lists" element={<ListsPage />} />
        <Route path="settings/lists/:key" element={<ListEditorPage />} />
        <Route path="compare" element={<ComparePage />} />
        <Route path="compare/:id" element={<ComparePage />} />
        <Route path="lineage" element={<LineagePage />} />
        <Route path="graph" element={<GraphPage />} />
        <Route path="graph/:layoutId" element={<GraphPage />} />
        <Route path="timeline" element={<TimelinePage />} />
        <Route path="sources" element={<SourcesPage />} />
        <Route path="sources/:id" element={<SourcePage />} />
        <Route path="import/wiki" element={<WikiImportPage />} />
        <Route path="trash" element={<TrashPage />} />
      </Route>
    </Routes>
  );
}

export function App(props: { repos: Repositories; services?: PlatformServices }) {
  return (
    <AppProviders repos={props.repos} {...(props.services ? { services: props.services } : {})}>
      <HashRouter>
        <AppRoutes />
      </HashRouter>
    </AppProviders>
  );
}
