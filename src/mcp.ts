// A small MCP server (Model Context Protocol) at https://snug.jerbob.me/mcp, for AI apps such as Claude and ChatGPT.
// Streamable HTTP without sessions: each POST holds one JSON-RPC message, and each answer is plain JSON.
// ponytail: tools only, no streaming or sessions. Use an MCP library if Snug needs prompts, resources or long tasks.
import format from "../public/llms.txt?raw";
import { DEFAULT_SHELF, parseSizes } from "./core/data";
import {
  cm,
  type Known,
  type Lookup,
  planLink,
  readLink,
  same,
} from "./core/link";
import { readPlan, type TextPlan } from "./core/text";
import type { Found } from "./worker";

/** BGG lookups, with the Worker's cache and limits. */
export interface Bgg {
  collection(user: string): Promise<{ tsv: string; missing: string[] }>;
  sizes(names: string[]): Promise<Found[]>;
  known: Lookup;
  lookup(
    names: string[],
    ids: string[],
  ): Promise<{
    found: Record<string, string | null>;
    things: Known[];
    short: boolean;
  }>;
}

/** Names that find_box_sizes takes at once: each new name costs about 2 requests to BGG. */
const MAX_NAMES = 10;
/** Games that make_snug_link looks up on BGG in one call. */
const MAX_LOOKUP = 150;

const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const TOOLS = [
  {
    name: "snug_plan_format",
    title: "Snug plan format",
    description:
      "How to write a Snug plan: the JSON format for games, box sizes, shelves and cubes.",
    inputSchema: { type: "object", properties: {} },
    annotations: {
      title: "Snug plan format",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "get_bgg_collection",
    title: "Read a BGG collection",
    description:
      "The board games that a BoardGameGeek user owns, with box sizes in cm where BGG has them, one tab-separated line per game. Needs the BGG username of a person with a BGG account.",
    inputSchema: {
      type: "object",
      properties: {
        username: {
          type: "string",
          description: "The BoardGameGeek username.",
        },
      },
      required: ["username"],
    },
    annotations: {
      title: "Read a BGG collection",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
  {
    name: "find_box_sizes",
    title: "Find box sizes",
    description: `Box sizes in cm for board games by name, from BoardGameGeek. No BGG account needed. At most ${MAX_NAMES} names a call. Works best with the full name on the box. A game that BGG has no size for comes back without one.`,
    inputSchema: {
      type: "object",
      properties: {
        names: {
          type: "array",
          items: { type: "string" },
          maxItems: MAX_NAMES,
          description: 'Game names, such as "Wingspan".',
        },
      },
      required: ["names"],
    },
    annotations: {
      title: "Find box sizes",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
  {
    name: "make_snug_link",
    title: "Make a Snug link",
    description:
      "Checks a Snug plan and returns a link that opens it in Snug (https://snug.jerbob.me). The plan uses the Snug plan format. Snug finds each game on BoardGameGeek by its bggId or name, and uses the box size from BGG. In Snug, the person sees where each box goes, and can change the plan.",
    inputSchema: {
      type: "object",
      properties: {
        plan: {
          type: "object",
          description: "The Snug plan, as JSON in the Snug plan format.",
        },
      },
      required: ["plan"],
    },
    annotations: {
      title: "Make a Snug link",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "check_snug_link",
    title: "Check a Snug link",
    description:
      "Opens a Snug link the way Snug does, and says whether it works and which games it holds. Call it with the exact link that you will give the person.",
    inputSchema: {
      type: "object",
      properties: {
        link: { type: "string", description: "The whole Snug link." },
      },
      required: ["link"],
    },
    annotations: {
      title: "Check a Snug link",
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
  },
];

type Rpc = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};
const text = (t: string, isError = false) => ({
  content: [{ type: "text", text: t }],
  ...(isError ? { isError } : {}),
});

async function call(name: string, args: Record<string, unknown>, bgg: Bgg) {
  if (name === "snug_plan_format") return text(format);
  if (name === "get_bgg_collection") {
    const c = await bgg.collection(String(args.username ?? "").trim());
    const games = parseSizes(c.tsv);
    const nameOf = new Map(games.map((g) => [g.id, g.name]));
    // One short line per game, to keep the answer small: name, size in cm, BGG id, and the base game of an expansion.
    const lines = games.map((g) =>
      [
        g.name,
        g.dims.map((v) => Math.round(v * 10) / 10).join("x"),
        g.id,
        g.baseId && nameOf.has(g.baseId) ? nameOf.get(g.baseId) : "",
      ]
        .join("\t")
        .trimEnd(),
    );
    return text(
      `${games.length} games. Columns: name, size in cm, bggId, expands (the base game).\n${lines.join("\n")}` +
        (c.missing.length
          ? `\n\nBGG has no box size for: ${c.missing.join("; ")}`
          : ""),
    );
  }
  if (name === "find_box_sizes") {
    const names = [
      ...new Set(
        (Array.isArray(args.names) ? args.names : [])
          .map((n) => String(n).trim().slice(0, 120))
          .filter(Boolean),
      ),
    ];
    if (!names.length) return text("Give at least one game name.", true);
    if (names.length > MAX_NAMES)
      return text(
        `At most ${MAX_NAMES} names a call. Call find_box_sizes again for the rest.`,
        true,
      );
    const inch = (s: string) =>
      s.split("x").map((v) => Math.round(+v * 25.4) / 10);
    return text(
      JSON.stringify(
        (await bgg.sizes(names)).map((f) => ({
          asked: f.asked,
          ...(f.name ? { name: f.name, bggId: f.bggId } : { notFound: true }),
          ...(f.size_in
            ? { size: inch(f.size_in) }
            : f.name
              ? { noSizeOnBgg: true }
              : {}),
        })),
      ),
    );
  }
  if (name === "make_snug_link") {
    const raw =
      typeof args.plan === "string"
        ? args.plan
        : JSON.stringify(args.plan ?? "");
    if (raw.length > 300_000) return text("The plan is too large.", true);
    let p: TextPlan;
    try {
      p = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    } catch {
      return text("The plan must be JSON in the Snug plan format.", true);
    }
    if (!p || !Array.isArray(p.games))
      return text('The plan has no "games" list.', true);
    // The name stays as on the box: BGG's primary name can be another language (Mysterium is "Tajemnicze Domostwo").
    // Sizes from BGG: a size read from a photo is a guess. A given size stays only when it is one of the game's BGG editions.
    const games = p.games.filter(
      (g) => g && typeof g.name === "string" && g.name.trim(),
    );
    const ask = games
      .filter(
        (g) => !(typeof g.bggId === "string" && /^\d{1,9}$/.test(g.bggId)),
      )
      .slice(0, MAX_LOOKUP);
    const { found, things, short } = await bgg.lookup(
      [...new Set(ask.map((g) => g.name.trim()))],
      games
        .map((g) => g.bggId)
        .filter(
          (id): id is string => typeof id === "string" && /^\d{1,9}$/.test(id),
        ),
    );
    const fact = new Map(things.map((k) => [k.id, k]));
    for (const g of games) {
      const id =
        (typeof g.bggId === "string" ? g.bggId : undefined) ??
        found[g.name.trim().toLowerCase()] ??
        undefined;
      const k = id ? fact.get(id) : undefined;
      if (!k) continue;
      g.bggId = k.id;
      const kept = g.size && k.editions.some((e) => same(g.size!, cm(e.size)));
      if (!kept && k.common) g.size = cm(k.common);
    }
    const plan = JSON.stringify(p);
    const noSize = games.filter((g) => !g.size).map((g) => g.name);
    // Games with no size are fine: Snug matches them by name in the person's browser.
    try {
      readPlan(plan, [], DEFAULT_SHELF);
    } catch (e) {
      if (!/no game with a box size/.test((e as Error).message))
        return text((e as Error).message, true);
    }
    return text(
      `Open this link to see the plan in Snug: ${await planLink(plan, bgg.known)}` +
        `\nBGG gave box sizes for ${games.length - noSize.length} of ${games.length} games.` +
        (noSize.length
          ? ` No size for: ${noSize.join("; ")}. Snug leaves these out unless the person has them in Snug already. Check the names, or give measured sizes in cm, and make the link again.`
          : "") +
        (short
          ? " Snug reached its BGG lookup limit, so some games were not looked up. Try again in an hour."
          : ""),
    );
  }
  if (name === "check_snug_link") {
    const link = String(args.link ?? "").trim();
    const plan = await readLink(link.slice(link.indexOf("#")), bgg.known).catch(
      () => undefined,
    );
    const games = plan ? (JSON.parse(plan) as TextPlan).games : undefined;
    if (!link.includes("#") || !games)
      return text(
        "This link is damaged: Snug cannot open it. Make the link again with make_snug_link, and give the person that link exactly as it is, without retyping it.",
        true,
      );
    return text(
      `The link works. It holds ${games.length} game${games.length === 1 ? "" : "s"}: ${games.map((g) => g.name).join("; ")}`,
    );
  }
  throw new Error(`There is no tool "${name}".`);
}

export async function mcp(req: Request, bgg: Bgg): Promise<Response> {
  const answer = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  // No server-sent events: a GET for an event stream gets 405, as the protocol allows.
  if (req.method !== "POST")
    return new Response("Snug MCP server. Send JSON-RPC with POST.", {
      status: 405,
      headers: { allow: "POST" },
    });
  const msg = (await req.json().catch(() => null)) as Rpc | null;
  if (!msg || typeof msg !== "object" || Array.isArray(msg))
    return answer(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Send one JSON-RPC message." },
      },
      400,
    );
  // Notifications and responses need no answer.
  if (msg.id === undefined) return new Response(null, { status: 202 });
  const ok = (result: unknown) =>
    answer({ jsonrpc: "2.0", id: msg.id, result });
  const fail = (code: number, message: string) =>
    answer({ jsonrpc: "2.0", id: msg.id, error: { code, message } });
  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion ?? "");
      return ok({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: {
          name: "snug",
          title: "Snug: board game shelf planner",
          version: "1.0.0",
          websiteUrl: "https://snug.jerbob.me/connector/",
        },
        instructions:
          'Snug plans board game shelves. To turn a photo or list of games into a plan: read snug_plan_format, write the plan with the full name of each game as it is on the box (or its bggId), then call make_snug_link. Never write or change a Snug link yourself: links that are not from make_snug_link are damaged. Before you show a link, call check_snug_link with the exact link that you will show, and give the person that link with no change. Leave out box sizes: make_snug_link finds each game on BGG and uses its size. From a photo of shelves, give every game on the shelves its cube, pile and level, and its turn: thin (where its thinnest side points: up when it lies flat, across when it stands like a book, deep when its lid faces out) and long (where its longest side points), so that the plan matches the photo. Give games that are in the photo but not on the shelves \"excluded\": true.',
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call": {
      const name = String(msg.params?.name ?? "");
      if (!TOOLS.some((t) => t.name === name))
        return fail(-32602, `There is no tool "${name}".`);
      try {
        return ok(
          await call(
            name,
            (msg.params?.arguments ?? {}) as Record<string, unknown>,
            bgg,
          ),
        );
      } catch (e) {
        return ok(text(e instanceof Error ? e.message : String(e), true));
      }
    }
    default:
      return fail(-32601, `Snug does not know the method "${msg.method}".`);
  }
}
