export function Logo({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="logo">
      <path d="M4 25.5c4.5-4 7.5 1.5 11.5-1.5S22 20 28 23.5" fill="none" stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" />
      <rect x="13.2" y="1.5" width="7.6" height="19" rx="2.6" transform="rotate(32 17 11)" fill="var(--text)" />
      <rect x="13.2" y="11" width="7.6" height="3" transform="rotate(32 17 11)" fill="var(--accent)" />
    </svg>
  );
}
