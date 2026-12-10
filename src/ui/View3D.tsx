import { Edges, OrbitControls, useFBO } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import {
  type RefObject,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CanvasTexture,
  Mesh as ThreeMesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  type Group,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type PerspectiveCamera,
  SRGBColorSpace,
  Vector3,
} from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { Game, Layout, Placed, Rules, Shelf } from "../core/types";
import {
  unitBoxes,
  cubeOrigins,
  gameColor,
  GHOST,
  isLight,
  onStand,
  PANEL,
  stacks,
} from "./geometry";
import { Human } from "./Human";

interface Props {
  shelf: Shelf;
  layout: Layout;
  rules: Rules;
  gameById: Map<string, Game>;
  /** Share of the run done (0 to 1) while the search runs, or none when it is done. The boxes fade in as it rises. */
  progress?: number;
  /** Shown over the view, top right: the score of the layout. */
  children?: ReactNode;
  /** The cube that is open on its own, or none for the whole shelf. */
  picked: string | null;
  /** A game to show in the open cube: every other box in the cube turns see-through. */
  reveal?: string | null;
  /** A game under the pointer in a link: shown the same way, on the whole shelf too. It wins over reveal. */
  peek?: string | null;
  /** A cube under the pointer in a link: on the whole shelf, every game outside it turns see-through. */
  peekCube?: string | null;
  /** Open a cube, and show a game in it if one is given. Null goes back to the whole shelf. */
  onPick: (cubeId: string | null, gameId?: string | null) => void;
  /** A genre under the pointer in a link: every game outside it turns see-through. */
  peekGenre?: string | null;
  /** The active cube: the open one, else the one under the pointer. The scores box shows its facts. */
  onActive?: (cubeId: string | null) => void;
}

/** The shelves in 3D. The front is at z = 0, and the wall is behind the units. Drag to turn. */
export function View3D({
  shelf,
  layout,
  rules,
  gameById,
  progress,
  children,
  picked,
  reveal,
  peek,
  peekCube,
  peekGenre,
  onPick,
  onActive,
}: Props) {
  const origins = cubeOrigins(shelf);
  const all = [...origins.values()];
  const top = Math.max(...all.map((o) => o.y + o.cube.h));
  const minX = Math.min(...all.map((o) => o.x)),
    maxX = Math.max(...all.map((o) => o.x + o.cube.w));
  const width = maxX - minX,
    mid = (minX + maxX) / 2;
  const depth = Math.max(...all.map((o) => o.cube.d));
  const stand = shelf.standHeight ?? 0;
  const wallZ = -(depth + rules.maxBackOverhang);
  const [hover, setHover] = useState<string | null>(null);
  // The cube under the pointer, or the cube of the game under it: its facts show at the bottom right.
  const [overCube, setOverCube] = useState<string | null>(null);
  // A cube can go away while it is open (a shelf edit).
  const focus = picked && origins.has(picked) ? picked : null;
  const f = focus ? origins.get(focus)! : null;
  // Opacity of everything outside the open cube: 1 for the whole shelf, fading to 0 when a cube opens.
  const others = useRef(1);
  // The cube that stays solid: the open one, or the last one opened. On the way back to the whole shelf,
  // the rest fades in around it. Without this, it would start the fade at 0 with the rest, and the view would go blank.
  const lastFocus = useRef<string | null>(null);
  if (focus) lastFocus.current = focus;
  const kept = focus ?? lastFocus.current;
  // The game to show, and the other boxes in view: in the open cube, or on the whole shelf. They turn see-through, so the game stands out.
  const shown = peek ?? reveal;
  const target = shown
    ? layout.placed.find(
        (p) => p.gameId === shown && (!focus || p.cubeId === focus),
      )
    : undefined;
  const lit =
    !target && !focus && peekCube && origins.has(peekCube) ? peekCube : null;
  const covers = new Set(
    target
      ? layout.placed
          .filter(
            (p) => (!focus || p.cubeId === focus) && p.gameId !== target.gameId,
          )
          .map((p) => p.gameId)
      : lit
        ? layout.placed.filter((p) => p.cubeId !== lit).map((p) => p.gameId)
        : // In an open cube, only its own games: the other cubes stay hidden.
          peekGenre
          ? layout.placed
              .filter(
                (p) =>
                  (!focus || p.cubeId === focus) &&
                  !gameById.get(p.gameId)?.genres?.includes(peekGenre),
              )
              .map((p) => p.gameId)
          : [],
  );
  // Opacity of the other boxes: 1, fading to SEE_THROUGH while a game is shown.
  const veil = useRef(1);
  // A phone: no person for scale, so the shelf gets the whole width.
  const phone = useMemo(() => matchMedia("(max-width: 600px)").matches, []);
  // Hidden things do not react to the pointer.
  const live = (cubeId: string) => !focus || cubeId === focus;
  // A click opens the cube. A drag (to turn the view) is not a click. In the open cube, the click goes on through the
  // see-through walls (and the invisible front) to the game behind them.
  // A click on the empty open cube (no game behind the wall) hides the shown game again.
  const open =
    (cubeId: string) =>
    (e: {
      delta: number;
      stopPropagation: () => void;
      intersections: { object: { userData: Record<string, unknown> } }[];
    }) => {
      if (e.delta > 4 || !live(cubeId)) return;
      if (cubeId === focus) {
        if (!e.intersections.some((i) => i.object.userData.ownFade))
          onPick(cubeId);
        return;
      }
      e.stopPropagation();
      onPick(cubeId);
    };
  // The box under the pointer can fade away: forget its name when the view changes.
  useEffect(() => {
    setHover(null);
    setOverCube(null);
  }, [focus]);
  const active = focus ?? overCube;
  useEffect(() => onActive?.(active), [active]);
  useEffect(() => {
    if (!focus) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onPick(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focus]);

  return (
    <div className="view3d">
      <Canvas
        camera={{
          position: [mid + width * 0.9 + 25, top * 0.6, top * 1.5],
          fov: 40,
          near: 1,
        }}
      >
        <ambientLight intensity={1.2} />
        <directionalLight position={[60, 200, 150]} intensity={1.6} />
        <OrbitControls target={[mid + 25, top / 2, -depth / 2]} makeDefault />
        <FitNarrow
          w={phone ? width + 20 : width + 100}
          h={top + 20}
          x={phone ? mid : undefined}
        />
        <color attach="background" args={["#07090c"]} />
        <Dither />
        <FadeDriver amount={others} to={focus ? 0 : 1} />
        <FadeDriver amount={veil} to={covers.size ? SEE_THROUGH : 1} />
        <FocusCamera
          target={
            f && {
              x: f.x + f.cube.w / 2,
              y: f.y + f.cube.h / 2,
              z: -f.cube.d / 2,
              w: f.cube.w,
              h: f.cube.h,
              d: f.cube.d,
            }
          }
        />

        <mesh position={[mid, top / 2, wallZ - 0.5]}>
          <boxGeometry args={[width + 30, top + 20, 1]} />
          {/* Translucent, so the shelf shows through it from behind */}
          <meshStandardMaterial
            color="#1b1f26"
            transparent
            opacity={0.6}
            depthWrite={false}
          />
        </mesh>

        {/* A person for scale, beside the shelf */}
        {!phone && (
          <Fade amount={others}>
            <Suspense fallback={null}>
              <Human position={[maxX + 45, 0, -depth / 2]} />
            </Suspense>
          </Fade>
        )}

        {/* Two wall brackets under each hanging stack: an arm under the unit, and a plate down the wall */}
        <Fade amount={others}>
          {stacks(shelf)
            .filter((st) => st.hang)
            .map((st, i) => {
              const bottom = st.units[st.units.length - 1];
              const b = unitBoxes(st).get(bottom.id)!;
              const front = -bottom.cube.d * 0.25;
              return [b.x + 6, b.x + b.w - 6].map((x) => (
                <group key={`${i}-${x}`} position={[x, b.y, 0]}>
                  <mesh position={[0, -1, (front + wallZ) / 2]}>
                    <boxGeometry args={[2.5, 2, front - wallZ]} />
                    <meshStandardMaterial {...GHOST} />
                  </mesh>
                  <mesh position={[0, -9, wallZ + 1]}>
                    <boxGeometry args={[2.5, 18, 2]} />
                    <meshStandardMaterial {...GHOST} />
                  </mesh>
                </group>
              ));
            })}
        </Fade>

        {/* A stand under each stack, as wide as its bottom unit: a frame and four legs, in the same grey as the person */}
        <Fade amount={others}>
          {stand > 0 &&
            stacks(shelf)
              .filter(onStand)
              .map((st, i) => {
                const bottom = st.units[st.units.length - 1];
                const standW =
                  bottom.cols * bottom.cube.w + (bottom.cols + 1) * PANEL;
                const cx = st.x + st.w / 2,
                  d = bottom.cube.d;
                return (
                  <group key={i} position={[cx, 0, -d / 2]}>
                    <mesh position={[0, stand - 2.5, 0]}>
                      <boxGeometry args={[standW, 5, d]} />
                      <meshStandardMaterial {...GHOST} />
                    </mesh>
                    {[-1, 1].flatMap((sx) =>
                      [-1, 1].map((sz) => (
                        <mesh
                          key={`${sx}${sz}`}
                          position={[
                            sx * (standW / 2 - 3),
                            (stand - 5) / 2,
                            sz * (d / 2 - 3),
                          ]}
                        >
                          <boxGeometry args={[4, stand - 5, 4]} />
                          <meshStandardMaterial {...GHOST} />
                        </mesh>
                      )),
                    )}
                  </group>
                );
              })}
        </Fade>

        {all.map(({ cube, x, y }) => (
          <Fade key={cube.id} amount={cube.id === kept ? undefined : others}>
            <mesh
              position={[x + cube.w / 2, y + cube.h / 2, -cube.d / 2]}
              onClick={open(cube.id)}
              onPointerOver={() => {
                if (live(cube.id)) setOverCube(cube.id);
              }}
              onPointerOut={() => setOverCube(null)}
            >
              {/* The cube's walls and their edges, 1 mm outside the cube: a box that is flush with a wall is not in the same plane, so it
                  does not flicker, and it does not cover the edges. A box that sticks out does. Faces: +x, -x, +y, -y, +z, -z.
                  The front (+z) and back (-z) are open, like a Kallax. */}
              <boxGeometry args={[cube.w + 0.2, cube.h + 0.2, cube.d + 0.2]} />
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <meshBasicMaterial
                  key={i}
                  attach={`material-${i}`}
                  transparent
                  opacity={0.04}
                  depthWrite={false}
                  visible={i < 4}
                />
              ))}
              <Edges color={cube.id === lit ? "#d5dbe3" : "#3a4250"} />
            </mesh>
          </Fade>
        ))}

        {/* While an editor is open, the last layout can name a removed cube or game: skip those boxes. */}
        {layout.placed
          .filter((p) => origins.has(p.cubeId) && gameById.has(p.gameId))
          .map((p) => {
            const o = origins.get(p.cubeId)!;
            const game = gameById.get(p.gameId)!;
            const fade = covers.has(p.gameId)
              ? veil
              : p.cubeId === kept
                ? undefined
                : others;
            return (
              <Fade key={p.gameId} amount={fade}>
                <mesh
                  position={[
                    o.x + p.x + p.w / 2,
                    o.y + p.y + p.h / 2,
                    -(p.z ?? 0) - p.d / 2,
                  ]}
                  userData={{ ownFade: true }}
                  onPointerOver={(e) => {
                    if (!live(p.cubeId)) return;
                    e.stopPropagation();
                    setHover(
                      `${game.name} · ${p.w.toFixed(1)} × ${p.h.toFixed(1)} × ${p.d.toFixed(1)} cm${p.z ? " · back row" : ""}`,
                    );
                    setOverCube(p.cubeId);
                  }}
                  onPointerOut={() => {
                    setHover(null);
                    setOverCube(null);
                  }}
                  onClick={(e) => {
                    // On the whole shelf, a click on a game opens its cube. In the open cube, it shows that game, and a second click undoes it.
                    if (e.delta > 4 || !live(p.cubeId)) return;
                    e.stopPropagation();
                    if (focus === p.cubeId)
                      onPick(p.cubeId, reveal === p.gameId ? null : p.gameId);
                    else onPick(p.cubeId);
                  }}
                >
                  <boxGeometry args={[p.w, p.h, p.d]} />
                  <TitledFaces
                    p={p}
                    game={game}
                    gameById={gameById}
                    progress={progress}
                    sharp={p.cubeId === focus}
                    fade={fade}
                  />
                  <Edges color="#05070a" />
                </mesh>
              </Fade>
            );
          })}
      </Canvas>
      {children}
      {focus && (
        <button className="back" onClick={() => onPick(null)}>
          Whole shelf
        </button>
      )}
      {hover && <div className="hover">{hover}</div>}
    </div>
  );
}

/**
 * On a tall, narrow screen (a phone), moves the start camera back until the shelf and the person fit across,
 * centers it on x (the shelf, when the person is hidden), and lifts the view a little, so the scores box at the top right covers less of the shelf.
 * Runs once: after that, the view is the visitor's.
 */
function FitNarrow({ w, h, x }: { w: number; h: number; x?: number }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  const size = useThree((s) => s.size);
  // The start view, and whether the visitor moved the view. The fit runs again on each resize until they do.
  const start = useRef<{ position: Vector3; target: Vector3 } | null>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!controls) return;
    const onStart = () => {
      moved.current = true;
    };
    controls.addEventListener("start", onStart);
    return () => controls.removeEventListener("start", onStart);
  }, [controls]);
  useEffect(() => {
    if (!controls || moved.current) return;
    start.current ??= {
      position: camera.position.clone(),
      target: controls.target.clone(),
    };
    const aspect = size.width / size.height;
    if (aspect >= 1) return;
    const v = Math.tan((camera.fov * Math.PI) / 360);
    // 1.35: room for the scores box above the shelf and the hint below it.
    const need = Math.max(h / 2 / v, w / 2 / (v * aspect)) * 1.35;
    const away = start.current.position.clone().sub(start.current.target);
    controls.target
      .copy(start.current.target)
      .add(
        new Vector3(
          x === undefined ? 0 : x - start.current.target.x,
          h * 0.08,
          0,
        ),
      );
    camera.position
      .copy(controls.target)
      .add(away.setLength(Math.max(need, away.length())));
    controls.update();
  }, [controls, size.width, size.height]);
  return null;
}

/**
 * Points the camera straight at the front of one cube, close enough to fill the view.
 * With no target, it puts the camera back where it was before.
 */
function FocusCamera({
  target,
}: {
  target: {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
  } | null;
}) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null;
  const before = useRef<{ position: Vector3; target: Vector3 } | null>(null);
  // The camera glides from where it is to the goal: [position, target] at the start and at the end, and the time done (0 to 1).
  const glide = useRef<{
    from: [Vector3, Vector3];
    to: [Vector3, Vector3];
    t: number;
  } | null>(null);
  const key = target && `${target.x},${target.y}`;
  useEffect(() => {
    if (!controls) return;
    let to: [Vector3, Vector3];
    if (target) {
      before.current ??= {
        position: camera.position.clone(),
        target: controls.target.clone(),
      };
      // Fit the cube front with a margin, in height and in width.
      const half = (Math.max(target.h, target.w / camera.aspect) * 1.3) / 2;
      const distance = half / Math.tan((camera.fov * Math.PI) / 360);
      to = [
        new Vector3(target.x, target.y, target.z + target.d / 2 + distance),
        new Vector3(target.x, target.y, target.z),
      ];
    } else if (before.current) {
      to = [before.current.position, before.current.target];
      before.current = null;
    } else return;
    glide.current = {
      from: [camera.position.clone(), controls.target.clone()],
      to,
      t: 0,
    };
  }, [key, controls]);
  useFrame((_, dt) => {
    const g = glide.current;
    if (!g || !controls) return;
    g.t = Math.min(1, g.t + dt / GLIDE_SECONDS);
    const k = g.t < 0.5 ? 4 * g.t ** 3 : 1 - (-2 * g.t + 2) ** 3 / 2; // ease in and out
    camera.position.lerpVectors(g.from[0], g.to[0], k);
    controls.target.lerpVectors(g.from[1], g.to[1], k);
    controls.update();
    if (g.t === 1) glide.current = null;
  });
  return null;
}

const GLIDE_SECONDS = 0.6;

/**
 * Dither: screen pixels per dot, steps per color channel, how much of the original color stays (0 is gray),
 * the brightness that maps to all dark and to all light,
 * and how strongly to sharpen text. Text on the boxes is not dithered: it rounds to the nearest step.
 */
const DITHER = {
  px: 1,
  levels: 8,
  saturation: 0.6,
  black: 0.1,
  white: 0.9,
  sharpen: 0.6,
};

/**
 * Draws the scene to an off-screen image, then redraws it posterised: big square dots, a few steps per color channel,
 * and an 8 × 8 Bayer pattern between neighboring steps.
 */
function Dither() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const target = useFBO();
  const [screen, flat, material] = useMemo(() => {
    const material = new ShaderMaterial({
      uniforms: {
        tex: { value: null },
        px: { value: 1 },
        res: { value: [1, 1] },
      },
      depthTest: false,
      depthWrite: false,
      vertexShader:
        "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `
        uniform sampler2D tex; uniform float px; uniform vec2 res;
        // mod first: on raw pixel coordinates, a.y * a.y is large and loses precision, which breaks the pattern in tiles.
        float bayer2(vec2 a) { a = mod(floor(a), 2.0); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
        float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
        float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }
        vec3 look(vec2 cell) {
          vec3 c = pow(texture2D(tex, (cell + 0.5) * px / res).rgb, vec3(1.0 / 2.2));
          c = clamp((c - ${DITHER.black.toFixed(2)}) / ${(DITHER.white - DITHER.black).toFixed(2)}, 0.0, 1.0);
          return mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, ${DITHER.saturation.toFixed(2)});
        }
        void main() {
          vec2 cell = floor(gl_FragCoord.xy / px);
          vec3 c = look(cell);
          // Alpha below 1 marks text on a box face: 0.5 on the letters. A faint pane in front lifts it a little.
          float text = smoothstep(0.95, 0.75, texture2D(tex, (cell + 0.5) * px / res).a);
          // Text: sharpen (push away from the average of the neighbors) and round to the nearest step, with no dither.
          vec3 around = (look(cell + vec2(1.0, 0.0)) + look(cell - vec2(1.0, 0.0)) + look(cell + vec2(0.0, 1.0)) + look(cell - vec2(0.0, 1.0))) / 4.0;
          c = clamp(c + text * ${DITHER.sharpen.toFixed(2)} * (c - around), 0.0, 1.0);
          float threshold = mix(bayer8(cell) + 0.5 / 64.0, 0.5, text);
          // Posterise each channel, and dither only between neighboring steps.
          float steps = ${(DITHER.levels - 1).toFixed(1)};
          c = (floor(c * steps) + step(vec3(threshold), fract(c * steps))) / steps;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const screen = new Scene();
    screen.add(new ThreeMesh(new PlaneGeometry(2, 2), material));
    return [screen, new OrthographicCamera(-1, 1, 1, -1, 0, 1), material];
  }, []);
  // Priority 1: this frame callback does the drawing, in place of the usual render.
  useFrame(() => {
    gl.setRenderTarget(target);
    gl.render(scene, camera);
    gl.setRenderTarget(null);
    material.uniforms.tex.value = target.texture;
    material.uniforms.px.value = DITHER.px * gl.getPixelRatio();
    material.uniforms.res.value = [target.width, target.height];
    gl.render(screen, flat);
  }, 1);
  return null;
}
const FADE_SECONDS = 0.4;
/** Opacity of the other boxes in the cube, while a link shows one game. */
const SEE_THROUGH = 0.12;

/** Moves `amount` toward `to` at a steady rate, so that the things outside the open cube fade out and back in. */
function FadeDriver({ amount, to }: { amount: RefObject<number>; to: number }) {
  useFrame((_, dt) => {
    const a = amount.current;
    if (a !== to)
      amount.current =
        to > a
          ? Math.min(to, a + dt / FADE_SECONDS)
          : Math.max(to, a - dt / FADE_SECONDS);
  });
  return null;
}

/**
 * Fades everything inside by `amount` (1: as drawn, 0: hidden). With no amount, it changes nothing.
 * It keeps each material's own opacity and scales it. A mesh marked `ownFade` fades its own faces, but its children still fade here.
 */
function Fade({
  amount,
  children,
}: {
  amount?: RefObject<number>;
  children: ReactNode;
}) {
  const group = useRef<Group>(null);
  const last = useRef(1);
  useFrame(() => {
    const g = group.current;
    const a = amount?.current ?? 1;
    if (!g || a === last.current) return;
    last.current = a;
    g.visible = a > 0.001;
    g.traverse((o) => {
      if (o.userData.ownFade) return;
      const m = (o as Mesh).material as Material | Material[] | undefined;
      for (const mat of m ? (Array.isArray(m) ? m : [m]) : []) {
        mat.userData.base ??= {
          opacity: mat.opacity,
          transparent: mat.transparent,
          depthWrite: mat.depthWrite,
        };
        const b = mat.userData.base;
        const see = b.transparent || a < 1;
        if (mat.transparent !== see) {
          mat.transparent = see;
          mat.needsUpdate = true;
        }
        mat.depthWrite = a < 1 ? false : b.depthWrite;
        mat.opacity = b.opacity * a;
      }
    });
  });
  return <group ref={group}>{children}</group>;
}

/** Six materials, one per face, each with the title in white. BoxGeometry faces: +x, -x, +y, -y, +z, -z. */
function TitledFaces({
  p,
  game,
  gameById,
  progress,
  sharp,
  fade,
}: {
  p: Placed;
  game: Game;
  gameById: Map<string, Game>;
  progress?: number;
  sharp: boolean;
  fade?: RefObject<number>;
}) {
  const materials = useRef<MeshStandardMaterial[]>([]);
  // While the search runs, the faces go from 15% to 85% opacity with its progress. When done, they are solid.
  // Outside the open cube, they also fade with `fade`.
  const loading = progress !== undefined;
  useFrame(() => {
    const opacity =
      (loading ? 0.15 + 0.7 * progress : 1) * (fade?.current ?? 1);
    const see = opacity < 1;
    for (const m of materials.current) {
      if (!m) continue;
      if (m.transparent !== see) {
        m.transparent = see;
        m.depthWrite = !see;
        m.needsUpdate = true;
      }
      m.opacity = opacity;
    }
  });
  const color = gameColor(game.id, game.baseId, game.color);
  const faces: [number, number][] = [
    [p.d, p.h],
    [p.d, p.h],
    [p.w, p.d],
    [p.w, p.d],
    [p.w, p.h],
    [p.w, p.h],
  ];
  const textures = useMemo(
    () =>
      faces.map(([w, h]) =>
        faceTexture(
          titleParts(game, gameById),
          color,
          w,
          h,
          sharp ? SHARP_PX_PER_CM : PX_PER_CM,
        ),
      ),
    [game, color, p.w, p.h, p.d, sharp],
  );
  return textures.map((map, i) => (
    <meshStandardMaterial
      key={i}
      ref={(m) => {
        materials.current[i] = m!;
      }}
      attach={`material-${i}`}
      map={map}
      onBeforeCompile={TEXT_MASK}
      customProgramCacheKey={TEXT_MASK_KEY}
    />
  ));
}

/**
 * Splits a name like a box does: a large title and a small subtitle.
 * An expansion shows its own name large and the base game small, for example "CHILDREN OF BLOOD" over "ARKHAM HORROR: THE CARD GAME".
 */
function titleParts(
  game: Game,
  gameById: Map<string, Game>,
): { main: string; sub: string } {
  const base = game.baseId ? gameById.get(game.baseId)?.name : undefined;
  const trim = (s: string) => s.replace(/^[\s:–—-]+/, "").trim();
  if (base && game.name.startsWith(base) && trim(game.name.slice(base.length)))
    return { main: trim(game.name.slice(base.length)), sub: base };
  const m = game.name.match(/^(.+?)(?::\s|\s[–—]\s|\s\()(.+)$/);
  return m
    ? { main: m[1], sub: m[0].slice(m[1].length).replace(/^\s*[:–—]?\s*/, "") }
    : { main: game.name, sub: "" };
}

/**
 * The face textures carry a text mask in their alpha channel (see faceTexture). This shader change keeps that alpha
 * out of the face color, and writes it to the output of an opaque face, where the dither pass reads it.
 */
const TEXT_MASK = (shader: { fragmentShader: string }) => {
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <map_fragment>",
      "vec4 faceMap = texture2D( map, vMapUv );\ndiffuseColor.rgb *= faceMap.rgb;",
    )
    .replace(
      "#include <dithering_fragment>",
      "#include <dithering_fragment>\n#ifdef OPAQUE\ngl_FragColor.a = faceMap.a;\n#endif",
    );
};
const TEXT_MASK_KEY = () => "text-mask";

const PX_PER_CM = 16;
/** In the cube view, the boxes fill the screen: draw them 4 times as sharp. Only the open cube, to keep graphics memory low. */
const SHARP_PX_PER_CM = 64;
const FONT =
  "'Archivo Black', 'Avenir Next Condensed', 'Arial Narrow', sans-serif";
/** Archivo Black has one weight, already heavy: a heavier one would be a smeared fake bold. */
const WEIGHT = 400;
const cache = new Map<string, CanvasTexture>();

/** The game color with the title in heavy white capitals. On a face much taller than wide, the title runs down the face like a spine. */
function faceTexture(
  { main, sub }: { main: string; sub: string },
  color: string,
  wcm: number,
  hcm: number,
  pxPerCm: number,
): CanvasTexture {
  const key = `${main}|${sub}|${wcm.toFixed(1)}|${hcm.toFixed(1)}|${pxPerCm}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const w = Math.max(8, Math.round(wcm * pxPerCm));
  const h = Math.max(8, Math.round(hcm * pxPerCm));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  // Background: the game color, a little darker at the edges, with a thin inner border.
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgb(255 255 255 / 0.10)");
  shade.addColorStop(1, "rgb(0 0 0 / 0.25)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  const inset = Math.min(w, h) * 0.08;
  const light = isLight(color);
  ctx.strokeStyle = light ? "rgb(0 0 0 / 0.25)" : "rgb(255 255 255 / 0.35)";
  ctx.lineWidth = Math.max(1, Math.min(w, h) * 0.02);
  ctx.strokeRect(inset, inset, w - 2 * inset, h - 2 * inset);

  // Title along the long side of the face.
  const spine = h > w * 1.2;
  const long = spine ? h : w;
  const short = spine ? w : h;
  const words = main.toUpperCase().split(" ");
  const SUB = 0.42; // subtitle size, as a share of the title size
  ctx.font = `${WEIGHT} 100px ${FONT}`;
  const subWidth = sub ? ctx.measureText(sub.toUpperCase()).width : 0;
  // Try 1 to 3 title lines and keep the layout with the largest font.
  let best = { size: 0, lines: [main.toUpperCase()] };
  for (let n = 1; n <= Math.min(3, words.length); n++) {
    const per = Math.ceil(words.length / n);
    const lines = Array.from({ length: n }, (_, i) =>
      words.slice(i * per, (i + 1) * per).join(" "),
    ).filter(Boolean);
    ctx.font = `${WEIGHT} 100px ${FONT}`;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const size = Math.min(
      (long * 0.84 * 100) / widest,
      (short * 0.7) / ((lines.length + (sub ? SUB : 0)) * 1.1),
    );
    if (size > best.size) best = { size, lines };
  }
  const subSize = sub
    ? Math.min(best.size * SUB, (long * 0.84 * 100) / subWidth)
    : 0;

  // Draws the title and subtitle. On the mask, the letters are a little bolder, so that their soft edges count as text too.
  const text = (c: CanvasRenderingContext2D, mask: boolean) => {
    c.save();
    c.translate(w / 2, h / 2);
    if (spine) c.rotate(Math.PI / 2); // reads top to bottom, like a spine
    c.font = `${WEIGHT} ${best.size}px ${FONT}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    // White text on dark boxes, near-black text on light boxes.
    c.fillStyle = c.strokeStyle = mask ? "#fff" : light ? "#15181d" : "#fff";
    if (!mask) {
      c.shadowColor = light ? "rgb(255 255 255 / 0.4)" : "rgb(0 0 0 / 0.55)";
      c.shadowBlur = best.size * 0.15;
      c.shadowOffsetY = best.size * 0.06;
    }
    const lh = best.size * 1.1;
    const total = best.lines.length * lh + (sub ? subSize * 1.1 : 0);
    let y = -total / 2 + lh / 2;
    const write = (s: string, at: number, size: number) => {
      c.fillText(s, 0, at);
      if (mask) {
        c.lineWidth = size * 0.08;
        c.strokeText(s, 0, at);
      }
    };
    for (const line of best.lines) {
      write(line, y, best.size);
      y += lh;
    }
    if (sub) {
      c.font = `${WEIGHT} ${subSize}px ${FONT}`;
      write(sub.toUpperCase(), y - lh / 2 + subSize * 0.6, subSize);
    }
    c.restore();
  };
  text(ctx, false);

  // Where the text is, in the alpha channel: 255 on the background, down to 128 on the letters.
  // The faces are opaque, so alpha does not show. The dither pass reads it and leaves text out (see TEXT_MASK).
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = w;
  maskCanvas.height = h;
  const maskCtx = maskCanvas.getContext("2d")!;
  text(maskCtx, true);
  const mask = maskCtx.getImageData(0, 0, w, h).data;
  const image = ctx.getImageData(0, 0, w, h);
  for (let i = 3; i < mask.length; i += 4) image.data[i] = 255 - (mask[i] >> 1);
  ctx.putImageData(image, 0, 0);

  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  cache.set(key, tex);
  return tex;
}
