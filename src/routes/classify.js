// ─── POST /classify route ────────────────────────────────────────────
// Validates input with Zod, checks stub/kill-switch env vars,
// calls the LLM pipeline, and returns schema-shaped JSON.
// No SQL, no model code — only routing logic lives here.
// ─────────────────────────────────────────────────────────────────────

import { Router } from "express";
import { InputSchema, STUB_RESPONSE } from "../llm/schema.js";
import { classify } from "../llm/classify.js";

const router = Router();

router.post("/classify", async (req, res) => {
  // ── Input validation ───────────────────────────────────────────────
  const parsed = InputSchema.safeParse(req.body);
  if (!parsed.success) {
    const field   = parsed.error.issues[0]?.path[0] ?? "unknown";
    const message = parsed.error.issues[0]?.message  ?? "Invalid input";
    return res.status(400).json({ error: message, field });
  }

  const { message } = parsed.data;

  // ── Stub mode (Stage 1) — LLM_STUB=1 ─────────────────────────────
  if (process.env.LLM_STUB === "1") {
    return res.status(200).json({ ...STUB_RESPONSE, _stub: true });
  }

  // ── Real LLM call ─────────────────────────────────────────────────
  try {
    const result = await classify(message);
    return res.status(200).json(result);
  } catch (err) {
    // classify() throws { status, error } for known failures
    const status = err?.status ?? 500;
    const error  = err?.error  ?? "Internal server error";
    return res.status(status).json({ error });
  }
});

export default router;
