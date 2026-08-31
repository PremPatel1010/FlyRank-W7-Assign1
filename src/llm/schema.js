// ─── Output schema + enums ───────────────────────────────────────────
// Single source of truth for every allowed value.
// Both the route (input validation) and the LLM pipeline (output
// validation) import from here — shapes are never duplicated.
// ─────────────────────────────────────────────────────────────────────

import { z } from "zod";

// ── Closed enum for allowed categories ──────────────────────────────
export const CATEGORIES = ["bug", "feature-request", "billing", "other"];

// ── Input schema (what the caller sends to POST /classify) ──────────
export const InputSchema = z.object({
  message: z
    .string({ required_error: "'message' is required" })
    .min(1, "'message' must not be empty")
    .max(500, "'message' must be 500 characters or fewer"),
});

// ── Output schema (what the LLM must return) ────────────────────────
export const OutputSchema = z.object({
  category: z.enum(CATEGORIES, {
    errorMap: () => ({
      message: `'category' must be one of: ${CATEGORIES.join(", ")}`,
    }),
  }),
  confidence: z
    .number()
    .min(0, "'confidence' must be ≥ 0")
    .max(1, "'confidence' must be ≤ 1"),
  reason: z
    .string()
    .min(1, "'reason' must not be empty"),
});

// ── Stub response (used when LLM_STUB=1) ────────────────────────────
export const STUB_RESPONSE = {
  category: "bug",
  confidence: 0.95,
  reason: "Stub mode is active — this is a hard-coded response for development.",
};
