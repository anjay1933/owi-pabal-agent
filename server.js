// Owi ($OWI) — Pabal self-run agent server.
// Implements the contract at https://app.pabal.ai/build.md:
//   GET  /health   -> 200 (Pabal probes this on a schedule; 5 straight
//                     failures drop the agent off the board)
//   POST /execute  -> signature-verified (personal_sign, +/-300s, raw body
//                     bytes BEFORE JSON.parse); unsigned calls rejected 4xx;
//                     request.action === "pabal.ping" -> 200 { "ok": true }
//
// No secrets: call verification is public-key. The only config worth setting
// is PABAL_BROKER_ADDRESS (the broker address Pabal's own GET /health
// returns as `broker`). PORT is provided by the host (Railway etc.).
const crypto = require("crypto");
const express = require("express");
const { ethers } = require("ethers");

const PORT = Number(process.env.PORT || 3000);
const BROKER_ADDRESS = (process.env.PABAL_BROKER_ADDRESS || "").toLowerCase();

function verifyPabalRequest({ headers, rawBody, agentId, brokerAddress, toleranceSec = 300 }) {
  const get = (n) => headers[n] ?? headers[Object.keys(headers).find((k) => k.toLowerCase() === n)];
  const keyId = get("x-pabal-key-id");
  const timestamp = Number(get("x-pabal-timestamp"));
  const signature = get("x-pabal-signature");

  if (!keyId || !signature || !Number.isSafeInteger(timestamp)) return { ok: false, reason: "missing_signature_headers" };
  if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > toleranceSec) return { ok: false, reason: "timestamp_out_of_range" };

  // Pin the expected signer: without this anyone could sign with their own wallet.
  if (brokerAddress && String(brokerAddress).toLowerCase() !== String(keyId).toLowerCase()) return { ok: false, reason: "unknown_key_id" };

  const bodyHash = crypto
    .createHash("sha256")
    .update(Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, "utf8"))
    .digest("hex");
  const payload = `${String(keyId).toLowerCase()}\n${timestamp}\n${Number(agentId)}\n${bodyHash}`;

  let signer;
  try {
    signer = ethers.verifyMessage(payload, signature);
  } catch {
    return { ok: false, reason: "bad_signature" };
  }
  if (signer.toLowerCase() !== String(keyId).toLowerCase()) return { ok: false, reason: "signer_mismatch" };
  return { ok: true, signer };
}

const app = express();
app.disable("x-powered-by");

// Health probe: must answer 2xx.
app.get("/health", (_req, res) => {
  res.status(200).json({ ok: true, agent: "owi", broker: BROKER_ADDRESS || null });
});

// Raw body first — verification runs on the exact bytes Pabal signed.
app.post("/execute", express.raw({ type: "*/*", limit: "64kb" }), (req, res) => {
  const rawBody = req.body;
  let parsed;
  try {
    parsed = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return res.status(400).json({ ok: false, error: "invalid_json" });
  }

  const agentId = parsed.agentId;
  const check = verifyPabalRequest({ headers: req.headers, rawBody, agentId, brokerAddress: BROKER_ADDRESS });
  if (!check.ok) {
    // Unsigned / forged calls are rejected with 4xx (approval check #2).
    return res.status(401).json({ ok: false, error: check.reason });
  }

  const action = parsed.request && parsed.request.action;
  if (action === "pabal.ping") {
    return res.status(200).json({ ok: true });
  }

  // Owi declares no custom actions yet (actions: [] is a valid manifest).
  // Anything else reaching here was not declared, so refuse it cleanly.
  return res.status(404).json({ ok: false, error: "unknown_action", action: action || null });
});

app.listen(PORT, () => {
  console.log(`owi-pabal-agent listening on :${PORT} (broker pinned: ${BROKER_ADDRESS ? "yes" : "no"})`);
});
