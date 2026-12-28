import type { AppConfig } from "@/lib/config";
import { AnthropicProvider } from "@/lib/llm/anthropic";
import { ExtractiveProvider } from "@/lib/llm/extractive";
import { OpenAIProvider } from "@/lib/llm/openai";
import type { AnswerProvider } from "@/lib/llm/types";

export const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";

/**
 * "auto" picks Claude when ANTHROPIC_API_KEY is set, then OpenAI, then the keyless demo mode.
 * An explicit provider without its key also lands in demo mode instead of failing at request time.
 */
export function createAnswerProvider(
  config: AppConfig,
  embed?: (texts: string[]) => Promise<Float32Array[]>,
): AnswerProvider {
  const filterInjection = config.INJECTION_FILTER === "redact";
  const wantsAnthropic = config.LLM_PROVIDER === "anthropic" || config.LLM_PROVIDER === "auto";
  const wantsOpenAI = config.LLM_PROVIDER === "openai" || config.LLM_PROVIDER === "auto";

  if (wantsAnthropic && config.ANTHROPIC_API_KEY) {
    return new AnthropicProvider({
      apiKey: config.ANTHROPIC_API_KEY,
      baseURL: config.ANTHROPIC_BASE_URL,
      model: config.LLM_MODEL ?? DEFAULT_ANTHROPIC_MODEL,
      effort: config.LLM_EFFORT,
      maxTokens: config.LLM_MAX_TOKENS,
      timeoutMs: config.LLM_TIMEOUT_SECONDS * 1000,
      fallbacks: config.LLM_FALLBACKS === "default",
      filterInjection,
    });
  }
  if (wantsOpenAI && config.OPENAI_API_KEY) {
    return new OpenAIProvider({
      apiKey: config.OPENAI_API_KEY,
      baseURL: config.OPENAI_BASE_URL,
      model: config.LLM_PROVIDER === "openai" && config.LLM_MODEL ? config.LLM_MODEL : config.OPENAI_MODEL,
      maxTokens: config.LLM_MAX_TOKENS,
      timeoutMs: config.LLM_TIMEOUT_SECONDS * 1000,
      filterInjection,
    });
  }
  return new ExtractiveProvider({ delayMs: config.DEMO_STREAM_DELAY_MS, embed });
}
