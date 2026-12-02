/** Small line icons for card types, drawn on a 20×20 grid. */
const PATHS: Record<string, string> = {
  tank: 'M3 12h14l-1.5 3.5h-11zM5 12V9h7l1-2h2M12 9h6',
  plane: 'M10 2v16M3 9l7-2 7 2M6 16l4-1.5 4 1.5',
  gun: 'M2 9h11v3H2zM13 10h5M5 12v4',
  engine: 'M4 6h9v8H4zM13 8h3v4h-3M7 4h3v2M2 9h2M2 12h2',
  conflict: 'M4 16L16 4M4 4l12 12M3 13l4 4M13 3l4 4',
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
