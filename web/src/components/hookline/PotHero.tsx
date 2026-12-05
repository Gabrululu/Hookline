import { Skeleton } from "@/components/ui/skeleton";
import { usePot } from "@/hooks/use-hookline";
import { AnimatedNumber } from "./AnimatedNumber";
import { Sparkline } from "./Sparkline";

export function PotHero() {
  const { data, isError } = usePot();
  return (
    <section
      aria-labelledby="pot-title"
      className="relative overflow-hidden rounded-3xl border border-border bg-card p-6 shadow-aurora md:p-7"
    >
      <div className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-lilac/15 blur-3xl animate-glow" />
      <div className="relative flex items-center justify-between gap-3">
        <p id="pot-title" className="eyebrow text-muted-foreground">
          Live prize pool
        </p>
        <span className="flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/5 px-2.5 py-1 text-[9px] font-bold tracking-widest text-primary">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" /> GROWING
        </span>
      </div>
      {isError ? (
        <p className="mt-3 text-destructive">Couldn't load the pot. Retrying…</p>
      ) : !data ? (
        <Skeleton className="mt-4 h-16 w-64" />
      ) : (
        <p
          className="relative mt-3 font-display text-6xl font-bold tracking-[-0.035em] md:text-7xl"
          aria-live="polite"
        >
          <span className="text-aurora">
            <AnimatedNumber value={data.amount} />
          </span>
          <span className="ml-2 align-middle font-sans text-xs font-bold tracking-[0.14em] text-muted-foreground">
            TEST ETH
          </span>
        </p>
      )}
      <p className="relative mt-2 text-sm text-muted-foreground">
        Filled automatically by Uniswap v4 pool fees
      </p>
      <div className="relative mt-5 border-t border-border pt-3">
        {data ? <Sparkline data={data.history} /> : <Skeleton className="h-12 w-full" />}
      </div>
    </section>
  );
}
