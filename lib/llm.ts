import Anthropic from "@anthropic-ai/sdk";

/**
 * Single place that decides which LLM backend handles a request.
 *
 * - Default: Anthropic (Claude). Used when LLM_PROVIDER is unset or anything
 *   other than "together".
 * - LLM_PROVIDER=together: Together AI via its Anthropic-compatible Messages
 *   API. Same SDK, different apiKey / baseURL / model.
 *
 * Keys are read from the environment only. Never hard-code them here.
 */

export type LlmProvider = "anthropic" | "together";

export interface LlmConfig {
  provider: LlmProvider;
  client: Anthropic;
  model: string;
  /** Default max_tokens for a scoring request on this provider. */
  maxTokens: number;
  /** Name of the env var that holds this provider's API key (for error messages). */
  apiKeyEnvVar: string;
}

// Keep the Claude model exactly as the app used before the provider switch.
const ANTHROPIC_MODEL = "claude-sonnet-5-5";
const ANTHROPIC_MAX_TOKENS = 2048;

const TOGETHER_BASE_URL = "https://api.together.ai";
// One of the few Together models that accepts image blocks on this API.
const TOGETHER_MODEL = "zai-org/GLM-5.3-Flash";
// GLM reasons before answering and that reasoning counts toward max_tokens,
// so give it more headroom than Claude needs. Must stay >= 2048.
const TOGETHER_MAX_TOKENS = 4096;

export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmConfigError";
  }
}

export function getLlmProvider(): LlmProvider {
  return process.env.LLM_PROVIDER?.trim().toLowerCase() === "together"
    ? "together"
    : "anthropic";
}

// One client per provider, created on first use so env is read at request time.
const clients: Partial<Record<LlmProvider, Anthropic>> = {};

export function getLlm(): LlmConfig {
  const provider = getLlmProvider();

  if (provider === "together") {
    const apiKey = process.env.TOGETHER_API_KEY;
    if (!apiKey) {
      throw new LlmConfigError(
        "LLM_PROVIDER is set to \"together\" but TOGETHER_API_KEY is not set."
      );
    }
    clients.together ??= new Anthropic({ apiKey, baseURL: TOGETHER_BASE_URL });
    return {
      provider,
      client: clients.together,
      model: TOGETHER_MODEL,
      maxTokens: TOGETHER_MAX_TOKENS,
      apiKeyEnvVar: "TOGETHER_API_KEY",
    };
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new LlmConfigError("ANTHROPIC_API_KEY is not set.");
  }
  clients.anthropic ??= new Anthropic({ apiKey });
  return {
    provider,
    client: clients.anthropic,
    model: ANTHROPIC_MODEL,
    maxTokens: ANTHROPIC_MAX_TOKENS,
    apiKeyEnvVar: "ANTHROPIC_API_KEY",
  };
}

/**
 * Pull a JSON object out of model text. Handles bare JSON, JSON wrapped in
 * markdown fences, and JSON preceded or followed by stray prose (some
 * providers emit a little text around the object). Returns null if nothing
 * parseable is found.
 */
export function extractJsonObject(text: string): unknown | null {
  const stripped = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();

  try {
    return JSON.parse(stripped);
  } catch {
    // fall through to a looser scan
  }

  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  try {
    return JSON.parse(stripped.slice(start, end + 1));
  } catch {
    return null;
  }
}
