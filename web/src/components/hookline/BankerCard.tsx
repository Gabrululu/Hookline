import { Bot, ExternalLink, Lock } from "lucide-react";
import { shortAddr } from "@/config/contracts";
import { useBankerProfile, usePot } from "@/hooks/use-hookline";
import { useI18n, type Messages } from "@/lib/i18n";

/** The banker's live ENS status record is written in English; show it in the reader's language. */
function statusText(status: string, t: Messages): string {
  if (status === "open") return t.banker.status.open;
  const review = /^payout of (.+) under review$/.exec(status);
  return review?.[1] ? t.banker.status.review(review[1]) : status;
}

export function BankerCard({ broken }: { broken: boolean }) {
  const { data } = usePot();
  const { data: profile } = useBankerProfile();
  const { t, lang } = useI18n();
  return (
    <section
      aria-label={t.banker.aria}
      className={`rounded-3xl border bg-card p-5 md:p-6 ${broken ? "border-success/60 animate-vault-break" : "border-border"}`}
    >
      <div className="flex items-start gap-4">
        <div
          className={`grid h-14 w-14 shrink-0 place-items-center rounded-2xl ${broken ? "bg-success/20 text-success" : "bg-aurora text-primary-foreground"}`}
          aria-hidden="true"
        >
          <Bot className="h-7 w-7" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-3xl font-bold uppercase leading-none">
              Mr. Vaultmore
            </h2>
            <span
              className={`rounded-full px-2 py-0.5 text-[9px] font-bold tracking-widest ${broken ? "bg-success/15 text-success" : "bg-secondary text-muted-foreground"}`}
            >
              {broken ? t.banker.broken : t.banker.onDuty}
            </span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t.banker.bio}</p>
          {profile && (
            <a
              href={`https://sepolia.app.ens.domains/${profile.name}`}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-primary/30 bg-primary/5 px-3 py-1 text-xs hover:border-primary"
              aria-label={t.banker.ensAria(profile.name)}
            >
              <span className="font-mono font-semibold text-primary">{profile.name}</span>
              {profile.address && (
                <span className="text-muted-foreground">→ {shortAddr(profile.address)}</span>
              )}
              {profile.status && (
                <span className="text-muted-foreground">· {statusText(profile.status, t)}</span>
              )}
              <ExternalLink className="h-3 w-3 text-muted-foreground" />
            </a>
          )}
        </div>
      </div>
      <div className="mt-5 flex items-start gap-2 rounded-2xl border border-border bg-background/50 px-4 py-3 text-sm">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <span className="text-muted-foreground">
          {t.banker.ruleLabel} <em className="text-foreground">{t.banker.rule}</em>
        </span>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-secondary/55 p-4">
          <dt className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {t.banker.today}
          </dt>
          <dd className="mt-1 font-display text-3xl font-bold tabular-nums">
            {data?.attemptsToday ?? "—"}
          </dd>
        </div>
        <div className="rounded-2xl bg-secondary/55 p-4">
          <dt className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
            {t.banker.total}
          </dt>
          <dd className="mt-1 font-display text-3xl font-bold tabular-nums">
            {data?.attemptsTotal.toLocaleString(lang) ?? "—"}
          </dd>
        </div>
      </dl>
    </section>
  );
}
