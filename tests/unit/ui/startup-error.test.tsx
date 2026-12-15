import { describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StartupError } from '../../../src/ui/StartupError';
import { FakeLibraryHost } from '../../helpers/fake-library-host';

describe('the startup error screen', () => {
  it('offers to go back to the previous library when the one switched to won’t open', async () => {
    const host = new FakeLibraryHost();
    host.previousResult = [
      { path: 'C:/old/gone', bytes: 0, exists: false },
      { path: 'C:/lib/library', bytes: 10, exists: true },
    ];
    render(<StartupError message="no such table: card" host={host} />);
    expect(screen.getByRole('alert')).toHaveTextContent('no such table: card');
    const back = await screen.findByRole('button', { name: 'Go back to C:/lib/library' });
    await userEvent.click(back);
    expect(host.called('switchLibrary').map((c) => c.args[0])).toEqual(['C:/lib/library']);
  });

  it('offers nothing when there is no previous library', async () => {
    const host = new FakeLibraryHost();
    render(<StartupError message="disk I/O error" host={host} />);
    await waitFor(() => expect(host.called('previous')).toHaveLength(1));
    expect(screen.queryByRole('button')).toBeNull();
  });
});
