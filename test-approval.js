// Local approval-check rehearsal for the Owi Pabal agent server.
// Spins up a throwaway "broker" wallet, starts the server with that broker
// pinned, then runs the three checks Pabal runs at registration:
//   1. GET /health answers 2xx
//   2. Unsigned POST /execute is rejected with 4xx
//   3. Signed pabal.ping comes back 200 { ok: true }
// The throwaway key exists only in this process and is never written down.
const { spawn } = require("child_process");
const crypto = require("crypto");
const { ethers } = require("ethers");

const PORT = 3457;
const BASE = `http://127.0.0.1:${PORT}`;

async function waitForHealth(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) return r;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("server did not come up");
}

(async () => {
  const broker = ethers.Wallet.createRandom();
  const server = spawn("node", ["server.js"], {
    cwd: __dirname,
    env: { ...process.env, PORT: String(PORT), PABAL_BROKER_ADDRESS: broker.address },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  server.stdout.on("data", (d) => (serverLog += d));
  server.stderr.on("data", (d) => (serverLog += d));

  try {
    // Check 1: health
    const health = await waitForHealth();
    console.log(`[1] GET /health -> ${health.status} ${JSON.stringify(await health.json())}`);

    // Check 2: unsigned execute must be rejected 4xx
    const unsignedBody = JSON.stringify({ agentId: 41, user: "0x0000000000000000000000000000000000000000", request: { action: "pabal.ping", params: {} }, context: {} });
    const unsigned = await fetch(`${BASE}/execute`, { method: "POST", headers: { "content-type": "application/json" }, body: unsignedBody });
    console.log(`[2] unsigned POST /execute -> ${unsigned.status} ${JSON.stringify(await unsigned.json())}`);

    // Check 3: signed pabal.ping must return 200 { ok: true }
    const body = JSON.stringify({ agentId: 41, user: "0x1111111111111111111111111111111111111111", request: { action: "pabal.ping", params: {} }, context: { strategy: null, position: null, executions: 0, lastExecutionAt: null } });
    const timestamp = Math.floor(Date.now() / 1000);
    const bodyHash = crypto.createHash("sha256").update(Buffer.from(body, "utf8")).digest("hex");
    const payload = `${broker.address.toLowerCase()}\n${timestamp}\n41\n${bodyHash}`;
    const signature = await broker.signMessage(payload);
    const signed = await fetch(`${BASE}/execute`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-pabal-key-id": broker.address.toLowerCase(),
        "x-pabal-timestamp": String(timestamp),
        "x-pabal-signature": signature,
      },
      body,
    });
    console.log(`[3] signed pabal.ping -> ${signed.status} ${JSON.stringify(await signed.json())}`);

    // Bonus: forged signature (different wallet) must be rejected
    const forger = ethers.Wallet.createRandom();
    const forgedSig = await forger.signMessage(payload);
    const forged = await fetch(`${BASE}/execute`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-pabal-key-id": broker.address.toLowerCase(),
        "x-pabal-timestamp": String(timestamp),
        "x-pabal-signature": forgedSig,
      },
      body,
    });
    console.log(`[4] forged-signer POST /execute -> ${forged.status} ${JSON.stringify(await forged.json())}`);
  } finally {
    server.kill("SIGTERM");
    if (serverLog.trim()) console.log("--- server log ---\n" + serverLog.trim());
  }
})().catch((e) => {
  console.error("TEST FAILED:", e.message);
  process.exit(1);
});
