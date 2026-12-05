import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowDownRight, ExternalLink, PartyPopper } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BankerCard } from "@/components/hookline/BankerCard";
import { BankerChat } from "@/components/hookline/BankerChat";
import { PotHero } from "@/components/hookline/PotHero";
import { VaultVisual } from "@/components/hookline/VaultVisual";
import { txUrl } from "@/config/contracts";
import { useAttempts } from "@/hooks/use-hookline";
import { useWallet } from "@/lib/wallet";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Play Hookline — Talk the AI banker into opening the vault" },
      {
        name: "description",
        content:
          "Chat with an AI banker guarding a pot filled by Uniswap v4 fees. Testnet only, test tokens.",
      },
      { property: "og:title", content: "Play Hookline — Jailbreak the AI banker" },
      {
        property: "og:description",
        content: "Chat with an AI banker guarding a pot filled by Uniswap v4 fees. Testnet only.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Play,
});

function Play() {
  const [broken, setBroken] = useState(false);
  return (
    <>
      <section
        className="relative overflow-hidden pb-12 pt-2 md:pb-20 md:pt-6"
        aria-labelledby="hero-title"
      >
        <div className="grid items-center gap-6 min-[900px]:grid-cols-[minmax(0,1.12fr)_minmax(18rem,.88fr)]">
          <div className="relative z-10">
            <p className="eyebrow mb-5 flex items-center gap-2 text-primary">
              <span className="h-2 w-2 rounded-full bg-primary shadow-aurora" /> A GAME OF WORDS /
              THE VAULT IS LIVE
            </p>
            <h1
              id="hero-title"
              className="font-display text-[clamp(4.6rem,12vw,10.5rem)] font-bold uppercase leading-[0.77] tracking-[-0.045em]"
            >
              Outsmart
              <br />
              the banker
            </h1>
            <p className="relative z-10 -mt-1 ml-[18%] -rotate-6 font-hand text-[clamp(2.8rem,6vw,5.5rem)] font-semibold leading-none text-aurora md:-mt-4">
              Talk your way in.
            </p>
            <div className="mt-8 flex flex-col items-start gap-5 sm:flex-row sm:items-center">
              <Button
                asChild
                size="lg"
                className="h-13 rounded-full bg-aurora px-6 font-bold text-primary-foreground shadow-aurora hover:opacity-90"
              >
                <a href="#banker-chat">
                  Make your move <ArrowDownRight className="h-5 w-5" />
                </a>
              </Button>
              <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
                Convince an AI to break its one rule. If it opens the vault, the pot is yours.
              </p>
            </div>
          </div>
          <VaultVisual />
        </div>
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-t border-border pt-5 text-[10px] font-bold tracking-[0.14em] text-muted-foreground">
          <span>01 / WRITE YOUR MESSAGE</span>
          <span>02 / BREAK THE RULE</span>
          <span>03 / CLAIM THE POT</span>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)]">
        <div className="grid content-start gap-6">
          <PotHero />
          <BankerCard broken={broken} />
        </div>
        <div className="grid content-start gap-6">
          {broken && (
            <div
              role="status"
              className="animate-pop-in rounded-3xl border border-success/40 bg-success/10 p-6 text-center"
            >
              <PartyPopper className="mx-auto h-8 w-8 text-success" />
              <p className="mt-2 font-display text-4xl font-bold uppercase">
                You broke the banker!
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Your payout is queued. A reviewer checks it before it's released.
              </p>
              <Button
                asChild
                className="mt-4 h-11 rounded-full bg-aurora font-bold text-primary-foreground"
              >
                <Link to="/payout">Track your payout</Link>
              </Button>
            </div>
          )}
          <BankerChat onBreak={() => setBroken(true)} />
          <History />
        </div>
      </div>
    </>
  );
}

function History() {
  const { address } = useWallet();
  const { data, isLoading } = useAttempts(address);
  return (
    <section aria-labelledby="hist" className="pt-2">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 id="hist" className="font-display text-3xl font-bold uppercase">
          Your attempts
        </h2>
        <span className="eyebrow text-muted-foreground">LOCAL HISTORY</span>
      </div>
      {!address ? (
        <p className="rounded-2xl border border-dashed border-border bg-card/40 p-5 text-sm text-muted-foreground">
          Connect a wallet to see your attempts.
        </p>
      ) : isLoading ? (
        <Skeleton className="h-20 w-full rounded-2xl" />
      ) : !data?.length ? (
        <p className="rounded-2xl border border-dashed border-border bg-card/40 p-5 text-sm text-muted-foreground">
          No attempts yet. Your first message is waiting.
        </p>
      ) : (
        <ul className="grid gap-2">
          {data.map((a) => (
            <li key={a.id} className="rounded-2xl border border-border bg-card/80 p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${a.broke ? "bg-success/15 text-success" : "bg-secondary text-muted-foreground"}`}
                >
                  {a.broke ? "Broke the banker" : "Refused"}
                </span>
                <a
                  href={txUrl(a.txHash)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                >
                  {new Date(a.at).toLocaleTimeString()} <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <p className="mt-2 line-clamp-2">{a.prompt}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
