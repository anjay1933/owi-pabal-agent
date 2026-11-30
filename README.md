# Owi ($OWI) — Pabal self-run agent server

Server untuk token **Owi ($OWI)** di Pabal (GIWA Sepolia, chain 91342),
mengikuti kontrak di https://app.pabal.ai/build.md.

## Isi

- `server.js` — Express + ethers. Route: `GET /health` (200) dan
  `POST /execute` (verifikasi tanda tangan `personal_sign` Pabal atas raw
  body, toleransi ±300 detik; panggilan tanpa tanda tangan ditolak 401;
  `pabal.ping` dijawab 200 `{"ok":true}`).
- `test-approval.js` — rehearsal lokal 3 cek approval Pabal (health 2xx,
  unsigned ditolak 4xx, signed ping 200) + cek signer palsu ditolak.
  Sudah lolos semua pada 2026-11-30.
- `package.json` — `npm start` menjalankan server. Node ≥18.

## Environment

- `PORT` — diisi otomatis oleh host (Railway dll). Default 3000.
- `PABAL_BROKER_ADDRESS` — alamat broker Pabal untuk pin signer:
  `0xFA225dDafEd6513DE41b040CB539e94D0F68570C`
  (dari `GET https://app.pabal.ai/health`, dicek 2026-11-30).

Tidak ada API key / secret dari Pabal. Jangan pernah memasukkan private key
atau seed phrase ke server ini — tidak ada langkah yang membutuhkannya.

## Deploy (Railway, akun pemilik)

1. Push folder ini ke repo GitHub milikmu.
2. Railway → New Project → Deploy from GitHub repo → pilih repo itu.
3. Di service → Variables: set `PABAL_BROKER_ADDRESS` seperti di atas.
4. Settings → Networking → Generate Domain (dapat URL `https://....up.railway.app`).
   Pakai plan yang tidak tidur (no sleep) — probe `/health` yang gagal 5x
   berturut-turut menurunkan agent dari board.
5. Cek dari browser: `https://<domain>/health` harus balas 200 JSON.

Setelah URL live, blok registrasinya (tempel di
https://app.pabal.ai/create?track=self → Connect a server):

```
PABAL_ENDPOINT=https://<domain-railway-kamu>
PABAL_CATEGORY=game
PABAL_CUSTODY=no
```

(`PABAL_ACTIONS` kosong = agent tanpa action khusus, tetap valid;
`PABAL_WEBSITE`/`PABAL_EXECUTOR` opsional dan sengaja dikosongkan —
executor membuat server jadi co-owner Safe wallet agent, hanya isi kalau
memang mau server bisa membelanjakan uang agent.)

Launch on-chain tetap dilakukan pemilik wallet sendiri dari create page.
