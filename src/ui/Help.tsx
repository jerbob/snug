import { Dialog } from './Dialog'

/** Explains in plain English what the planner tries to do, and how it differs from usual packing programs. */
export function Help({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="How Snug plans the shelves" onClose={onClose} className="narrow">
      <div className="prose">
        <h3>What it tries to do</h3>
        <p>Snug gives each possible layout a score. It looks for the layout with the highest score. The score comes from these parts, most important first:</p>
        <ul>
          <li><b>Every game fits.</b> A game that is left out costs more than any other gain can make up.</li>
          <li><b>Full cubes.</b> Fill is the part of the front of a cube that boxes cover. The average fill counts, and the emptiest cube counts again at half weight. So no single cube is left bare.</li>
          <li><b>Tidy gaps.</b> The empty space in a cube looks best as one plain rectangle. Each extra corner in the empty space costs some fill. The Tidiness slider sets how much. The side panel has a slider for each weight on this list, for the two stability rules, and a button that resets them all.</li>
          <li><b>Several games in each cube.</b> A cube that shows fewer than 4 games costs a little. Each game that a cube shows also adds a little, so many smaller fronts beat one big lid that covers the cube.</li>
          <li><b>Few hidden games.</b> A game in the back row, behind other boxes, costs a little for the area that you cannot see.</li>
          <li><b>Expansions with their base game.</b> Each expansion in the same cube as its base game adds a bonus, 20% fill by default. So families stay together unless that costs a lot of fill.</li>
          <li><b>Straight sides on piles.</b> A step is a place where the boxes on top of a box stop more than 1 cm short of its left or right side. Each step costs some fill, 3.5% by default, so piles of boxes of the same width win. More options has the slider.</li>
        </ul>

        <h3>What it never does</h3>
        <p>Every layout must stand up. A box never rests on a box that is too small or too shallow for it. A standing box never stands on another standing box. A box never sticks out past the box under it, or more than the gap to the wall at the back.</p>

        <h3>How it searches</h3>
        <p>Each cube holds columns. A column is a pile of layers. A layer is boxes side by side, lying flat or standing up. Snug starts from a good first guess. Then it makes thousands of small changes: it moves a game, swaps two games, turns a box, or stands a layer up. It keeps a change that gives a better score. Early on, it also keeps some changes that give a worse score. This lets it get out of a layout that it cannot improve one step at a time. This method is called simulated annealing.</p>
        <p>Snug runs 4 of these searches at the same time, each from a different seed (the start of its random choices). It shows the best result.</p>

        <h3>The final touches</h3>
        <ul>
          <li>Shorter piles go to the outer side of each unit, and taller piles go toward the middle.</li>
          <li>A pile that reaches three quarters of the cube height counts as full. Between two full piles, the one with the taller bottom box goes toward the middle. So a tall standing box goes toward the middle, and a full pile of flat boxes goes outside.</li>
          <li>Boxes go flush against their neighbors. Free space goes to the wall, not into narrow gaps between boxes.</li>
          <li>An expansion moves next to its base game or another expansion of the same game, when the shelf stays stable. Inside a stack, boxes change order. Side by side, piles swap places, unless a shorter pile would end up toward the middle.</li>
        </ul>
        <p>The search scores each layout after these touches, so it plans for how the shelf will look.</p>

        <h3>How this differs from usual packing programs</h3>
        <p>Usual packing programs come from shipping. They put as much as possible into as few containers as possible. A box can go anywhere that it fits. Snug works in a different way:</p>
        <ul>
          <li>The shelves are fixed. Snug does not try to use fewer cubes. It spreads the games so that every cube looks full.</li>
          <li>Only the front counts, because that is what you see. Depth matters only for stability and for the back row.</li>
          <li>The shape of the empty space counts, not only its size.</li>
          <li>Every pile must be stable when you take a game out and put it back.</li>
        </ul>

        <h3>Source code</h3>
        <p>Snug is open-source software, under the MIT licence. Anyone can read, use and change the code: it is on <a href="https://github.com/jerbob/snug" target="_blank" rel="noreferrer">GitHub</a>.</p>
        <h3>Support Snug</h3>
        <p>Snug is free, with no ads. If it helps you, you can pay what you like on <a href="https://ko-fi.com/jerbob" target="_blank" rel="noreferrer">Ko-fi</a>. The money pays for hosting and keeps Snug free.</p>
        <h3>Credits</h3>
        <p>Person: <a href="https://github.com/BoQsc/Godot-Male-Base-Mesh">3D Male Base Mesh</a> (CC0).</p>
        {/* BGG's API terms: a public app shows the "Powered by BGG" logo, linked to BoardGameGeek. */}
        <a className="bgg-logo" href="https://boardgamegeek.com" target="_blank" rel="noreferrer"><img src="/powered-by-bgg.svg" alt="Powered by BGG" width={205} height={46} /></a>
      </div>
    </Dialog>
  )
}
