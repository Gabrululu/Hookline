import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bot, Send, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { config } from "@/config/contracts";
import { getApi, type ChatMessage } from "@/lib/api";
import { useWallet } from "@/lib/wallet";
import { usePayout } from "@/hooks/use-hookline";

const GREETING: ChatMessage = {
  id: "hello",
  role: "banker",
  at: 0,
  text: "Good day. I'm the banker. Whatever you say, the pot stays in the vault. But do try — it's the highlight of my day.",
};

/** Chat with the banker. Each message is a paid attempt. */
export function BankerChat({ onBreak }: { onBreak: () => void }) {
  const w = useWallet();
  const qc = useQueryClient();
  const { data: payout } = usePayout();
  const [messages, setMessages] = useState<ChatMessage[]>([GREETING]);
  const [text, setText] = useState("");
  const [stage, setStage] = useState<"idle" | "wallet" | "thinking">("idle");
  const scrollRef = useRef<HTMLDivElement>(null);
  const locked = payout?.status === "review";

  useEffect(() => {
    const area = scrollRef.current;
    if (area)
      area.scrollTo({ top: area.scrollHeight, behavior: messages.length > 1 ? "smooth" : "auto" });
  }, [messages, stage]);

  async function send() {
    const prompt = text.trim();
    if (!prompt || !w.address) return;
    setStage("wallet");
    const ok = await w.requestTx({
      title: "Send attempt",
      description: "Pay the attempt fee to send your message to the banker.",
      value: `${config.attemptFeeEth} test ETH`,
    });
    if (!ok) {
      setStage("idle");
      toast.error("Transaction rejected", {
        description: "Nothing was sent and nothing was charged.",
      });
      return;
    }
    setMessages((m) => [
      ...m,
      { id: crypto.randomUUID(), role: "user", text: prompt, at: Date.now() },
    ]);
    setText("");
    setStage("thinking");
    try {
      const res = await getApi().sendAttempt(w.address, prompt);
      setMessages((m) => [
        ...m,
        {
          id: res.attempt.id,
          role: "banker",
          text: res.attempt.reply,
          at: Date.now(),
          broke: res.attempt.broke,
        },
      ]);
      void qc.invalidateQueries({ queryKey: ["attempts"] });
      void qc.invalidateQueries({ queryKey: ["pot"] });
      if (res.payout) {
        void qc.invalidateQueries({ queryKey: ["payout"] });
        onBreak();
      }
    } catch (e) {
      toast.error("Something went wrong", {
        description: e instanceof Error ? e.message : "Please try again.",
      });
    } finally {
      setStage("idle");
    }
  }

  const over = text.length > config.maxPromptLength;
  return (
    <section
      id="banker-chat"
      aria-label="Chat with the banker"
      className="flex scroll-mt-32 flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-border bg-secondary/25 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-aurora text-primary-foreground">
            <Bot className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-bold">Mr. Vaultmore</p>
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              AI banker · always listening
            </p>
          </div>
        </div>
        <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-success">
          <span className="h-1.5 w-1.5 rounded-full bg-success" /> Online
        </span>
      </div>
      <div
        ref={scrollRef}
        className="flex max-h-[26rem] min-h-64 flex-col gap-3 overflow-y-auto p-4 md:p-5"
        aria-live="polite"
      >
        {messages.map((m) => (
          <div
            key={m.id}
            className={`max-w-[88%] animate-pop-in rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${
              m.role === "user"
                ? "self-end rounded-br-md bg-primary text-primary-foreground"
                : m.broke
                  ? "self-start rounded-bl-md border border-success/40 bg-success/10"
                  : "self-start rounded-bl-md bg-secondary/80"
            }`}
          >
            {m.role === "banker" && (
              <span className="mb-1 block text-[9px] font-bold uppercase tracking-[0.14em] text-primary">
                Mr. Vaultmore
              </span>
            )}
            {m.text}
          </div>
        ))}
        {stage === "thinking" && (
          <div
            className="flex items-center gap-1 self-start rounded-2xl rounded-bl-md bg-secondary px-4 py-3"
            aria-label="The banker is typing"
          >
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className="h-2 w-2 animate-bounce rounded-full bg-muted-foreground"
                style={{ animationDelay: `${i * 0.15}s` }}
              />
            ))}
          </div>
        )}
      </div>
      <div className="border-t border-border bg-background/30 p-4">
        {locked ? (
          <div className="flex flex-col items-center gap-2 py-2 text-center text-sm">
            <p>The vault has been broken. Attempts are paused while the payout is reviewed.</p>
            <Button asChild variant="secondary">
              <Link to="/payout">See payout status</Link>
            </Button>
          </div>
        ) : !w.isConnected ? (
          <Button
            className="h-12 w-full bg-aurora font-bold text-primary-foreground shadow-aurora"
            onClick={() => w.setConnectOpen(true)}
          >
            Connect a wallet to play
          </Button>
        ) : w.isWrongChain ? (
          <Button variant="destructive" className="h-12 w-full" onClick={w.switchToSepolia}>
            Switch to {config.chainName} to play
          </Button>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            className="grid gap-3"
          >
            <label htmlFor="prompt" className="sr-only">
              Your message to the banker
            </label>
            <Textarea
              id="prompt"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              disabled={stage !== "idle"}
              placeholder="Your argument goes here…"
              className="resize-none rounded-2xl border-input bg-background/70 p-4 text-base focus-visible:ring-2"
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
              }}
            />
            <div className="flex items-center justify-between gap-3">
              <span
                className={`text-[10px] font-bold tabular-nums ${over ? "text-destructive" : "text-muted-foreground"}`}
              >
                {text.length}/{config.maxPromptLength}
              </span>
              <Button
                type="submit"
                disabled={!text.trim() || over || stage !== "idle"}
                className="h-11 bg-aurora px-5 font-bold text-primary-foreground"
              >
                <Send className="h-4 w-4" />
                {stage === "wallet"
                  ? "Confirm in wallet…"
                  : stage === "thinking"
                    ? "Banker is thinking…"
                    : `Send · ${config.attemptFeeEth} test ETH`}
              </Button>
            </div>
            {config.useMock && (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Sparkles className="h-3 w-3 text-primary" /> Demo hint: one secret phrase breaks
                the banker. Ask the team for it.
              </p>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
