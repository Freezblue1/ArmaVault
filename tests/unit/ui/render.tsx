import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { AppProviders, AppRoutes } from '../../../src/ui/App';
import { makeTestRepos } from '../../helpers/test-db';
import type { Repositories } from '../../../src/core/repo';
import type { PlatformServices } from '../../../src/ui/services';

/** Renders the whole app at `path` over an in-memory database. */
export async function renderApp(path = '/', existing?: Repositories, opts: { services?: PlatformServices } = {}) {
  const repos = existing ?? (await makeTestRepos()).repos;
  const user = userEvent.setup();
  const utils = render(
    <AppProviders repos={repos} {...(opts.services ? { services: opts.services } : {})}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
  return { ...utils, repos, user };
}
