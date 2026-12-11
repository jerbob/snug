import { useMemo, useRef, useState } from "react";
import {
  applyCollection,
  type CollectionConfig,
  type GameEdit,
} from "../core/data";
import type { Dims, Game } from "../core/types";
import { Dialog, Num } from "./Dialog";
import { gameColor } from "./geometry";
import { humanToken } from "./turnstile";

/** Edit the games: on the shelves or not, name, box size and color. Edits sit on top of the BGG import. */
export function Games({
  imported,
  collection,
  cubes,
  onChange,
  onClose,
  find = "",
}: {
  imported: Game[];
  collection: CollectionConfig;
  onChange: (c: CollectionConfig) => void;
  onClose: () => void;
  /** A name to find when the window opens: a link to one game shows just that game. */
  find?: string;
  /** The cubes that a game can be pinned to, with their names. */
  cubes: { id: string; name: string }[];
}) {
  const [filter, setFilter] = useState(find);
  const games = useMemo(
    () =>
      applyCollection(imported, collection).sort((a, b) =>
        a.name.localeCompare(b.name),
      ),
    [imported, collection],
  );
  const shown = games.filter((g) =>
    g.name.toLowerCase().includes(filter.toLowerCase()),
  );
  const onShelf = games.filter((g) => !g.excluded).length;

  const edit = (id: string, change: GameEdit) => {
    const custom = collection.added.find((g) => g.id === id);
    if (custom)
      onChange({
        ...collection,
        added: collection.added.map((g) =>
          g.id === id ? { ...g, ...change } : g,
        ),
      });
    else
      onChange({
        ...collection,
        edits: {
          ...collection.edits,
          [id]: { ...collection.edits[id], ...change },
        },
      });
  };
  const reset = (id: string) => {
    const { [id]: _, ...edits } = collection.edits;
    onChange({ ...collection, edits });
  };
  const remove = (id: string) =>
    onChange({
      ...collection,
      added: collection.added.filter((g) => g.id !== id),
    });
  // Reads a user's owned games from BGG through the Worker. Edits and added games stay.
  const [bggUser, setBggUser] = useState(collection.bgg?.user ?? "");
  const [status, setStatus] = useState("");
  // Where the Turnstile check box appears, if Cloudflare asks for one.
  const check = useRef<HTMLDivElement>(null);
  const readBgg = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(
      "Reading the collection from BGG. A large collection can take a minute.",
    );
    try {
      const token = await humanToken(check.current!);
      const res = await fetch(
        `/api/bgg?user=${encodeURIComponent(bggUser.trim())}`,
        { headers: { "x-turnstile": token } },
      );
      const body = await res
        .json()
        .catch(() => ({ error: `The server answered HTTP ${res.status}.` }));
      if (!res.ok) throw new Error(body.error);
      // A pasted plan's games are all in `added`: a BGG import replaces them.
      onChange({
        ...(collection.text ? { edits: {}, added: [] } : collection),
        bgg: { user: body.user, tsv: body.tsv, missing: body.missing },
      });
      setStatus("");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    }
  };
  const useDefault = () => {
    const { bgg: _, text, ...rest } = collection;
    onChange(text ? { edits: {}, added: [] } : rest);
    setBggUser("");
    setStatus("");
  };
  const add = () => {
    const id = `custom-${Date.now()}`;
    onChange({
      ...collection,
      added: [...collection.added, { id, name: "New game", dims: [30, 30, 7] }],
    });
    setFilter("");
  };

  return (
    <Dialog
      title={`Games · ${onShelf} of ${games.length} on the shelves`}
      onClose={onClose}
      footer={
        <>
          <button onClick={add}>Add a game</button>
          <button
            onClick={() =>
              confirm("Undo all your changes to the games?") &&
              onChange({ ...collection, edits: {}, added: [] })
            }
          >
            Undo all changes
          </button>
        </>
      }
    >
      <form className="bgg-import" onSubmit={readBgg}>
        <span>
          {collection.text
            ? "Games from a pasted plan"
            : collection.bgg
              ? `${collection.bgg.user}'s games on BGG`
              : "jerblob's games (the default)"}
        </span>
        <input
          value={bggUser}
          onChange={(e) => setBggUser(e.target.value)}
          placeholder="BGG username"
          aria-label="BGG username"
        />
        <button className="primary" disabled={!bggUser.trim()}>
          Read from BGG
        </button>
        {(collection.bgg || collection.text) && (
          <button type="button" onClick={useDefault}>
            Use the default
          </button>
        )}
      </form>
      <div ref={check} className="turnstile" />
      {status && <p className="hint">{status}</p>}
      {collection.bgg && collection.bgg.missing.length > 0 && (
        <p className="hint">
          BGG has no box size for {collection.bgg.missing.join(", ")}. To plan
          them, click "Add a game" and type the size.
        </p>
      )}
      <input
        className="filter"
        placeholder="Find a game"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      <p className="hint">
        Sizes are the three sides of the box in cm, in any order. Cube: the
        planner puts the game only in that cube. Star a favourite to keep it on
        the front row. Changes here are kept in this browser. A BGG re-import
        keeps them.
      </p>
      <table className="grid">
        <thead>
          <tr>
            <th>Shelf</th>
            <th title="Favourites always show on the front row">★</th>
            <th>Name</th>
            <th>Size (cm)</th>
            <th>Color</th>
            <th>Cube</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {shown.map((g) => (
            <tr key={g.id} className={g.excluded ? "off" : ""}>
              <td>
                <input
                  type="checkbox"
                  aria-label="On the shelves"
                  checked={!g.excluded}
                  onChange={(e) => edit(g.id, { excluded: !e.target.checked })}
                />
              </td>
              <td>
                <button
                  type="button"
                  className={g.favourite ? "star on" : "star"}
                  aria-label={
                    g.favourite
                      ? `Remove ${g.name} from favourites`
                      : `Make ${g.name} a favourite`
                  }
                  aria-pressed={!!g.favourite}
                  title="Favourite: always on the front row"
                  onClick={() => edit(g.id, { favourite: !g.favourite })}
                >
                  {g.favourite ? "★" : "☆"}
                </button>
              </td>
              <td>
                <input
                  className="name"
                  value={g.name}
                  aria-label="Name"
                  onChange={(e) => edit(g.id, { name: e.target.value })}
                />
              </td>
              <td className="dims">
                {g.dims.map((v, i) => (
                  <Num
                    key={i}
                    label={`Side ${i + 1}`}
                    value={v}
                    min={0.1}
                    onChange={(n) =>
                      edit(g.id, {
                        dims: g.dims.map((x, j) => (j === i ? n : x)) as Dims,
                      })
                    }
                  />
                ))}
              </td>
              <td>
                <input
                  type="color"
                  aria-label="Color"
                  value={
                    g.color?.startsWith("#")
                      ? g.color
                      : toHex(gameColor(g.id, g.baseId))
                  }
                  onChange={(e) => edit(g.id, { color: e.target.value })}
                />
              </td>
              <td>
                <select
                  aria-label="Cube"
                  value={cubes.some((c) => c.id === g.cube) ? g.cube : ""}
                  onChange={(e) => edit(g.id, { cube: e.target.value })}
                >
                  <option value="">Any cube</option>
                  {cubes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                {g.custom ? (
                  <button onClick={() => remove(g.id)}>Remove</button>
                ) : g.edited ? (
                  <button
                    onClick={() => reset(g.id)}
                    title="Back to the BGG values"
                  >
                    Undo
                  </button>
                ) : (
                  <a
                    href={`https://boardgamegeek.com/boardgame/${g.id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    BGG
                  </a>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}

/** Any CSS color as #rrggbb, for the color input. */
function toHex(css: string): string {
  const ctx = document.createElement("canvas").getContext("2d")!;
  ctx.fillStyle = css;
  return ctx.fillStyle;
}
