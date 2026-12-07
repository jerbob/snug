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
const HEIGHT = 177.8 // cm: 5 ft 10 in

/** A dancing 5 ft 10 in (177.8 cm) person for scale, in one translucent grey, on the floor at `position`. */
export function Human({ position }: { position: [number, number, number] }) {
  const model = useFBX(MODEL_URL)
  const dance = useFBX(DANCE_URL)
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

  // Play the dance on a loop. The scale sits on a wrapper group, so the animation cannot undo it.
  const { actions, names } = useAnimations(dance.animations, person)
  useEffect(() => { actions[names[0]]?.reset().play() }, [actions, names])

  return (
    // He is Z-up: a quarter turn about x stands him up.
    <group position={position} scale={scale} rotation={[-Math.PI / 2, 0, 0]}>
      <primitive object={person} />
    </group>
  )
}
