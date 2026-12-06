import { Edges, OrbitControls } from '@react-three/drei'
import { Canvas, useLoader } from '@react-three/fiber'
import { Suspense, useMemo, useState } from 'react'
import { SRGBColorSpace, TextureLoader } from 'three'
import type { Game, Layout, Placed, Rules, Shelf } from '../core/types'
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
          const url = covers[game.id]
          return (
            <group
              key={p.gameId}
              position={[o.x + p.x + p.w / 2, o.y + p.y + p.h / 2, -p.d / 2]}
              onPointerOver={(e) => { e.stopPropagation(); setHover(`${game.name} · ${p.w.toFixed(1)} × ${p.h.toFixed(1)} × ${p.d.toFixed(1)} cm`) }}
              onPointerOut={() => setHover(null)}
            >
              {url
                ? <Suspense fallback={<Box p={p} game={game} />}><CoveredBox p={p} game={game} url={url} /></Suspense>
                : <Box p={p} game={game} />}
            </group>
          )
        })}
      </Canvas>
      <div className="hover">{hover ?? 'Drag to turn. Scroll to zoom. Point at a box for its name.'}</div>
    </div>
  )
}

/** Box covers from scripts/bgg-import.ts, by BGG id. The folder is empty until the script runs. */
const covers: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/covers/*.jpg', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.split('/').pop()!.replace('.jpg', ''), url as string]),
)

const near = (a: number, b: number) => Math.abs(a - b) < 0.05
/** True when a face of size a × b is the lid: the two largest sides of the box. */
function isLid(game: Game, a: number, b: number) {
  const [, mid, big] = [...game.dims].sort((x, y) => x - y)
  return near(Math.max(a, b), big) && near(Math.min(a, b), mid)
}

function Box({ p, game }: { p: Placed; game: Game }) {
  return (
    <mesh>
      <boxGeometry args={[p.w, p.h, p.d]} />
      <meshStandardMaterial color={gameColor(game.id, game.baseId)} />
      <Edges color="#05070a" />
    </mesh>
  )
}

/** A box with the cover on its lid, when the lid faces the front or the top. Other faces keep the game color. */
function CoveredBox({ p, game, url }: { p: Placed; game: Game; url: string }) {
  const loaded = useLoader(TextureLoader, url)
  // BoxGeometry faces: +x, -x, +y (top), -y, +z (front), -z.
  const face = isLid(game, p.w, p.h) ? 4 : isLid(game, p.w, p.d) ? 2 : -1
  const texture = useMemo(() => {
    const tex = loaded.clone()
    tex.colorSpace = SRGBColorSpace
    const img = loaded.image as { width: number; height: number }
    const faceWide = face === 4 ? p.w > p.h : p.w > p.d
    // Turn the cover when its long side does not run along the long side of the face.
    tex.center.set(0.5, 0.5)
    tex.rotation = (img.width > img.height) === faceWide ? 0 : Math.PI / 2
    return tex
  }, [loaded, face, p.w, p.h, p.d])
  const color = gameColor(game.id, game.baseId)
  return (
    <mesh>
      <boxGeometry args={[p.w, p.h, p.d]} />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        i === face
          ? <meshBasicMaterial key={i} attach={`material-${i}`} map={texture} /> // unlit, so the art keeps its colors
          : <meshStandardMaterial key={i} attach={`material-${i}`} color={color} />
      ))}
      <Edges color="#05070a" />
    </mesh>
  )
}
