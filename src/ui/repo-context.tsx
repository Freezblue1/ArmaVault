import { createContext, useContext, type ReactNode } from 'react';
import type { Repositories } from '../core/repo';

const RepoContext = createContext<Repositories | null>(null);

export function RepoProvider(props: { repos: Repositories; children: ReactNode }) {
  return <RepoContext.Provider value={props.repos}>{props.children}</RepoContext.Provider>;
}

export function useRepos(): Repositories {
  const repos = useContext(RepoContext);
  if (!repos) throw new Error('useRepos must be used inside RepoProvider');
  return repos;
}
