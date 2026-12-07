import { useMemo } from 'react'
import { QuadraticBezierCurve3, Quaternion, Vector3 } from 'three'

type P = [number, number, number]
const LINE = '#8c97a8'

/** A capsule from a to b, drawn as a wireframe. */
function Limb({ a, b, r }: { a: P; b: P; r: number }) {
  const [pos, quat, len] = useMemo(() => {
    const va = new Vector3(...a), vb = new Vector3(...b)
    const dir = vb.clone().sub(va)
    return [va.add(vb).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize()), dir.length()]
  }, [a, b])
  return (
    <mesh position={pos} quaternion={quat}>
      <capsuleGeometry args={[r, Math.max(0.1, len - r), 3, 8]} />
      <meshBasicMaterial color={LINE} wireframe transparent opacity={0.45} />
    </mesh>
  )
}

/**
 * A 175 cm person for scale, facing the viewer (+z), standing on the floor at `position`.
 * The left arm hangs. The right hand holds a banana to the mouth.
 */
export function Human({ position }: { position: P }) {
  const banana = useMemo(() => new QuadraticBezierCurve3(new Vector3(1, 158, 12), new Vector3(13, 154, 24), new Vector3(13, 139, 19)), [])
  return (
    <group position={position}>
      {/* Head and neck */}
      <mesh position={[0, 162, 0]} scale={[1, 1.15, 1]}>
        <sphereGeometry args={[11, 10, 8]} />
        <meshBasicMaterial color={LINE} wireframe transparent opacity={0.45} />
      </mesh>
      <Limb a={[0, 143, 0]} b={[0, 152, 0]} r={5} />
      {/* Body */}
      <Limb a={[0, 100, 0]} b={[0, 138, 0]} r={15} />
      <Limb a={[-19, 143, 0]} b={[19, 143, 0]} r={5} />
      <Limb a={[-11, 96, 0]} b={[11, 96, 0]} r={7} />
      {/* Legs and feet */}
      <Limb a={[-11, 94, 0]} b={[-11, 50, 0]} r={7} />
      <Limb a={[-11, 50, 0]} b={[-11, 8, 0]} r={5} />
      <Limb a={[-11, 4, -4]} b={[-11, 4, 18]} r={4} />
      <Limb a={[11, 94, 0]} b={[11, 50, 0]} r={7} />
      <Limb a={[11, 50, 0]} b={[11, 8, 0]} r={5} />
      <Limb a={[11, 4, -4]} b={[11, 4, 18]} r={4} />
      {/* Left arm, hanging */}
      <Limb a={[-20, 143, 0]} b={[-23, 113, 0]} r={4.5} />
      <Limb a={[-23, 113, 0]} b={[-24, 86, 2]} r={4} />
      {/* Right arm, hand at the mouth */}
      <Limb a={[20, 143, 0]} b={[25, 117, 10]} r={4.5} />
      <Limb a={[25, 117, 10]} b={[12, 146, 19]} r={4} />
      {/* Banana */}
      <mesh>
        <tubeGeometry args={[banana, 12, 1.8, 6]} />
        <meshBasicMaterial color="#ffd84a" wireframe />
      </mesh>
    </group>
  )
}
