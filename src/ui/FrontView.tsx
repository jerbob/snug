import type { Layout, Shelf } from '../core/types'
import { gameById } from './collection'
import { PANEL, cubeOrigins, gameColor } from './geometry'

interface Props {
  shelf: Shelf
  layout: Layout
  fills: Record<string, number>
  corners: Record<string, number>
}

/** The shelves as you see them from the front. Gaps are hatched. */
export function FrontView({ shelf, layout, fills, corners }: Props) {
  const origins = cubeOrigins(shelf)
  const all = [...origins.values()]
  const minX = Math.min(...all.map((o) => o.x)) - PANEL
  const maxX = Math.max(...all.map((o) => o.x + o.cube.w)) + PANEL
  const top = Math.max(...all.map((o) => o.y + o.cube.h)) + PANEL
  // SVG y goes down: flip with top - y.
  const flip = (y: number) => top - y

  return (
    <svg className="front" viewBox={`${minX} 0 ${maxX - minX} ${top}`} role="img" aria-label="Front view of the shelves">
      <defs>
        <pattern id="gap" width="2" height="2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="2" height="2" fill="#0f1216" />
          <line x1="0" y1="0" x2="0" y2="2" stroke="#ff6b81" strokeOpacity="0.18" strokeWidth="0.4" />
        </pattern>
      </defs>
      {shelf.units.map((unit) => {
        const cubes = all.filter((o) => o.cube.unitId === unit.id)
        const x0 = Math.min(...cubes.map((o) => o.x)) - PANEL
        const x1 = Math.max(...cubes.map((o) => o.x + o.cube.w)) + PANEL
        const y0 = Math.min(...cubes.map((o) => o.y)) - PANEL
        const y1 = Math.max(...cubes.map((o) => o.y + o.cube.h)) + PANEL
        return <rect key={unit.id} className="frame" x={x0} y={flip(y1)} width={x1 - x0} height={y1 - y0} />
      })}
      {all.map(({ cube, x, y }) => {
        const overflow = cube.id === shelf.overflowCubeId
        return (
          <g key={cube.id}>
            <rect x={x} y={flip(y + cube.h)} width={cube.w} height={cube.h} fill="url(#gap)" />
            {layout.placed
              .filter((p) => p.cubeId === cube.id)
              .map((p) => {
                const game = gameById.get(p.gameId)!
                const bx = x + p.x
                const by = flip(y + p.y + p.h)
                const vertical = p.h > p.w * 1.2
                const size = Math.min(2.4, Math.max(1.1, (vertical ? p.w : p.h) * 0.5))
                return (
                  <g key={p.gameId}>
                    <title>{`${game.name}\n${p.w.toFixed(1)} wide × ${p.h.toFixed(1)} high × ${p.d.toFixed(1)} deep (cm)`}</title>
                    <rect className="box" x={bx} y={by} width={p.w} height={p.h} rx={0.3} fill={gameColor(game.id, game.baseId)} />
                    <svg x={bx} y={by} width={p.w} height={p.h}>
                      <text
                        className="label"
                        fontSize={size}
                        transform={vertical ? `translate(${p.w / 2} ${p.h - 1}) rotate(-90)` : `translate(0.8 ${p.h / 2})`}
                        dominantBaseline="middle"
                      >
                        {game.name}
                      </text>
                    </svg>
                  </g>
                )
              })}
            <text className="fill" x={x + cube.w - 0.6} y={flip(y) + PANEL * 0.75} textAnchor="end">
              {overflow ? 'overflow · ' : ''}{Math.round((fills[cube.id] ?? 0) * 100)}%{!overflow && corners[cube.id] ? ` · +${corners[cube.id]} corners` : ''}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
