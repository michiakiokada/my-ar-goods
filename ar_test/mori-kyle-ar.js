import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const panel = $('panel');
const message = $('message');
const startButton = $('start');
const hint = $('hint');
const errorBox = $('error');

const IMAGE_FILES = {
  walk1: './images_mori-kyle-walk1.png',
  walk2: './images_mori-kyle-walk2.png',
  walk3: './images_mori-kyle-walk3.png',
  hello: './images_mori-kyle-hello.png',
  sit: './images_mori-kyle-sit.png',
  sleep: './images_mori-kyle-sleep.png'
};

let renderer, scene, camera, reticle, character, shadow;
let session = null;
let hitTestSource = null;
let localSpace = null;
let placed = false;
let pendingPlacement = false;
let basePosition = new THREE.Vector3();
let targetPosition = new THREE.Vector3();
let currentAction = 'hello';
let actionUntil = 0;
let lastFrameTime = 0;
let walkFrameAt = 0;
let walkFrameIndex = 0;
let facingLeft = false;
let textures = {};
let textureLoader;
const clock = new THREE.Clock();
const WALK_RADIUS = 0.48;
const WALK_SPEED = 0.13;
const CHARACTER_HEIGHT = 0.29;

function showError(text) {
  errorBox.textContent = text;
  errorBox.classList.remove('hidden');
}

function setMessage(text) { message.textContent = text; }

async function loadTextures() {
  textureLoader = new THREE.TextureLoader();
  const entries = await Promise.all(Object.entries(IMAGE_FILES).map(async ([key, path]) => {
    const texture = await textureLoader.loadAsync(path);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    return [key, texture];
  }));
  textures = Object.fromEntries(entries);
}

function makeScene() {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera();
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local');
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  $('app').appendChild(renderer.domElement);

  const ring = new THREE.RingGeometry(0.075, 0.095, 40);
  ring.rotateX(-Math.PI / 2);
  const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xd9f2bd, side: THREE.DoubleSide });
  reticle = new THREE.Mesh(ring, ringMaterial);
  reticle.matrixAutoUpdate = true;
  reticle.visible = false;
  scene.add(reticle);

  const shadowGeometry = new THREE.CircleGeometry(0.105, 32);
  shadowGeometry.rotateX(-Math.PI / 2);
  const shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x152017, transparent: true, opacity: 0.22, depthWrite: false });
  shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
  shadow.visible = false;
  scene.add(shadow);

  const material = new THREE.SpriteMaterial({ map: textures.hello, transparent: true, depthWrite: false, alphaTest: 0.02 });
  character = new THREE.Sprite(material);
  const width = CHARACTER_HEIGHT * (539 / 743);
  character.scale.set(width, CHARACTER_HEIGHT, 1);
  character.visible = false;
  scene.add(character);

  window.addEventListener('resize', onResize);
  renderer.domElement.addEventListener('pointerdown', onCanvasTap, { passive: true });
  renderer.setAnimationLoop(renderFrame);
}

function onResize() {
  if (!renderer) return;
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function onCanvasTap(event) {
  if (!session) return;
  // The top instruction panel is not part of the placement surface.
  if (event.clientY < 150) return;
  if (reticle && reticle.visible) pendingPlacement = true;
}

function placeCharacter() {
  basePosition.copy(reticle.position);
  character.position.set(basePosition.x, basePosition.y + CHARACTER_HEIGHT / 2, basePosition.z);
  shadow.position.set(basePosition.x, basePosition.y + 0.003, basePosition.z);
  character.visible = true;
  shadow.visible = true;
  placed = true;
  pendingPlacement = false;
  beginAction('hello', 1900);
  setMessage('毒キノコちゃんが遊びに来たよ！自分でおさんぽを始めるよ。');
  hint.textContent = '毒キノコちゃんのおさんぽ中。周りをゆっくり見てみてね。';
}

function beginAction(action, duration) {
  currentAction = action;
  actionUntil = performance.now() + duration;
  if (action === 'walk') {
    walkFrameIndex = 0;
    walkFrameAt = 0;
    chooseTarget();
    setTexture('walk1');
  } else {
    setTexture(action);
  }
}

function setTexture(key) {
  if (textures[key] && character) character.material.map = textures[key];
  if (character) character.material.needsUpdate = true;
}

function chooseTarget() {
  const angle = Math.random() * Math.PI * 2;
  const distance = 0.16 + Math.random() * (WALK_RADIUS - 0.16);
  targetPosition.set(
    basePosition.x + Math.cos(angle) * distance,
    basePosition.y + CHARACTER_HEIGHT / 2,
    basePosition.z + Math.sin(angle) * distance
  );
  facingLeft = Math.cos(angle) < 0;
  character.scale.x = Math.abs(character.scale.x) * (facingLeft ? -1 : 1);
}

function chooseNextAction(now) {
  const r = Math.random();
  if (r < 0.58) {
    beginAction('walk', 1800 + Math.random() * 3600);
  } else if (r < 0.79) {
    beginAction('sit', 1800 + Math.random() * 3000);
  } else if (r < 0.94) {
    beginAction('sleep', 2500 + Math.random() * 3800);
  } else {
    beginAction('hello', 1300 + Math.random() * 1500);
  }
}

function updateCharacter(now, delta) {
  if (!placed || !character) return;
  if (currentAction === 'walk') {
    const dx = targetPosition.x - character.position.x;
    const dz = targetPosition.z - character.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.025) {
      if (now >= actionUntil) chooseNextAction(now);
      else chooseTarget();
    } else {
      const step = Math.min(distance, WALK_SPEED * delta);
      character.position.x += dx / distance * step;
      character.position.z += dz / distance * step;
      shadow.position.x = character.position.x;
      shadow.position.z = character.position.z;
      if (now - walkFrameAt > 180) {
        walkFrameIndex = (walkFrameIndex + 1) % 3;
        setTexture(['walk1', 'walk2', 'walk3'][walkFrameIndex]);
        walkFrameAt = now;
      }
      // Occasionally change direction while continuing to walk.
      if (Math.random() < delta * 0.10) chooseTarget();
      if (now >= actionUntil) chooseNextAction(now);
    }
  } else if (now >= actionUntil) {
    chooseNextAction(now);
  }
}

function renderFrame(time, frame) {
  const delta = Math.min(clock.getDelta(), 0.05);
  if (frame && session && hitTestSource && localSpace) {
    const hits = frame.getHitTestResults(hitTestSource);
    if (hits.length) {
      const pose = hits[0].getPose(localSpace);
      if (pose) {
        reticle.visible = !placed;
        if (!placed) {
          reticle.matrix.fromArray(pose.transform.matrix);
          reticle.matrix.decompose(reticle.position, reticle.quaternion, reticle.scale);
        }
      }
    } else if (!placed) {
      reticle.visible = false;
    }
  }
  if (pendingPlacement && reticle.visible) placeCharacter();
  updateCharacter(performance.now(), delta);
  renderer.render(scene, camera);
}

async function startAR() {
  errorBox.classList.add('hidden');
  startButton.disabled = true;
  let requestedSession = null;
  try {
    if (!navigator.xr) {
      throw new Error('このブラウザではWebXRを利用できません。HTTPSで公開したページをAndroid版Chromeで開いてお試しください。');
    }

    // IMPORTANT: requestSession must be called immediately inside the button's
    // user gesture. Do not await support checks, image loading, or other work first.
    const options = {
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['dom-overlay'],
      domOverlay: { root: document.body }
    };
    const sessionRequest = navigator.xr.requestSession('immersive-ar', options);
    requestedSession = await sessionRequest;
    session = requestedSession;

    setMessage('画像を準備しています…');
    await loadTextures();
    makeScene();
    await renderer.xr.setSession(session);
    localSpace = await session.requestReferenceSpace('local');
    const viewerSpace = await session.requestReferenceSpace('viewer');
    hitTestSource = await session.requestHitTestSource({ space: viewerSpace });
    panel.classList.add('hidden');
    hint.classList.remove('hidden');
    session.addEventListener('end', onSessionEnd, { once: true });
  } catch (error) {
    console.error('AR start failed:', error);
    if (requestedSession) {
      try { await requestedSession.end(); } catch (_) {}
    }
    session = null;
    const name = error && error.name;
    let messageText = error && error.message ? error.message : 'ARを開始できませんでした。';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      messageText = 'ARまたはカメラの利用が許可されませんでした。HTTPS接続とカメラの許可を確認してください。';
    } else if (name === 'NotSupportedError') {
      messageText = 'この端末・ブラウザは必要なAR機能（平面認識）に対応していません。対応するAndroid版Chromeでお試しください。';
    } else if (name === 'InvalidStateError') {
      messageText = 'ARを開始できる状態ではありません。ページを再読み込みして、もう一度お試しください。';
    }
    showError(messageText);
    startButton.disabled = false;
    setMessage('ARを開始できませんでした。下のメッセージを確認してください。');
  }
}

function onSessionEnd() {
  session = null;
  hitTestSource = null;
  localSpace = null;
  placed = false;
  pendingPlacement = false;
  hint.classList.add('hidden');
  panel.classList.remove('hidden');
  setMessage('カメラを起動して、床や机にカメラをゆっくり向けてね。');
  startButton.disabled = false;
  if (renderer) {
    renderer.setAnimationLoop(null);
    renderer.dispose();
    renderer.domElement.remove();
    renderer = null;
  }
  scene = camera = character = reticle = shadow = null;
}

startButton.addEventListener('click', startAR);
