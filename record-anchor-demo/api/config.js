import { createNetwork } from './_shared.js'

// Tells the page which network "Create your own anchor" will use, before anything is sent.
export function GET() {
  return Response.json({ createNetwork: createNetwork() })
}
