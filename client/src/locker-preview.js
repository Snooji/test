import * as THREE from 'three';

let renderer, scene, camera, model, modelKey, target, resize, yaw = 0, dragX;
let lastWidth = 0, lastHeight = 0;

function draw() {
  if (!target?.isConnected || !target.clientWidth || !target.clientHeight) return;
  const { clientWidth: width, clientHeight: height } = target;
  if (width !== lastWidth || height !== lastHeight) {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    lastWidth = width;
    lastHeight = height;
  }
  model.rotation.y = yaw;
  renderer.render(scene, camera);
}

function addStorageBay(makeItem) {
  const box = (color, size, position) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshLambertMaterial({ color }));
    mesh.position.set(...position);
    scene.add(mesh);
  };
  box(0x49443c, [10, .14, 10], [0, -.11, -1]);
  box(0x5b5950, [8, 4, .18], [0, 1.8, -2.1]);
  box(0x34322c, [8, .56, .24], [0, .24, -1.96]);
  for (const x of [-3.1, -2.02, 2.02, 3.1]) {
    box(0x373a36, [.13, 4, .23], [x, 1.8, -1.94]);
  }
  box(0x3b403b, [.88, 2.25, .19], [2.05, 1.12, -1.72]);
  for (const y of [1.1, 1.65]) {
    for (const x of [1.79, 2.29]) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(.26, .18), new THREE.MeshLambertMaterial({ color: 0xdf990b }));
      stripe.position.set(x, y, -1.61);
      stripe.rotation.z = Math.PI / 4;
      scene.add(stripe);
    }
  }
  for (const [x, y, z, scale, angle] of [[-1.55,0,-.75,1.3,.13],[-1.55,.58,-.75,1.12,-.11],[1.51,0,-.63,1.18,-.18]]) {
    const crate = makeItem('standard');
    crate.position.set(x,y,z);
    crate.scale.setScalar(scale);
    crate.rotation.y = angle;
    scene.add(crate);
  }
}
export function mountLockerPreview(element, id, suit, loadout, makeMover, makeItem) {
  if (!element) return;
  if (!renderer) {
    try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }); }
    catch { return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.setAttribute('aria-hidden', 'true');
    scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6655aa, 2.1));
    const light = new THREE.DirectionalLight(0xffffff, 1.6);
    light.position.set(2, 4, 5);
    scene.add(light);
    addStorageBay(makeItem);
    const platform = new THREE.Mesh(new THREE.CylinderGeometry(.7, .73, .055, 48), new THREE.MeshStandardMaterial({ color: 0x102936, roughness: .75 }));
    platform.position.y = -.0275;
    scene.add(platform);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.61, 0.69, 48), new THREE.MeshBasicMaterial({ color: 0x45ece6, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = .006;
    scene.add(ring);
    camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    camera.position.set(0.03, 1.49, 4.68);
    camera.lookAt(0, 0.66, 0);
    resize = new ResizeObserver(draw);
    const canvas = renderer.domElement;
    canvas.addEventListener('pointerdown', event => {
      dragX = event.clientX;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (dragX === undefined) return;
      yaw += (event.clientX - dragX) * 0.018;
      dragX = event.clientX;
      draw();
    });
    canvas.addEventListener('lostpointercapture', () => { dragX = undefined; });
  }
  const key = JSON.stringify([id, suit, loadout]);
  if (modelKey !== key) {
    if (model) {
      scene.remove(model);
      model.traverse(part => { if (part.isMesh) part.geometry.dispose(); });
    }
    model = makeMover(id, suit, loadout);
    model.children.filter(child => child.userData.blob).forEach(child => { child.visible = false; });
    scene.add(model);
    model.userData.body.userData.whenReady?.then(draw);
    modelKey = key;
    yaw = 0.16;
  }
  resize.disconnect();
  target = element;
  target.append(renderer.domElement);
  target.classList.add('live-locker-preview');
  resize.observe(target);
  draw();
}
