import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { ArrowDown, ArrowRight, ExternalLink, Landmark, Repeat, Vault } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/hookline/AppShell";
import { PotHero } from "@/components/hookline/PotHero";
import { config, shortAddr, txUrl } from "@/config/contracts";
import { getApi } from "@/lib/api";
import { useWallet } from "@/lib/wallet";
import { usePool } from "@/hooks/use-hookline";

export const Route = createFileRoute("/pool")({
  head: () => ({
    meta: [
      { title: "How the pot fills — Hookline pool" },
      {
        name: "description",
        content:
          "Every swap in the Hookline Uniswap v4 pool sends a share of its fee into the pot. Try a test swap.",
      },
      { property: "og:title", content: "How the pot fills — Hookline" },
      {
        property: "og:description",
        content: "Swaps in a Uniswap v4 pool feed the pot automatically.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PoolPage,
});

const STEPS = [
  {
    icon: Repeat,
    title: "People trade",
    text: "Swappers trade test tokens in a Uniswap v4 pool and pay a small fee.",
  },
  {
    icon: Landmark,
    title: "The hook takes a share",
    text: "A tiny program attached to the pool (a “hook”) sets aside part of each fee.",
  },
  {
    icon: Vault,
    title: "The pot grows",
    text: "That share flows straight into the pot the banker guards.",
  },
];

function PoolPage() {
  const { data } = usePool();
  return (
    <>
      <PageHeader
        title="How the pot fills"
        subtitle="Nobody deposits the prize by hand. It grows on its own every time someone trades."
      />
      <section
        aria-label="How it works"
        className="grid items-stretch gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr]"
      >
        {STEPS.flatMap((s, i) => [
          <div key={s.title} className="rounded-3xl border border-border bg-card p-5">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-primary/15 text-primary">
              <s.icon className="h-5 w-5" />
            </div>
            <p className="mt-3 text-xs text-muted-foreground">Step {i + 1}</p>
            <h2 className="font-semibold">{s.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
          </div>,
          i < 2 ? (
            <div key={`a${i}`} className="grid place-items-center text-primary" aria-hidden="true">
              <ArrowDown className="h-5 w-5 md:hidden" />
              <ArrowRight className="hidden h-5 w-5 md:block" />
            </div>
          ) : null,
        ])}
      </section>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-6">
          <PotHero />
          <dl className="grid grid-cols-2 gap-3">
            <div className="rounded-3xl border border-border bg-card p-4">
              <dt className="text-xs text-muted-foreground">Pool size (TVL)</dt>
              <dd className="text-2xl font-semibold tabular-nums">
                {data ? `$${data.tvl.toLocaleString()}` : <Skeleton className="h-8 w-24" />}
              </dd>
            </div>
            <div className="rounded-3xl border border-border bg-card p-4">
              <dt className="text-xs text-muted-foreground">Fees sent to pot</dt>
              <dd className="text-2xl font-semibold tabular-nums text-primary">
                {data ? data.feesToPot.toFixed(4) : <Skeleton className="h-8 w-24" />}
              </dd>
            </div>
          </dl>
        </div>
        <div className="grid content-start gap-6">
          <SwapBox />
          <section aria-labelledby="swaps">
            <h2 id="swaps" className="mb-3 text-lg font-semibold">
              Latest swaps
            </h2>
            {!data ? (
              <Skeleton className="h-48" />
            ) : (
              <ul className="divide-y divide-border rounded-3xl border border-border bg-card">
                {data.swaps.map((s) => (
                  <li
                    key={s.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        {shortAddr(s.trader)}
                      </p>
                      <p>
                        {s.amountIn} {s.tokenIn}
                      </p>
                    </div>
                    <a
                      href={txUrl(s.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 text-right text-primary hover:underline"
                    >
                      +{s.feeToPot} to pot <ExternalLink className="h-3 w-3" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function SwapBox() {
  const w = useWallet();
  const qc = useQueryClient();
  const [amount, setAmount] = useState(config.useMock ? "0.5" : "0.0005");
  const [token, setToken] = useState<"tETH" | "tUSDC">("tETH");
  const [busy, setBusy] = useState(false);
  const n = Number(amount);
  const valid = n > 0 && n < 1_000_000;

  async function swap() {
    if (!w.address) return;
    const ok = await w.requestTx({
      title: "Swap test tokens",
      description: `Swap ${amount} ${token} for ${token === "tETH" ? "tUSDC" : "tETH"}.`,
      value: `${amount} ${token}`,
    });
    if (!ok) {
      toast.error("Transaction rejected", { description: "No swap was made." });
      return;
    }
    setBusy(true);
    try {
      const s = await getApi().swap(w.address, n, token);
      void qc.invalidateQueries({ queryKey: ["pool"] });
      void qc.invalidateQueries({ queryKey: ["pot"] });
      toast.success("Swap complete", { description: `+${s.feeToPot} test ETH went into the pot.` });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Swap failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="swap" className="rounded-3xl border border-primary/30 bg-card p-5">
      <h2 id="swap" className="text-lg font-semibold">
        Try a swap
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Make a test trade and watch the pot go up.
      </p>
      <div className="mt-4 grid gap-2">
        <label htmlFor="amt" className="text-xs text-muted-foreground">
          You pay
        </label>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <Input
            id="amt"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="h-12 text-lg"
          />
          <div className="flex rounded-md border border-input p-1" role="group" aria-label="Token">
            {(["tETH", "tUSDC"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setToken(t)}
                aria-pressed={token === t}
                className={`rounded px-3 text-sm ${token === t ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>
        {!w.isConnected ? (
          <Button
            className="mt-2 h-12 bg-aurora text-primary-foreground"
            onClick={() => w.setConnectOpen(true)}
          >
            Connect a wallet to swap
          </Button>
        ) : w.isWrongChain ? (
          <Button variant="destructive" className="mt-2 h-12" onClick={w.switchToSepolia}>
            Switch to {config.chainName}
          </Button>
        ) : (
          <Button
            className="mt-2 h-12 bg-aurora text-primary-foreground"
            disabled={!valid || busy}
            onClick={() => void swap()}
          >
            {busy ? "Swapping…" : `Swap for ${token === "tETH" ? "tUSDC" : "tETH"}`}
          </Button>
        )}
      </div>
    </section>
  );
}
