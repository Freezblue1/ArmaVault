import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateCards } from '../queries';
import { useRepos } from '../repo-context';
import { RelationTypes } from './RelationTypes';
import { UnitsSettings } from './UnitsSettings';
import { AppearanceSettings } from './AppearanceSettings';
import { LibrarySection } from './LibrarySection';

export function SettingsView() {
  const repos = useRepos();
  const client = useQueryClient();
  const samples = useQuery({ queryKey: ['cards', 'sampleCount'], queryFn: () => repos.maintenance.countSamples() });
  const ownPictures = useQuery({ queryKey: ['cards', 'sampleImpact'], queryFn: () => repos.maintenance.sampleImpact() }).data?.ownPictures ?? 0;
  const count = samples.data ?? 0;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const run = async (job: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await job());
      await invalidateCards(client);
    } catch (err) {
      setMessage(`That did not work: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings">
      <h1 className="library-title">Settings</h1>

      <LibrarySection />

      <section className="settings-section" aria-labelledby="types-title">
        <h2 id="types-title">Card types and choice lists</h2>
        <p>Add your own card types, sections and fields, and edit the lists that choice fields pick from.</p>
        <div className="settings-actions">
          <Link to="/settings/types" className="btn" data-testid="settings-types-link">Card types</Link>
          <Link to="/settings/lists" className="btn" data-testid="settings-lists-link">Choice lists</Link>
        </div>
      </section>

      <UnitsSettings />

      <AppearanceSettings />

      <section className="settings-section" aria-labelledby="samples-title">
        <h2 id="samples-title">Sample data</h2>
        <p>
          Twenty well-known tanks and aircraft, with their guns, engines and battles, to try the library with.
          They carry a “Sample” badge and can be removed in one step.
        </p>
        <div className="settings-actions">
          <button type="button" className="btn btn-primary" data-testid="load-samples" disabled={busy || samples.isPending || count > 0}
            onClick={() => void run(async () => `Added ${(await repos.maintenance.loadSamples()).vehicles} sample vehicles with their guns, engines and battles.`)}>
            Load sample data
          </button>
          <button type="button" className="btn btn-danger" data-testid="delete-samples" disabled={busy || samples.isPending || count === 0}
            onClick={() => setConfirming(true)}>
            Delete sample data
          </button>
        </div>
        {count > 0 && <p className="hint">{count} sample cards are loaded.</p>}
      </section>

      <section className="settings-section" aria-labelledby="index-title">
        <h2 id="index-title">Search index</h2>
        <p>Search and filters use an index that updates as you edit. Rebuild it if results ever look out of date.</p>
        <button type="button" className="btn" data-testid="rebuild-index" disabled={busy}
          onClick={() => void run(async () => {
            const { cards } = await repos.maintenance.rebuildIndex();
            return `Rebuilt the search index for ${cards} ${cards === 1 ? 'card' : 'cards'}.`;
          })}>
          Rebuild search index
        </button>
      </section>

      <RelationTypes />

      {message && <p className="settings-message" role="status">{message}</p>}

      {confirming && (
        <div className="overlay">
          <div className="dialog" role="alertdialog" aria-label="Delete sample data">
            <h2 className="dialog-title">Delete sample data?</h2>
            <p>This permanently deletes the {count} sample cards (vehicles, guns, engines and battles). It cannot be undone. Your own cards are not touched. Relations you added to sample cards are removed too{ownPictures > 0
              ? <>…and {ownPictures} {ownPictures === 1 ? 'picture' : 'pictures'} you added to sample cards.</>
              : '.'}</p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" data-testid="confirm-delete-samples"
                onClick={() => {
                  setConfirming(false);
                  void run(async () => `Deleted ${(await repos.maintenance.deleteSamples()).deleted} sample cards.`);
                }}>
                Delete sample cards
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
