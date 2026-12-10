import { expect, test } from "vitest";
import { buildShelf, KALLAX } from "../core/data";
import type { Unit } from "../core/types";
import { stacks, unitBoxes } from "./geometry";
import { clear, place } from "./Shelves";

const u = (id: string, stack: number): Unit => ({
  id,
  name: id,
  rows: 1,
  cols: 1,
  cube: KALLAX,
  stack,
});
const shape = (units: Unit[]) =>
  units.map((x) => `${x.id}${x.stack}`).join(" ");

test("place: on top of a stack, beside it, and empty stacks go away", () => {
  const units = [u("a", 0), u("b", 0), u("c", 1)];
  expect(shape(place(units, "c", { stack: 0, index: 0, shift: 0 }))).toBe(
    "c0 a0 b0",
  );
  expect(shape(place(units, "b", { stack: 1, index: 1, shift: 0 }))).toBe(
    "a0 c1 b1",
  );
  expect(shape(place(units, "a", { between: 0 }))).toBe("a0 b1 c2");
  expect(shape(place(units, "c", { between: 1 }))).toBe("a0 b0 c1");
});

test("place: a hanging unit starts its own stack, and a stack hangs by its bottom unit", () => {
  const units = [u("a", 0), u("b", 1)];
  const hung = place(units, "b", {
    hang: { to: "a", side: "right", rise: 20 },
  });
  expect(hung.find((x) => x.id === "b")!.hang).toEqual({
    to: "a",
    side: "right",
    rise: 20,
  });
  // A unit dropped under the hanging one becomes the bottom, and takes over the hang.
  const under = place([...hung, u("c", 5)], "c", {
    stack: 1,
    index: 1,
    shift: 0,
  });
  expect(under.find((x) => x.id === "b")!.hang).toBeUndefined();
  expect(under.find((x) => x.id === "c")!.hang?.to).toBe("a");
  // Moved back to the floor, it loses the hang.
  expect(
    place(hung, "b", { between: 1 }).find((x) => x.id === "b")!.hang,
  ).toBeUndefined();
});

test("stacks: a hanging unit sits against its neighbour at its rise; a loop is broken", () => {
  const units = [
    u("a", 0),
    { ...u("b", 1), hang: { to: "a", side: "right" as const, rise: 20 } },
  ];
  const shelf = buildShelf({ units, standHeight: 21, wallGap: 2 });
  const [a, b] = stacks(shelf);
  expect(b.x).toBeCloseTo(a.x + a.w);
  expect(b.floor).toBe(41);
  const loop = buildShelf({
    units: [
      { ...u("a", 0), hang: { to: "b", side: "left", rise: 0 } },
      { ...u("b", 1), hang: { to: "a", side: "right", rise: 0 } },
    ],
    standHeight: 21,
    wallGap: 2,
  });
  // The loop breaks at the first stack: it stands on the floor, and the other one hangs on it.
  const [la, lb] = stacks(loop);
  expect([la.hang, la.floor, lb.hang?.to, lb.floor]).toEqual([
    undefined,
    21,
    "a",
    21,
  ]);
});

test("shift: units line up on the cubes of the bottom unit, and the bottom unit is always at 0", () => {
  const wide = (id: string, stack: number, cols: number): Unit => ({
    ...u(id, stack),
    cols,
  });
  const units = [wide("top", 0, 3), wide("main", 0, 2)];
  // The top unit, one cube to the left of the main unit.
  const moved = place(units, "top", { stack: 0, index: 0, shift: -1 });
  expect(moved.map((x) => x.shift)).toEqual([-1, 0]);
  const [st] = stacks(buildShelf({ units: moved, standHeight: 0, wallGap: 2 }));
  const pitch = KALLAX.w + 1.6;
  expect(st.w).toBeCloseTo(3 * pitch + 1.6);
  // Dropped under the stack, the main unit is the new bottom: the shifts are measured from it again.
  expect(
    place(moved, "main", { stack: 0, index: 1, shift: 1 }).map((x) => x.shift),
  ).toEqual([-1, 0]);
});

test("shift: half a cube centers a 1-wide unit on a 2-wide unit", () => {
  const units = [u("top", 0), { ...u("main", 0), cols: 2 }];
  const [st] = stacks(
    buildShelf({
      units: place(units, "top", { stack: 0, index: 0, shift: 0.5 }),
      standHeight: 0,
      wallGap: 2,
    }),
  );
  const top = unitBoxes(st).get("top")!,
    main = unitBoxes(st).get("main")!;
  expect(top.x + top.w / 2).toBeCloseTo(main.x + main.w / 2);
});

test("a unit moved away and back gives the same settings, so closing the editor does not plan again", async () => {
  const { canonical } = await import("./config");
  const units = [u("top", 0), u("main", 0)];
  const back = place(place(units, "top", { between: 1 }), "top", {
    stack: 0,
    index: 0,
    shift: 0,
  });
  expect(canonical(back)).toBe(canonical(units));
});

test("a free unit stays where it is dropped, with no stand, and the other stacks do not move it", () => {
  const units = [u("a", 0), u("b", 1), u("c", 2)];
  const freed = place(units, "b", { float: { x: 200, y: 90 } });
  expect(freed.find((x) => x.id === "b")!.float).toEqual({ x: 200, y: 90 });
  const shelf = {
    ...buildShelf({ units: freed, standHeight: 21, wallGap: 2 }),
  };
  const cols = stacks(shelf);
  const free = cols.find((st) => st.units[0].id === "b")!;
  expect(unitBoxes(free).get("b")).toMatchObject({ x: 200, y: 90 });
  // a and c stand side by side on the stand, with no gap where b was.
  const c = cols.find((st) => st.units[0].id === "c")!;
  expect(c.floor).toBe(21);
  expect(c.x).toBeLessThan(100);
  // On the floor with no stand: y 0.
  expect(
    stacks(
      buildShelf({
        units: place(units, "b", { float: { x: 300, y: 0 } }),
        standHeight: 21,
        wallGap: 2,
      }),
    ).find((st) => st.units[0].id === "b")!.floor,
  ).toBe(0);
  // Moved back into a stack, it stands again.
  expect(
    place(freed, "b", { between: 0 }).find((x) => x.id === "b")!.float,
  ).toBeUndefined();
});

test("no units: an empty shelf with no stacks and no cubes", () => {
  const shelf = buildShelf({ units: [], standHeight: 21, wallGap: 2 });
  expect(shelf.cubes).toEqual([]);
  expect(stacks(shelf)).toEqual([]);
});

test("the only unit can be lifted off its stand", () => {
  const freed = place([u("a", 0)], "a", { float: { x: 0, y: 120 } });
  expect(
    stacks(buildShelf({ units: freed, standHeight: 21, wallGap: 2 }))[0].floor,
  ).toBe(120);
});

test("a new unit never lands on a free unit", () => {
  const shelf = {
    units: [u("a", 0), { ...u("b", 1), float: { x: 40, y: 21 } }],
    standHeight: 21,
    wallGap: 2,
  };
  // On the stand after a, it would cover b: it goes free on the floor, right of b.
  const c = clear(shelf, u("c", 2));
  // b is 33.5 + 2 × 1.6 = 36.7 cm wide, from x 40: c goes at 40 + 36.7 + 4, rounded up.
  expect(c.float).toEqual({ x: 81, y: 0 });
  // With room on the stand, it stays there.
  expect(
    clear({ ...shelf, units: [u("a", 0)] }, u("c", 1)).float,
  ).toBeUndefined();
});
