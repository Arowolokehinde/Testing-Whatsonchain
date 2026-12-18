import { createHash } from 'node:crypto'

// Write a value in one fixed format: keys sorted A→Z, no spaces.
// The same data always produces the same text, so the same hash.
export function canonicalize(value) {
  if (Array.isArray(value)) {
    return '[' + value.map(canonicalize).join(',') + ']'
  }
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalize(value[k])).join(',') + '}'
  }
  return JSON.stringify(value)
}

// SHA-256 of the text's UTF-8 bytes, as 64 lowercase hex characters.
export function sha256Hex(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

// Canonicalise, then hash. This is the record's fingerprint.
export function hashRecord(record) {
  return sha256Hex(canonicalize(record))
}
