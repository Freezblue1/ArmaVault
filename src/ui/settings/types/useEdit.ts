import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateTypes } from '../../queries';

/** Runs a type-editor change, refreshes everything that reads types, and keeps the last error to show. */
export function useEdit() {
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const run = async (job: () => Promise<unknown>): Promise<boolean> => {
    setError(null);
    try {
      await job();
      await invalidateTypes(client);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  };
  return { run, error, setError };
}
