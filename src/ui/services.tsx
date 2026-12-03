import { createContext, useContext, type ReactNode } from 'react';

/**
 * What the UI needs from the desktop shell without importing it (Phase 5 design §6): files dropped
 * from Explorer arrive as paths, and exports are written where the person chooses.
 */
export type PlatformServices = {
  /**
   * Subscribes to files dropped on the window (and, optionally, to files being dragged over it);
   * returns the unsubscribe function.
   */
  onFileDrop?(cb: (paths: string[]) => void, hover?: (over: boolean) => void): () => void;
  /** Asks where to save and writes the bytes there; resolves to the path, or null when cancelled. */
  saveFile(bytes: Uint8Array, defaultName: string): Promise<string | null>;
};

export const NO_SERVICES: PlatformServices = { saveFile: () => Promise.resolve(null) };

const ServicesContext = createContext<PlatformServices>(NO_SERVICES);

export function ServicesProvider(props: { services?: PlatformServices; children: ReactNode }) {
  return <ServicesContext.Provider value={props.services ?? NO_SERVICES}>{props.children}</ServicesContext.Provider>;
}

export const useServices = () => useContext(ServicesContext);
