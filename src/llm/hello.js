// ─── Stage 0: Smoke test ─────────────────────────────────────────────
// Run with: node --env-file=.env src/llm/hello.js
// Expected output: a string containing the word "ready"
// This file proves the provider is wired up before we write any routes.
// ─────────────────────────────────────────────────────────────────────

import OpenAI from "openai";

const client = new OpenAI({
  baseURL: process.env.LLM_BASE_URL,   // OpenRouter: https://openrouter.ai/api/v1
  apiKey:  process.env.LLM_API_KEY,    // Your OpenRouter key
});

const res = await client.chat.completions.create({
  model: process.env.LLM_MODEL,        // meta-llama/llama-3.1-8b-instruct:free
  messages: [{ role: "user", content: "Reply with exactly the word: ready" }],
});

console.log(res.choices[0].message.content);

// Notice: three environment variables are the ONLY difference between
// a model running on your laptop and one running in a datacentre.
// That is exactly why nobody should ever hard-code a provider.
