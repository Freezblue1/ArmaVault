/** Small line icons for card types, drawn on a 20×20 grid. */
const PATHS: Record<string, string> = {
  tank: 'M3 12h14l-1.5 3.5h-11zM5 12V9h7l1-2h2M12 9h6',
  plane: 'M10 2v16M3 9l7-2 7 2M6 16l4-1.5 4 1.5',
  gun: 'M2 9h11v3H2zM13 10h5M5 12v4',
  engine: 'M4 6h9v8H4zM13 8h3v4h-3M7 4h3v2M2 9h2M2 12h2',
  conflict: 'M4 16L16 4M4 4l12 12M3 13l4 4M13 3l4 4',
  ship: 'M2 12h16l-2.5 4h-11zM5 12V9h8v3M8 9V6h3v3M10 6V3',
  helicopter: 'M3 4h14M10 4v3M6 7h7a3 3 0 0 1 0 6H8a2 2 0 0 1-2-2zM15 10h3M18 8v4M8 13v3M12 13v3M6 16h8',
  artillery: 'M3 15a3 3 0 1 0 6 0a3 3 0 1 0-6 0M7.5 13L17 5M9 15h8',
  wheeled: 'M2 13V9l3-3h8l3 3h2v4zM4 15a1.75 1.75 0 1 0 3.5 0a1.75 1.75 0 1 0-3.5 0M12.5 15a1.75 1.75 0 1 0 3.5 0a1.75 1.75 0 1 0-3.5 0',
  missile: 'M4 16L14 6M14 6l3-3-1 4zM5 11l-2 1 1 1M9 15l-1 2-1-1M11 9l2 2',
  person: 'M7 6a3 3 0 1 0 6 0a3 3 0 1 0-6 0M4 18c0-4 3-6 6-6s6 2 6 6',
  document: 'M5 2h7l4 4v12H5zM12 2v4h4M8 10h5M8 13h5',
  box: 'M3 6l7-3 7 3v8l-7 3-7-3zM3 6l7 3 7-3M10 9v8',
};

/** Icons a card type can use, in picker order (spec §6.1). */
export const TYPE_ICONS: readonly string[] = [
  'tank', 'plane', 'gun', 'engine', 'conflict', 'ship', 'helicopter', 'artillery', 'wheeled', 'missile', 'person', 'document', 'box',
];

/** Names of the icons for pickers and screen readers. */
export const TYPE_ICON_NAMES: Record<string, string> = {
  tank: 'Tank', plane: 'Aircraft', gun: 'Gun', engine: 'Engine', conflict: 'Conflict', ship: 'Ship', helicopter: 'Helicopter',
  artillery: 'Artillery', wheeled: 'Wheeled vehicle', missile: 'Missile', person: 'Person', document: 'Document', box: 'Box',
};

export function TypeIcon(props: { icon: string; className?: string }) {
  const d = PATHS[props.icon] ?? 'M4 4h12v12H4z';
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" className={props.className}
      fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
