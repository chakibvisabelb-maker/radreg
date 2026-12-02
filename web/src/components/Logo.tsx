export function Logo({ size = 32 }: { size?: number }) {
  // Original mark: a shield with concentric arcs (register + protection), not a trefoil.
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 2 4 6.5v8.2c0 7.4 5.1 13.3 12 15.3 6.9-2 12-7.9 12-15.3V6.5L16 2Z" fill="#2a8a8f" />
      <circle cx="16" cy="15" r="2.6" fill="#fff" />
      <path d="M10.5 15a5.5 5.5 0 0 1 11 0" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <path d="M7.5 15a8.5 8.5 0 0 1 17 0" stroke="#fff" strokeOpacity=".55" strokeWidth="1.8" fill="none" strokeLinecap="round" />
    </svg>
  );
}
