import { useAnimations, useFBX } from '@react-three/drei'
import { useEffect, useMemo } from 'react'
import { Box3, MeshBasicMaterial, MeshStandardMaterial, type SkinnedMesh } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { GHOST } from './geometry'

// Person and dance: "Human Dance Animations FREE" by Kevin Iglesias, https://kevdev.itch.io/human-dance-animations-free
// Royalty-free use in apps under the author's license (www.keviniglesias.com, section License).
const BASE = import.meta.env.BASE_URL
const MODEL_URL = `${BASE}models/dancer.fbx`
// The dance: "Dance02", a strut toward the viewer, chosen by the user on 2026-12-07.
const DANCE_URL = `${BASE}models/dance.fbx`
// When the run is done he stands at rest: "Idle01" from the same pack.
const IDLE_URL = `${BASE}models/idle.fbx`
const DANCE_SPEED = 0.5 // half the authored tempo, at the user's request
const BLEND = 0.6 // seconds to blend between dancing and standing
const HEIGHT = 177.8 // cm: 5 ft 10 in

/**
 * A 5 ft 10 in (177.8 cm) person for scale, in one translucent grey, on the floor at `position`.
 * He dances while `dancing` is true (a run is going) and stands at rest when it is false.
 */
export function Human({ position, dancing }: { position: [number, number, number]; dancing: boolean }) {
  const model = useFBX(MODEL_URL)
  const dance = useFBX(DANCE_URL)
  const idle = useFBX(IDLE_URL)
  const { person, scale } = useMemo(() => {
    // A fresh copy: the loaded model is shared and cached.
    const person = clone(model)
    const material = new MeshStandardMaterial(GHOST)
    // A see-through body must not show its own far side: arms behind the torso would pop through it.
    // So an invisible copy first records the nearest surface (depth only), then the grey body draws just that surface.
    // Both draw after all solid things, so the shelf and the wall still show through him.
    const depthOnly = new MeshBasicMaterial({ colorWrite: false, transparent: true })
    const meshes: SkinnedMesh[] = []
    person.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh) })
    for (const mesh of meshes) {
      mesh.material = material
      mesh.renderOrder = 2
      mesh.frustumCulled = false // the culling sphere comes from the lying rest pose, not the dance
      const depth = mesh.clone() // shares the skeleton, so it dances along
      depth.material = depthOnly
      depth.renderOrder = 1
      mesh.parent!.add(depth)
    }
    // The model lies along z in its rest pose (Z-up). The dance turns the root bone to stand him up on the floor.
    const box = new Box3().setFromObject(person)
    return { person, scale: HEIGHT / (box.max.z - box.min.z) }
  }, [model])

  // The scale sits on a wrapper group, so the animations cannot undo it.
  // The clip list must keep its identity between renders: a new list makes the hook stop all actions.
  const clips = useMemo(() => [dance.animations[0], idle.animations[0]], [dance, idle])
  const { actions } = useAnimations(clips, person)
  useEffect(() => {
    const danceAction = actions[clips[0].name]!, idleAction = actions[clips[1].name]!
    danceAction.timeScale = DANCE_SPEED
    const [from, to] = dancing ? [idleAction, danceAction] : [danceAction, idleAction]
    to.reset().fadeIn(BLEND).play()
    from.fadeOut(BLEND)
  }, [dancing, actions, clips])

  return (
    // He is Z-up: a quarter turn about x stands him up.
    <group position={position} scale={scale} rotation={[-Math.PI / 2, 0, 0]}>
      <primitive object={person} />
    </group>
  )
}
