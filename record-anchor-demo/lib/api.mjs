import { appendFileSync } from 'node:fs'

// Thrown when the API answers with an error status.
export class ApiError extends Error {
  constructor(status, body, retryAfter) {
    super(`API returned ${status}: ${body}`)
    this.status = status
    this.body = body
    this.retryAfter = retryAfter
  }
}

export function createClient({ apiKey, network = 'test', fetchImpl = fetch, logPath = 'calls.log' }) {
  if (!apiKey) {
    throw new Error('WOC_API_KEY is not set. Copy your Record Anchor key from app.whatsonchain.com, then run: export WOC_API_KEY=your_key')
  }
  const base = `https://api.whatsonchain.com/v1/bsv/${network}/hash`

  // Send one request, log it to calls.log (never the key), return status + body text.
  async function call(method, path, body) {
    const started = performance.now()
    const res = await fetchImpl(base + path, {
      method,
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    const ms = Math.round(performance.now() - started)
    appendFileSync(logPath, `${new Date().toISOString()} ${method} ${new URL(base + path).pathname} ${res.status} ${ms}ms\n`)
    if (!res.ok && !(res.status === 404 && text.includes('no anchor found'))) {
      throw new ApiError(res.status, text, res.headers.get('retry-after'))
    }
    return { status: res.status, text }
  }

  return {
    // Anchor a hash. Returns the API's response (txId, status, timestamp, ...).
    async write(hash, context) {
      const { text } = await call('POST', '/write', { hash, context })
      return JSON.parse(text)
    },
    // Look up an anchor by txId or hash. Returns null if there is no anchor.
    async read(id) {
      const { status, text } = await call('GET', `/read/${id}`)
      return status === 404 ? null : JSON.parse(text)
    },
  }
}
