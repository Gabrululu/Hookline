/** Tiny inline chart of the pot over time. */
export function Sparkline({
  data,
  className = "h-12 w-full",
  label,
}: {
  data: number[];
  className?: string;
  label: string;
}) {
  if (data.length < 2) return null;
  const min = Math.min(...data),
    max = Math.max(...data),
    span = max - min || 1;
  const pts = data
    .map((v, i) => `${(i / (data.length - 1)) * 100},${36 - ((v - min) / span) * 32}`)
    .join(" ");
  return (
    <svg
      viewBox="0 0 100 40"
      preserveAspectRatio="none"
      className={className}
      role="img"
      aria-label={label}
    >
      <defs>
        <linearGradient id="spark" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="var(--primary)" stopOpacity=".35" />
          <stop offset="1" stopColor="var(--primary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,40 ${pts} 100,40`} fill="url(#spark)" />
      <polyline
        points={pts}
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
