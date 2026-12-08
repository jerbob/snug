// A plan in a link: https://snug.jerbob.me/#plan=<the plan JSON, deflated, in base64url>.
// The part after # never reaches the server, so a link needs no storage and stays private.
// Hand-written links may also carry the JSON itself, URL-encoded: #plan=%7B...

export const SITE = 'https://snug.jerbob.me'

const squeeze = async (bytes: Uint8Array, s: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(s)).arrayBuffer())

export async function planLink(json: string, site = SITE): Promise<string> {
  const bytes = await squeeze(new TextEncoder().encode(json), new CompressionStream('deflate-raw'))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${site}/#plan=${b64}`
}

/** The plan JSON in a link's hash, or null when the hash holds no plan. Throws for a damaged link. */
export async function readLink(hash: string): Promise<string | null> {
  const v = hash.match(/^#plan=(.+)$/)?.[1]
  if (!v) return null
  if (/^(%7B|\{)/i.test(v)) return decodeURIComponent(v)
  const bin = atob(v.replace(/-/g, '+').replace(/_/g, '/'))
  return new TextDecoder().decode(await squeeze(Uint8Array.from(bin, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw')))
}
