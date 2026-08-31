// ─── Full LLM classification pipeline ───────────────────────────────
// Stages 2 + 3 + 4: prompt loading, model call, parse, validate,
// repair-once, quarantine, timeout, retry, cost logging, kill switch.
// ─────────────────────────────────────────────────────────────────────

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "./client.js";
import { OutputSchema } from "./schema.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ── Constants ────────────────────────────────────────────────────────
const PROMPT_VERSION = "support-v1";
const PROMPT_PATH = path.resolve(
  __dirname,
  "../../prompts/support-v1.md"
);
const QUARANTINE_PATH = path.resolve(__dirname, "../../logs/quarantine.jsonl");
const CALLS_LOG_PATH  = path.resolve(__dirname, "../../logs/calls.jsonl");
const MODEL = process.env.LLM_MODEL || "meta-llama/llama-3.1-8b-instruct:free";

// Load system prompt once at startup
const SYSTEM_PROMPT = fs.readFileSync(PROMPT_PATH, "utf8");

// ── Helpers ──────────────────────────────────────────────────────────

/** Strip markdown code fences and extract the JSON object. */
function extractJSON(raw) {
  // Remove ```json ... ``` or ``` ... ``` fences
  const stripped = raw.replace(/```(?:json)?\s*/gi, "").replace(/```/g, "");
  // Find first { ... } block
  const match = stripped.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("No JSON object found in model output");
  return match[0];
}

/** Parse and Zod-validate the raw model text. */
function parseAndValidate(raw) {
  const jsonText = extractJSON(raw);
  const parsed = JSON.parse(jsonText);           // throws on bad JSON
  const result = OutputSchema.safeParse(parsed); // Zod validation
  if (!result.success) {
    throw new Error(result.error.issues.map((i) => i.message).join("; "));
  }
  return result.data;
}

/** Append a structured line to a .jsonl log file. */
function appendLog(filePath, record) {
  try {
    fs.appendFileSync(filePath, JSON.stringify(record) + "\n");
  } catch {
    // Never crash because of logging
  }
}

/**
 * Sleep with exponential backoff + jitter.
 * attempt: 0-indexed (0 → 1s, 1 → 2s, 2 → 4s)
 */
function backoffMs(attempt) {
  const base = 1000 * Math.pow(2, attempt);
  const jitter = Math.random() * 500;
  return base + jitter;
}

/**
 * Decide whether a failed request should be retried.
 * Never retry 400, 401, 403 — they are permanent failures.
 */
function isRetryable(err) {
  const status = err?.status ?? err?.response?.status;
  if (status === 408 || status === 429 || (status >= 500 && status < 600)) return true;
  if (err?.code === "ETIMEDOUT" || err?.name === "APIConnectionTimeoutError") return true;
  return false;
}

// ── Core API call with retry ─────────────────────────────────────────

async function callModel(messages, maxAttempts = 3) {
  const client = createClient();

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const start = Date.now();
      const res = await client.chat.completions.create({
        model: MODEL,
        temperature: 0.1,
        messages,
      });
      const duration = Date.now() - start;
      return { res, duration };
    } catch (err) {
      const isLast = attempt === maxAttempts - 1;

      if (!isRetryable(err) || isLast) throw err;

      // Respect Retry-After header from 429 responses
      const retryAfter = err?.headers?.["retry-after"];
      const waitMs = retryAfter ? Number(retryAfter) * 1000 : backoffMs(attempt);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
}

// ── Public classify function ─────────────────────────────────────────

/**
 * Classify a customer support message.
 *
 * @param {string} message  - The raw support message (already validated by route)
 * @returns {{ category, confidence, reason, _meta }} on success
 * @throws {{ status: number, error: string }}       on failure
 */
export async function classify(message) {
  // ── Kill switch (Stage 4) ──────────────────────────────────────────
  if (process.env.LLM_ENABLED === "false") {
    throw { status: 503, error: "LLM service is currently disabled" };
  }

  const messages = [
    { role: "system", content: SYSTEM_PROMPT },
    // User content is JSON-encoded — keeps it quarantined from instructions
    {
      role: "user",
      content: JSON.stringify({ message }),
    },
  ];

  let rawOutput = "";
  let repaired = false;
  let callDuration = 0;
  let usage = { prompt_tokens: 0, completion_tokens: 0 };

  // ── First attempt ──────────────────────────────────────────────────
  try {
    const { res, duration } = await callModel(messages);
    callDuration = duration;
    usage = res.usage ?? usage;
    rawOutput = res.choices[0].message.content ?? "";
  } catch (err) {
    // Timeout → 504
    if (err?.name === "APIConnectionTimeoutError" || err?.code === "ETIMEDOUT") {
      throw { status: 504, error: "LLM request timed out — please try again" };
    }
    // Auth / bad request → fast fail
    if (err?.status === 401 || err?.status === 403) {
      throw { status: 502, error: `LLM auth error: ${err.message}` };
    }
    throw { status: 502, error: `LLM call failed: ${err.message}` };
  }

  // ── Parse + validate first attempt ────────────────────────────────
  let validated;
  let firstError = null;

  try {
    validated = parseAndValidate(rawOutput);
  } catch (err) {
    firstError = err.message;
  }

  // ── Repair once (Stage 3) ──────────────────────────────────────────
  if (firstError) {
    repaired = true;
    const repairMessages = [
      ...messages,
      { role: "assistant", content: rawOutput },
      {
        role: "user",
        content:
          `Your previous answer was rejected for this reason: ${firstError}\n` +
          "Return only corrected JSON matching the schema. No explanation, no markdown.",
      },
    ];

    let repairOutput = "";
    try {
      const { res, duration } = await callModel(repairMessages, 1); // one shot only
      callDuration += duration;
      usage.prompt_tokens   += res.usage?.prompt_tokens   ?? 0;
      usage.completion_tokens += res.usage?.completion_tokens ?? 0;
      repairOutput = res.choices[0].message.content ?? "";
    } catch {
      // Repair call failed — fall through to quarantine
    }

    try {
      validated = parseAndValidate(repairOutput);
    } catch (repairErr) {
      // ── Quarantine (Stage 3) ────────────────────────────────────────
      appendLog(QUARANTINE_PATH, {
        ts: new Date().toISOString(),
        promptVersion: PROMPT_VERSION,
        model: MODEL,
        input: message,
        firstError,
        repairError: repairErr.message,
        rawFirst: rawOutput,
        rawRepair: repairOutput,
      });
      throw {
        status: 422,
        error: "Model output could not be parsed or validated after one repair attempt",
      };
    }
  }

  // ── Cost log (Stage 4) ────────────────────────────────────────────
  appendLog(CALLS_LOG_PATH, {
    ts: new Date().toISOString(),
    promptVersion: PROMPT_VERSION,
    model: MODEL,
    inputTokens:  usage.prompt_tokens,
    outputTokens: usage.completion_tokens,
    durationMs:   callDuration,
    repaired,
  });

  return validated;
}
