import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ErrorBoundary } from '../../../src/ui/ErrorBoundary';

function Boom(): never {
  throw new Error('kaboom');
}

describe('ErrorBoundary', () => {
  it('shows a recovery message instead of a blank window', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onReset = vi.fn();
    render(<ErrorBoundary onReset={onReset}><Boom /></ErrorBoundary>);
    expect(screen.getByRole('alert')).toHaveTextContent(/something went wrong/i);
    expect(screen.getByRole('alert')).toHaveTextContent('kaboom');
    await userEvent.click(screen.getByRole('button', { name: /back to the library/i }));
    expect(onReset).toHaveBeenCalled();
    spy.mockRestore();
  });
});
