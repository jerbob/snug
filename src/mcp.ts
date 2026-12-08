// A small MCP server (Model Context Protocol) at https://snug.jerbob.me/mcp, for AI apps such as Claude and ChatGPT.
// Streamable HTTP without sessions: each POST holds one JSON-RPC message, and each answer is plain JSON.
// ponytail: tools only, no streaming or sessions. Use an MCP library if Snug needs prompts, resources or long tasks.
import format from '../public/llms.txt?raw'
import { DEFAULT_SHELF, parseSizes } from './core/data'
import { planLink } from './core/link'
import { readPlan, type TextPlan } from './core/text'

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

const TOOLS = [
  {
    name: 'snug_plan_format',
    description: 'How to write a Snug plan: the JSON format for games, box sizes, shelves and cubes. Read it before make_snug_link.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'get_bgg_collection',
    description: 'The board games that a BoardGameGeek user owns, with box sizes in cm where BGG has them. Use the sizes in a Snug plan.',
    inputSchema: { type: 'object', properties: { username: { type: 'string', description: 'The BoardGameGeek username.' } }, required: ['username'] },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'make_snug_link',
    description: 'Checks a Snug plan and returns a link that opens it in Snug (https://snug.jerbob.me). Give the link to the person: Snug plans where each box goes, and they can change it. Call snug_plan_format first for the format.',
    inputSchema: { type: 'object', properties: { plan: { type: 'object', description: 'The Snug plan, as snug_plan_format describes.' } }, required: ['plan'] },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
]

type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method?: string; params?: Record<string, unknown> }
const text = (t: string, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError } : {}) })

async function call(name: string, args: Record<string, unknown>, bgg: (user: string) => Promise<{ tsv: string; missing: string[] }>) {
  if (name === 'snug_plan_format') return text(format)
  if (name === 'get_bgg_collection') {
    const c = await bgg(String(args.username ?? '').trim())
    const games = parseSizes(c.tsv)
    const nameOf = new Map(games.map((g) => [g.id, g.name]))
    return text(JSON.stringify({
      games: games.map((g) => ({ name: g.name, size: g.dims.map((v) => Math.round(v * 10) / 10), bggId: g.id, ...(g.baseId && nameOf.has(g.baseId) ? { expands: nameOf.get(g.baseId) } : {}) })),
      noSizeOnBgg: c.missing,
    }))
  }
  if (name === 'make_snug_link') {
    const plan = JSON.stringify(args.plan as TextPlan)
    if (!plan || plan.length > 300_000) return text('The plan is missing or too large.', true)
    // Games with no size are fine: Snug matches them by name in the person's browser.
    try { readPlan(plan, [], DEFAULT_SHELF) } catch (e) { if (!/no game with a box size/.test((e as Error).message)) return text((e as Error).message, true) }
    return text(`Open this link to see the plan in Snug: ${await planLink(plan)}`)
  }
  throw new Error(`There is no tool "${name}".`)
}

export async function mcp(req: Request, bgg: (user: string) => Promise<{ tsv: string; missing: string[] }>): Promise<Response> {
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  // No server-sent events: a GET for an event stream gets 405, as the protocol allows.
  if (req.method !== 'POST') return new Response('Snug MCP server. Send JSON-RPC with POST.', { status: 405, headers: { allow: 'POST' } })
  const msg = (await req.json().catch(() => null)) as Rpc | null
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return answer({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Send one JSON-RPC message.' } }, 400)
  // Notifications and responses need no answer.
  if (msg.id === undefined) return new Response(null, { status: 202 })
  const ok = (result: unknown) => answer({ jsonrpc: '2.0', id: msg.id, result })
  const fail = (code: number, message: string) => answer({ jsonrpc: '2.0', id: msg.id, error: { code, message } })
  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion ?? '')
      return ok({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'snug', title: 'Snug: board game shelf planner', version: '1.0.0' },
        instructions: 'Snug plans board game shelves. To turn a photo or list of games into a plan: read snug_plan_format, get box sizes with get_bgg_collection if the person has a BGG username, then call make_snug_link and give the person the link.',
      })
    }
    case 'ping': return ok({})
    case 'tools/list': return ok({ tools: TOOLS })
    case 'tools/call': {
      const name = String(msg.params?.name ?? '')
      if (!TOOLS.some((t) => t.name === name)) return fail(-32602, `There is no tool "${name}".`)
      try { return ok(await call(name, (msg.params?.arguments ?? {}) as Record<string, unknown>, bgg)) }
      catch (e) { return ok(text(e instanceof Error ? e.message : String(e), true)) }
    }
    default: return fail(-32601, `Snug does not know the method "${msg.method}".`)
  }
}
