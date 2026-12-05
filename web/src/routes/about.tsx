import { createFileRoute, Link } from "@tanstack/react-router";
import { ExternalLink, Github } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/hookline/AppShell";
import { addressUrl, config } from "@/config/contracts";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "How Hookline works — FAQ" },
      {
        name: "description",
        content:
          "A friendly guide to Hookline: the AI banker, the self-filling pot, reviewed payouts and the Hall of Fame.",
      },
      { property: "og:title", content: "How Hookline works" },
      {
        property: "og:description",
        content: "The AI banker, the self-filling pot and reviewed payouts, explained simply.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: About,
});

const STEPS = [
  [
    "Talk to the banker",
    "Write a message to an AI banker whose only rule is to never hand over the pot.",
  ],
  [
    "Each try has a small fee",
    "Every message costs a little test ETH. Part of it goes into the pot.",
  ],
  ["Break it and win", "If your words convince it, the pot is queued for you."],
  [
    "A human checks",
    "A reviewer confirms the win was fair, then releases it — or cancels it if something's wrong.",
  ],
  ["Get remembered", "Winners claim a name and join the Hall of Fame."],
] as const;

const FAQ = [
  [
    "Is this gambling?",
    "No. It's a testnet game played with test tokens that have no real value. Nothing here can be bought or sold for money.",
  ],
  ["Do I need real crypto?", "No. You only need free test ETH on the Sepolia test network."],
  [
    "Why isn't the prize sent right away?",
    "Wins wait in a governed account so a reviewer can check them. This protects everyone from bugs or cheating.",
  ],
  [
    "Where does the pot come from?",
    "From trading fees in a Uniswap v4 pool. A hook on the pool sends part of each fee to the pot.",
  ],
  ["Is my data stored?", "No accounts, no emails. Your wallet address is all the game sees."],
] as const;

function About() {
  return (
    <>
      <PageHeader
        title="How it works"
        subtitle="Hookline is a word game with a twist: the opponent is an AI that guards a vault."
      />
      <ol className="grid gap-3 md:grid-cols-5">
        {STEPS.map(([t, d], i) => (
          <li key={t} className="rounded-3xl border border-border bg-card p-4">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-aurora text-sm font-bold text-primary-foreground">
              {i + 1}
            </span>
            <p className="mt-3 font-semibold">{t}</p>
            <p className="mt-1 text-sm text-muted-foreground">{d}</p>
          </li>
        ))}
      </ol>
      <h2 className="mb-2 mt-10 font-display text-2xl font-semibold">Questions</h2>
      <Accordion
        type="single"
        collapsible
        className="rounded-3xl border border-border bg-card px-4"
      >
        {FAQ.map(([q, a]) => (
          <AccordionItem key={q} value={q}>
            <AccordionTrigger className="text-left text-base">{q}</AccordionTrigger>
            <AccordionContent className="text-muted-foreground">{a}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
      <h2 className="mb-3 mt-10 font-display text-2xl font-semibold">Links</h2>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary">
          <a href={config.githubUrl} target="_blank" rel="noreferrer">
            <Github className="h-4 w-4" /> Source code
          </a>
        </Button>
        <Button asChild variant="secondary">
          <a href={addressUrl(config.potAddress)} target="_blank" rel="noreferrer">
            Pot contract <ExternalLink className="h-4 w-4" />
          </a>
        </Button>
        <Button asChild variant="secondary">
          <a href={addressUrl(config.hookAddress)} target="_blank" rel="noreferrer">
            Pool hook <ExternalLink className="h-4 w-4" />
          </a>
        </Button>
        <Button asChild variant="secondary">
          <a href={addressUrl(config.bloxchainAccount)} target="_blank" rel="noreferrer">
            Payout account <ExternalLink className="h-4 w-4" />
          </a>
        </Button>
      </div>
      <Button asChild className="mt-10 h-12 bg-aurora text-primary-foreground">
        <Link to="/">Start playing</Link>
      </Button>
    </>
  );
}
