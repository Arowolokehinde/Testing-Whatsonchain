import { client, createNetwork, checkVisitor, errorResponse } from './_shared.js'

// Look up an anchor by txId or hash: /api/read?id=<64 hex>&network=<main|test>
export async function GET(request) {
  try {
    checkVisitor(request, 'read')
    const params = new URL(request.url).searchParams
    const network = params.get('network') || createNetwork()
    const record = await client(network).read(params.get('id'))
    if (!record) return Response.json({ error: `no anchor found for that id on ${network}net` }, { status: 404 })
    return Response.json(record)
  } catch (e) {
    return errorResponse(e)
  }
}
