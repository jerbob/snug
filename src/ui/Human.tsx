import { useGLTF } from '@react-three/drei'
import { useMemo } from 'react'
import { Box3, type Bone, type Mesh, MeshStandardMaterial, type Object3D, Quaternion, Vector3 } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'

// Person: "3D Male Base Mesh" (CC0), https://github.com/BoQsc/Godot-Male-Base-Mesh
// Banana: "Banana Peeled" by Sean Tarrant (CC-BY 3.0), https://poly.pizza/m/39KBQGgbPw_
const HUMAN_URL = `${import.meta.env.BASE_URL}models/human.glb`
const BANANA_URL = `${import.meta.env.BASE_URL}models/banana.glb`
const HEIGHT = 177.8 // cm: 5 ft 10 in
const BANANA = 19 // cm long
const COLOR = '#3a4250' // the outline color of the Kallax cubes

const pos = (o: Object3D) => o.getWorldPosition(new Vector3())

/** Turns a bone by a rotation given in world space. */
function rotateWorld(bone: Object3D, q: Quaternion) {
  const parent = bone.parent!.getWorldQuaternion(new Quaternion())
  bone.quaternion.premultiply(parent.clone().invert().multiply(q).multiply(parent))
  bone.updateMatrixWorld(true)
}

/** Turns `bone` so that the direction from `from` to `to` (two of its own points) becomes `target`. */
function aim(bone: Object3D, from: Object3D, to: Object3D, target: Vector3) {
  const dir = pos(to).sub(pos(from)).normalize()
  rotateWorld(bone, new Quaternion().setFromUnitVectors(dir, target.clone().normalize()))
}

/**
 * A 5 ft 10 in (177.8 cm) person for scale, in one translucent grey, standing on the floor at `position`
 * and facing the viewer. One arm hangs. The other holds a peeled banana to the mouth.
 */
export function Human({ position }: { position: [number, number, number] }) {
  const { scene: person } = useGLTF(HUMAN_URL)
  const { scene: fruit } = useGLTF(BANANA_URL)
  const { model, banana } = useMemo(() => {
    // Pose fresh copies: the loaded scenes are shared and cached.
    const scene = clone(person)
    const material = new MeshStandardMaterial({ color: COLOR, transparent: true, opacity: 0.55, depthWrite: false })
    scene.traverse((o) => { if ((o as Mesh).isMesh) (o as Mesh).material = material })
    scene.updateMatrixWorld(true)
    // The loader removes dots from node names: toe.L becomes toeL.
    const bone = (name: string) => scene.getObjectByName(name.replaceAll('.', '')) as Bone

    // Face +z: point the toes toward the viewer.
    const forward = pos(bone('toe.L')).sub(pos(bone('heel.02.L'))).setY(0).normalize()
    scene.quaternion.premultiply(new Quaternion().setFromUnitVectors(forward, new Vector3(0, 0, 1)))
    scene.updateMatrixWorld(true)

    // 177.8 cm tall, feet on the floor. The arms are still out, so they do not change the height.
    const box = new Box3().setFromObject(scene)
    const s = HEIGHT / (box.max.y - box.min.y)
    scene.scale.setScalar(s)
    scene.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s, -((box.min.z + box.max.z) / 2) * s)
    scene.updateMatrixWorld(true)

    // The eating arm is on the right of the picture (+x), away from the shelf.
    const eat = pos(bone('upper_arm.L')).x > pos(bone('upper_arm.R')).x ? 'L' : 'R'
    const hang = eat === 'L' ? 'R' : 'L'
    const [upper, fore, hand, finger] = ['upper_arm', 'forearm', 'hand', 'f_middle.01'].map((n) => bone(`${n}.${eat}`))

    // The hanging arm: down, a little away from the body.
    const out = Math.sign(pos(bone(`upper_arm.${hang}`)).x)
    aim(bone(`upper_arm.${hang}`), bone(`upper_arm.${hang}`), bone(`forearm.${hang}`), new Vector3(0.18 * out, -1, 0))

    // The mouth: about 17 cm below the top of the head, in front of the neck.
    const neck = pos(bone('spine.005'))
    const mouth = new Vector3(neck.x, HEIGHT - 17, neck.z + 10)

    // The eating arm: the hand 13 cm below the mouth and in front of it. Two-bone IK, elbow down and out.
    const target = mouth.clone().add(new Vector3(0, -15, 8))
    const S = pos(upper), a = pos(fore).distanceTo(S), b = pos(hand).distanceTo(pos(fore))
    const toT = target.clone().sub(S)
    const d = Math.min(toT.length(), (a + b) * 0.999)
    const u = toT.normalize()
    const cosA = (a * a + d * d - b * b) / (2 * a * d)
    const pole = new Vector3(0.6 * Math.sign(S.x), -1, -0.2)
    pole.sub(u.clone().multiplyScalar(pole.dot(u))).normalize()
    const elbow = S.clone().addScaledVector(u, a * cosA).addScaledVector(pole, a * Math.sqrt(Math.max(0, 1 - cosA * cosA)))
    aim(upper, upper, fore, elbow.clone().sub(S))
    aim(fore, fore, hand, target.clone().sub(pos(fore)))
    // The hand points up toward the mouth.
    aim(hand, hand, finger, mouth.clone().sub(pos(hand)))

    // The banana runs from the hand to the mouth, the peeled tip at the lips.
    const grip = pos(hand).lerp(pos(finger), 0.6)
    const axis = mouth.clone().sub(grip).normalize()
    const fruitModel = fruit.clone()
    // The same translucent grey as the person.
    fruitModel.traverse((o) => { if ((o as Mesh).isMesh) (o as Mesh).material = material })
    const fruitBox = new Box3().setFromObject(fruitModel)
    const k = BANANA / (fruitBox.max.y - fruitBox.min.y)
    fruitModel.scale.setScalar(k)
    // The banana model stands along +y with the peeled tip at the top. Put the tip at the origin.
    fruitModel.position.set(-((fruitBox.min.x + fruitBox.max.x) / 2) * k, -fruitBox.max.y * k, -((fruitBox.min.z + fruitBox.max.z) / 2) * k)
    return {
      model: scene,
      banana: { object: fruitModel, position: mouth.clone().addScaledVector(axis, -1), quaternion: new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), axis) },
    }
  }, [person, fruit])

  return (
    <group position={position}>
      <primitive object={model} />
      <group position={banana.position} quaternion={banana.quaternion}><primitive object={banana.object} /></group>
    </group>
  )
}

useGLTF.preload(HUMAN_URL)
useGLTF.preload(BANANA_URL)
