import OpenAI from "openai";

/**
 * OpenRouter is OpenAI-compatible, so we point the OpenAI SDK at it.
 * Docs: https://openrouter.ai/docs
 */
export function createOpenRouterClient() {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY is not set");
  }

  return new OpenAI({
    apiKey,
    baseURL: "https://openrouter.ai/api/v1",
    defaultHeaders: {
      "HTTP-Referer": process.env.OPENROUTER_SITE_URL ?? "http://localhost:3000",
      "X-Title": process.env.OPENROUTER_SITE_NAME ?? "Vaidik AI Pandit",
    },
  });
}

/** Text-only default. Fast + cheap. */
export const DEFAULT_MODEL =
  process.env.OPENROUTER_MODEL ?? "meta-llama/llama-3.3-70b-instruct";

/**
 * Vision-capable model used automatically whenever the conversation includes
 * any image attachment. Override with OPENROUTER_VISION_MODEL.
 */
export const VISION_MODEL =
  process.env.OPENROUTER_VISION_MODEL ?? "google/gemini-2.0-flash-001";
