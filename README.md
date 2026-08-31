# LLM Classifier — Customer Support Message Triage

A REST API that uses a large language model to automatically classify incoming customer support messages into one of four categories: **bug**, **feature-request**, **billing**, or **other**. A support team can use it to route tickets to the right queue without reading every message manually.

---

## One command to run

```bash
cp .env.example .env
# Edit .env — add your LLM_API_KEY
npm install && node --env-file=.env index.js
```

Or in stub mode (no API key needed):

```bash
LLM_STUB=1 node --env-file=.env index.js
```

---

## Environment variables

See [`.env.example`](.env.example) for the full list.

| Variable      | Required | Description                                                   |
|---------------|----------|---------------------------------------------------------------|
| `LLM_BASE_URL`| ✅       | `https://openrouter.ai/api/v1` (or `http://localhost:11434/v1/` for Ollama) |
| `LLM_API_KEY` | ✅       | Your OpenRouter (or Ollama) API key                           |
| `LLM_MODEL`   | ✅       | `meta-llama/llama-3.1-8b-instruct:free`                       |
| `LLM_STUB`    | —        | Set to `1` to skip the model entirely (returns hard-coded response) |
| `LLM_ENABLED` | —        | Set to `false` to disable the LLM and return 503              |
| `PORT`        | —        | Default `3000`                                                |

> **Three env vars are the only difference between a model running on your laptop and one running in a datacentre.** That is exactly why nobody should ever hard-code a provider.

> ⚠️ `.env` is git-ignored. Never commit real API keys.

---

## Endpoint

### `POST /classify`

Classifies a customer support message.

**Request**
```json
{ "message": "The export button throws a 500 error." }
```

**Response — 200 OK**
```json
{
  "category":   "bug",
  "confidence": 0.97,
  "reason":     "The user reports a specific feature throwing a server error, which is a product defect."
}
```

**Response — 400 Bad Request** (missing/invalid field)
```json
{ "error": "'message' is required", "field": "message" }
```

**Response — 422 Unprocessable Entity** (model output unparseable after repair)
```json
{ "error": "Model output could not be parsed or validated after one repair attempt" }
```

**Response — 503 Service Unavailable** (kill switch active)
```json
{ "error": "LLM service is currently disabled" }
```

---

## Example curl commands

```bash
# Valid request
curl -s -X POST http://localhost:3000/classify \
  -H "Content-Type: application/json" \
  -d '{"message":"The export button throws a 500 error every time I click it."}' | jq

# Missing field → 400
curl -s -X POST http://localhost:3000/classify \
  -H "Content-Type: application/json" \
  -d '{}' | jq

# Message too long → 400
curl -s -X POST http://localhost:3000/classify \
  -H "Content-Type: application/json" \
  -d '{"message":"'"$(python -c "print('x'*501)")"'"}' | jq
```

---

## Job Card

See [`JOB-CARD.md`](JOB-CARD.md) for the full specification including:
- Input/output schema
- Category definitions
- **Must-never** list (no invented categories, no extra fields, no high-confidence guesses on ambiguous input)
- Prompt injection defence

---

## Provider & Model

| Setting        | Value                                         |
|----------------|-----------------------------------------------|
| Provider       | [OpenRouter](https://openrouter.ai)           |
| Model          | `nvidia/nemotron-3.5-lightning:free`            |
| Temperature    | 0.1                                           |
| Timeout        | 30 s                                          |
| Retry policy   | Custom — exponential backoff (1s/2s/4s + jitter) on 429/5xx/timeout. **Never retries 400/401/403.** SDK `maxRetries` set to 0. |

To swap providers, change only `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` in `.env`.

---

## Eval results

| Date       | Prompt version | Score (category field)  |
|------------|----------------|-------------------------|
| 2026-08-31 | support-v1     | **7/8 — 88%** ✅        |

**Case breakdown:**
- ✅ 7 correct: bug (×2), billing (×2), feature-request (×2), other (×1)
- ❌ 1 miss: case 7 — ambiguous message mixing billing + feature-request signals. Model chose `feature-request`; expected `billing`. Genuinely debatable.

Run the eval yourself:
```bash
# Terminal 1
node --env-file=.env index.js

# Terminal 2
node --env-file=.env evals/run.js
```

---

## Cost log (one real call)

See `logs/calls.jsonl` after your first real call. Each line looks like:

```json
{
  "ts": "2026-08-31T09:00:00.000Z",
  "promptVersion": "support-v1",
  "model": "meta-llama/llama-3.1-8b-instruct:free",
  "inputTokens": 512,
  "outputTokens": 64,
  "durationMs": 1820,
  "repaired": false
}
```

**10,000 calls/day estimate** (on a paid model at ~$0.10 / M input tokens):
`512 tokens × 10,000 calls = 5.12 M tokens/day ≈ $0.51/day input + ~$0.06/day output`

On the free tier: 50 calls/day, no charge.

---

## What I'd fix with another day

- Add streaming support (`stream: true`) so the UI shows results as they arrive
- Persist quarantine entries to the database alongside the original ticket
- Add a second prompt version (v2) with more examples and A/B test against v1 using the eval set

---

## Project structure

```
LLM-CLASSIFIER/
├── .env.example
├── .gitignore
├── JOB-CARD.md
├── README.md
├── index.js              ← Express entry point
├── package.json
├── src/
│   ├── llm/
│   │   ├── hello.js      ← Stage 0 smoke test
│   │   ├── client.js     ← OpenAI-compatible client
│   │   ├── schema.js     ← Zod schemas + enums
│   │   └── classify.js   ← Full pipeline (call, parse, repair, log)
│   └── routes/
│       └── classify.js   ← POST /classify handler
├── prompts/
│   └── support-v1.md     ← Versioned system prompt
├── evals/
│   ├── cases.json        ← 8 hand-written test cases
│   └── run.js            ← Eval runner script
└── logs/
    └── .gitkeep          ← calls.jsonl + quarantine.jsonl go here
```
