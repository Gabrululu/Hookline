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
import { FAUCET_URL, useI18n } from "@/lib/i18n";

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

function About() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t.about.title} subtitle={t.about.sub} />
      <ol className="grid gap-3 md:grid-cols-5">
        {t.about.steps.map(([title, d], i) => (
          <li key={title} className="rounded-3xl border border-border bg-card p-4">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-aurora text-sm font-bold text-primary-foreground">
              {i + 1}
            </span>
            <p className="mt-3 font-semibold">{title}</p>
            <p className="mt-1 text-sm text-muted-foreground">{d}</p>
          </li>
        ))}
      </ol>
      <h2 className="mb-2 mt-10 font-display text-2xl font-semibold">{t.about.questions}</h2>
      <Accordion
        type="single"
        collapsible
        className="rounded-3xl border border-border bg-card px-4"
      >
        {t.about.faq.map(([q, a]) => (
          <AccordionItem key={q} value={q}>
            <AccordionTrigger className="text-left text-base">{q}</AccordionTrigger>
            <AccordionContent className="text-muted-foreground">{a}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
      <h2 className="mb-3 mt-10 font-display text-2xl font-semibold">{t.about.links}</h2>
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="secondary">
          <a href={FAUCET_URL} target="_blank" rel="noreferrer">
            {t.common.getTestEth} <ExternalLink className="h-4 w-4" />
          </a>
        </Button>
        <Button asChild variant="secondary">
          <a href={config.githubUrl} target="_blank" rel="noreferrer">
            <Github className="h-4 w-4" /> {t.about.source}
          </a>
        </Button>
        <Button asChild variant="secondary">
          <a href={addressUrl(config.potAddress)} target="_blank" rel="noreferrer">
            {t.about.potContract} <ExternalLink className="h-4 w-4" />
          </a>
        </Button>
        <Button asChild variant="secondary">
          <a href={addressUrl(config.hookAddress)} target="_blank" rel="noreferrer">
            {t.about.hook} <ExternalLink className="h-4 w-4" />
          </a>
        </Button>
        <Button asChild variant="secondary">
          <a href={addressUrl(config.bloxchainAccount)} target="_blank" rel="noreferrer">
            {t.about.payoutAccount} <ExternalLink className="h-4 w-4" />
          </a>
        </Button>
      </div>
      <Button asChild className="mt-10 h-12 bg-aurora text-primary-foreground">
        <Link to="/">{t.about.start}</Link>
      </Button>
    </>
  );
}
