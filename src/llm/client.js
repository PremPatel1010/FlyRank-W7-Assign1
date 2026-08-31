// ─── OpenAI-compatible client (OpenRouter) ───────────────────────────
// One place to configure the provider. Swap three env vars to move
// between OpenRouter, Ollama, or any other OpenAI-compatible endpoint.
// ─────────────────────────────────────────────────────────────────────

import OpenAI from "openai";

export function createClient() {
  return new OpenAI({
    baseURL: process.env.LLM_BASE_URL,
    apiKey:  process.env.LLM_API_KEY,
    timeout: 30_000,    // 30 s — never leave SDK default (10 minutes)
    maxRetries: 0,      // We manage our own retry logic in classify.js
    defaultHeaders: {
      // OpenRouter requires these for usage tracking on the dashboard
      "HTTP-Referer": "https://github.com/flyrank-internship",
      "X-Title":      "FlyRank LLM Classifier",
    },
  });
}
