# WhatsOnChain API — outsider test findings

Tester: Kehinde Arowolo · Started: 2026-12-14

Severity: 🔴 blocks or misleads · 🟠 slows you down · 🟡 polish · ✅ works well

Out of scope (per brief): payment, checkout, invoices, and upgrading/downgrading/cancelling plans. Billing screens that got in the way are noted in one line only. ("Invoice" in POC 1 is made-up sample data, not platform billing.)

---

## Record Anchor API

### POC 1 result: ✅ works end to end (mainnet, 2026-12-14)

- Record: made-up invoice `INV-2026-0042`, canonical JSON (sorted keys, no whitespace, UTF-8), SHA-256 → `ace97d95…bce3cb`.
- `anchor` → `POST /v1/bsv/main/hash/write` → 200 in 1121 ms, `status: broadcast`, txId `f956585d34bfdf7b64c4f336eb5d15b082b3a7797bc3364c179b92a8d611d2a2`.
- `verify` → `GET /hash/read/<txId>` → 200 in 645 ms, hash matches ✅.
- `tamper` → total `1250.00` → `1250.01` → hash `d39f43df…c452a6`; `GET /hash/read/<that hash>` → 404 "no anchor" ❌ as expected.
- Independently checked on chain (public tx endpoint, not the Anchor API): output 1 is `OP_FALSE OP_RETURN "BHA1" <our hash>`. No invoice data, context or account on chain. ✅
- Docs alone were enough to make the first successful call; no guesswork needed for write/read.
- Later `verify` (~1 h after write) → `status: mined`, `blockHeight: 979814`, `beef` proof returned (717 bytes, starts `0100beef`) and saved in `invoice.anchor.json`. Matches the docs. ✅
- Write response reported `usage: {allowance: 200, used: 1, remaining: 199}`, consistent with Entry plan (200 writes/day) and our 1 write. ✅
- No BSV, wallet or private key needed by the user: WhatsOnChain funds and signs the anchor tx (350-sat input, 325-sat change, 25-sat fee, inferred from chain). Docs don't appear to say who pays the fee (to confirm).

### Error handling: "break things" run (`break.mjs`, mainnet, 2026-12-14)

| # | Test | Response | Verdict |
|---|---|---|---|
| 1 | No API key | 401 `{"error":"an API key is required for the Hash API"}` | ✅ Clear. Could add where to get a key. |
| 2 | Wrong API key | 401 `"Invalid APIKey"` | 🟠 Bare JSON string, not `{"error": …}` as docs say. No next step (check key? network? plan? where to get one?). |
| 3 | Mainnet key on `/bsv/test/` | 401 `"Incorrect network key"` | 🟠 Bare string (as documented, but contradicts "Errors are JSON"). Doesn't say which network the key belongs to or which URL to use. |
| 4 | Hash too short | 400 `hash must be 64 hex characters (a SHA-256 digest), got 6` | ✅ Says what's expected and what it got. |
| 5 | Hash not hex | 400 `hash must be valid hexadecimal` | ✅ |
| 6 | Missing `hash` field | 400 `hash must be 64 hex characters (a SHA-256 digest), got 0` | 🟡 "got 0" rather than "the `hash` field is missing". |
| 7 | Unknown extra field | 400 `unknown field "colour" — the only accepted fields are "hash" and "context"` | ✅ Excellent. |
| 8 | Body not JSON | 400 `request body must be JSON with a "hash" field` | ✅ |
| 9 | Context 300 bytes | 400 `context must be at most 256 bytes, got 300` | ✅ |
| 10 | Read id `abc` | 400 `id must be 64 hex characters — either a transaction id or a SHA-256 hash` | ✅ |
| 11 | Repeat write, same hash + context | 200, same txId, `usage.used` still 1 | ✅ Free and idempotent, as documented. 🟡 Reports `status: "broadcast"` although the anchor is already **mined** (block 979814). Use `read` for true status. |
| 12 | Same hash, different context | 409 `this hash is already anchored for your account with context "invoice-INV-2026-0042", so "some-other-label" was not applied; re-submit without a context to retrieve the existing record, or read it back with GET /hash/read/{hash}` | ✅ Best error seen: what happened, why, and two ways forward. |
| 13 | Same hash in UPPERCASE | 200, same anchor, hash returned lowercase, `used` still 1 | ✅ Case-insensitive, no extra write. 🟡 Not stated in docs. |
| 14 | 20 reads in parallel | 5 × 200, 15 × 429 `"Too Many Requests"`. Headers: `retry-after: 1`, `x-ratelimit-limit: 5`, `x-ratelimit-remaining: 0`, `x-ratelimit-daily-limit: 100000` | ✅ Headers say when to retry. 🟡 Body is a bare string with no limit or wait time; a developer reading only the body learns nothing. Rejected 429 calls do **not** use daily quota. |

### Other tested findings

| # | Severity | What happened | Expected (per docs / reasonable) | Evidence |
|---|---|---|---|---|
| T1 | ❓ _unconfirmed_ | The Record Anchor key the tester has is a **mainnet** key. The tester has no dashboard access (key issued by someone else), so couldn't check for a testnet key. | Pricing page reportedly says each Record Anchor plan "includes a testnet key with 100 writes a day" — ask the key owner / check app.whatsonchain.com/pricing. | 2026-12-14 |
| T3 | 🟠 | Real per-second limit is **5 requests/s** (`x-ratelimit-limit: 5`; exactly 5 of 20 parallel reads succeeded). | Pricing page, Entry plan (which our 200 writes/day allowance confirms we're on): "1 write a second" and "1 read a second". Pricing page and API disagree; docs describe one shared per-second quota. | break test 14 + header check, 2026-12-14T17:45Z |
| T2 | ✅ | Record Anchor keys are per-network: a mainnet key on `/bsv/test/` is rejected (test 3). | Matches docs: "A key belongs to one network." | break.mjs test 3 |

### From reading the docs (not yet confirmed by a call)

| # | Severity | Issue |
|---|---|---|
| D1 | 🟠 | 404 means two different things: "no anchor found for that id" on a read, *or* "your plan does not include this API". The status code alone can't tell you which. |
| D3 | 🟠 | Verification example uses `beefHex` and `chainTracker` without defining them, and doesn't say where block headers come from. |
| D7 | 🟡 | No failure status, no webhook, no documented `500`; only guidance for "not mined yet" is "read it again later". |
| D9 | 🟡 | Docs reportedly describe the anchor tx as "One zero-satoshi output, and nothing else", but our tx `f956585d…` also has a 325-sat change output. Probably means the *anchor output* holds nothing else — wording could be clearer. (Quote via helper's reading; re-check.) |

Resolved by testing: D2 → test 3 · D4 → T3 · D5 → test 11 · D6 → tests 10, 13.

---


## Timings

| Step | Time |
|---|---|
| Sign-up → first Record Anchor key | _tbd_ |
| Key → first successful call | _tbd_ |
| Write latency (`POST /write`, mainnet) | 1121 ms |
| Read latency (`GET /read`, mainnet) | 562–645 ms |
| Write → mined | under ~1 h (checked once, at ~1 h) |

## Usage check

No dashboard access, so usage was checked against the API's own counters.

- **Writes:** `usage.used` = 1 after our single anchor; still 1 after the repeat and UPPERCASE writes. ✅ matches.
- **Requests:** `X-RateLimit-Daily-Remaining` was 99,995 on break-test 4 = 100,000 − 4 earlier calls − test 4. ✅ matches `calls.log` exactly.
  - Counted: successful reads/writes, 404 reads, 400 validation errors.
  - Not counted (no header returned): 401 no-key / wrong-key / wrong-network.
  - Not counted: 429 rate-limited calls (99,986 before the 20-call burst → 99,980 after 5 successes + 1 check call).

Was unable to test the Record Anchor Dashboard
