import { Edges, OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { useState } from 'react'
import type { Layout, Rules, Shelf } from '../core/types'
import { gameById } from './collection'
import { cubeOrigins, gameColor } from './geometry'

interface Props {
  shelf: Shelf
  layout: Layout
  rules: Rules
}

/** The shelves in 3D. The front is at z = 0, and the wall is behind the units. Drag to turn. */
export function View3D({ shelf, layout, rules }: Props) {
  const origins = cubeOrigins(shelf)
  const all = [...origins.values()]
  const top = Math.max(...all.map((o) => o.y + o.cube.h))
  const width = Math.max(...all.map((o) => o.x + o.cube.w)) - Math.min(...all.map((o) => o.x))
  const depth = all[0].cube.d
  const wallZ = -(depth + rules.maxBackOverhang)
  const [hover, setHover] = useState<string | null>(null)

  return (
    <div className="view3d">
      <Canvas camera={{ position: [width * 0.9, top * 0.65, top * 1.45], fov: 40 }}>
        <ambientLight intensity={1.2} />
        <directionalLight position={[60, 200, 150]} intensity={1.6} />
        <OrbitControls target={[0, top / 2, -depth / 2]} makeDefault />

        <mesh position={[0, top / 2, wallZ - 0.5]}>
          <boxGeometry args={[width + 30, top + 20, 1]} />
          <meshStandardMaterial color="#1b1f26" />
        </mesh>

        {all.map(({ cube, x, y }) => (
          <mesh key={cube.id} position={[x + cube.w / 2, y + cube.h / 2, -cube.d / 2]}>
            <boxGeometry args={[cube.w, cube.h, cube.d]} />
            <meshBasicMaterial transparent opacity={0.04} depthWrite={false} />
            <Edges color={cube.id === shelf.overflowCubeId ? '#ff6b81' : '#3a4250'} />
          </mesh>
        ))}

        {layout.placed.map((p) => {
          const o = origins.get(p.cubeId)!
          const game = gameById.get(p.gameId)!
          return (
            <mesh
              key={p.gameId}
              position={[o.x + p.x + p.w / 2, o.y + p.y + p.h / 2, -p.d / 2]}
              onPointerOver={(e) => { e.stopPropagation(); setHover(`${game.name} · ${p.w.toFixed(1)} × ${p.h.toFixed(1)} × ${p.d.toFixed(1)} cm`) }}
              onPointerOut={() => setHover(null)}
            >
              <boxGeometry args={[p.w, p.h, p.d]} />
              <meshStandardMaterial color={gameColor(game.id, game.baseId)} />
              <Edges color="#05070a" />
            </mesh>
          )
        })}
      </Canvas>
      <div className="hover">{hover ?? 'Drag to turn. Scroll to zoom. Point at a box for its name.'}</div>
    </div>
  )
}
