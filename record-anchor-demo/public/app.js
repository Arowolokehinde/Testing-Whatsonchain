// ---- Fixed format + fingerprint (same rules as lib/canonical.mjs) ----

function canonicalize(value) {
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalize).join(',') + ']'
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalize(value[k])).join(',') + '}'
  }
  return JSON.stringify(value)
}

// SHA-256 of the text's UTF-8 bytes, using the browser's built-in crypto.
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

// ---- Sample invoices ----

// Total in cents from quantity × unit price, so the sample's maths is always right.
function computeTotal(invoice) {
  const cents = invoice.items.reduce((sum, item) => sum + Math.round(Number(item.quantity) * Number(item.unitPrice) * 100), 0)
  return Number.isNaN(cents) ? '' : (cents / 100).toFixed(2)
}

// A new made-up invoice: unique number and time, so it has never been anchored.
function newInvoice() {
  const now = new Date()
  const suffix = [...crypto.getRandomValues(new Uint8Array(2))].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()
  const invoice = {
    invoiceNumber: `INV-${now.toISOString().slice(0, 10).replaceAll('-', '')}-${suffix}`,
    issuedAt: now.toISOString(),
    seller: { name: 'Acme Widgets Ltd', address: '1 Example Street, London' },
    buyer: { name: 'Globex Trading', address: '99 Sample Road, Lagos' },
    items: [{ description: 'Blue widget', quantity: '10', unitPrice: '125.00' }],
    currency: 'USD',
    total: '',
  }
  invoice.total = computeTotal(invoice)
  return invoice
}

// ---- State ----
// `invoice` is the record (steps 1 to 6). Once it is anchored it is locked, and
// step 4 edits `edit`, a separate copy.

const $ = id => document.getElementById(id)
const LAST = 5
const state = {
  step: 1,
  invoice: null,
  receipt: null, // { invoice, canonical, hash, network, response, latestRead }
  onChain: null, // the hash read back from the chain in step 4
  edit: null,
  history: [],
  calls: [],
  busy: false,
  createNetwork: null, // where new anchors go, from the server
}

function startRun(invoice = newInvoice(), note = 'A brand-new, made-up invoice was generated for this run, so it has never been anchored before.') {
  Object.assign(state, { invoice, receipt: null, onChain: null, edit: null, history: [], recordNote: note })
  for (const id of ['anchorResult', 'verifyResult', 'history', 'receipt', 'fileResult']) $(id).replaceChildren()
  document.querySelectorAll('.js-verdict').forEach(el => el.replaceChildren())
  $('compareArea').hidden = true
  go(1)
}

// The run is kept in this browser, so a reload carries on where it left off.
// Only "Start again" or "Generate another invoice" begin a new run.
const STORE = 'record-anchor-demo:run'
const KEPT = ['step', 'invoice', 'receipt', 'onChain', 'edit', 'history', 'calls', 'recordNote']

function saveRun() {
  try {
    localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(KEPT.map(k => [k, state[k]]))))
  } catch {} // private windows can refuse storage; the page still works without it
}

function loadRun() {
  try {
    const run = JSON.parse(localStorage.getItem(STORE))
    return run?.invoice && run.step >= 1 && run.step <= LAST ? run : null
  } catch {
    return null
  }
}

// Can the user move on from this step?
function stepDone(step) {
  if (step === 1) return !record.dirty
  if (step === 2) return !!state.receipt
  if (step === 4) return !!state.onChain
  return true
}

// ---- Helpers ----

function escape(text) {
  return String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
}

function resultHtml(kind, title, detail = '') {
  return `<div class="result ${kind}"><strong>${title}</strong>${detail}</div>`
}

function result(target, kind, title, detail = '') {
  $(target).innerHTML = resultHtml(kind, title, detail)
}

// Steps 4 and 5 both show the two fingerprints and the verdict.
function showAll(selector, html) {
  document.querySelectorAll(selector).forEach(el => (el.innerHTML = html))
}

function networkName(network) {
  return network === 'main' ? 'mainnet' : 'testnet'
}

function money(amount, currency) {
  if (amount === '' || Number.isNaN(Number(amount))) return escape(amount || '—')
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(Number(amount))
  } catch {
    return escape(amount) // the currency field has been edited into something unknown
  }
}

function when(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return escape(iso)
  return `${date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' })} UTC`
}

function short(hash) {
  return `${hash.slice(0, 6)}…${hash.slice(-4)}`
}

// Show a fingerprint, marking characters that differ from another one.
function diffHash(hash, other) {
  return [...hash].map((c, i) => (c === other[i] ? c : `<mark>${c}</mark>`)).join('')
}

function txUrl(r) {
  return r.response.verifyUrl ?? `https://${r.network === 'main' ? '' : 'test.'}whatsonchain.com/tx/${r.response.txId}`
}

function txLink(r) {
  return `<a href="${escape(txUrl(r))}" target="_blank" rel="noopener" class="mono">${escape(r.response.txId)}</a>`
}

// Calls to our own /api functions, which add the API key on the server.
// Each one is recorded for "See the API calls", labelled with the WhatsOnChain call it makes.
async function api(label, path, options) {
  const started = performance.now()
  let status = 0
  let body
  try {
    const res = await fetch(path, options)
    status = res.status
    body = await res.json().catch(() => ({ error: `unreadable reply (${res.status})` }))
  } catch (e) {
    body = { error: `could not reach this site's server (${e.message})` }
  }
  const request = options?.body ? JSON.parse(options.body) : null
  state.calls.push({ label, request, status, ms: Math.round(performance.now() - started), body })
  renderCalls()
  return { ok: status >= 200 && status < 300, status, body }
}

function apiProblem({ status, body }) {
  if (!status) return '<p>This page could not reach its server. Check your connection, then retry.</p>'
  if (status === 502) return '<p>WhatsOnChain could not be reached just now. Nothing has changed; retry in a moment.</p>'
  const wait = body.retryAfter ? ` Try again in ${escape(body.retryAfter)} s.` : ''
  return `<p>The reply (HTTP ${status}) said: <span class="mono">${escape(body.error)}</span>.${wait}</p>`
}

// Run one API step at a time, with the page locked so nothing changes underneath it.
async function locked(fn) {
  if (state.busy) return
  state.busy = true
  renderNav()
  try {
    await fn()
  } finally {
    state.busy = false
    renderNav()
  }
}

// ---- Invoice forms with Save / Cancel ----

function fields(value, path = []) {
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => fields(v, [...path, k]))
  }
  return [[path, value]]
}

// Field names as people would say them. Anything not listed keeps its path.
const LABELS = {
  invoiceNumber: 'Invoice number',
  issuedAt: 'Issued at',
  issueDate: 'Issue date',
  'seller › name': 'Seller name',
  'seller › address': 'Seller address',
  'buyer › name': 'Buyer name',
  'buyer › address': 'Buyer address',
  'items › 0 › description': 'Item',
  'items › 0 › quantity': 'Quantity',
  'items › 0 › unitPrice': 'Unit price',
  currency: 'Currency',
  total: 'Total',
}

function labelFor(field) {
  return LABELS[field] ?? field
}

function setField(root, path, value) {
  const parent = path.slice(0, -1).reduce((o, k) => o[k], root)
  parent[path.at(-1)] = value
}

// Fields whose value differs between two versions of an invoice.
function changes(original, edited) {
  const before = new Map(fields(original).map(([p, v]) => [p.join(' › '), v]))
  return fields(edited)
    .filter(([p, v]) => before.get(p.join(' › ')) !== v)
    .map(([p, v]) => ({ field: p.join(' › '), from: before.get(p.join(' › ')), to: v }))
}

// A form over one invoice. Typing changes a draft; Save copies the draft back with `set`.
// Elements: <prefix>Form, <prefix>Save, <prefix>Cancel, <prefix>State.
function makeEditor(prefix, { get, set, autoTotal = () => false, locked = () => false, savedNote, onSave }) {
  let draft = null
  const editor = {
    dirty: false,
    render() {
      draft = structuredClone(get())
      const auto = autoTotal()
      $(`${prefix}Form`).replaceChildren(...fields(draft).map(([path, value]) => {
        const label = document.createElement('label')
        const input = document.createElement('input')
        label.textContent = labelFor(path.join(' › '))
        input.value = value
        input.dataset.field = path.join(' › ')
        input.readOnly = locked() || (auto && input.dataset.field === 'total')
        input.addEventListener('input', () => {
          setField(draft, path, input.value)
          if (auto) $(`${prefix}Form`).querySelector('[data-field="total"]').value = draft.total = computeTotal(draft)
          editor.mark()
        })
        label.append(input)
        return label
      }))
      editor.mark()
    },
    // Outline fields with unsaved edits and switch Save on or off.
    mark() {
      const unsaved = new Set(changes(get(), draft).map(c => c.field))
      $(`${prefix}Form`).querySelectorAll('input').forEach(i => i.classList.toggle('unsaved', unsaved.has(i.dataset.field)))
      editor.dirty = unsaved.size > 0
      $(`${prefix}State`).textContent = editor.dirty ? 'Unsaved changes. Press Save to use them.' : ''
      renderNav()
    },
  }
  $(`${prefix}Save`).addEventListener('click', () => {
    const edited = changes(get(), draft).map(c => c.field)
    set(structuredClone(draft))
    editor.render()
    $(`${prefix}State`).textContent = savedNote()
    onSave(edited)
  })
  $(`${prefix}Cancel`).addEventListener('click', () => editor.render())
  return editor
}

const record = makeEditor('record', {
  get: () => state.invoice,
  set: invoice => (state.invoice = invoice),
  autoTotal: () => true,
  locked: () => !!state.receipt,
  savedNote: () => '✓ Saved. This is the version that will be fingerprinted and anchored.',
  onSave: renderSummary,
})


// ---- Navigation ----

function go(step) {
  if (step !== state.step && $('progress').getBoundingClientRect().top < 0) $('progress').scrollIntoView({ behavior: 'smooth' })
  state.step = step
  document.querySelectorAll('section[data-step]').forEach(s => (s.hidden = Number(s.dataset.step) !== step))
  if (step === 1) renderRecord()
  if (step === 2) renderAnchorStep()
  if (step === 3) {
    renderReceipt()
    if (!state.receipt.latestRead?.blockHeight) refreshStatus()
  }
  if (step === 4) {
    if (state.onChain) showCompare()
    else check()
  }
  if (step === 5) compare()
  renderNav()
}

function renderNav() {
  saveRun()
  const { step, busy } = state
  $('back').hidden = step === 1
  $('back').disabled = busy
  $('next').textContent = step === LAST ? 'Start again with a new invoice' : 'Next →'
  $('next').disabled = busy || !stepDone(step)
  for (const id of ['regenerate', 'addCent', 'restore', 'anchorCopy', 'openReceipt']) $(id).disabled = busy
  $('recordSave').disabled = $('recordCancel').disabled = busy || !record.dirty
  $('progress').replaceChildren(...[...document.querySelectorAll('section[data-step]')].map(s => {
    const n = Number(s.dataset.step)
    const li = document.createElement('li')
    li.innerHTML = `${n} <span>${s.dataset.title}</span>`
    li.className = n === step ? 'current' : n < step ? 'done' : ''
    if (n < step) li.addEventListener('click', () => { if (!state.busy) go(n) })
    return li
  }))
}

$('back').addEventListener('click', () => go(state.step - 1))
$('next').addEventListener('click', () => (state.step === LAST ? startRun() : go(state.step + 1)))

// ---- Step 1: the record ----

// The saved invoice and its fingerprint. Both update when the form is saved.
async function renderSummary() {
  const invoice = state.invoice
  const item = invoice.items[0] ?? {}
  const text = canonicalize(invoice)
  const hash = await sha256Hex(text)
  if (invoice !== state.invoice) return // a newer save or run already started
  $('recordCanonical').textContent = text
  $('summary').innerHTML = `
    <dt>Invoice</dt><dd>${escape(invoice.invoiceNumber)}</dd>
    <dt>Buyer</dt><dd>${escape(invoice.buyer?.name)}</dd>
    <dt>Item</dt><dd>${escape(item.description)} × ${escape(item.quantity)} at ${money(item.unitPrice, invoice.currency)}</dd>
    <dt>Total</dt><dd><b>${money(invoice.total, invoice.currency)}</b></dd>
    <dt>Fingerprint</dt><dd class="mono">${hash}</dd>`
}

function renderRecord() {
  $('recordIntro').textContent = state.receipt
    ? 'This record is anchored, so it is locked. Edit a copy of it in step 4.'
    : `${state.recordNote} Open “Edit the invoice” to change it, then press Save.`
  $('recordButtons').hidden = !!state.receipt
  renderSummary()
  record.render()
  $('recordState').textContent = ''
}

$('regenerate').addEventListener('click', () => {
  if (!state.busy) startRun()
})

// ---- Step 2: anchor ----

async function renderAnchorStep() {
  const network = state.receipt?.network ?? state.createNetwork
  $('networkLine').innerHTML = !network
    ? '<span class="badge main">network unknown</span> This site\'s server could not be reached, so anchoring is switched off.'
    : `<span class="badge ${network}">${networkName(network)}</span> ${network === 'main'
      ? 'Anchoring creates a real BSV transaction and uses 1 of this account\'s daily writes.'
      : 'Anchoring creates a test transaction with no real value.'}`
  const hash = state.receipt?.hash ?? await sha256Hex(canonicalize(state.invoice))
  $('payload').textContent = JSON.stringify({ hash }, null, 2)
  $('anchor').hidden = !!state.receipt
  $('anchor').disabled = !state.createNetwork
  if (state.receipt) renderAnchored()
}

function renderAnchored() {
  result('anchorResult', 'ok', 'Anchored ✅',
    `<p>The fingerprint is now in BSV transaction ${txLink(state.receipt)}.</p>` +
    (state.receipt.latestRead?.blockHeight
      ? `<p>Status: <b>mined</b> in block ${escape(state.receipt.latestRead.blockHeight)}.</p>`
      : `<p>Status: <b>${escape(state.receipt.response.status)}</b>: on the network now, in a block in about 10 minutes.</p>`))
}

$('anchor').addEventListener('click', () => locked(async () => {
  // One copy, taken before sending: the hash, receipt and download all come from it.
  const invoice = structuredClone(state.invoice)
  const canonical = canonicalize(invoice)
  const hash = await sha256Hex(canonical)
  const network = state.createNetwork
  $('anchor').disabled = true
  $('anchor').textContent = 'Anchoring…'
  result('anchorResult', 'info', 'Anchoring…', `<p>Sending only the fingerprint to the Record Anchor API on ${networkName(network)}.</p>`)
  const reply = await api(`POST /v1/bsv/${network}/hash/write`, '/api/anchor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hash }),
  })
  $('anchor').disabled = false
  $('anchor').textContent = 'Anchor on chain'
  if (!reply.ok) return result('anchorResult', 'bad', 'Anchoring failed', apiProblem(reply))

  const { network: anchoredOn, ...response } = reply.body
  state.receipt = { invoice, canonical, hash, network: anchoredOn ?? network, response, latestRead: null }
  $('anchor').hidden = true
  renderAnchored()
}))

// ---- Step 3: receipt ----

function renderReceipt(note = 'Usually about 10 minutes.') {
  const r = state.receipt
  const latest = r.latestRead ?? r.response
  const status = latest.blockHeight
    ? `<span class="pill ok">Mined · block ${escape(latest.blockHeight)}</span>`
    : `<span class="pill wait">${escape(latest.status)} · waiting for a block</span><span class="hint">${note} <button class="small secondary" id="recheck">Check again</button></span>`
  $('receipt').innerHTML = `<dl>
    <dt>Invoice</dt><dd>${escape(r.invoice.invoiceNumber)}</dd>
    <dt>Network</dt><dd>${networkName(r.network)}</dd>
    <dt>Transaction ID</dt><dd>${txLink(r)}<span class="hint">Locates the anchor on the chain.</span></dd>
    <dt>Fingerprint</dt><dd><span class="mono">${escape(r.hash)}</span><span class="hint">Identifies the invoice contents.</span></dd>
    <dt>Anchored at</dt><dd>${when(r.response.timestamp)}</dd>
    <dt>Status</dt><dd>${status}${latest.beef ? '<span class="hint">Proof (BEEF) saved in the receipt.</span>' : ''}</dd>
  </dl>`
  $('follow').innerHTML = `
    <li><b>Request.</b> The page sent <span class="mono">{ "hash": "${escape(r.hash)}" }</span> and nothing else.</li>
    <li><b>Response.</b> The API answered with the same hash and transaction ID <span class="mono">${escape(r.response.txId)}</span>.</li>
    <li><b>Explorer.</b> <a href="${escape(txUrl(r))}" target="_blank" rel="noopener">Open the transaction on WhatsOnChain</a>. Under <b>Scripts</b>, the last value in <b>output 1</b> is the same hash. The output is <span class="mono">OP_FALSE OP_RETURN "BHA1" &lt;hash&gt;</span>: no invoice data and no account details.</li>
    <li>The <b>transaction ID</b> tells you where the anchor is. The <b>hash</b> tells you which invoice contents it vouches for.</li>`
  $('recheck')?.addEventListener('click', refreshStatus)
}

// Read the anchor by its transaction ID. Keeps the newest status and, once mined, the proof with the receipt.
async function readAnchor() {
  const r = state.receipt
  const reply = await api(`GET /v1/bsv/${r.network}/hash/read/${short(r.response.txId)}`,
    `/api/read?id=${encodeURIComponent(r.response.txId)}&network=${encodeURIComponent(r.network)}`)
  if (reply.ok) r.latestRead = reply.body
  return reply
}

// Until the anchor is in a block, step 3 asks again each time it opens, or when "Check again" is pressed.
function refreshStatus() {
  return locked(async () => {
    renderReceipt('Checking the status…')
    const reply = await readAnchor()
    renderReceipt(reply.ok ? 'Not in a block yet. Usually about 10 minutes.' : 'Could not check the status just now.')
  })
}

function renderCalls() {
  // The proof (BEEF) runs to hundreds of characters, so it is cut short to keep the log readable.
  const trim = (key, value) => (typeof value === 'string' && value.length > 300 ? `${value.slice(0, 40)}… (${value.length} characters)` : value)
  $('calls').innerHTML = state.calls.slice(-6).reverse().map(c => `
    <p class="label">${escape(c.label)} → ${c.status ? `HTTP ${c.status}` : 'no reply'} in ${c.ms} ms</p>
    <pre class="mono">${c.request ? `request  ${escape(JSON.stringify(c.request))}\n` : ''}response ${escape(JSON.stringify(c.body, trim, 2))}</pre>`).join('')
}

$('download').addEventListener('click', () => {
  const file = new Blob([JSON.stringify(state.receipt, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = `${state.receipt.invoice.invoiceNumber}.anchor.json`
  a.click()
  URL.revokeObjectURL(a.href)
})

// Reopen a receipt downloaded from this page and verify it against the chain in step 4.
function receiptProblem(r) {
  if (!r || typeof r.invoice !== 'object' || r.invoice === null) return 'This file has no invoice in it. Use a receipt downloaded from this page.'
  if (!/^[0-9a-f]{64}$/i.test(r.hash ?? '')) return 'The file has no 64-character fingerprint.'
  if (!/^[0-9a-f]{64}$/i.test(r.response?.txId ?? '')) return 'The file has no transaction ID.'
  if (!['main', 'test'].includes(r.network ?? 'main')) return `Unknown network "${r.network}".`
}

$('openReceipt').addEventListener('click', () => $('openFile').click())

$('openFile').addEventListener('change', async () => {
  const file = $('openFile').files[0]
  $('openFile').value = ''
  if (!file || state.busy) return
  let r
  try {
    r = JSON.parse(await file.text())
  } catch {
    return result('fileResult', 'bad', 'Not a receipt', '<p>That file is not JSON.</p>')
  }
  const problem = receiptProblem(r)
  if (problem) return result('fileResult', 'bad', 'Not a receipt', `<p>${escape(problem)}</p>`)
  startRun(structuredClone(r.invoice), `Opened from ${file.name}.`)
  state.receipt = { ...r, network: r.network ?? 'main' }
  go(4)
})

// ---- Step 4: read the anchor once, then edit and compare as you type (no more API calls) ----

// Read the anchor back from the chain. Runs by itself the first time step 4 opens.
function check() {
  return locked(async () => {
    $('compareArea').hidden = true
    result('verifyResult', 'info', 'Reading the anchor…', '<p>Fetching the fingerprint from WhatsOnChain by its transaction ID.</p>')
    const reply = await readAnchor()
    if (!reply.ok) {
      state.onChain = null
      result('verifyResult', 'bad', 'Could not read the anchor', `${apiProblem(reply)}<button id="retry">Retry</button>`)
      $('retry').addEventListener('click', check)
      return
    }

    state.onChain = reply.body.hash.toLowerCase()
    await showCompare()
  })
}

async function showCompare() {
  await renderVerified()
  $('compareArea').hidden = false
  if (!state.edit) return startCompare()
  renderCopyForm()
  compare()
}

async function renderVerified() {
  const read = state.receipt.latestRead
  const hash = await sha256Hex(canonicalize(state.receipt.invoice))
  const where = read.blockHeight ? `mined in block ${escape(read.blockHeight)}` : 'waiting for a block'
  const proof = read.beef ? ' Proof saved to the receipt (download it in step 3).' : ''
  if (state.onChain === hash) {
    result('verifyResult', 'ok', '✅ Anchor found on the chain',
      `<p>${when(read.timestamp)} · ${where}.${proof}</p>`)
  } else {
    result('verifyResult', 'bad', '❌ The chain holds a different fingerprint',
      `<p>The invoice in this receipt has been changed since it was anchored.</p>`)
  }
}

function describe({ field, from, to }) {
  if (field === 'total') return `The total went from <b>${money(from, state.edit.currency)}</b> to <b>${money(to, state.edit.currency)}</b>.`
  return `<b>${escape(labelFor(field))}</b> went from <span class="val">${escape(from)}</span> to <span class="val">${escape(to)}</span>.`
}

function startCompare() {
  state.edit = structuredClone(state.receipt.invoice)
  state.history = []
  renderCopyForm()
  compare('Open invoice')
}

// The copy's fields. Every keystroke is compared straight away; there is no Save here.
function renderCopyForm() {
  $('copyForm').replaceChildren(...fields(state.edit).map(([path, value]) => {
    const label = document.createElement('label')
    const input = document.createElement('input')
    label.textContent = labelFor(path.join(' › '))
    input.value = value
    input.dataset.field = path.join(' › ')
    input.addEventListener('input', () => {
      setField(state.edit, path, input.value)
      compare(`Edit ${labelFor(input.dataset.field).toLowerCase()}`, true)
    })
    label.append(input)
    return label
  }))
}

let compareRun = 0
async function compare(action, merge = false) {
  const run = ++compareRun
  const hash = await sha256Hex(canonicalize(state.edit))
  if (run !== compareRun) return // a newer keystroke already started
  const anchored = state.onChain
  if (action) {
    const row = { action, hash, match: hash === anchored }
    // Typing in one field updates its row instead of adding one per keystroke.
    if (merge && state.history.at(-1)?.action === action) state.history[state.history.length - 1] = row
    else state.history.push(row)
  }
  saveRun()

  showAll('.js-anchored', escape(anchored))
  showAll('.js-current', diffHash(hash, anchored))
  const list = changes(state.receipt.invoice, state.edit)
  $('livebar').className = `livebar ${hash === anchored ? 'ok' : 'changed'}`
  $('livebar').innerHTML = hash === anchored
    ? '<b>Match</b> <span>Same fingerprint as the chain</span>'
    : `<b>Changed</b> <span class="mono">${short(hash)}</span> <span>≠ chain ${short(anchored)}</span>`
  if (hash === anchored) {
    showAll('.js-verdict', resultHtml('ok', 'Match', '<p>Your copy is exactly the invoice that was anchored.</p>'))
  } else {
    const differ = [...hash].filter((c, i) => c !== anchored[i]).length
    showAll('.js-verdict', resultHtml('changed', 'Changed',
      `<p>${list.map(describe).join(' ') || 'Your copy differs from the anchored invoice.'}</p>
      <p>${differ} of 64 characters of the fingerprint changed, so this copy cannot pass as the original.</p>`))
  }

  $('history').innerHTML = `<table>
    <thead><tr><th>Action</th><th>Anchored hash</th><th>Current hash</th><th>Result</th></tr></thead>
    <tbody>${state.history.slice(-8).map(r => `<tr>
      <td>${escape(r.action)}</td>
      <td class="mono">${short(anchored)}</td>
      <td class="mono">${short(r.hash)}</td>
      <td class="${r.match ? 'match' : 'diff'}">${r.match ? 'Match' : 'Changed'}</td>
    </tr>`).join('')}</tbody>
  </table>`

  const changed = new Set(list.map(c => c.field))
  $('copyForm').querySelectorAll('input').forEach(i => i.classList.toggle('changed', changed.has(i.dataset.field)))
}

// The live bar only shows once the full result above has scrolled out of view.
new IntersectionObserver(([entry]) => ($('livebar').dataset.away = entry.isIntersecting))
  .observe(document.querySelector('section[data-step="4"] .js-verdict'))

// ---- Step 5: the one-cent test and the history (no API calls) ----

$('addCent').addEventListener('click', () => {
  const total = Number(state.edit.total)
  const base = Number.isNaN(total) ? Number(state.receipt.invoice.total) : total
  state.edit.total = ((Math.round(base * 100) + 1) / 100).toFixed(2)
  renderCopyForm()
  compare('Add 1¢')
})

$('restore').addEventListener('click', () => {
  state.edit = structuredClone(state.receipt.invoice)
  renderCopyForm()
  compare('Restore original')
})

$('anchorCopy').addEventListener('click', () => {
  if (state.busy) return
  startRun(structuredClone(state.edit), 'Your edited copy from the last run. Anchoring it gives it its own transaction; the earlier anchor stays as it was.')
})

// ---- Start ----

const config = await fetch('/api/config').then(res => res.json()).catch(() => null)
state.createNetwork = config?.createNetwork ?? null
const saved = loadRun()
if (saved) {
  Object.assign(state, saved)
  renderCalls()
  go(saved.step)
} else {
  startRun()
}
