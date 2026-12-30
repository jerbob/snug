import { type ReactNode, useState } from "react";
import { Agent } from "./Agent";
import { DEFAULT_TUNING as T } from "./config";
import { Dialog } from "./Dialog";

// Small drawings of one Kallax cube, seen from the front. Inside, the cube is 52 × 52 units: x goes right, y goes down.
const C = {
  frame: "#2a313c",
  inside: "#0b0e12",
  a: "#5d7184",
  b: "#86705c",
  c: "#5f7d6b",
  d: "#7a6890",
  e: "#8a5f68",
  back: "#363d48",
  warn: "#ff6b81",
};
type Box = [x: number, y: number, w: number, h: number, color?: string];

/** One cube with its boxes. A box is [x, y, width, height, color], measured from the top left of the inside. */
function Cube({
  boxes,
  label,
  bad,
}: {
  boxes: Box[];
  label?: string;
  bad?: boolean;
}) {
  return (
    <figure className="cube">
      <svg viewBox="0 0 60 60" aria-hidden>
        <rect width="60" height="60" rx="3" fill={C.frame} />
        <rect x="4" y="4" width="52" height="52" fill={C.inside} />
        {boxes.map(([x, y, w, h, color = C.a], i) => (
          <rect
            key={i}
            x={4 + x + 0.4}
            y={4 + y + 0.4}
            width={w - 0.8}
            height={h - 0.8}
            rx="0.8"
            fill={color}
          />
        ))}
      </svg>
      {label && (
        <figcaption className={bad ? "bad" : "good"}>{label}</figcaption>
      )}
    </figure>
  );
}

/** A card: drawings on top, then a title and a short text. */
function Card({
  title,
  children,
  art,
  wide,
}: {
  title: string;
  children: ReactNode;
  art: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className={wide ? "card wide" : "card"}>
      <div className="art">{art}</div>
      <div>
        <h4>{title}</h4>
        <p>{children}</p>
      </div>
    </div>
  );
}

// A bottom layer of boxes lying flat, used under several drawings.
const floor: Box[] = [
  [0, 40, 26, 12, C.a],
  [26, 40, 26, 12, C.b],
];

/** The score over the search: 4 seeds, each climbing with dips early on. The best one is bright. */
function SearchChart() {
  // Each search climbs fast and levels off at its own height. The noise (the worse changes it keeps) is big early
  // and dies away. y is down the drawing, so a high score is a small y.
  const line = (seed: number, end: number) => {
    let s = seed * 7919;
    const pts: string[] = [];
    for (let i = 0; i <= 60; i++) {
      s = (s * 9301 + 49297) % 233280;
      const t = i / 60,
        noise = (s / 233280 - 0.5) * 16 * (1 - t) ** 2;
      const y = 50 - (50 - end) * (1 - Math.exp(-4 * t)) + noise;
      pts.push(
        `${(t * 200).toFixed(1)},${Math.max(4, Math.min(52, y)).toFixed(1)}`,
      );
    }
    return pts.join(" ");
  };
  return (
    // Stretched to the height of the steps beside it: the lines keep their width.
    <svg
      className="chart"
      viewBox="0 0 200 56"
      preserveAspectRatio="none"
      aria-hidden
    >
      <rect width="200" height="56" rx="3" fill={C.inside} />
      {[
        [2, 16],
        [3, 20],
        [4, 24],
      ].map(([seed, end]) => (
        <polyline
          key={seed}
          points={line(seed, end)}
          fill="none"
          stroke={C.back}
          strokeWidth="1.2"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {/* The best search ends highest. */}
      <polyline
        points={line(1, 10)}
        fill="none"
        stroke="#d5dbe3"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/** Explains in plain English what the planner tries to do, and how it differs from usual packing programs. */
export function Help({ onClose }: { onClose: () => void }) {
  // The setup steps for AI apps open on top of the help. Closing them goes back to the same place in the help.
  const [agent, setAgent] = useState(false);
  return (
    <>
      <Dialog
        title="How Snug plans the shelves"
        onClose={onClose}
        className="help-dialog"
      >
        <div className="prose">
          <p className="lead">
            Snug gives each possible layout a score, and looks for the layout
            with the highest score. The score comes from these parts, most
            important first. The side panel has a slider for each weight, and a
            button that resets them all.
          </p>

          <h3>What it tries to do</h3>
          <div className="cards">
            <Card
              wide
              title="1. Every game fits"
              art={
                <Cube
                  boxes={[
                    ...floor,
                    [0, 18, 16, 22, C.c],
                    [16, 26, 36, 14, C.d],
                  ]}
                />
              }
            >
              A game that is left out costs more than any other gain can make
              up.
            </Card>
            <Card
              title="2. Full cubes"
              art={
                <>
                  <Cube boxes={[[0, 39, 52, 13, C.a]]} label="25% fill" bad />
                  <Cube
                    boxes={[
                      ...floor,
                      [0, 20, 52, 20, C.c],
                      [0, 8, 34, 12, C.d],
                    ]}
                    label="77% fill"
                  />
                </>
              }
            >
              Fill is the part of the front that boxes cover. The average
              counts, and the emptiest cube counts again at ×{T.worst}, so no
              cube is left bare.
            </Card>
            <Card
              title="3. Tidy gaps"
              art={
                <>
                  <Cube
                    boxes={[
                      ...floor,
                      [0, 22, 14, 18, C.c],
                      [14, 30, 18, 10, C.d],
                      [32, 16, 20, 24, C.e],
                    ]}
                    label="ragged gap"
                    bad
                  />
                  <Cube
                    boxes={[...floor, [0, 24, 52, 16, C.c]]}
                    label="one rectangle"
                  />
                </>
              }
            >
              The empty space looks best as one plain rectangle. Each extra
              corner in it costs {T.tidy}% fill (the Tidiness slider).
            </Card>
            <Card
              title="4. Several games in each cube"
              art={
                <>
                  <Cube boxes={[[0, 8, 52, 44, C.b]]} label="1 game" bad />
                  <Cube
                    boxes={[
                      [0, 36, 52, 16, C.a],
                      [0, 24, 52, 12, C.c],
                      [0, 14, 52, 10, C.d],
                      [0, 6, 52, 8, C.e],
                    ]}
                    label="4 games"
                  />
                </>
              }
            >
              A cube that shows fewer than {T.minShown} games costs a little.
              Each game that shows adds a little, so many fronts beat one big
              lid.
            </Card>
            <Card
              title="5. Few hidden games"
              art={
                <Cube
                  boxes={[
                    [4, 14, 44, 38, C.back],
                    [0, 30, 52, 22, C.a],
                  ]}
                  label="back row"
                  bad
                />
              }
            >
              A game in the back row, behind other boxes, costs a little for the
              area that you cannot see. Star a game in the Games window to make
              it a favourite. A favourite never goes in the back row. The search
              tries to make room for it at the front.
            </Card>
            <Card
              title="6. Expansions with their base game"
              art={
                <Cube
                  boxes={[
                    [0, 32, 52, 20, C.e],
                    [0, 22, 52, 10, "#a77a83"],
                    [0, 14, 52, 8, "#c0959d"],
                    [0, 6, 30, 8, C.a],
                  ]}
                  label="one family"
                />
              }
            >
              Each expansion in the same cube as its base game adds {T.together}
              % fill. Families stay together unless that costs a lot.
            </Card>
            <Card
              title="7. Straight sides on piles"
              art={
                <>
                  <Cube
                    boxes={[
                      [0, 38, 52, 14, C.a],
                      [10, 26, 32, 12, C.b],
                      [16, 16, 20, 10, C.c],
                    ]}
                    label="4 steps"
                    bad
                  />
                  <Cube
                    boxes={[
                      [0, 38, 52, 14, C.a],
                      [0, 26, 52, 12, C.b],
                      [0, 16, 52, 10, C.c],
                    ]}
                    label="no steps"
                  />
                </>
              }
            >
              A step is where boxes on top stop more than 1 cm short of a side.
              Each step costs {T.steps}% fill (in More options).
            </Card>
            <Card
              title="8. Games grouped by genre"
              art={
                <>
                  <Cube
                    boxes={[
                      [0, 38, 52, 14, C.a],
                      [0, 26, 52, 12, C.e],
                      [0, 16, 52, 10, C.a],
                    ]}
                    label="mixed"
                    bad
                  />
                  <Cube
                    boxes={[
                      [0, 38, 52, 14, C.a],
                      [0, 26, 52, 12, C.a],
                      [0, 16, 52, 10, C.a],
                    ]}
                    label="one genre"
                  />
                </>
              }
            >
              BGG gives each game family labels, such as "Game: Werewolf /
              Mafia". A family label is not a base game and its expansions. Snug
              ignores labels that start with "Misc:", "Crowdfunding:", "Digital
              Implementations:", "Components:", "Theme:", "Players:",
              "Animals:", "Country:" or "Creatures:". Snug also reads BGG
              mechanisms, which say how a game plays. The "Traitor Game"
              mechanism gives Saboteur the same group as Blood on the
              Clocktower, Avalon and Werewolves. Games with "Game: Werewolf /
              Mafia" join that group too. Game and Series labels come before
              other labels when Snug picks a group. Otherwise it uses the label
              that the game shares with the most other games in your collection.
              A game counts in each of its labels. The main genre of a cube is
              the label that most of its games have. The side panel has a
              switch, "Keep each genre together". It is off at first. The search
              builds four layouts group by group. If every game fits and every
              group is in one cube, it keeps the best of those and skips the
              long search. Otherwise it tries swaps that put a whole group in
              one cube. A swap happens only when every game still fits. A group
              can still span cubes when it does not fit in one. More options has
              a slider for the cost of a game outside its cube's main genre. At
              0, genres can mix in a cube at no cost.
            </Card>
          </div>

          <h3>What it never does</h3>
          <p>
            Every layout must stand up when you take a game out and put it back.
          </p>
          <div className="cards three">
            <Card
              title="No box on a smaller box"
              art={
                <Cube
                  boxes={[
                    [14, 36, 24, 16, C.a],
                    [0, 20, 52, 16, C.warn],
                  ]}
                  bad
                />
              }
            >
              A box never rests on a box that is too small or too shallow for
              it.
            </Card>
            <Card
              title="No standing on standing"
              art={
                <Cube
                  boxes={[
                    [18, 30, 14, 22, C.a],
                    [18, 8, 14, 22, C.warn],
                  ]}
                  bad
                />
              }
            >
              A standing box never stands on another standing box.
            </Card>
            <Card
              title="No overhang"
              art={
                <Cube
                  boxes={[
                    [0, 38, 30, 14, C.a],
                    [12, 26, 36, 12, C.warn],
                  ]}
                  bad
                />
              }
            >
              A box never sticks out past the box under it, or more than the gap
              to the wall at the back.
            </Card>
          </div>

          <h3>How it searches</h3>
          <div className="search">
            <div className="steps">
              <div>
                <span className="n">1</span>Each cube holds columns. A column is
                a pile of layers. A layer is boxes side by side, lying flat or
                standing up. A game that you pin to a cube in the Games window
                goes only in that cube.
              </div>
              <div>
                <span className="n">2</span>Snug starts from a good first guess,
                then makes thousands of small changes:
              </div>
              <div className="chips">
                <span>move a game</span>
                <span>swap two games</span>
                <span>turn a box</span>
                <span>stand a layer up</span>
              </div>
              <div>
                <span className="n">3</span>It keeps a change that gives a
                better score. Early on, it also keeps some worse ones, to get
                out of a layout that it cannot improve one step at a time. This
                method is called simulated annealing.
              </div>
              <div>
                <span className="n">4</span>
                <span>
                  Up to 4 of these searches run at the same time, each from a
                  different seed (the start of its random choices). Snug shows
                  the best result. <i>Try more seeds</i> runs the next seeds,
                  and keeps the new plan only if it scores higher.
                </span>
              </div>
            </div>
            <figure className="chart-box">
              <SearchChart />
              <figcaption>
                The score of 4 searches over time. Big jumps early, calm at the
                end.
              </figcaption>
            </figure>
          </div>

          <h3>The final touches</h3>
          <div className="cards">
            <Card
              title="Short piles outside"
              art={
                <>
                  <Cube
                    boxes={[
                      [0, 36, 18, 16, C.a],
                      [18, 6, 34, 46, C.c],
                    ]}
                  />
                  <Cube
                    boxes={[
                      [0, 6, 34, 46, C.d],
                      [34, 36, 18, 16, C.b],
                    ]}
                  />
                </>
              }
            >
              Shorter piles go to the outer side of each unit, and taller piles
              go toward the middle. Only the height of the whole pile counts,
              not the boxes in it. A stack of flat boxes keeps a straight edge
              on the side toward the middle, and its uneven ends face the outer
              wall.
            </Card>
            <Card
              title="Flush boxes"
              art={
                <>
                  <Cube
                    boxes={[
                      [0, 36, 16, 16, C.a],
                      [22, 30, 14, 22, C.b],
                    ]}
                    label="narrow gap"
                    bad
                  />
                  <Cube
                    boxes={[
                      [0, 36, 16, 16, C.a],
                      [16, 30, 14, 22, C.b],
                    ]}
                    label="space at the wall"
                  />
                </>
              }
            >
              Boxes go flush against their neighbors. Free space goes to the
              wall, not into narrow gaps between boxes.
            </Card>
            <Card
              title="Families touch"
              art={
                <Cube
                  boxes={[
                    [0, 36, 26, 16, C.e],
                    [26, 36, 26, 16, "#a77a83"],
                    [0, 24, 26, 12, C.a],
                    [26, 26, 26, 10, "#c0959d"],
                  ]}
                  label="one family, side by side"
                />
              }
            >
              An expansion moves next to its base game or another expansion of
              the same game, when the shelf stays stable. Then the boxes above
              line up again on their new base.
            </Card>
          </div>
          <p className="note">
            The search scores each layout after these touches, so it plans for
            how the shelf will look.
          </p>

          <h3>How this differs from usual packing programs</h3>
          <div className="compare">
            <div className="head">
              Usual packing programs come from shipping
            </div>
            <div className="head">Snug</div>
            <div>Use as few containers as possible.</div>
            <div>
              The shelves are fixed. Spread the games so that every cube looks
              full.
            </div>
            <div>Count the whole volume.</div>
            <div>
              Only the front counts, because that is what you see. Depth matters
              only for stability and the back row.
            </div>
            <div>Count how much space is left.</div>
            <div>The shape of the empty space counts, not only its size.</div>
            <div>A box can go anywhere that it fits.</div>
            <div>
              Every pile must be stable when you take a game out and put it
              back.
            </div>
          </div>

          <h3>Use Snug with an AI app</h3>
          <button className="agent" onClick={() => setAgent(true)}>
            <svg
              viewBox="0 0 24 24"
              width="28"
              height="28"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3v3" />
              <circle
                cx="12"
                cy="2.5"
                r="0.8"
                fill="currentColor"
                stroke="none"
              />
              <rect x="4" y="6" width="16" height="13" rx="3.5" />
              <circle
                cx="9"
                cy="12"
                r="1.4"
                fill="currentColor"
                stroke="none"
              />
              <circle
                cx="15"
                cy="12"
                r="1.4"
                fill="currentColor"
                stroke="none"
              />
              <path d="M9.5 16h5" />
              <path d="M2 11v4M22 11v4" />
            </svg>
            <span>
              <span className="agent-title">Connect your AI agent</span>
              <span className="agent-text">
                Send a photo of your shelves to Claude or ChatGPT, and get a
                Snug plan back.
              </span>
            </span>
          </button>

          <div className="cards three about">
            <div className="card">
              <h4>Source code</h4>
              <p>
                Snug is open-source software, under the MIT licence. Anyone can
                read, use and change the code on{" "}
                <a
                  href="https://github.com/jerbob/snug"
                  target="_blank"
                  rel="noreferrer"
                >
                  GitHub
                </a>
                .
              </p>
            </div>
            <div className="card">
              <h4>Support Snug</h4>
              <p>
                Snug is free, with no ads. If it helps you, pay what you like on{" "}
                <a
                  href="https://ko-fi.com/jerbob"
                  target="_blank"
                  rel="noreferrer"
                >
                  Ko-fi
                </a>
                . It pays for hosting.
              </p>
            </div>
            <div className="card">
              <h4>Privacy</h4>
              <p>
                Snug keeps your data in your browser. See the{" "}
                <a href="/privacy/" target="_blank" rel="noreferrer">
                  privacy page
                </a>
                .
              </p>
            </div>
            <div className="card">
              <h4>Credits</h4>
              <p>
                Person:{" "}
                <a
                  href="https://github.com/BoQsc/Godot-Male-Base-Mesh"
                  target="_blank"
                  rel="noreferrer"
                >
                  3D Male Base Mesh
                </a>{" "}
                (CC0).
              </p>
            </div>
          </div>
          {/* BGG's API terms: a public app shows the "Powered by BGG" logo, linked to BoardGameGeek. */}
          <a
            className="bgg-logo"
            href="https://boardgamegeek.com"
            target="_blank"
            rel="noreferrer"
          >
            <img
              src="/powered-by-bgg.svg"
              alt="Powered by BGG"
              width={205}
              height={46}
            />
          </a>
        </div>
      </Dialog>
      {agent && <Agent onClose={() => setAgent(false)} />}
    </>
  );
}
