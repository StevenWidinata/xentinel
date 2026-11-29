export function LogoMark({ size = 28, scarf = 'var(--red)' }: { size?: number; scarf?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path d="M32 4C16 4 8 18 8 34c0 16 10 26 24 26s24-10 24-26C56 18 48 4 32 4Z" fill="var(--penguin)" stroke="var(--pip-rim, transparent)" strokeWidth="2.5" paintOrder="stroke" />
      <circle cx="24" cy="28" r="9" fill="var(--snow)" />
      <circle cx="40" cy="28" r="9" fill="var(--snow)" />
      <ellipse cx="32" cy="44" rx="14" ry="13" fill="var(--snow)" />
      <circle cx="25" cy="29" r="3.5" fill="var(--penguin)" />
      <circle cx="39" cy="29" r="3.5" fill="var(--penguin)" />
      <path d="M27 36q5-3 10 0q-5 7-10 0Z" fill="var(--amber)" />
      <path d="M10 42q22 9 44 0v7q-22 9-44 0Z" fill={scarf} />
    </svg>
  )
}
