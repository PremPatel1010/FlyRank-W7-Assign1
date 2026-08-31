// ─── Eval runner ─────────────────────────────────────────────────────
// Runs all 8 cases through POST /classify and prints pass/fail.
// Usage: node --env-file=.env evals/run.js
// Make sure the server is running: node --env-file=.env index.js
// ─────────────────────────────────────────────────────────────────────

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cases = JSON.parse(
  readFileSync(path.join(__dirname, "cases.json"), "utf8")
);

const BASE_URL = `http://localhost:${process.env.PORT || 3000}`;
const DATE     = new Date().toISOString().slice(0, 10);

console.log(`\n🧪 Eval run — ${DATE} — prompt: support-v1\n`);
console.log(`Endpoint: POST ${BASE_URL}/classify\n`);
console.log("─".repeat(60));

let passed = 0;

for (const tc of cases) {
  const res = await fetch(`${BASE_URL}/classify`, {
    method:  "POST",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify({ message: tc.message }),
  });

  const body = await res.json();
  const got  = body.category;
  const ok   = got === tc.expected;

  if (ok) passed++;

  const icon   = ok ? "✅" : "❌";
  const note   = tc._note ? `  ← ${tc._note}` : "";
  const actual = ok ? "" : `  (got: ${got ?? "ERROR: " + body.error})`;

  console.log(`${icon} [${tc.id}] expected: ${tc.expected}${actual}${note}`);
  console.log(`   "${tc.message.slice(0, 70)}${tc.message.length > 70 ? "…" : ""}"`);
  console.log();
}

console.log("─".repeat(60));
console.log(`\nResult: ${passed}/${cases.length} correct on 'category' field`);
console.log(
  `Score:  ${((passed / cases.length) * 100).toFixed(0)}%  (target: ≥ 75%)\n`
);

if (passed < cases.length) {
  console.log("Failed cases — review prompt or category definitions if these feel wrong.");
}
