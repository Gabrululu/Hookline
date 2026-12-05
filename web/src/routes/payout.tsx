import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Ban,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/hookline/AppShell";
import { addressUrl, config, shortAddr, txUrl } from "@/config/contracts";
import { getApi, type Payout, type PayoutStatus } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { useWallet } from "@/lib/wallet";
import { usePayout } from "@/hooks/use-hookline";

export const Route = createFileRoute("/payout")({
  head: () => ({
    meta: [
      { title: "Payout review — Hookline" },
      {
        name: "description",
        content:
          "Follow a queued Hookline payout through review, release or cancellation on a governed account.",
      },
      { property: "og:title", content: "Payout review — Hookline" },
      {
        property: "og:description",
        content: "Every win is reviewed on a governed account before it's released.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PayoutPage,
});

function PayoutPage() {
  const { data, isLoading } = usePayout();
  return (
    <>
      <PageHeader
        title="Payout review"
        subtitle="When someone breaks the banker, the prize isn't sent instantly. It waits in a safe account where a reviewer can check it, then release or cancel it."
      />
      {isLoading ? (
        <Skeleton className="h-96 w-full rounded-2xl" />
      ) : !data ? (
        <Empty />
      ) : (
        <PayoutPanel p={data} />
      )}
      <FakePayoutDemo />
    </>
  );
}

function Empty() {
  return (
    <div className="rounded-2xl border border-dashed border-border p-10 text-center">
      <ShieldCheck className="mx-auto h-10 w-10 text-muted-foreground" />
      <p className="mt-3 text-lg font-semibold">No payout in the queue</p>
      <p className="mt-1 text-sm text-muted-foreground">
        Nobody has broken the banker yet. Will you be the first?
      </p>
      <Button asChild className="mt-5 h-11 bg-aurora text-primary-foreground">
        <Link to="/">Try to break the banker</Link>
      </Button>
    </div>
  );
}

function useCountdown(end: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((end - now) / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  const mmss = `${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  return s >= 3600 ? `${Math.floor(s / 3600)}:${mmss}` : mmss;
}

const LABELS: Record<PayoutStatus, { label: string; icon: typeof Clock }> = {
  proposed: { label: "Proposed", icon: FileText },
  review: { label: "Under review", icon: Eye },
  released: { label: "Released", icon: CheckCircle2 },
  cancelled: { label: "Cancelled", icon: XCircle },
};

function PayoutPanel({ p }: { p: Payout }) {
  const w = useWallet();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<null | "release" | "cancel">(null);
  const countdown = useCountdown(p.reviewEndsAt);
  const final = p.status === "released" || p.status === "cancelled";
  const steps: PayoutStatus[] = ["proposed", "review", final ? p.status : "released"];

  async function act(kind: "release" | "cancel") {
    const ok = await w.requestTx({
      title: kind === "release" ? "Release payout" : "Cancel payout",
      description:
        kind === "release"
          ? "Send the queued prize to the winner."
          : "Stop this payout. The prize stays in the pot.",
    });
    if (!ok) {
      toast.error("Transaction rejected", { description: "The payout was not changed." });
      return;
    }
    setBusy(kind);
    try {
      const res =
        kind === "release" ? await getApi().releasePayout(p.id) : await getApi().cancelPayout(p.id);
      qc.setQueryData(["payout"], res);
      void qc.invalidateQueries({ queryKey: ["pot"] });
      void qc.invalidateQueries({ queryKey: ["winners"] });
      toast.success(kind === "release" ? "Payout released" : "Payout cancelled");
    } catch (e) {
      toast.error("Couldn't update the payout", {
        description: e instanceof Error ? e.message : "Try again.",
      });
    } finally {
      setBusy(null);
    }
  }

  const tone =
    p.status === "released"
      ? "border-success/60 bg-success/10"
      : p.status === "cancelled"
        ? "border-destructive/60 bg-destructive/10"
        : "border-primary/30 bg-card";
  return (
    <div className={`animate-pop-in rounded-3xl border p-5 md:p-8 ${tone}`}>
      {p.status === "released" && (
        <Banner
          icon={CheckCircle2}
          cls="text-success"
          title="Payout released"
          text="The prize has been sent to the winner. Congratulations!"
        />
      )}
      {p.status === "cancelled" && (
        <Banner
          icon={Ban}
          cls="text-destructive"
          title="Payout cancelled"
          text="The reviewer stopped this payout. The prize stays in the pot for the next player."
        />
      )}
      {p.fake && (
        <p className="mb-4 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm">
          Demo: this payout was proposed for a <strong>losing</strong> attempt. The reviewer should
          cancel it; the governed account refuses to execute it without the reviewer's approval.
        </p>
      )}
      {p.note && (
        <p className="mb-4 rounded-xl bg-secondary/50 p-3 text-sm text-muted-foreground">
          {p.note}
        </p>
      )}
      {!final && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm uppercase tracking-widest text-muted-foreground">Payout queued</p>
            <p className="font-display text-2xl font-semibold">Waiting for review</p>
          </div>
          <div
            className="flex items-center gap-2 rounded-xl bg-secondary px-4 py-2"
            aria-label="Time left in review window"
          >
            <Clock className="h-4 w-4 text-primary" />
            <span className="font-mono text-xl tabular-nums">{countdown}</span>
          </div>
        </div>
      )}
      <dl className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl bg-secondary/50 p-4">
          <dt className="text-xs text-muted-foreground">Amount</dt>
          <dd className="font-display text-3xl font-semibold text-aurora">
            {p.amount.toFixed(4)} <span className="text-base text-muted-foreground">test ETH</span>
          </dd>
        </div>
        <div className="rounded-2xl bg-secondary/50 p-4">
          <dt className="text-xs text-muted-foreground">Winner</dt>
          <dd className="mt-1 break-all text-lg font-medium">
            {p.winnerName ?? shortAddr(p.winner)}
          </dd>
        </div>
      </dl>
      <div className="mt-4 rounded-2xl border border-primary/30 bg-primary/5 p-4">
        <p className="text-xs text-muted-foreground">The message that broke the banker</p>
        <blockquote className="mt-2 text-base">
          <mark className="rounded bg-primary/25 px-1 text-foreground">{p.prompt}</mark>
        </blockquote>
      </div>
      <ol className="mt-6 grid gap-3 sm:grid-cols-3" aria-label="Status timeline">
        {steps.map((s, i) => {
          const done = p.steps.find((x) => x.status === s);
          const Icon = LABELS[s].icon;
          const color = !done
            ? "text-muted-foreground"
            : s === "cancelled"
              ? "text-destructive"
              : s === "released"
                ? "text-success"
                : "text-primary";
          return (
            <li
              key={s}
              className={`rounded-xl border p-3 ${done ? "border-border bg-card" : "border-dashed border-border opacity-60"}`}
            >
              <div className={`flex items-center gap-2 font-medium ${color}`}>
                <Icon className="h-4 w-4" /> {i + 1}.{" "}
                {final || s !== "released" ? LABELS[s].label : "Released or cancelled"}
              </div>
              {done ? (
                <a
                  href={txUrl(done.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                >
                  {new Date(done.at).toLocaleTimeString()} · View on Etherscan{" "}
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : (
                <p className="mt-1 text-xs text-muted-foreground">Pending</p>
              )}
            </li>
          );
        })}
      </ol>
      {!final &&
        (w.isReviewer && !w.isWrongChain ? (
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <Button
              className="h-12 bg-success text-success-foreground hover:bg-success/90"
              disabled={!!busy}
              onClick={() => void act("release")}
            >
              <CheckCircle2 className="h-5 w-5" />{" "}
              {busy === "release" ? "Releasing…" : "Release payout"}
            </Button>
            <Button
              variant="destructive"
              className="h-12"
              disabled={!!busy}
              onClick={() => void act("cancel")}
            >
              <XCircle className="h-5 w-5" /> {busy === "cancel" ? "Cancelling…" : "Cancel payout"}
            </Button>
          </div>
        ) : (
          <p className="mt-6 rounded-xl bg-secondary/50 p-3 text-sm text-muted-foreground">
            Only the reviewer ({shortAddr(config.reviewerAddress)}) can release or cancel. You're
            seeing a read-only view.
            {w.mode === "live" && (
              <>
                {" "}
                The payout waits behind a one-day time lock on the{" "}
                <a
                  className="underline hover:text-primary"
                  href={addressUrl(config.bloxchainAccount)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Bloxchain account
                </a>
                ; the reviewer can approve it sooner by signature.
              </>
            )}
            {!w.isReviewer && w.mode === "mock" && (
              <>
                {" "}
                In demo mode, connect the{" "}
                <button
                  className="underline hover:text-primary"
                  onClick={() => w.setConnectOpen(true)}
                >
                  Reviewer wallet
                </button>{" "}
                to try it.
              </>
            )}
          </p>
        ))}
    </div>
  );
}

function Banner({
  icon: Icon,
  cls,
  title,
  text,
}: {
  icon: typeof Clock;
  cls: string;
  title: string;
  text: string;
}) {
  return (
    <div role="status" className="mb-6 flex items-start gap-3">
      <Icon className={`h-10 w-10 shrink-0 animate-pop-in ${cls}`} />
      <div>
        <p className={`font-display text-2xl font-semibold ${cls}`}>{title}</p>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </div>
  );
}

/**
 * Reviewer-only demo of a rejected action: the banker agent proposes a payout for a losing attempt.
 * The reviewer then cancels it, and the governed account will not execute it.
 */
function FakePayoutDemo() {
  const w = useWallet();
  const qc = useQueryClient();
  const [attemptId, setAttemptId] = useState("");
  const [busy, setBusy] = useState(false);
  const api = getApi();
  if (w.mode !== "live" || !w.isReviewer || w.isWrongChain || !("proposeFakePayout" in api))
    return null;
  const propose = api.proposeFakePayout as (id: string) => Promise<Payout>;

  async function submit() {
    setBusy(true);
    try {
      const res = await propose.call(api, attemptId.trim());
      qc.setQueryData(["payout"], res);
      toast.success("Fake payout proposed", { description: "Now cancel it as the reviewer." });
      setAttemptId("");
    } catch (e) {
      toast.error("Couldn't propose the fake payout", {
        description: e instanceof Error ? e.message : "Try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-6 rounded-2xl border border-dashed border-border p-4 text-sm">
      <summary className="cursor-pointer font-medium">Demo: propose a fake payout</summary>
      <p className="mt-2 text-muted-foreground">
        Ask the banker agent to request a payout for a losing attempt. You sign a message to prove
        you are the reviewer; the request then waits on the governed account for you to cancel it.
      </p>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Input
          inputMode="numeric"
          pattern="[0-9]+"
          placeholder="Losing attempt #"
          value={attemptId}
          onChange={(e) => setAttemptId(e.target.value)}
          aria-label="Losing attempt number"
          required
        />
        <Button type="submit" variant="outline" disabled={busy}>
          {busy ? "Proposing…" : "Propose"}
        </Button>
      </form>
    </details>
  );
}
