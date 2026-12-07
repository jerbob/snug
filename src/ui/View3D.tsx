import { Edges, OrbitControls } from '@react-three/drei'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { type RefObject, type ReactNode, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { CanvasTexture, type Group, type Material, type Mesh, type MeshStandardMaterial, type PerspectiveCamera, SRGBColorSpace, Vector3 } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { Game, Layout, Placed, Rules, Shelf } from '../core/types'
import { cubeOrigins, gameColor, GHOST, isLight, PANEL, stacks } from './geometry'
import { Human } from './Human'

interface Props {
  shelf: Shelf
  layout: Layout
  rules: Rules
  gameById: Map<string, Game>
  /** Share of the run done (0 to 1) while the search runs, or none when it is done. The boxes fade in as it rises. */
  progress?: number
  /** Shown over the view, top right: the score of the layout. */
  children?: ReactNode
}

/** The shelves in 3D. The front is at z = 0, and the wall is behind the units. Drag to turn. */
export function View3D({ shelf, layout, rules, gameById, progress, children }: Props) {
  const origins = cubeOrigins(shelf)
  const all = [...origins.values()]
  const top = Math.max(...all.map((o) => o.y + o.cube.h))
  const width = Math.max(...all.map((o) => o.x + o.cube.w)) - Math.min(...all.map((o) => o.x))
  const depth = Math.max(...all.map((o) => o.cube.d))
  const stand = shelf.standHeight ?? 0
  const wallZ = -(depth + rules.maxBackOverhang)
  const [hover, setHover] = useState<string | null>(null)
  // The cube that is open on its own, or none for the whole shelf. A cube can go away while it is open (a shelf edit).
  const [picked, setPicked] = useState<string | null>(null)
  const focus = picked && origins.has(picked) ? picked : null
  const f = focus ? origins.get(focus)! : null
  // Opacity of everything outside the open cube: 1 for the whole shelf, fading to 0 when a cube opens.
  const others = useRef(1)
  // Hidden things do not react to the pointer.
  const live = (cubeId: string) => !focus || cubeId === focus
  // A click opens the cube. A drag (to turn the view) is not a click.
  const open = (cubeId: string) => (e: { delta: number; stopPropagation: () => void }) => {
    if (e.delta > 4 || !live(cubeId)) return
    e.stopPropagation()
    setPicked(cubeId)
  }
  // The box under the pointer can fade away: forget its name when the view changes.
  useEffect(() => setHover(null), [focus])
  useEffect(() => {
    if (!focus) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPicked(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focus])

  return (
    <div className="view3d">
      <Canvas camera={{ position: [width * 0.9 + 25, top * 0.6, top * 1.5], fov: 40 }}>
        <ambientLight intensity={1.2} />
        <directionalLight position={[60, 200, 150]} intensity={1.6} />
        <OrbitControls target={[25, top / 2, -depth / 2]} makeDefault />
        <FadeDriver amount={others} to={focus ? 0 : 1} />
        <FocusCamera target={f && { x: f.x + f.cube.w / 2, y: f.y + f.cube.h / 2, z: -f.cube.d / 2, w: f.cube.w, h: f.cube.h, d: f.cube.d }} />

        <mesh position={[0, top / 2, wallZ - 0.5]}>
          <boxGeometry args={[width + 30, top + 20, 1]} />
          {/* Translucent, so the shelf shows through it from behind */}
          <meshStandardMaterial color="#1b1f26" transparent opacity={0.6} depthWrite={false} />
        </mesh>

        {/* A person for scale, beside the shelf */}
        <Fade amount={others}><Suspense fallback={null}><Human position={[width / 2 + 45, 0, -depth / 2]} /></Suspense></Fade>

        {/* A stand under each stack, as wide as its bottom unit: a frame and four legs, in the same grey as the person */}
        <Fade amount={others}>{stand > 0 && stacks(shelf).map((st, i) => {
          const bottom = st.units[st.units.length - 1]
          const standW = bottom.cols * bottom.cube.w + (bottom.cols + 1) * PANEL
          const cx = st.x + st.w / 2, d = bottom.cube.d
          return (
            <group key={i} position={[cx, 0, -d / 2]}>
              <mesh position={[0, stand - 2.5, 0]}>
                <boxGeometry args={[standW, 5, d]} />
                <meshStandardMaterial {...GHOST} />
              </mesh>
              {[-1, 1].flatMap((sx) => [-1, 1].map((sz) => (
                <mesh key={`${sx}${sz}`} position={[sx * (standW / 2 - 3), (stand - 5) / 2, sz * (d / 2 - 3)]}>
                  <boxGeometry args={[4, stand - 5, 4]} />
                  <meshStandardMaterial {...GHOST} />
                </mesh>
              )))}
            </group>
          )
        })}</Fade>

        {all.map(({ cube, x, y }) => (
          <Fade key={cube.id} amount={cube.id === focus ? undefined : others}>
            <mesh position={[x + cube.w / 2, y + cube.h / 2, -cube.d / 2]} onClick={open(cube.id)}>
              <boxGeometry args={[cube.w, cube.h, cube.d]} />
              <meshBasicMaterial transparent opacity={0.04} depthWrite={false} />
              <Edges color="#3a4250" />
            </mesh>
          </Fade>
        ))}

        {/* While an editor is open, the last layout can name a removed cube or game: skip those boxes. */}
        {layout.placed.filter((p) => origins.has(p.cubeId) && gameById.has(p.gameId)).map((p) => {
          const o = origins.get(p.cubeId)!
          const game = gameById.get(p.gameId)!
          const fade = p.cubeId === focus ? undefined : others
          return (
            <Fade key={p.gameId} amount={fade}>
            <mesh
              position={[o.x + p.x + p.w / 2, o.y + p.y + p.h / 2, -(p.z ?? 0) - p.d / 2]}
              userData={{ ownFade: true }}
              onPointerOver={(e) => { if (!live(p.cubeId)) return; e.stopPropagation(); setHover(`${game.name} · ${p.w.toFixed(1)} × ${p.h.toFixed(1)} × ${p.d.toFixed(1)} cm${p.z ? ' · back row' : ''}`) }}
              onPointerOut={() => setHover(null)}
              onClick={open(p.cubeId)}
            >
              <boxGeometry args={[p.w, p.h, p.d]} />
              <TitledFaces p={p} game={game} gameById={gameById} progress={progress} sharp={p.cubeId === focus} fade={fade} />
              <Edges color="#05070a" />
            </mesh>
            </Fade>
          )
        })}
      </Canvas>
      {children}
      {focus && <button className="back" onClick={() => setPicked(null)}>← Whole shelf</button>}
      <div className="hover">{hover ?? (focus ? 'Drag to turn. Scroll to zoom. Escape goes back to the whole shelf.' : 'Drag to turn. Scroll to zoom. Point at a box for its name. Click a cube to look inside it.')}</div>
      <div className="credit">
        Person: <a href="https://github.com/BoQsc/Godot-Male-Base-Mesh">3D Male Base Mesh</a> (CC0).
      </div>
    </div>
  )
}

/**
 * Points the camera straight at the front of one cube, close enough to fill the view.
 * With no target, it puts the camera back where it was before.
 */
function FocusCamera({ target }: { target: { x: number; y: number; z: number; w: number; h: number; d: number } | null }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  const before = useRef<{ position: Vector3; target: Vector3 } | null>(null)
  // The camera glides from where it is to the goal: [position, target] at the start and at the end, and the time done (0 to 1).
  const glide = useRef<{ from: [Vector3, Vector3]; to: [Vector3, Vector3]; t: number } | null>(null)
  const key = target && `${target.x},${target.y}`
  useEffect(() => {
    if (!controls) return
    let to: [Vector3, Vector3]
    if (target) {
      before.current ??= { position: camera.position.clone(), target: controls.target.clone() }
      // Fit the cube front with a margin, in height and in width.
      const half = (Math.max(target.h, target.w / camera.aspect) * 1.3) / 2
      const distance = half / Math.tan((camera.fov * Math.PI) / 360)
      to = [new Vector3(target.x, target.y, target.z + target.d / 2 + distance), new Vector3(target.x, target.y, target.z)]
    } else if (before.current) {
      to = [before.current.position, before.current.target]
      before.current = null
    } else return
    glide.current = { from: [camera.position.clone(), controls.target.clone()], to, t: 0 }
  }, [key, controls])
  useFrame((_, dt) => {
    const g = glide.current
    if (!g || !controls) return
    g.t = Math.min(1, g.t + dt / GLIDE_SECONDS)
    const k = g.t < 0.5 ? 4 * g.t ** 3 : 1 - (-2 * g.t + 2) ** 3 / 2 // ease in and out
    camera.position.lerpVectors(g.from[0], g.to[0], k)
    controls.target.lerpVectors(g.from[1], g.to[1], k)
    controls.update()
    if (g.t === 1) glide.current = null
  })
  return null
}

const GLIDE_SECONDS = 0.6
const FADE_SECONDS = 0.4

/** Moves `amount` toward `to` at a steady rate, so that the things outside the open cube fade out and back in. */
function FadeDriver({ amount, to }: { amount: RefObject<number>; to: number }) {
  useFrame((_, dt) => {
    const a = amount.current
    if (a !== to) amount.current = to > a ? Math.min(to, a + dt / FADE_SECONDS) : Math.max(to, a - dt / FADE_SECONDS)
  })
  return null
}

/**
 * Fades everything inside by `amount` (1: as drawn, 0: hidden). With no amount, it changes nothing.
 * It keeps each material's own opacity and scales it. A mesh marked `ownFade` fades its own faces, but its children still fade here.
 */
function Fade({ amount, children }: { amount?: RefObject<number>; children: ReactNode }) {
  const group = useRef<Group>(null)
  const last = useRef(1)
  useFrame(() => {
    const g = group.current
    const a = amount?.current ?? 1
    if (!g || a === last.current) return
    last.current = a
    g.visible = a > 0.001
    g.traverse((o) => {
      if (o.userData.ownFade) return
      const m = (o as Mesh).material as Material | Material[] | undefined
      for (const mat of m ? (Array.isArray(m) ? m : [m]) : []) {
        mat.userData.base ??= { opacity: mat.opacity, transparent: mat.transparent, depthWrite: mat.depthWrite }
        const b = mat.userData.base
        const see = b.transparent || a < 1
        if (mat.transparent !== see) { mat.transparent = see; mat.needsUpdate = true }
        mat.depthWrite = a < 1 ? false : b.depthWrite
        mat.opacity = b.opacity * a
      }
    })
  })
  return <group ref={group}>{children}</group>
}

/** Six materials, one per face, each with the title in white. BoxGeometry faces: +x, -x, +y, -y, +z, -z. */
function TitledFaces({ p, game, gameById, progress, sharp, fade }: {
  p: Placed; game: Game; gameById: Map<string, Game>; progress?: number; sharp: boolean; fade?: RefObject<number>
}) {
  const materials = useRef<MeshStandardMaterial[]>([])
  // While the search runs, the faces go from 15% to 85% opacity with its progress. When done, they are solid.
  // Outside the open cube, they also fade with `fade`.
  const loading = progress !== undefined
  useFrame(() => {
    const opacity = (loading ? 0.15 + 0.7 * progress : 1) * (fade?.current ?? 1)
    const see = opacity < 1
    for (const m of materials.current) {
      if (!m) continue
      if (m.transparent !== see) { m.transparent = see; m.depthWrite = !see; m.needsUpdate = true }
      m.opacity = opacity
    }
  })
  const color = gameColor(game.id, game.baseId, game.color)
  const faces: [number, number][] = [[p.d, p.h], [p.d, p.h], [p.w, p.d], [p.w, p.d], [p.w, p.h], [p.w, p.h]]
  const textures = useMemo(
    () => faces.map(([w, h]) => faceTexture(titleParts(game, gameById), color, w, h, sharp ? SHARP_PX_PER_CM : PX_PER_CM)),
    [game, color, p.w, p.h, p.d, sharp],
  )
  return textures.map((map, i) => (
    <meshStandardMaterial key={i} ref={(m) => { materials.current[i] = m! }} attach={`material-${i}`} map={map} />
  ))
}

/**
 * Splits a name like a box does: a large title and a small subtitle.
 * An expansion shows its own name large and the base game small, for example "CHILDREN OF BLOOD" over "ARKHAM HORROR: THE CARD GAME".
 */
function titleParts(game: Game, gameById: Map<string, Game>): { main: string; sub: string } {
  const base = game.baseId ? gameById.get(game.baseId)?.name : undefined
  const trim = (s: string) => s.replace(/^[\s:–—-]+/, '').trim()
  if (base && game.name.startsWith(base) && trim(game.name.slice(base.length))) return { main: trim(game.name.slice(base.length)), sub: base }
  const m = game.name.match(/^(.+?)(?::\s|\s[–—]\s|\s\()(.+)$/)
  return m ? { main: m[1], sub: m[0].slice(m[1].length).replace(/^\s*[:–—]?\s*/, '') } : { main: game.name, sub: '' }
}

const PX_PER_CM = 16
/** In the cube view, the boxes fill the screen: draw them 4 times as sharp. Only the open cube, to keep graphics memory low. */
const SHARP_PX_PER_CM = 64
const FONT = "'Avenir Next Condensed', 'Futura', 'Arial Narrow', sans-serif"
const cache = new Map<string, CanvasTexture>()

/** The game color with the title in heavy white capitals. On a face much taller than wide, the title runs down the face like a spine. */
function faceTexture({ main, sub }: { main: string; sub: string }, color: string, wcm: number, hcm: number, pxPerCm: number): CanvasTexture {
  const key = `${main}|${sub}|${wcm.toFixed(1)}|${hcm.toFixed(1)}|${pxPerCm}`
  const hit = cache.get(key)
  if (hit) return hit
  const w = Math.max(8, Math.round(wcm * pxPerCm))
  const h = Math.max(8, Math.round(hcm * pxPerCm))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!

  // Background: the game color, a little darker at the edges, with a thin inner border.
  ctx.fillStyle = color
  ctx.fillRect(0, 0, w, h)
  const shade = ctx.createLinearGradient(0, 0, 0, h)
  shade.addColorStop(0, 'rgb(255 255 255 / 0.10)')
  shade.addColorStop(1, 'rgb(0 0 0 / 0.25)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, w, h)
  const inset = Math.min(w, h) * 0.08
  const light = isLight(color)
  ctx.strokeStyle = light ? 'rgb(0 0 0 / 0.25)' : 'rgb(255 255 255 / 0.35)'
  ctx.lineWidth = Math.max(1, Math.min(w, h) * 0.02)
  ctx.strokeRect(inset, inset, w - 2 * inset, h - 2 * inset)

  // Title along the long side of the face.
  const spine = h > w * 1.2
  const long = spine ? h : w
  const short = spine ? w : h
  const words = main.toUpperCase().split(' ')
  const SUB = 0.42 // subtitle size, as a share of the title size
  ctx.font = `700 100px ${FONT}`
  const subWidth = sub ? ctx.measureText(sub.toUpperCase()).width : 0
  // Try 1 to 3 title lines and keep the layout with the largest font.
  let best = { size: 0, lines: [main.toUpperCase()] }
  for (let n = 1; n <= Math.min(3, words.length); n++) {
    const per = Math.ceil(words.length / n)
    const lines = Array.from({ length: n }, (_, i) => words.slice(i * per, (i + 1) * per).join(' ')).filter(Boolean)
    ctx.font = `800 100px ${FONT}`
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width))
    const size = Math.min((long * 0.84 * 100) / widest, (short * 0.7) / ((lines.length + (sub ? SUB : 0)) * 1.1))
    if (size > best.size) best = { size, lines }
  }
  const subSize = sub ? Math.min(best.size * SUB, (long * 0.84 * 100) / subWidth) : 0

  ctx.save()
  ctx.translate(w / 2, h / 2)
  if (spine) ctx.rotate(Math.PI / 2) // reads top to bottom, like a spine
  ctx.font = `800 ${best.size}px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  // White text on dark boxes, near-black text on light boxes.
  ctx.fillStyle = light ? '#15181d' : '#fff'
  ctx.shadowColor = light ? 'rgb(255 255 255 / 0.4)' : 'rgb(0 0 0 / 0.55)'
  ctx.shadowBlur = best.size * 0.15
  ctx.shadowOffsetY = best.size * 0.06
  const lh = best.size * 1.1
  const total = best.lines.length * lh + (sub ? subSize * 1.1 : 0)
  let y = -total / 2 + lh / 2
  for (const line of best.lines) { ctx.fillText(line, 0, y); y += lh }
  if (sub) {
    ctx.font = `700 ${subSize}px ${FONT}`
    ctx.fillText(sub.toUpperCase(), 0, y - lh / 2 + subSize * 0.6)
  }
  ctx.restore()

  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 8
  cache.set(key, tex)
  return tex
}
