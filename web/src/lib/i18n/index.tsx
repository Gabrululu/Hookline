/**
 * Interface language (English / neutral Spanish).
 *
 * The server picks the first language from the `hookline-lang` cookie, else the browser's
 * Accept-Language, so the first paint is already in the right language (no flash). The toggle
 * stores the choice in the cookie.
 */
import { createServerFn } from "@tanstack/react-start";
import { getCookie, getRequestHeader } from "@tanstack/react-start/server";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { messages, type Lang, type Messages } from "./messages";

export { FAUCET_URL, type Lang, type Messages } from "./messages";

export const LANG_COOKIE = "hookline-lang";

export function pickLang(cookie: string | undefined, acceptLanguage: string | undefined): Lang {
  if (cookie === "en" || cookie === "es") return cookie;
  return /^\s*es\b/i.test(acceptLanguage ?? "") ? "es" : "en";
}

export const getInitialLang = createServerFn({ method: "GET" }).handler((): Lang =>
  pickLang(getCookie(LANG_COOKIE), getRequestHeader("accept-language")),
);

interface I18nCtx {
  lang: Lang;
  t: Messages;
  setLang: (lang: Lang) => void;
  /** A readable, translated line for an error from the wallet, the chain or the server. */
  errorText: (e: unknown) => string;
}

const Ctx = createContext<I18nCtx | null>(null);

export function I18nProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);
  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const value = useMemo<I18nCtx>(() => {
    const t = messages[lang];
    return { lang, t, setLang, errorText: (e) => translateError(e, t) };
  }, [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const fallback: I18nCtx = {
  lang: "en",
  t: messages.en,
  setLang: () => {},
  errorText: (e) => translateError(e, messages.en),
};

/** Falls back to English outside the provider (the root error screen renders there). */
export function useI18n(): I18nCtx {
  return useContext(Ctx) ?? fallback;
}

/**
 * Server and wallet errors arrive in English; known ones are shown in the current language, unknown
 * ones as they are. A paid-but-unanswered attempt (`paidTx`) gets the "send it again" note.
 */
export function translateError(e: unknown, t: Messages): string {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : "";
  const msg = raw.split(/\r?\n/)[0] ?? "";
  const e_ = t.errors;
  const rules: [RegExp, (m: RegExpMatchArray) => string][] = [
    [/reject|denied/i, () => e_.rejected],
    [/insufficient funds|exceeds balance|total cost/i, () => e_.noFunds],
    [/Connect the wallet you are playing with/i, () => e_.wrongWallet],
    [/Switch your wallet to (.+?)\.?$/i, (m) => e_.switchNetwork(m[1] ?? "Sepolia")],
    [/reverted/i, () => e_.reverted],
    [/banker is busy/i, () => e_.bankerBusy],
    [/banker is offline/i, () => e_.bankerOffline],
    [/banker could not answer|banker did not answer/i, () => e_.bankerError],
    [/too many requests|rate limit|\b429\b/i, () => e_.tooMany],
    [/Only wallets whose payout was released/i, () => e_.notWinner],
    [/Sign the claim with the winning wallet/i, () => e_.signWithWinner],
    [/This wallet already claimed (\S+)/i, (m) => e_.alreadyClaimed(m[1] ?? "")],
    [/(\S+) is already taken/i, (m) => e_.nameTaken(m[1] ?? "")],
    [/That name was just taken/i, () => t.hof.taken],
    [/Only the reviewer/i, () => e_.onlyReviewer],
    [/expired/i, () => e_.expired],
    [/Unknown attempt|No payout for that attempt/i, () => e_.unknownAttempt],
    [/really won/i, () => e_.reallyWon],
    [/already has a payout/i, () => e_.hasPayout],
  ];
  const hit = rules.find(([re]) => re.test(msg));
  const text = hit ? hit[1](msg.match(hit[0]) as RegExpMatchArray) : msg || t.common.tryAgain;
  const paid = (e as { paidTx?: string } | null)?.paidTx;
  return paid ? `${text} ${t.chat.paidNote(paid.slice(0, 10))}` : text;
}
