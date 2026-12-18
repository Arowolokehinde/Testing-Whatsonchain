import { createClient } from './lib/api.mjs'

const client = createClient({ apiKey: 'not-a-real-key' })
try {
  await client.read('0'.repeat(64))
} catch (e) {
  console.log('Status:', e.status)
  console.log('Body:  ', e.body)
}
