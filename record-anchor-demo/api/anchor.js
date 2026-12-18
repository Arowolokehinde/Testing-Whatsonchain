import { client, createNetwork, checkVisitor, checkDailyCap, recordUsage, errorResponse } from './_shared.js'

// The page sends only { hash }. The invoice itself never reaches this server.
export async function POST(request) {
  try {
    checkVisitor(request, 'write')
    checkDailyCap()
    const { hash } = await request.json()
    const network = createNetwork()
    const reply = await client(network).write(hash)
    recordUsage(reply)
    return Response.json({ ...reply, network })
  } catch (e) {
    return errorResponse(e)
  }
}
