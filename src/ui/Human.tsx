import { useGLTF } from "@react-three/drei";
import { useMemo } from "react";
import {
  Box3,
  type Mesh,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  Vector3,
} from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { GHOST } from "./geometry";

// Person: "3D Male Base Mesh" (CC0), https://github.com/BoQsc/Godot-Male-Base-Mesh
const HUMAN_URL = `${import.meta.env.BASE_URL}models/human.glb`;
const HEIGHT = 177.8; // cm: 5 ft 10 in

const pos = (o: Object3D) => o.getWorldPosition(new Vector3());

/** Turns `bone` so that the direction from `from` to `to` (two of its own points) becomes `target` (world space). */
function aim(bone: Object3D, from: Object3D, to: Object3D, target: Vector3) {
  const q = new Quaternion().setFromUnitVectors(
    pos(to).sub(pos(from)).normalize(),
    target.clone().normalize(),
  );
  const parent = bone.parent!.getWorldQuaternion(new Quaternion());
  bone.quaternion.premultiply(
    parent.clone().invert().multiply(q).multiply(parent),
  );
  bone.updateMatrixWorld(true);
}

/** A 5 ft 10 in (177.8 cm) person for scale, in one translucent grey, standing on the floor at `position`, facing the viewer, arms at the sides. */
export function Human({ position }: { position: [number, number, number] }) {
  const { scene: person } = useGLTF(HUMAN_URL);
  const model = useMemo(() => {
    // Pose a fresh copy: the loaded scene is shared and cached.
    const scene = clone(person);
    const material = new MeshStandardMaterial(GHOST);
    scene.traverse((o) => {
      if ((o as Mesh).isMesh) (o as Mesh).material = material;
    });
    scene.updateMatrixWorld(true);
    // The loader removes dots from node names: toe.L becomes toeL.
    const bone = (name: string) =>
      scene.getObjectByName(name.replaceAll(".", ""))!;

    // Face +z: point the toes toward the viewer.
    const forward = pos(bone("toe.L"))
      .sub(pos(bone("heel.02.L")))
      .setY(0)
      .normalize();
    scene.quaternion.premultiply(
      new Quaternion().setFromUnitVectors(forward, new Vector3(0, 0, 1)),
    );
    scene.updateMatrixWorld(true);

    // 177.8 cm tall, feet on the floor. The arms are still out, so they do not change the height.
    const box = new Box3().setFromObject(scene);
    const s = HEIGHT / (box.max.y - box.min.y);
    scene.scale.setScalar(s);
    scene.position.set(
      -((box.min.x + box.max.x) / 2) * s,
      -box.min.y * s,
      -((box.min.z + box.max.z) / 2) * s,
    );
    scene.updateMatrixWorld(true);

    // Both arms hang down, a little away from the body.
    for (const side of ["L", "R"]) {
      const upper = bone(`upper_arm.${side}`);
      aim(
        upper,
        upper,
        bone(`forearm.${side}`),
        new Vector3(0.18 * Math.sign(pos(upper).x), -1, 0),
      );
    }
    return scene;
  }, [person]);

  return (
    <group position={position}>
      <primitive object={model} />
    </group>
  );
}

useGLTF.preload(HUMAN_URL);
