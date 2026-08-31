import "dotenv/config";
import express from "express";
import classifyRouter from "./src/routes/classify.js";

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// ── Routes ────────────────────────────────────────────────────────────

app.get("/", (req, res) => {
  res.status(200).json({
    name: "LLM Classifier API",
    version: "1.0",
    endpoints: ["POST /classify"],
    stub:    process.env.LLM_STUB    === "1",
    enabled: process.env.LLM_ENABLED !== "false",
  });
});

app.get("/health", (req, res) => {
  res.status(200).json({ status: "ok" });
});

app.use("/", classifyRouter);

// ── Start ─────────────────────────────────────────────────────────────

app.listen(PORT, () => {
  const stub    = process.env.LLM_STUB    === "1"     ? " [STUB MODE]"    : "";
  const enabled = process.env.LLM_ENABLED === "false" ? " [LLM DISABLED]" : "";
  console.log(`🚀 LLM Classifier running on http://localhost:${PORT}${stub}${enabled}`);
});
