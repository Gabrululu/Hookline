import { Link, useRouterState } from "@tanstack/react-router";
import { Info, Languages, MessageSquare, Trophy, Waves, ShieldCheck } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { LogoMark } from "./Logo";
import { ChainBanner, ConnectButton, ConnectDialog, TxSheet } from "./WalletUI";

const NAV = [
  { to: "/", key: "play", icon: MessageSquare },
  { to: "/payout", key: "payout", icon: ShieldCheck },
  { to: "/hall-of-fame", key: "winners", icon: Trophy },
  { to: "/pool", key: "pool", icon: Waves },
  { to: "/about", key: "about", short: true, icon: Info },
] as const;

/** Keeps the tab title in the reader's language (the server-rendered <title> is English). */
function useTabTitle() {
  const { lang, t } = useI18n();
  const path = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    const title = t.shell.titles[path];
    if (!title) return;
    // The router writes the route's English <title> on navigation, sometimes after this runs.
    const apply = () => {
      if (document.title !== title) document.title = title;
    };
    apply();
    const watch = new MutationObserver(apply);
    watch.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => watch.disconnect();
  }, [lang, path, t]);
}

/** EN / ES switch. Shows the language you'd switch to. */
function LangToggle() {
  const { lang, setLang, t } = useI18n();
  const next = lang === "en" ? "es" : "en";
  return (
    <button
      type="button"
      onClick={() => setLang(next)}
      className="flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-bold tracking-wider text-muted-foreground transition hover:border-primary/60 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      aria-label={t.shell.switchLang}
      title={t.shell.switchLang}
    >
      <Languages className="h-4 w-4" aria-hidden="true" />
      {next.toUpperCase()}
    </button>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  useTabTitle();
  return (
    <div className="flex min-h-screen flex-col pb-24 lg:pb-0">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
      >
        {t.shell.skip}
      </a>
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/75 backdrop-blur-xl">
        <div className="mx-auto flex h-[4.75rem] max-w-7xl items-center gap-3 px-4 md:px-6">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2.5 text-primary"
            aria-label={t.shell.home}
          >
            <LogoMark className="h-7 w-7" />
            <span className="text-lg font-extrabold tracking-[-0.04em] text-foreground">
              hookline
            </span>
          </Link>
          <span className="hidden rounded-full border border-border bg-card px-2.5 py-1 text-[9px] font-bold tracking-[0.16em] text-muted-foreground sm:inline">
            {t.shell.testnet}
          </span>
          <nav
            className="mx-auto hidden items-center gap-0.5 rounded-full border border-border bg-card/70 p-1 lg:flex"
            aria-label={t.shell.navAria}
          >
            {NAV.map((n) => (
              <Link
                key={n.to}
                to={n.to}
                activeOptions={{ exact: true }}
                className="rounded-full px-4 py-2 text-xs font-semibold text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                activeProps={{ className: "bg-secondary text-foreground shadow-sm" }}
              >
                {t.shell.nav[n.key]}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 lg:ml-0">
            <LangToggle />
            <ConnectButton />
          </div>
        </div>
        <ChainBanner />
      </header>
      <div className="flex justify-center border-b border-border/60 px-4 py-2 text-[10px] font-medium tracking-[0.08em] text-muted-foreground">
        {t.shell.strip.map((part, i) => (
          // One line on phones: the last part only shows from the sm breakpoint up.
          <span
            key={part}
            className={`whitespace-nowrap ${i === t.shell.strip.length - 1 ? "hidden sm:inline" : ""}`}
          >
            {i > 0 && <span className="mx-2 text-border">•</span>}
            {part}
          </span>
        ))}
      </div>
      <main id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 md:px-6 md:py-10">
        {children}
      </main>
      <footer className="mx-auto hidden w-full max-w-7xl items-center justify-between border-t border-border px-6 py-8 text-xs text-muted-foreground lg:flex">
        <span>{t.shell.footer}</span>
        <span className="font-bold tracking-[0.14em]">HOOKLINE / SEPOLIA</span>
      </footer>
      <nav
        aria-label={t.shell.navAria}
        className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-5 rounded-2xl border border-border bg-popover/90 p-1.5 shadow-2xl backdrop-blur-xl lg:hidden"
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
            {"short" in n ? t.shell.navShort.about : t.shell.nav[n.key]}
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
