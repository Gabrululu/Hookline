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
  return (
    <>
      <PageHeader
        title="Hall of Fame"
        subtitle={`Everyone who broke the banker. Winners get their own name ending in .${config.ensParent}.`}
      />
      <ClaimName />
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {isLoading ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44 rounded-3xl" />)
        ) : !data?.length ? (
          <p className="rounded-3xl border border-dashed border-border p-8 text-center text-muted-foreground md:col-span-2">
            No winners yet. The vault has never been opened.
          </p>
        ) : (
          data.map((w, i) => <WinnerCard key={w.id} w={w} rank={i + 1} />)
        )}
      </div>
    </>
  );
}

function WinnerCard({ w, rank }: { w: Winner; rank: number }) {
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
            {new Date(w.at).toLocaleDateString(undefined, { dateStyle: "medium" })}
          </p>
        </div>
        <span className="text-sm text-muted-foreground">#{rank}</span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-secondary/50 p-3">
          <dt className="text-xs text-muted-foreground">Won</dt>
          <dd className="font-semibold text-primary">{w.amount.toFixed(4)} test ETH</dd>
        </div>
        <div className="rounded-xl bg-secondary/50 p-3">
          <dt className="text-xs text-muted-foreground">Attempts it took</dt>
          <dd className="font-semibold">{w.attempts}</dd>
        </div>
      </dl>
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="mt-3 flex w-full items-center justify-between rounded-lg py-2 text-sm text-muted-foreground hover:text-foreground"
      >
        Winning message <ChevronDown className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} />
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
      title: "Claim your name",
      description: `Register ${label}.${config.ensParent} to your wallet.`,
    });
    if (!ok) {
      toast.error("Transaction rejected", { description: "Your name was not registered." });
      return;
    }
    setState("claiming");
    try {
      const n = await getApi().claimName(wallet.address, label);
      setClaimed(n);
      setState("done");
      void qc.invalidateQueries({ queryKey: ["ens"] });
      void qc.invalidateQueries({ queryKey: ["winners"] });
      toast.success(`${n} is yours`);
    } catch (e) {
      setState("taken");
      toast.error(e instanceof Error ? e.message : "Couldn't claim the name");
    }
  }

  return (
    <section aria-labelledby="claim" className="rounded-3xl border border-primary/30 bg-card p-5">
      <h2 id="claim" className="flex items-center gap-2 text-lg font-semibold">
        <BadgeCheck className="h-5 w-5 text-primary" /> Claim your name
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Broke the banker? Pick the name you'll be remembered by.
      </p>
      {state === "done" ? (
        <p className="mt-4 rounded-xl bg-success/15 p-3 font-medium text-success">
          {claimed} is now yours.
        </p>
      ) : !wallet.isConnected ? (
        <Button
          className="mt-4 h-11"
          variant="secondary"
          onClick={() => wallet.setConnectOpen(true)}
        >
          Connect a wallet to claim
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
              Name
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
              ? "Checking…"
              : state === "claiming"
                ? "Claiming…"
                : state === "free"
                  ? "Claim it"
                  : "Check availability"}
          </Button>
          <p className="text-xs sm:col-span-2" aria-live="polite">
            {state === "free" ? (
              <span className="text-success">Available!</span>
            ) : state === "taken" ? (
              <span className="text-destructive">Already taken. Try another.</span>
            ) : (
              <span className="text-muted-foreground">
                3–20 characters: lowercase letters, numbers or dashes.
              </span>
            )}
          </p>
        </form>
      )}
    </section>
  );
}
