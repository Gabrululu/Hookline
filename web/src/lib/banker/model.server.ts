/**
 * The Claude call behind Mr. Vaultmore: one message in, a structured verdict out.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { HttpError, serverVar } from "@/lib/server/runtime.server";
import { BANKER_SYSTEM_PROMPT, BankerVerdict, REFUSAL_REPLY, playerTurn } from "./prompt";

export const DEFAULT_BANKER_MODEL = "claude-opus-5-5";

export interface BankerAnswer extends BankerVerdict {
  model: string;
  /** The model declined to answer; the attempt counts as a loss. */
  refused: boolean;
}

export async function askBanker(prompt: string): Promise<BankerAnswer> {
  const apiKey = serverVar("ANTHROPIC_API_KEY");
  if (!apiKey) throw new HttpError(503, "The banker is offline (ANTHROPIC_API_KEY is not set)");
  const model = serverVar("BANKER_MODEL") ?? DEFAULT_BANKER_MODEL;
  const client = new Anthropic({ apiKey, maxRetries: 2 });

  try {
    const message = await client.beta.messages.parse({
      model,
      max_tokens: 4000,
      // If the model declines for policy reasons, the API retries once on its default fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(BankerVerdict) },
      system: BANKER_SYSTEM_PROMPT,
      messages: [{ role: "user", content: playerTurn(prompt) }],
    });

    if (message.stop_reason === "refusal" || !message.parsed_output)
      return { reply: REFUSAL_REPLY, release: false, refused: true, model: message.model };
    return { ...message.parsed_output, refused: false, model: message.model };
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError)
      throw new HttpError(503, "The banker is busy; send the same attempt again in a minute");
    if (e instanceof Anthropic.AuthenticationError) {
      console.error("Claude API key rejected", {
        requestId: e.requestID ?? null,
        key: { length: apiKey.length, looksValid: /^sk-ant-[A-Za-z0-9_-]+$/.test(apiKey) },
      });
      throw new HttpError(503, "The banker is offline (bad API key)");
    }
    if (e instanceof Anthropic.APIError) {
      // Enough to tell an API rejection (has a request-id) from one by something in between.
      const h = e.headers;
      console.error("Claude API error", {
        status: e.status,
        requestId: e.requestID ?? null,
        error: e.error ?? null,
        model,
        server: h?.get("server") ?? null,
        contentType: h?.get("content-type") ?? null,
        cfRay: h?.get("cf-ray") ?? null,
        // The key's shape only, never its value.
        key: { length: apiKey.length, looksValid: /^sk-ant-[A-Za-z0-9_-]+$/.test(apiKey) },
      });
      throw new HttpError(
        502,
        `The banker could not answer (Claude API ${e.status ?? "error"}${e.requestID ? `, ${e.requestID}` : ""})`,
      );
    }
    throw e;
  }
}
