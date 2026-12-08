import test from "node:test";
import assert from "node:assert/strict";
import handler from "../netlify/functions/api.mjs";

test("API rejects unsupported methods without contacting the database", async () => {
  const response = await handler(new Request("https://example.netlify.app/.netlify/functions/api", { method: "GET" }));
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "POST");
});

test("API rejects cross-origin mutations before parsing or database access", async () => {
  const response = await handler(new Request("https://example.netlify.app/.netlify/functions/api", {
    method: "POST",
    headers: { origin: "https://attacker.example", "content-type": "application/json" },
    body: "{}"
  }));
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "Origem não autorizada." });
});

test("API reports malformed JSON and oversized bodies as client errors", async () => {
  const malformed = await handler(new Request("https://example.netlify.app/.netlify/functions/api", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{"
  }));
  assert.equal(malformed.status, 400);
  assert.deepEqual(await malformed.json(), { error: "O corpo da solicitação deve ser um JSON válido." });

  const oversized = await handler(new Request("https://example.netlify.app/.netlify/functions/api", {
    method: "POST",
    headers: { "content-type": "application/json", "content-length": String(5 * 1024 * 1024) },
    body: "{}"
  }));
  assert.equal(oversized.status, 413);
});
