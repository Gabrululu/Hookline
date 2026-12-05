/** Hookline mark: a fishing hook inside a vault dial. */
export function LogoMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <circle
        cx="16"
        cy="16"
        r="14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        opacity=".45"
      />
      <circle
        cx="16"
        cy="16"
        r="10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        strokeDasharray="2 2.2"
        opacity=".6"
      />
      <path
        d="M16 6v12a4 4 0 1 1-8 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M8 18l-1.6-2.6M8 18l2.6-1.2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="16" cy="5.5" r="1.8" fill="currentColor" />
    </svg>
  );
}
