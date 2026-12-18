import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { canonicalize, hashRecord } from './lib/canonical.mjs'
import { createClient, ApiError } from './lib/api.mjs'

// Load WOC_API_KEY / WOC_NETWORK from .env if the file exists.
if (existsSync('.env')) process.loadEnvFile()
const RECORD = 'invoice.json'
const ANCHOR = 'invoice.anchor.json'
const network = process.env.WOC_NETWORK || 'test'

function loadJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function loadAnchor() {
  if (!existsSync(ANCHOR)) {
    throw new Error(`No anchor saved yet. Run "node anchor.mjs anchor" first.`)
  }
  return loadJson(ANCHOR)
}

function saveAnchor(data) {
  writeFileSync(ANCHOR, JSON.stringify(data, null, 2) + '\n')
}

// 1. Hash the invoice and send only the hash to the API. Save the reply.
async function anchor(client) {
  const record = loadJson(RECORD)
  const hash = hashRecord(record)
  console.log('Fingerprint:', hash)

  const response = await client.write(hash, `invoice-${record.invoiceNumber}`)
  saveAnchor({ hash, canonical: canonicalize(record), network, response })

  console.log('Anchored ✅')
  console.log('  txId:     ', response.txId)
  console.log('  status:   ', response.status)
  console.log('  explorer: ', response.verifyUrl)
  console.log(`  saved to   ${ANCHOR}`)
}

// 2. Re-hash the invoice as it is now and compare it with the anchor.
async function verify(client) {
  const saved = loadAnchor()
  const hash = hashRecord(loadJson(RECORD))
  const onChain = await client.read(saved.response.txId)

  saved.latestRead = onChain
  saveAnchor(saved)

  console.log('Invoice now hashes to:', hash)
  console.log('Anchor holds:         ', onChain ? onChain.hash : '(no anchor found)')
  if (onChain && onChain.hash.toLowerCase() === hash) {
    console.log('✅ MATCH: the invoice is unchanged since it was anchored.')
    console.log('  anchored at:', onChain.timestamp, '| status:', onChain.status)
    if (onChain.blockHeight) console.log('  in block:   ', onChain.blockHeight, '(BEEF proof saved)')
  } else {
    console.log('❌ MISMATCH: the invoice has changed since it was anchored.')
    process.exitCode = 1
  }
}

// 3. Change one character in a copy of the invoice and show the proof fails.
async function tamper(client) {
  const saved = loadAnchor()
  const original = loadJson(RECORD)
  const tampered = { ...original, total: '1250.01' }
  const hash = hashRecord(tampered)
  const found = await client.read(hash)

  console.log(`Changed total: ${original.total} → ${tampered.total}`)
  console.log('Anchored hash:', saved.hash)
  console.log('Tampered hash:', hash)
  if (hash !== saved.hash && !found) {
    console.log('❌ MISMATCH: the edited invoice does not match the anchor,')
    console.log('   and no anchor exists for it. Tampering detected.')
  } else {
    console.log('⚠️  Unexpected: the tampered invoice still matches an anchor.')
    process.exitCode = 1
  }
}

const commands = { anchor, verify, tamper }
const command = commands[process.argv[2]]

if (!command) {
  console.log('Usage: node anchor.mjs <anchor|verify|tamper>')
  process.exitCode = 1
} else {
  try {
    await command(createClient({ apiKey: process.env.WOC_API_KEY, network }))
  } catch (e) {
    if (e instanceof ApiError) {
      console.error(`API error ${e.status}: ${e.body}`)
      if (e.retryAfter) console.error(`Retry after ${e.retryAfter} seconds.`)
    } else {
      console.error(e.message)
    }
    process.exitCode = 1
  }
}
