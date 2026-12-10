import { useEffect, useRef, useState } from "react";
import { buildShelf, KALLAX, type ShelfConfig } from "../core/data";
import type { Hang, Shelf, Unit } from "../core/types";
import { count } from "./config";
import { Dialog, Num } from "./Dialog";
import {
  cubeOrigins,
  onStand,
  PANEL,
  type Stack,
  stacks,
  unitBoxes,
} from "./geometry";

/** A number with − and + buttons, for whole counts such as rows. */
function Stepper({
  label,
  value,
  min = 1,
  max = 8,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="stepper" role="group" aria-label={label}>
      <button
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        aria-label={`Fewer ${label.toLowerCase()}`}
      >
        −
      </button>
      <span>{value}</span>
      <button
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
        aria-label={`More ${label.toLowerCase()}`}
      >
        +
      </button>
    </div>
  );
}

/**
 * A name that states the grid, like "Kallax 2×4", follows a change to the grid, in the same order (columns or rows first).
 * Any other name stays as it is.
 */
const gridName = (u: Unit, rows: number, cols: number) =>
  u.name === `Kallax ${u.cols}×${u.rows}`
    ? `Kallax ${cols}×${rows}`
    : u.name === `Kallax ${u.rows}×${u.cols}`
      ? `Kallax ${rows}×${cols}`
      : u.name;

type P = { x: number; y: number };
/** A drag in the drawing. box: the view box at the start. */
type Drag =
  | { kind: "move"; id: string; from: P; at: P; moved: boolean; box: string }
  | {
      kind: "size";
      id: string;
      from: P;
      rows: number;
      cols: number;
      sides: boolean;
      tops: boolean;
      box: string;
    };
/**
 * Where a moved unit goes: into a stack at a place in its list (0 is the top), into a new stack on the floor
 * before stack k (in stack order), into a new stack that hangs on the wall beside a unit, or into a free stack.
 */
type Drop =
  | { stack: number; index: number; shift: number }
  | { between: number }
  | { hang: Hang }
  | { float: { x: number; y: number } };

/** A unit dropped further than this from every other unit, in cm, stays where it is dropped: a free unit. */
const FREE_GAP = 12;

const clamp = (n: number) => Math.min(8, Math.max(1, n));

/** Shifts measured from the bottom unit of each stack: the bottom unit gets 0. */
const fromBottom = (g: Unit[]) => {
  const s0 = g[g.length - 1]?.shift ?? 0;
  return g.map((u) => ({ ...u, shift: (u.shift ?? 0) - s0 }));
};

/** Move a unit to a drop place. Stacks are numbered again from 0, left to right, and empty stacks go away. */
export function place(units: Unit[], id: string, drop: Drop): Unit[] {
  const {
    hang: _,
    float: __,
    ...moved
  } = { ...units.find((u) => u.id === id)!, shift: 0 };
  const ids = [...new Set(units.map((u) => u.stack))].sort((a, b) => a - b);
  const groups = ids.map((s) =>
    fromBottom(units.filter((u) => u.stack === s && u.id !== id)),
  );
  if ("hang" in drop) groups.push([{ ...moved, hang: drop.hang }]);
  else if ("float" in drop) groups.push([{ ...moved, float: drop.float }]);
  else if ("between" in drop) groups.splice(drop.between, 0, [moved]);
  else {
    const k = ids.indexOf(drop.stack);
    groups[k].splice(drop.index, 0, { ...moved, shift: drop.shift });
    groups[k] = fromBottom(groups[k]);
  }
  // A stack hangs or is free by its bottom unit: if the bottom unit changed, the hang or place moves to the new bottom unit.
  return groups
    .filter((g) => g.length)
    .flatMap((g, k) => {
      const hang = g.find((u) => u.hang)?.hang,
        float = g.find((u) => u.float)?.float;
      return g.map(({ hang: _, float: __, ...u }, j) =>
        j === g.length - 1
          ? { ...u, stack: k, ...(hang && { hang }), ...(float && { float }) }
          : { ...u, stack: k },
      );
    });
}

/** A new unit where it overlaps no other unit: as it is, or else free on the floor to the right of everything. */
export function clear(shelf: ShelfConfig, u: Unit): Unit {
  const boxes = stacks(
    buildShelf({ ...shelf, units: [...shelf.units, u] }),
  ).flatMap((st) => [...unitBoxes(st).entries()]);
  const mine = boxes.find(([id]) => id === u.id)![1];
  const others = boxes.filter(([id]) => id !== u.id).map(([, b]) => b);
  if (
    !others.some(
      (b) =>
        b.x < mine.x + mine.w &&
        mine.x < b.x + b.w &&
        b.y < mine.y + mine.h &&
        mine.y < b.y + b.h,
    )
  )
    return u;
  return {
    ...u,
    float: {
      x: Math.ceil(Math.max(...others.map((b) => b.x + b.w)) + 4),
      y: 0,
    },
  };
}

/**
 * Edit the shelving units on a drawing of the shelf front, to scale. Click a unit to edit it, or a cube to pick it.
 * Units in one stack stand on each other. Stacks stand side by side.
 */
export function Shelves({
  shelf,
  onChange,
  onClose,
}: {
  shelf: ShelfConfig;
  onChange: (s: ShelfConfig) => void;
  onClose: () => void;
}) {
  const units = shelf.units;
  const built = buildShelf(shelf);
  const origins = cubeOrigins(built);
  const columns = stacks(built);
  const [sel, setSel] = useState<{ unit: string }>({
    unit: units[units.length - 1]?.id ?? "",
  });
  // The stand height to put back when you add the stand again. 0: no stand.
  const [lastStand, setLastStand] = useState(shelf.standHeight || 21);
  const i = Math.max(
    0,
    units.findIndex((u) => u.id === sel.unit),
  );
  const unit = units[i];

  const setUnits = (next: Unit[]) => onChange({ ...shelf, units: next });
  const setUnit = (change: Partial<Unit>) =>
    setUnits(units.map((u, j) => (j === i ? { ...u, ...change } : u)));
  const stackIds = [...new Set(units.map((u) => u.stack))].sort(
    (a, b) => a - b,
  );

  const fresh = (stack: number): Unit => ({
    id: `unit-${Date.now()}`,
    name: "Kallax 2×2",
    rows: 2,
    cols: 2,
    cube: unit?.cube ?? KALLAX,
    stack,
  });
  // A new unit stands on the stand at the right end, selected, ready to drag where it goes. If a free or
  // hanging unit is in that place, it goes free on the floor to the right of everything, so it overlaps nothing.
  const add = () => {
    const u = clear(shelf, fresh((stackIds[stackIds.length - 1] ?? -1) + 1));
    setUnits([...units, u]);
    setSel({ unit: u.id });
  };
  // The last unit can go too: then the shelves are empty until you add one.
  // The unit above a removed bottom unit keeps the stack's place: on the wall, or free.
  const remove = () => {
    const above = units
      .filter((u) => u.stack === unit.stack && u.id !== unit.id)
      .at(-1);
    const next = units
      .filter((_, j) => j !== i)
      .map((u) =>
        u === above
          ? {
              ...u,
              ...(unit.hang && { hang: unit.hang }),
              ...(unit.float && { float: unit.float }),
            }
          : u,
      );
    setUnits(next);
    setSel({ unit: next[Math.max(0, i - 1)]?.id ?? "" });
  };

  // The drawing, in cm: x as in the 3D view. SVG y points down, so y = -height, and the floor is at y = 0.
  const all = [...origins.values()];
  // With no units, an empty floor the size of one Kallax 2×2.
  const top = all.length
    ? Math.max(...all.map((o) => o.y + o.cube.h)) + PANEL
    : 80;
  const left = columns.length ? Math.min(...columns.map((st) => st.x)) : 0,
    right = columns.length ? Math.max(...columns.map((st) => st.x + st.w)) : 80;
  const M = 8;
  const Y = (y: number) => -y;
  const stand = shelf.standHeight;
  const unitBox = (u: Unit) => {
    const cs = all.filter((o) => o.cube.unitId === u.id);
    const x0 = Math.min(...cs.map((o) => o.x)) - PANEL,
      x1 = Math.max(...cs.map((o) => o.x + o.cube.w)) + PANEL;
    const y0 = Math.min(...cs.map((o) => o.y)) - PANEL,
      y1 = Math.max(...cs.map((o) => o.y + o.cube.h)) + PANEL;
    return { x: x0, y: Y(y1), w: x1 - x0, h: y1 - y0 };
  };

  // Drag a unit to move it, or drag a handle of the selected unit to change its size.
  // The view box stays as it was at the start of a drag, so the drawing does not jump under the pointer.
  const viewBox = `${left - M} ${-top - M} ${right - left + 2 * M} ${top + 2 * M}`;
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  // The pointer handlers read the drag from a ref: a fast drag can end before React draws again.
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const justDragged = useRef(false);
  const toSvg = (e: { clientX: number; clientY: number }): P => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      svg.current!.getScreenCTM()!.inverse(),
    );
    return { x: p.x, y: p.y };
  };
  const drop =
    drag?.kind === "move" && drag.moved
      ? dropAt(drag.at, drag.from, drag.id)
      : null;

  /**
   * Where a unit lands. If it overlaps a stack by half a cube or more: in that stack, above or below its units,
   * lined up on the cubes. Else beside the nearest stack. There it hangs on the wall beside the unit nearest
   * the pointer, if its bottom is above the stand. Else it starts a new stack on the floor. Further than FREE_GAP
   * from every unit, it stays where it is dropped, on the floor or above it: a free unit, with no stand.
   */
  function dropAt(p: P, from: P, id: string): Drop {
    const mine = unitBox(units.find((u) => u.id === id)!);
    const gx = mine.x + p.x - from.x;
    // Overlap with the other units of a stack, without the one that moves.
    const overlap = (st: Stack) => {
      const bs = st.units.filter((u) => u.id !== id).map(unitBox);
      return (
        Math.min(gx + mine.w, Math.max(...bs.map((b) => b.x + b.w))) -
        Math.max(gx, Math.min(...bs.map((b) => b.x)))
      );
    };
    const near = columns
      .filter((st) => st.units.some((u) => u.id !== id))
      .sort((a, b) => overlap(b) - overlap(a))[0];
    // Where its bottom would be: whole cm, and on the floor when it is close to it.
    const y = Math.round(-(mine.y + mine.h) - (p.y - from.y));
    const free = { float: { x: Math.round(gx), y: y < 3 ? 0 : y } };
    // The only unit (or the only stack): near the stand height it stands on the stand, else it is free.
    if (!near)
      return (stand > 0 && Math.abs(y - stand) <= 5) || (stand === 0 && y < 3)
        ? { between: 0 }
        : free;
    if (-overlap(near) > FREE_GAP) return free;
    const rest = near.units.filter((u) => u.id !== id);
    const base = rest[rest.length - 1],
      pitch = base.cube.w + PANEL;
    if (overlap(near) >= pitch / 2) {
      // Snap to half cubes: whole cubes line up, and half cubes center a unit on an odd one.
      const shift = Math.round((2 * (gx - unitBox(base).x)) / pitch) / 2;
      return {
        stack: near.units[0].stack,
        index: rest.filter((u) => {
          const b = unitBox(u);
          return b.y + b.h / 2 < p.y;
        }).length,
        shift,
      };
    }
    const side =
      gx + mine.w / 2 < unitBox(base).x + unitBox(base).w / 2
        ? "left"
        : "right";
    const bottom = -(mine.y + mine.h) - (p.y - from.y);
    // The unit beside the pointer, and the rise snapped to its rows, so the two units line up.
    const to = rest
      .map((u) => ({ u, b: unitBox(u) }))
      .sort(
        (a, b) =>
          Math.abs(a.b.y + a.b.h / 2 - p.y) - Math.abs(b.b.y + b.b.h / 2 - p.y),
      )[0];
    const row = to.u.cube.h + PANEL;
    const rise = Math.round((bottom + to.b.y + to.b.h) / row) * row;
    if (bottom > stand + row / 2 && -(to.b.y + to.b.h) + rise > stand)
      return { hang: { to: to.u.id, side, rise } };
    const k = columns.indexOf(near);
    return { between: side === "left" ? k : k + 1 };
  }

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const p = toSvg(e);
      if (drag.kind === "move") {
        const moved =
          drag.moved || Math.hypot(p.x - drag.from.x, p.y - drag.from.y) > 3;
        setDrag({ ...drag, at: p, moved });
        return;
      }
      const u = units.find((x) => x.id === drag.id)!;
      // A unit stays centered on its stack, so its side edge moves half a cube for each column.
      // The handle is on the free side: the left side of a unit that hangs to the left of another.
      const dx = (u.hang?.side === "left" ? -1 : 1) * (p.x - drag.from.x);
      const cols = drag.sides
        ? clamp(drag.cols + Math.round(dx / (u.cube.w + PANEL)))
        : u.cols;
      const rows = drag.tops
        ? clamp(
            drag.rows + Math.round((drag.from.y - p.y) / (u.cube.h + PANEL)),
          )
        : u.rows;
      if (rows !== u.rows || cols !== u.cols)
        setUnits(
          units.map((x) =>
            x.id === u.id
              ? { ...x, rows, cols, name: gridName(x, rows, cols) }
              : x,
          ),
        );
    };
    const up = (e: PointerEvent) => {
      move(e);
      const drag = dragRef.current;
      if (!drag) return;
      if (drag.kind === "move" && drag.moved)
        setUnits(place(units, drag.id, dropAt(drag.at, drag.from, drag.id)));
      justDragged.current = drag.kind === "size" || drag.moved;
      setDrag(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  });

  const lifted = drag?.kind === "move" && drag.moved ? drag.id : null;
  const drawUnit = (u: Unit) => {
    const b = unitBox(u);
    return (
      <g
        key={u.id}
        className={`unit ${u.id === unit.id ? "on" : ""} ${u.id === lifted ? "lifted" : ""}`}
        onPointerDown={(e) => {
          if (e.button === 0) {
            const p = toSvg(e);
            setSel({ unit: u.id });
            setDrag({
              kind: "move",
              id: u.id,
              from: p,
              at: p,
              moved: false,
              box: viewBox,
            });
          }
        }}
      >
        <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={0.8} />
        {all
          .filter((o) => o.cube.unitId === u.id)
          .map((o) => (
            <rect
              key={o.cube.id}
              className="cube"
              x={o.x}
              y={Y(o.y + o.cube.h)}
              width={o.cube.w}
              height={o.cube.h}
              rx={0.6}
            />
          ))}
      </g>
    );
  };
  const handles = () => {
    const b = unitBox(unit);
    const grab = (sides: boolean, tops: boolean) => (e: React.PointerEvent) => {
      if (e.button) return;
      e.stopPropagation();
      setDrag({
        kind: "size",
        id: unit.id,
        from: toSvg(e),
        rows: unit.rows,
        cols: unit.cols,
        sides,
        tops,
        box: viewBox,
      });
    };
    return (
      <g className="handles">
        <rect
          className="ew"
          x={(unit.hang?.side === "left" ? b.x : b.x + b.w) - 1.5}
          y={b.y + b.h / 2 - 8}
          width={3}
          height={16}
          rx={1.5}
          onPointerDown={grab(true, false)}
        >
          <title>Drag to change the columns</title>
        </rect>
        <rect
          className="ns"
          x={b.x + b.w / 2 - 8}
          y={b.y - 1.5}
          width={16}
          height={3}
          rx={1.5}
          onPointerDown={grab(false, true)}
        >
          <title>Drag to change the rows</title>
        </rect>
        <circle
          className="nesw"
          cx={unit.hang?.side === "left" ? b.x : b.x + b.w}
          cy={b.y}
          r={2.6}
          onPointerDown={grab(true, true)}
        >
          <title>Drag to change the rows and columns</title>
        </circle>
      </g>
    );
  };
  const dropMark = () => {
    if (!drop) return null;
    if ("hang" in drop) {
      const b = unitBox(units.find((u) => u.id === drop.hang.to)!);
      const mine = unitBox(units.find((u) => u.id === drag!.id)!);
      const y = b.y + b.h - drop.hang.rise;
      const x = drop.hang.side === "right" ? b.x + b.w : b.x - mine.w;
      return (
        <rect
          className="drop-area"
          x={x}
          y={y - mine.h}
          width={mine.w}
          height={mine.h}
          rx={0.8}
        />
      );
    }
    if ("float" in drop) {
      const mine = unitBox(units.find((u) => u.id === drag!.id)!);
      return (
        <rect
          className="drop-area"
          x={drop.float.x}
          y={Y(drop.float.y) - mine.h}
          width={mine.w}
          height={mine.h}
          rx={0.8}
        />
      );
    }
    if ("between" in drop) {
      const k = drop.between;
      const x =
        k === 0
          ? left - 3
          : k === columns.length
            ? right + 3
            : (columns[k - 1].x + columns[k - 1].w + columns[k].x) / 2;
      return (
        <rect
          className="drop"
          x={x - 0.8}
          y={-top}
          width={1.6}
          height={top - stand}
          rx={0.8}
        />
      );
    }
    const st = columns.find((c) => c.units[0].stack === drop.stack)!;
    const restUnits = st.units.filter((u) => u.id !== drag!.id);
    const rest = restUnits.map(unitBox);
    const y =
      rest.length === 0
        ? Y(stand)
        : drop.index === 0
          ? rest[0].y - 1.5
          : rest[drop.index - 1].y + rest[drop.index - 1].h + 1.5;
    // The bar spans where the unit will go: snapped to the cubes of the bottom unit.
    const mine = unitBox(units.find((u) => u.id === drag!.id)!);
    const base = restUnits[restUnits.length - 1];
    const x = base
      ? rest[rest.length - 1].x + drop.shift * (base.cube.w + PANEL)
      : st.x;
    return (
      <rect
        className="drop"
        x={x}
        y={y - 0.8}
        width={mine.w}
        height={1.6}
        rx={0.8}
      />
    );
  };

  return (
    <Dialog
      title={`Shelves · ${count(built.cubes.length, "cube")}`}
      onClose={onClose}
      className="shelves"
    >
      <div className="shelf-edit">
        <div className="drawing">
          <button
            className="add"
            onClick={add}
            aria-label="Add a unit"
            title="Add a unit"
          >
            +
          </button>
          <button
            className="remove"
            disabled={!unit}
            onClick={remove}
            aria-label="Remove the selected unit"
            title="Remove the selected unit"
          >
            −
          </button>
          <svg
            ref={svg}
            viewBox={drag?.box ?? viewBox}
            role="img"
            aria-label="The shelf front"
            className={drag ? "dragging" : ""}
            onClickCapture={(e) => {
              if (justDragged.current) {
                e.stopPropagation();
                justDragged.current = false;
              }
            }}
          >
            {/* The floor, so a unit on the wall shows as lifted. */}
            <rect
              className="floor"
              x={left - M}
              y={0}
              width={right - left + 2 * M}
              height={2}
              rx={1}
            />
            {columns
              .filter((st) => st.hang)
              .map((st, k) => {
                // Two wall brackets under a hanging stack.
                const b = unitBox(st.units[st.units.length - 1]);
                return (
                  <g key={`hang${k}`} className="bracket">
                    {[b.x + 4, b.x + b.w - 8].map((x) => (
                      <path key={x} d={`M ${x} ${b.y + b.h} h 4 l -4 6 z`} />
                    ))}
                  </g>
                );
              })}
            {stand > 0 &&
              columns.filter(onStand).map((st, k) => {
                const bottom = unitBox(st.units[st.units.length - 1]);
                return (
                  <g key={k} className="stand">
                    <rect
                      x={bottom.x}
                      y={Y(stand)}
                      width={bottom.w}
                      height={5}
                    />
                    <rect
                      x={bottom.x + 1}
                      y={Y(stand - 5)}
                      width={4}
                      height={stand - 5}
                    />
                    <rect
                      x={bottom.x + bottom.w - 5}
                      y={Y(stand - 5)}
                      width={4}
                      height={stand - 5}
                    />
                  </g>
                );
              })}
            {units.map(drawUnit)}
            {!lifted && unit && handles()}
            {dropMark()}
            {lifted && drag?.kind === "move" && (
              <g
                className="ghost"
                transform={`translate(${drag.at.x - drag.from.x} ${drag.at.y - drag.from.y})`}
              >
                {drawUnit(units.find((u) => u.id === lifted)!)}
              </g>
            )}
          </svg>
          {!unit && (
            <p className="empty-shelves">No shelves. Press + to add a unit.</p>
          )}
          <p className="hint">
            {unit
              ? `${Math.round(right - left)} cm wide · ${Math.round(top)} cm tall. `
              : ""}
            Press + to add a unit, or − to remove the selected one. Drag a unit
            onto, under or beside another to move it. Lift it off the floor
            beside a unit to hang it on the wall. Drag it away from the others
            to leave it where you drop it, on the floor or on the wall, with no
            stand. Drag the handles of the selected unit to resize it.
          </p>
        </div>

        <div className="inspector">
          {unit && (
            <>
              <label className="field">
                Unit{" "}
                <input
                  value={unit.name}
                  aria-label="Unit name"
                  onChange={(e) => setUnit({ name: e.target.value })}
                />
              </label>
              <div className="row">
                <div className="field">
                  Rows{" "}
                  <Stepper
                    label="Rows"
                    value={unit.rows}
                    onChange={(rows) =>
                      setUnit({ rows, name: gridName(unit, rows, unit.cols) })
                    }
                  />
                </div>
                <div className="field">
                  Columns{" "}
                  <Stepper
                    label="Columns"
                    value={unit.cols}
                    onChange={(cols) =>
                      setUnit({ cols, name: gridName(unit, unit.rows, cols) })
                    }
                  />
                </div>
              </div>
              <div className="field">
                Cube inside: width × height × depth (cm)
                <div className="dims3">
                  <Num
                    label="Width"
                    min={1}
                    value={unit.cube.w}
                    onChange={(w) => setUnit({ cube: { ...unit.cube, w } })}
                  />
                  <Num
                    label="Height"
                    min={1}
                    value={unit.cube.h}
                    onChange={(h) => setUnit({ cube: { ...unit.cube, h } })}
                  />
                  <Num
                    label="Depth"
                    min={1}
                    value={unit.cube.d}
                    onChange={(d) => setUnit({ cube: { ...unit.cube, d } })}
                  />
                </div>
              </div>
            </>
          )}

          <div className="row">
            <div className="field">
              Stand
              {shelf.standHeight > 0 ? (
                <div className="with-button">
                  <Num
                    label="Stand height (cm)"
                    min={1}
                    value={shelf.standHeight}
                    onChange={(standHeight) =>
                      onChange({ ...shelf, standHeight })
                    }
                  />
                  <button
                    onClick={() => {
                      setLastStand(shelf.standHeight);
                      onChange({ ...shelf, standHeight: 0 });
                    }}
                    aria-label="Remove the stand"
                    title="Remove the stand"
                  >
                    ×
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => onChange({ ...shelf, standHeight: lastStand })}
                >
                  Add a stand
                </button>
              )}
            </div>
            <label className="field">
              Gap to wall (cm){" "}
              <Num
                label="Gap to the wall"
                value={shelf.wallGap}
                onChange={(wallGap) => onChange({ ...shelf, wallGap })}
              />
            </label>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

/** A small drawing of the shelf front, as a button that opens the shelf editor. */
export function ShelfMap({
  shelf,
  onClick,
}: {
  shelf: Shelf;
  onClick: () => void;
}) {
  const columns = stacks(shelf);
  // A div that acts as a button: a <button> does not pass its height to the layout inside it, so the drawing could not
  // shrink to fit the side panel.
  const press = {
    role: "button",
    tabIndex: 0,
    onClick,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onClick();
      }
    },
  };
  if (!columns.length)
    return (
      <div className="shelf-map" {...press}>
        <span>No shelves yet. Click to add a unit.</span>
      </div>
    );
  const stand = shelf.standHeight ?? 0;
  const boxes = columns.flatMap((st) => [...unitBoxes(st).values()]);
  const cubes = [...cubeOrigins(shelf).values()];
  const left = Math.min(...boxes.map((b) => b.x)),
    right = Math.max(...boxes.map((b) => b.x + b.w));
  const top = Math.max(...boxes.map((b) => b.y + b.h)),
    M = 4;
  // Height of the drawing in pixels. The width follows the shape of the shelf.
  const H = 150;
  return (
    <div className="shelf-map" {...press} title="Open the shelf editor">
      <svg
        viewBox={`${left - M} ${-top - M} ${right - left + 2 * M} ${top + 2 * M}`}
        aria-hidden
        height={H}
        width={(H * (right - left + 2 * M)) / (top + 2 * M)}
      >
        {stand > 0 &&
          columns.filter(onStand).map((st, k) => {
            const b = unitBoxes(st).get(st.units[st.units.length - 1].id)!;
            return (
              <g key={k} className="stand">
                <rect x={b.x} y={-stand} width={b.w} height={5} />
                <rect x={b.x + 1} y={-stand + 5} width={4} height={stand - 5} />
                <rect
                  x={b.x + b.w - 5}
                  y={-stand + 5}
                  width={4}
                  height={stand - 5}
                />
              </g>
            );
          })}
        {boxes.map((b, i) => (
          <rect
            key={i}
            className="unit"
            x={b.x}
            y={-(b.y + b.h)}
            width={b.w}
            height={b.h}
            rx={1}
          />
        ))}
        {cubes.map((o) => (
          <rect
            key={o.cube.id}
            className="cube"
            x={o.x}
            y={-(o.y + o.cube.h)}
            width={o.cube.w}
            height={o.cube.h}
            rx={0.8}
          />
        ))}
      </svg>
      <span>
        Edit the shelves: drag units, resize them, hang them on the wall
      </span>
    </div>
  );
}
