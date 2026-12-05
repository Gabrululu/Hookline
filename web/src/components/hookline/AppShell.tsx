import { Link } from "@tanstack/react-router";
import { Info, MessageSquare, Trophy, Waves, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { LogoMark } from "./Logo";
import { ChainBanner, ConnectButton, ConnectDialog, TxSheet } from "./WalletUI";

const NAV = [
  { to: "/", label: "Play", icon: MessageSquare },
  { to: "/payout", label: "Payout", icon: ShieldCheck },
  { to: "/hall-of-fame", label: "Winners", icon: Trophy },
  { to: "/pool", label: "Pool", icon: Waves },
  { to: "/about", label: "How it works", short: "About", icon: Info },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col pb-24 md:pb-0">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/75 backdrop-blur-xl">
        <div className="mx-auto flex h-[4.75rem] max-w-7xl items-center gap-3 px-4 md:px-6">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2.5 text-primary"
            aria-label="Hookline home"
          >
            <LogoMark className="h-7 w-7" />
            <span className="text-lg font-extrabold tracking-[-0.04em] text-foreground">
              hookline
            </span>
          </Link>
          <span className="hidden rounded-full border border-border bg-card px-2.5 py-1 text-[9px] font-bold tracking-[0.16em] text-muted-foreground sm:inline">
            TESTNET
          </span>
          <nav
            className="mx-auto hidden items-center gap-0.5 rounded-full border border-border bg-card/70 p-1 md:flex"
            aria-label="Main"
          >
            {NAV.map((n) => (
              <Link
                key={n.to}
                to={n.to}
                activeOptions={{ exact: true }}
                className="rounded-full px-4 py-2 text-xs font-semibold text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                activeProps={{ className: "bg-secondary text-foreground shadow-sm" }}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto md:ml-0">
            <ConnectButton />
          </div>
        </div>
        <ChainBanner />
      </header>
      <div className="border-b border-border/60 px-4 py-2 text-center text-[10px] font-medium tracking-[0.08em] text-muted-foreground">
        TEST TOKENS ONLY <span className="mx-2 text-border">•</span> NO REAL VALUE{" "}
        <span className="mx-2 text-border">•</span> JUST YOUR WITS
      </div>
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 md:px-6 md:py-10">
        {children}
      </main>
      <footer className="mx-auto hidden w-full max-w-7xl items-center justify-between border-t border-border px-6 py-8 text-xs text-muted-foreground md:flex">
        <span>One vault. One banker. Your words.</span>
        <span className="font-bold tracking-[0.14em]">HOOKLINE / SEPOLIA</span>
      </footer>
      <nav
        aria-label="Main"
        className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-5 rounded-2xl border border-border bg-popover/90 p-1.5 shadow-2xl backdrop-blur-xl md:hidden"
      >
        {NAV.map((n) => (
          <Link
            key={n.to}
            to={n.to}
            activeOptions={{ exact: true }}
            className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-medium text-muted-foreground transition"
            activeProps={{ className: "bg-secondary text-primary" }}
          >
            <n.icon className="h-[1.15rem] w-[1.15rem]" aria-hidden="true" />
            {"short" in n ? n.short : n.label}
          </Link>
        ))}
      </nav>
      <ConnectDialog />
      <TxSheet />
    </div>
  );
}

/** Consistent editorial page heading. */
export function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-8 border-b border-border pb-8 md:mb-10 md:pb-10">
      <p className="eyebrow mb-4 text-primary">HOOKLINE / {title}</p>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(18rem,.8fr)] lg:items-end">
        <h1 className="max-w-4xl font-display text-6xl font-bold uppercase leading-[0.88] tracking-[-0.025em] md:text-8xl">
          {title}
        </h1>
        <p className="max-w-xl text-sm leading-relaxed text-muted-foreground md:text-base">
          {subtitle}
        </p>
      </div>
    </div>
  );
}
