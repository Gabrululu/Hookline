import { LockKeyhole, Sparkles } from "lucide-react";
import { useI18n } from "@/lib/i18n";

/** A lightweight metallic vault illustration, drawn entirely in SVG. */
export function VaultVisual() {
  const { t } = useI18n();
  return (
    <div className="relative mx-auto w-full max-w-[30rem]" role="img" aria-label={t.home.vaultAria}>
      <div
        className="absolute inset-[15%] rounded-full bg-lilac/15 blur-3xl animate-glow"
        aria-hidden="true"
      />
      <div className="absolute left-0 top-10 z-10 flex animate-drift items-center gap-2 rounded-full border border-border bg-popover/85 px-3 py-2 text-[10px] font-bold tracking-[0.14em] text-primary backdrop-blur-md">
        <Sparkles className="h-3.5 w-3.5" /> {t.home.aiGuarded}
      </div>
      <div className="absolute bottom-12 right-0 z-10 flex animate-drift items-center gap-2 rounded-full border border-border bg-popover/85 px-3 py-2 text-[10px] font-bold tracking-[0.14em] text-lilac backdrop-blur-md [animation-delay:-2s]">
        <LockKeyhole className="h-3.5 w-3.5" /> {t.home.vaultLocked}
      </div>
      <svg
        viewBox="0 0 480 480"
        className="relative w-full animate-float drop-shadow-2xl"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--foreground)" stopOpacity=".48" />
            <stop offset=".35" stopColor="var(--lilac)" stopOpacity=".28" />
            <stop offset=".72" stopColor="var(--card)" />
            <stop offset="1" stopColor="var(--ice)" stopOpacity=".3" />
          </linearGradient>
          <linearGradient id="inner-metal" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--secondary)" />
            <stop offset="1" stopColor="var(--background)" />
          </linearGradient>
          <linearGradient id="hat" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--lilac)" stopOpacity=".65" />
            <stop offset=".55" stopColor="var(--card)" />
            <stop offset="1" stopColor="var(--ice)" stopOpacity=".45" />
          </linearGradient>
          <radialGradient id="glass" cx="35%" cy="25%" r="80%">
            <stop offset="0" stopColor="var(--foreground)" stopOpacity=".16" />
            <stop offset=".5" stopColor="var(--lilac)" stopOpacity=".08" />
            <stop offset="1" stopColor="var(--background)" stopOpacity=".1" />
          </radialGradient>
        </defs>
        <ellipse cx="240" cy="420" rx="150" ry="18" fill="var(--background)" opacity=".8" />
        <circle
          cx="240"
          cy="250"
          r="174"
          fill="none"
          stroke="var(--border)"
          strokeWidth="1"
          strokeDasharray="3 10"
        />
        <circle
          cx="240"
          cy="250"
          r="150"
          fill="url(#metal)"
          stroke="var(--foreground)"
          strokeOpacity=".22"
          strokeWidth="2"
        />
        <circle
          cx="240"
          cy="250"
          r="130"
          fill="url(#inner-metal)"
          stroke="var(--background)"
          strokeWidth="8"
        />
        <circle
          cx="240"
          cy="250"
          r="120"
          fill="url(#glass)"
          stroke="var(--foreground)"
          strokeOpacity=".12"
        />
        {Array.from({ length: 12 }, (_, i) => {
          const angle = (i * Math.PI) / 6;
          const x1 = 240 + Math.cos(angle) * 136;
          const y1 = 250 + Math.sin(angle) * 136;
          const x2 = 240 + Math.cos(angle) * 145;
          const y2 = 250 + Math.sin(angle) * 145;
          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="var(--foreground)"
              strokeOpacity=".38"
              strokeWidth="3"
              strokeLinecap="round"
            />
          );
        })}
        <path
          d="M178 168v-56c0-12 10-22 22-22h80c12 0 22 10 22 22v56"
          fill="url(#hat)"
          stroke="var(--foreground)"
          strokeOpacity=".2"
          strokeWidth="2"
        />
        <path
          d="M158 166c0-9 7-16 16-16h132c9 0 16 7 16 16s-7 16-16 16H174c-9 0-16-7-16-16Z"
          fill="url(#hat)"
          stroke="var(--foreground)"
          strokeOpacity=".22"
          strokeWidth="2"
        />
        <path d="M180 143h120" stroke="var(--ice)" strokeOpacity=".55" strokeWidth="5" />
        <circle
          cx="240"
          cy="250"
          r="54"
          fill="var(--card)"
          stroke="var(--foreground)"
          strokeOpacity=".2"
          strokeWidth="2"
        />
        <circle
          cx="240"
          cy="250"
          r="42"
          fill="none"
          stroke="var(--primary)"
          strokeOpacity=".7"
          strokeWidth="3"
        />
        <circle cx="240" cy="250" r="10" fill="var(--primary)" />
        <path
          d="M240 208v32M240 260v32M198 250h32M250 250h32"
          stroke="var(--primary)"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <path
          d="M213 223 267 277M267 223l-54 54"
          stroke="var(--lilac)"
          strokeOpacity=".7"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx="240" cy="250" r="8" fill="var(--foreground)" />
        <path
          d="M154 338c24 36 58 54 86 54s62-18 86-54"
          fill="none"
          stroke="var(--lilac)"
          strokeOpacity=".18"
          strokeWidth="10"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
