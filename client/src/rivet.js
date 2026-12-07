import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

let model;
let loading;
const limbs = ['ArmL', 'ArmR', 'LegL', 'LegR'];

export function buildRivet(fallback) {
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
    if (joints.some(joint => !joint?.isBone)) throw new Error('Rivet rig is missing a limb joint');
    const bases = joints.map(joint => joint.parent.getWorldQuaternion(new THREE.Quaternion()));
    const inverse = bases.map(q => q.clone().invert());
    const rest = joints.map(joint => joint.quaternion.clone());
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

  if (model) install(model);
  else {
    loading ||= new GLTFLoader().loadAsync('/models/movers/rivet.glb').then(asset => (model = asset.scene));
    body.userData.whenReady = loading.then(install).catch(error => {
      console.warn('Could not load Rivet', error);
    });
  }
  return body;
}
