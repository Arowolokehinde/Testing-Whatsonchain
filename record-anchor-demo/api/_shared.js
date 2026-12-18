import { createClient, ApiError } from '../lib/api.mjs'

// One key per network. WOC_API_KEY is the key for WOC_NETWORK; WOC_TEST_API_KEY adds a testnet key.
function keyFor(network) {
  if (network === (process.env.WOC_NETWORK || 'test')) return process.env.WOC_API_KEY
  if (network === 'test') return process.env.WOC_TEST_API_KEY
}

// New anchors go to testnet whenever a testnet key is set.
export function createNetwork() {
  return keyFor('test') ? 'test' : process.env.WOC_NETWORK || 'test'
}

// A client using the key stored in Vercel's environment settings.
export function client(network) {
  if (!['main', 'test'].includes(network) || !keyFor(network)) {
    throw new ApiError(400, `this demo has no API key for the "${network}" network`)
  }
  return createClient({
    apiKey: keyFor(network),
    network,
    logPath: '/tmp/calls.log', // Vercel only lets functions write to /tmp
  })
}

// ---- Demo limits ----
// Kept in this server instance's memory, so they are best effort: a cold start resets them.

const PER_VISITOR = { read: { max: 30, minutes: 1 }, write: { max: 5, minutes: 60 } }
const DAILY_WRITE_CAP = Number(process.env.DAILY_WRITE_CAP || 20)
const hits = new Map()
let usage = { day: '', used: 0 } // the write count WhatsOnChain last reported for today

export function checkVisitor(request, kind) {
  const visitor = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
  const { max, minutes } = PER_VISITOR[kind]
  const now = Date.now()
  const recent = (hits.get(`${kind}:${visitor}`) || []).filter(t => now - t < minutes * 60_000)
  if (recent.length >= max) {
    const wait = Math.ceil((recent[0] + minutes * 60_000 - now) / 1000)
    throw new ApiError(429, `demo limit: at most ${max} ${kind}s per ${minutes === 1 ? 'minute' : `${minutes} minutes`} for each visitor`, wait)
  }
  recent.push(now)
  hits.set(`${kind}:${visitor}`, recent)
}

export function checkDailyCap() {
  const today = new Date().toISOString().slice(0, 10)
  if (usage.day === today && usage.used >= DAILY_WRITE_CAP) {
    throw new ApiError(429, `demo limit: ${DAILY_WRITE_CAP} new anchors a day, reached for today. "Try an example" still works and needs no new anchor`)
  }
}

export function recordUsage(response) {
  const today = new Date().toISOString().slice(0, 10)
  const before = usage.day === today ? usage.used : 0
  usage = { day: today, used: response.usage?.used ?? before + 1 }
}

// Turn any failure into a JSON reply the page can show as-is.
export function errorResponse(e) {
  if (e instanceof ApiError) {
    return Response.json({ error: e.body, retryAfter: e.retryAfter }, { status: e.status })
  }
  if (e instanceof TypeError && e.message === 'fetch failed') {
    return Response.json({ error: 'this site could not reach WhatsOnChain' }, { status: 502 })
  }
  return Response.json({ error: e.message }, { status: 500 })
}
