# POC 1: tamper-evident invoice with the Record Anchor API

A made-up invoice is turned into canonical JSON and hashed with SHA-256 on the client. Only the hash goes to the WhatsOnChain Record Anchor API, which writes it into a BSV transaction. Changing one cent changes the hash, so the edited invoice no longer matches its anchor.

Live demo: https://record-anchor-demo.vercel.app

## The original anchor

| | |
|---|---|
| Invoice | [invoice.json](invoice.json) (`INV-2026-0042`, made-up data) |
| Receipt | [invoice.anchor.json](invoice.anchor.json): API response, latest read and BEEF proof |
| Hash | `ace97d954d9d68f47ab1765fc9aa2da9ddf4fb60a7a046bca2629dca04bce3cb` |
| Transaction | [`f956585d…d611d2a2`](https://whatsonchain.com/tx/f956585d34bfdf7b64c4f336eb5d15b082b3a7797bc3364c179b92a8d611d2a2), mainnet, mined in block 979814 |

On WhatsOnChain the hash is the last value in output 1 under Scripts (`OP_FALSE OP_RETURN "BHA1" <hash>`).

## Run it from the command line

Needs Node 22. No dependencies.

```sh
echo 'WOC_API_KEY=your_record_anchor_key' > .env
echo 'WOC_NETWORK=main' >> .env   # or test, with a testnet key
node anchor.mjs anchor   # hash invoice.json, anchor it, save invoice.anchor.json
node anchor.mjs verify   # re-hash, read the anchor back, compare
node anchor.mjs tamper   # change the total by 1 cent and show it no longer matches
```

`break.mjs` runs the deliberate-error tests in [FINDINGS.md](FINDINGS.md). Every call is logged to `calls.log` (never the key).

## The web demo (`record-anchor-demo/`)

- `public/`: one page with five steps: Record → Anchor → Receipt → Verify → Compare. Each run makes a fresh sample invoice and anchors it. Step 4 reads the anchor once, then compares the invoice with the on-chain fingerprint as you type. Step 5 adds the one-cent test and the history. Neither makes further API calls.
- `api/`: Vercel functions that hold the API key and forward `{ hash }` only.
- Limits: 5 anchors an hour and 30 reads a minute per visitor, and `DAILY_WRITE_CAP` (default 20) anchors a day. These are kept in memory, so they are best effort.
- Environment: `WOC_API_KEY` and `WOC_NETWORK`. Add `WOC_TEST_API_KEY` to anchor on testnet instead.

## Notes

- **Time to first call:** sign-up → key: _tbd_. Key → first successful call: _tbd_. Once the key was in hand, the docs were enough to write and read with no guesswork.
- **Latency (mainnet):** write 1121 ms, read 562–645 ms. Mined within about an hour (checked once).
- **Where the docs left me guessing:** see [FINDINGS.md](FINDINGS.md). In short:
  - who pays the transaction fee (WhatsOnChain does, judging by the chain);
  - 404 means both "no anchor" and "not on your plan";
  - the verification example uses `beefHex` and `chainTracker` without defining them;
  - error bodies are sometimes bare strings, despite "errors are JSON";
  - the pricing page says 1 request a second, but the API allows 5.
