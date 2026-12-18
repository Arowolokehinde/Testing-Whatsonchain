import { existsSync, readFileSync, appendFileSync } from 'node:fs'

// Try bad requests on purpose and print exactly what the API answers.
if (existsSync('.env')) process.loadEnvFile()
const key = process.env.WOC_API_KEY
const network = process.env.WOC_NETWORK || 'test'
const otherNetwork = network === 'main' ? 'test' : 'main'
const { hash, response } = JSON.parse(readFileSync('invoice.anchor.json', 'utf8'))
const context = response.context

async function attempt(name, { net = network, method = 'POST', path = '/write', body, apiKey = key, quiet = false }) {
  const headers = { 'Content-Type': 'application/json' }
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`
  const url = `https://api.whatsonchain.com/v1/bsv/${net}/hash${path}`
  const started = performance.now()
  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  })
  const text = await res.text()
  const ms = Math.round(performance.now() - started)
  appendFileSync('calls.log', `${new Date().toISOString()} ${method} ${new URL(url).pathname} ${res.status} ${ms}ms [break: ${name}]\n`)
  if (!quiet) {
    console.log(`\n## ${name}`)
    console.log(`${res.status} ${text}`)
    const retry = res.headers.get('retry-after')
    if (retry) console.log('Retry-After:', retry)
    const daily = res.headers.get('x-ratelimit-daily-remaining')
    if (daily) console.log('Requests left today:', daily)
  }
  return { status: res.status, text }
}

await attempt('1. No API key', { method: 'GET', path: `/read/${response.txId}`, apiKey: null })
await attempt('2. Wrong API key', { method: 'GET', path: `/read/${response.txId}`, apiKey: 'not-a-real-key' })
await attempt(`3. Right key, wrong network (${otherNetwork})`, { net: otherNetwork, method: 'GET', path: `/read/${response.txId}` })
await attempt('4. Hash too short', { body: { hash: 'abc123' } })
await attempt('5. Hash not hex', { body: { hash: 'z'.repeat(64) } })
await attempt('6. Missing hash field', { body: { context: 'no-hash' } })
await attempt('7. Unknown extra field', { body: { hash, context, colour: 'blue' } })
await attempt('8. Body is not JSON', { body: 'this is not json' })
await attempt('9. Context over 256 bytes', { body: { hash, context: 'x'.repeat(300) } })
await attempt('10. Read with a malformed id', { method: 'GET', path: '/read/abc' })
await attempt('11. Repeat write, same hash + same context (should be free, same txId)', { body: { hash, context } })
await attempt('12. Same hash, different context (409 expected)', { body: { hash, context: 'some-other-label' } })
await attempt('13. Same hash in UPPERCASE (may use 1 write)', { body: { hash: hash.toUpperCase(), context } })

// 14. Burst: 20 reads at once to hit the per-second limit.
const burst = await Promise.all(
  Array.from({ length: 20 }, () => attempt('14. burst', { method: 'GET', path: `/read/${response.txId}`, quiet: true })),
)
const counts = {}
for (const r of burst) counts[r.status] = (counts[r.status] || 0) + 1
console.log('\n## 14. 20 reads at once')
console.log('Status counts:', counts)
const limited = burst.find(r => r.status === 429)
if (limited) console.log('429 body:', limited.text.slice(0, 300))
