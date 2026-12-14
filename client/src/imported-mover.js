import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const assets = new Map();
const sharedJoints = ['WingArm_L', 'WingArm_R', 'Leg_L', 'Leg_R'];
export const IMPORTED_MOVERS = Object.freeze({
  rivet: ['ArmL', 'ArmR', 'LegL', 'LegR'],
  sprig: sharedJoints,
  nyx: sharedJoints,
});

export function buildImportedMover(id, fallback) {
  const limbs = IMPORTED_MOVERS[id];
  const body = new THREE.Group();
  body.add(fallback);
  const controls = limbs.map(() => new THREE.Object3D());
  controls[0].userData.arm = -1;
  controls[1].userData.arm = 1;
  body.add(...controls);
  [body.userData.legL, body.userData.legR] = controls.slice(2);

  function install(source) {
    const rig = clone(source);
    rig.updateMatrixWorld(true);
    const joints = limbs.map(name => rig.getObjectByName(name));
    if (joints.some(joint => !joint?.isBone)) throw new Error(`${id} rig is missing a limb joint`);
    const bases = joints.map(joint => joint.parent.getWorldQuaternion(new THREE.Quaternion()));
    const inverse = bases.map(q => q.clone().invert());
    const rest = joints.map(joint => joint.quaternion.clone());
    rig.traverse(node => {
      if (!node.isMesh) return;
      node.userData.sharedImportedGeometry = true;
      node.material = Array.isArray(node.material) ? node.material.map(material => material.clone()) : node.material.clone();
    });
    body.remove(fallback);
    body.add(rig);
    const delta = new THREE.Quaternion();
    body.userData.applyImportedPose = () => {
      for (let index = 0; index < joints.length; index++) {
        delta.setFromEuler(controls[index].rotation);
        joints[index].quaternion.copy(inverse[index]).multiply(delta).multiply(bases[index]).multiply(rest[index]);
      }
    };
  }

  if (typeof window !== 'undefined') {
    let asset = assets.get(id);
    if (!asset) {
      asset = {};
      assets.set(id, asset);
      asset.loading = new GLTFLoader().loadAsync(`/models/movers/${id}.glb`).then(({ scene }) => (asset.model = scene))
        .catch(error => { assets.delete(id); throw error; });
    }
    if (asset.model) install(asset.model);
    else body.userData.whenReady = asset.loading.then(install).catch(error => console.warn(`Could not load ${id}`, error));
  }
  return body;
}
