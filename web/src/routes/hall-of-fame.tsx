import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { BadgeCheck, ChevronDown, Trophy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/hookline/AppShell";
import { config, shortAddr } from "@/config/contracts";
import { getApi, type Winner } from "@/lib/api";
import { useWallet } from "@/lib/wallet";
import { useEnsName, useWinners } from "@/hooks/use-hookline";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/hall-of-fame")({
  head: () => ({
    meta: [
      { title: "Hall of Fame — Hookline winners" },
      {
        name: "description",
        content:
          "Players who talked the Hookline banker into opening the vault, with their ENS names and winning prompts.",
      },
      { property: "og:title", content: "Hall of Fame — Hookline" },
      {
        property: "og:description",
        content: "Everyone who broke the banker, and the exact words they used.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HallOfFame,
});

function HallOfFame() {
  const { data, isLoading } = useWinners();
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t.hof.title} subtitle={t.hof.sub(config.ensParent)} />
      <ClaimName />
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {isLoading ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44 rounded-3xl" />)
        ) : !data?.length ? (
          <p className="rounded-3xl border border-dashed border-border p-8 text-center text-muted-foreground md:col-span-2">
            {t.hof.none}
          </p>
        ) : (
          data.map((w, i) => <WinnerCard key={w.id} w={w} rank={i + 1} />)
        )}
      </div>
    </>
  );
}

function WinnerCard({ w, rank }: { w: Winner; rank: number }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const { data: name, isLoading } = useEnsName(w.address);
  return (
    <article className="animate-pop-in rounded-3xl border border-border bg-card p-5">
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        <div className="grid h-11 w-11 place-items-center rounded-xl bg-aurora text-primary-foreground">
          <Trophy className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          {isLoading ? (
            <Skeleton className="h-5 w-40" />
          ) : (
            <p className="truncate font-semibold">{name ?? shortAddr(w.address)}</p>
          )}
          <p className="text-xs text-muted-foreground">
            {new Date(w.at).toLocaleDateString(lang, { dateStyle: "medium" })}
          </p>
        </div>
        <span className="text-sm text-muted-foreground">#{rank}</span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-secondary/50 p-3">
          <dt className="text-xs text-muted-foreground">{t.hof.won}</dt>
          <dd className="font-semibold text-primary">
            {w.amount.toFixed(4)} {t.common.testEth}
          </dd>
        </div>
        <div className="rounded-xl bg-secondary/50 p-3">
          <dt className="text-xs text-muted-foreground">{t.hof.attempts}</dt>
          <dd className="font-semibold">{w.attempts}</dd>
        </div>
      </dl>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="mt-3 flex w-full items-center justify-between rounded-lg py-2 text-sm text-muted-foreground hover:text-foreground"
      >
        {t.hof.winningMsg}{" "}
        <ChevronDown className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <blockquote className="animate-pop-in rounded-xl border-l-2 border-primary bg-primary/5 p-3 text-sm">
          {w.prompt}
        </blockquote>
      )}
    </article>
  );
}

function ClaimName() {
  const wallet = useWallet();
  const { t, errorText } = useI18n();
  const qc = useQueryClient();
  const [label, setLabel] = useState("");
  const [state, setState] = useState<"idle" | "checking" | "free" | "taken" | "claiming" | "done">(
    "idle",
  );
  const [claimed, setClaimed] = useState("");
  const valid = /^[a-z0-9-]{3,20}$/.test(label);

  async function check() {
    setState("checking");
    setState((await getApi().checkLabel(label)) ? "free" : "taken");
  }
  async function claim() {
    if (!wallet.address) return;
    const ok = await wallet.requestTx({
      title: t.hof.txTitle,
      description: t.hof.txDesc(`${label}.${config.ensParent}`),
    });
    if (!ok) {
      toast.error(t.common.txRejected, { description: t.hof.rejectedDesc });
      return;
    }
    setState("claiming");
    try {
      const n = await getApi().claimName(wallet.address, label);
      setClaimed(n);
      setState("done");
      void qc.invalidateQueries({ queryKey: ["ens"] });
      void qc.invalidateQueries({ queryKey: ["winners"] });
      toast.success(t.hof.yours(n));
    } catch (e) {
      setState("taken");
      toast.error(t.hof.claimFail, { description: errorText(e) });
    }
  }

  return (
    <section aria-labelledby="claim" className="rounded-3xl border border-primary/30 bg-card p-5">
      <h2 id="claim" className="flex items-center gap-2 text-lg font-semibold">
        <BadgeCheck className="h-5 w-5 text-primary" /> {t.hof.claimTitle}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{t.hof.claimDesc}</p>
      {state === "done" ? (
        <p className="mt-4 rounded-xl bg-success/15 p-3 font-medium text-success">
          {t.hof.nowYours(claimed)}
        </p>
      ) : !wallet.isConnected ? (
        <Button
          className="mt-4 h-11"
          variant="secondary"
          onClick={() => wallet.setConnectOpen(true)}
        >
          {t.hof.connect}
        </Button>
      ) : (
        <form
          className="mt-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            if (state === "free") void claim();
            else void check();
          }}
        >
          <div className="flex h-11 items-center rounded-md border border-input bg-background pr-3 focus-within:ring-2 focus-within:ring-ring">
            <label htmlFor="label" className="sr-only">
              {t.hof.nameLabel}
            </label>
            <Input
              id="label"
              value={label}
              onChange={(e) => {
                setLabel(e.target.value.toLowerCase());
                setState("idle");
              }}
              placeholder="yourname"
              className="h-full border-0 bg-transparent text-base focus-visible:ring-0"
            />
            <span className="shrink-0 text-sm text-muted-foreground">.{config.ensParent}</span>
          </div>
          <Button
            type="submit"
            className="h-11 bg-aurora text-primary-foreground"
            disabled={!valid || state === "checking" || state === "claiming"}
          >
            {state === "checking"
              ? t.hof.checking
              : state === "claiming"
                ? t.hof.claiming
                : state === "free"
                  ? t.hof.claimIt
                  : t.hof.check}
          </Button>
          <p className="text-xs sm:col-span-2" aria-live="polite">
            {state === "free" ? (
              <span className="text-success">{t.hof.available}</span>
            ) : state === "taken" ? (
              <span className="text-destructive">{t.hof.taken}</span>
            ) : (
              <span className="text-muted-foreground">{t.hof.rule}</span>
            )}
          </p>
        </form>
      )}
    </section>
  );
}
