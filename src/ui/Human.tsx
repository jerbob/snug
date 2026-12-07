import { useGLTF } from '@react-three/drei'
import { useMemo } from 'react'
import { Box3, type Bone, type Mesh, MeshStandardMaterial, type Object3D, Quaternion, Vector3 } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'

// Model: "3D Male Base Mesh" (CC0) from https://github.com/BoQsc/Godot-Male-Base-Mesh
const URL = `${import.meta.env.BASE_URL}models/human.glb`
const HEIGHT = 175 // cm
const COLOR = '#3a4250' // the outline color of the Kallax cubes

const pos = (o: Object3D) => o.getWorldPosition(new Vector3())

/** Turns a bone by a rotation given in world space. */
function rotateWorld(bone: Object3D, q: Quaternion) {
  const parent = bone.parent!.getWorldQuaternion(new Quaternion())
  bone.quaternion.premultiply(parent.clone().invert().multiply(q).multiply(parent))
  bone.updateMatrixWorld(true)
}

/** A 175 cm person for scale, in one translucent grey, standing on the floor at `position` and facing the viewer. */
export function Human({ position }: { position: [number, number, number] }) {
  const { scene: original } = useGLTF(URL)
  const model = useMemo(() => {
    // Pose a fresh copy: the loaded scene is shared and cached.
    const scene = clone(original)
    const material = new MeshStandardMaterial({ color: COLOR, transparent: true, opacity: 0.55, depthWrite: false })
    scene.traverse((o) => { if ((o as Mesh).isMesh) (o as Mesh).material = material })
    scene.updateMatrixWorld(true)
    // The loader removes dots from node names: toe.L becomes toeL.
    const bone = (name: string) => scene.getObjectByName(name.replaceAll('.', '')) as Bone

    // Face +z: point the toes toward the viewer.
    const forward = pos(bone('toe.L')).sub(pos(bone('heel.02.L'))).setY(0).normalize()
    scene.quaternion.premultiply(new Quaternion().setFromUnitVectors(forward, new Vector3(0, 0, 1)))
    scene.updateMatrixWorld(true)

    // Arms down from the T-pose, a little away from the body.
    for (const side of ['L', 'R']) {
      const shoulder = pos(bone(`upper_arm.${side}`))
      const arm = pos(bone(`forearm.${side}`)).sub(shoulder).normalize()
      const out = new Vector3(arm.x, 0, arm.z).normalize()
      const target = new Vector3(0, -1, 0).addScaledVector(out, 0.18).normalize()
      rotateWorld(bone(`upper_arm.${side}`), new Quaternion().setFromUnitVectors(arm, target))
    }

    // 175 cm tall, feet on the floor.
    const box = new Box3().setFromObject(scene)
    const s = HEIGHT / (box.max.y - box.min.y)
    scene.scale.setScalar(s)
    scene.position.set(-((box.min.x + box.max.x) / 2) * s, -box.min.y * s, -((box.min.z + box.max.z) / 2) * s)
    return scene
  }, [original])
  return <group position={position}><primitive object={model} /></group>
}

useGLTF.preload(URL)
