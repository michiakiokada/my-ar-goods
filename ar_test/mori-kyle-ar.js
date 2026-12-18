
/**
 * 小さな森の研究所
 * 毒キノコちゃん ARおさんぽ
 *
 * 使用技術：Three.js + WebXR Hit Test
 *
 * 主な機能
 * ・床や机などの水平面を認識して配置
 * ・歩く、座る、眠る、挨拶する動作を自動切り替え
 * ・歩行中は3枚の画像をアニメーション表示
 * ・進行方向に合わせて左右反転
 * ・キャラクター配置後は輪っかを非表示
 * ・画面タップでキャラクターを消去
 */

import * as THREE from 'three';

(() => {
  'use strict';

  // 二重読み込み防止
  if (window.__moriKyleARLoaded) return;
  window.__moriKyleARLoaded = true;

  // ----------------------------------------
  // 設定
  // ----------------------------------------

  const IMAGE_PATHS = {
    walk1: './images_mori-kyle-walk1.png',
    walk2: './images_mori-kyle-walk2.png',
    walk3: './images_mori-kyle-walk3.png',
    hello: './images_mori-kyle-hello.png',
    sit: './images_mori-kyle-sit.png',
    sleep: './images_mori-kyle-sleep.png'
  };

  // キャラクターの高さ（従来の約80％）
  const CHARACTER_HEIGHT = 0.232;

  // 画像の縦横比
  const IMAGE_ASPECT = 539 / 743;

  // 歩き回る範囲
  const WALK_RADIUS = 0.48;

  // 移動速度
  const WALK_SPEED = 0.13;

  // 歩行画像の切り替え間隔
  const WALK_FRAME_INTERVAL = 0.18;

  // ----------------------------------------
  // HTML要素
  // ----------------------------------------

  const app = document.getElementById('app');
  const startButton = document.getElementById('start');
  const message = document.getElementById('message');
  const errorBox = document.getElementById('error');
  const hint = document.getElementById('hint');

  if (!app || !startButton) {
    console.error('ARに必要なHTML要素が見つかりません。');
    return;
  }

  // ----------------------------------------
  // Three.js関連
  // ----------------------------------------

  let renderer;
  let scene;
  let camera;

  let reticle;
  let character;
  let shadow;

  let textures = {};
  let mirroredTextures = {};

  let hitTestSource = null;
  let referenceSpace = null;

  let placed = false;
  let pendingPlacement = false;
  let arStarted = false;

  // ----------------------------------------
  // キャラクターの行動管理
  // ----------------------------------------

  let currentAction = 'walk';

  let actionTimer = 0;
  let walkFrameTimer = 0;
  let walkFrameIndex = 0;

  let targetPosition = new THREE.Vector3();
  let basePosition = new THREE.Vector3();

  let facingLeft = false;

  const clock = new THREE.Clock();

  // ----------------------------------------
  // 画像読み込み
  // ----------------------------------------

  async function loadTextures() {
    const loader = new THREE.TextureLoader();

    const names = Object.keys(IMAGE_PATHS);

    for (const name of names) {
      const texture = await loader.loadAsync(IMAGE_PATHS[name]);

      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;

      textures[name] = texture;

      // 左右反転用の画像を作成
      const mirrored = texture.clone();

      mirrored.wrapS = THREE.RepeatWrapping;
      mirrored.repeat.set(-1, 1);
      mirrored.offset.set(1, 0);
      mirrored.needsUpdate = true;

      mirroredTextures[name] = mirrored;
    }
  }

  // ----------------------------------------
  // シーンの作成
  // ----------------------------------------

  function makeScene() {
    scene = new THREE.Scene();

    camera = new THREE.PerspectiveCamera(
      70,
      window.innerWidth / window.innerHeight,
      0.01,
      20
    );

    // レンダラー
    renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true
    });

    renderer.setPixelRatio(
      Math.min(window.devicePixelRatio || 1, 2)
    );

    renderer.setSize(
      window.innerWidth,
      window.innerHeight
    );

    renderer.setClearColor(0x000000, 0);

    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');

    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.left = '0';
    renderer.domElement.style.top = '0';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.zIndex = '1';
    renderer.domElement.style.touchAction = 'none';

    app.appendChild(renderer.domElement);

    // ----------------------------------------
    // 認識位置を示す輪っか
    // ----------------------------------------

    const ringGeometry = new THREE.RingGeometry(
      0.07,
      0.095,
      48
    );

    const ringMaterial = new THREE.MeshBasicMaterial({
      color: 0xd9f2bd,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false
    });

    reticle = new THREE.Mesh(
      ringGeometry,
      ringMaterial
    );

    reticle.rotation.x = -Math.PI / 2;
    reticle.visible = false;

    scene.add(reticle);

    // ----------------------------------------
    // キャラクターの影
    // ----------------------------------------

    const shadowGeometry = new THREE.CircleGeometry(
      0.095,
      32
    );

    const shadowMaterial = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.22,
      depthWrite: false
    });

    shadow = new THREE.Mesh(
      shadowGeometry,
      shadowMaterial
    );

    shadow.rotation.x = -Math.PI / 2;
    shadow.visible = false;

    scene.add(shadow);

    // ----------------------------------------
    // 毒キノコちゃん
    // ----------------------------------------

    const characterMaterial = new THREE.SpriteMaterial({
      map: textures.walk1,
      transparent: true,
      depthWrite: false,
      alphaTest: 0.01
    });

    character = new THREE.Sprite(characterMaterial);

    character.center.set(0.5, 0);

    character.scale.set(
      CHARACTER_HEIGHT * IMAGE_ASPECT,
      CHARACTER_HEIGHT,
      1
    );

    character.visible = false;

    scene.add(character);

    // 画面サイズ変更
    window.addEventListener('resize', onWindowResize);
  }

  // ----------------------------------------
  // 画面サイズ変更
  // ----------------------------------------

  function onWindowResize() {
    if (!renderer || !camera) return;

    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();

    renderer.setSize(
      window.innerWidth,
      window.innerHeight
    );
  }

  // ----------------------------------------
  // キャラクター画像の切り替え
  // ----------------------------------------

  function setCharacterImage(name) {
    if (!character || !textures[name]) return;

    const map = facingLeft
      ? mirroredTextures[name]
      : textures[name];

    character.material.map = map;
    character.material.needsUpdate = true;
  }

  // ----------------------------------------
  // 進行方向に合わせて左右を判断
  // ----------------------------------------

  function setFacingFromDirection(direction) {
    if (!camera) return;

    const cameraRight = new THREE.Vector3(1, 0, 0);

    cameraRight.applyQuaternion(camera.quaternion);

    const dot = direction.dot(cameraRight);

    const nextFacingLeft = dot < 0;

    if (facingLeft !== nextFacingLeft) {
      facingLeft = nextFacingLeft;

      if (currentAction === 'walk') {
        setCharacterImage(
          ['walk1', 'walk2', 'walk3'][walkFrameIndex]
        );
      } else {
        setCharacterImage(currentAction);
      }
    }
  }

  // ----------------------------------------
  // 歩行開始
  // ----------------------------------------

  function startWalking() {
    currentAction = 'walk';

    actionTimer = 2 + Math.random() * 5;

    walkFrameTimer = 0;
    walkFrameIndex = 0;

    chooseTarget();

    setCharacterImage('walk1');
  }

  // ----------------------------------------
  // 移動先を決める
  // ----------------------------------------

  function chooseTarget() {
    const angle = Math.random() * Math.PI * 2;

    const distance =
      0.12 + Math.random() * WALK_RADIUS;

    targetPosition.set(
      basePosition.x + Math.cos(angle) * distance,
      basePosition.y,
      basePosition.z + Math.sin(angle) * distance
    );
  }

  // ----------------------------------------
  // 立ち止まる動作
  // ----------------------------------------

  function startIdleAction(action) {
    currentAction = action;

    if (action === 'sit') {
      actionTimer = 3 + Math.random() * 5;
    } else if (action === 'sleep') {
      actionTimer = 5 + Math.random() * 7;
    } else if (action === 'hello') {
      actionTimer = 2 + Math.random() * 2;
    }

    setCharacterImage(action);
  }

  // ----------------------------------------
  // 次の行動をランダムに決定
  // ----------------------------------------

  function chooseNextAction() {
    const random = Math.random();

    if (random < 0.58) {
      startWalking();
    } else if (random < 0.79) {
      startIdleAction('sit');
    } else if (random < 0.94) {
      startIdleAction('sleep');
    } else {
      startIdleAction('hello');
    }
  }

  // ----------------------------------------
  // キャラクターの動作更新
  // ----------------------------------------

  function updateCharacter(delta) {
    if (!placed || !character) return;

    actionTimer -= delta;

    // ------------------------------------
    // 歩行中
    // ------------------------------------

    if (currentAction === 'walk') {
      const direction = new THREE.Vector3(
        targetPosition.x - character.position.x,
        0,
        targetPosition.z - character.position.z
      );

      const distance = direction.length();

      // 移動先に到着
      if (distance < 0.035) {
        character.position.x = targetPosition.x;
        character.position.z = targetPosition.z;

        if (actionTimer <= 0) {
          chooseNextAction();
        } else {
          chooseTarget();
        }

        return;
      }

      direction.normalize();

      setFacingFromDirection(direction);

      const moveDistance = Math.min(
        WALK_SPEED * delta,
        distance
      );

      character.position.x += direction.x * moveDistance;
      character.position.z += direction.z * moveDistance;

      // 歩行画像のアニメーション
      walkFrameTimer += delta;

      if (walkFrameTimer >= WALK_FRAME_INTERVAL) {
        walkFrameTimer = 0;

        walkFrameIndex =
          (walkFrameIndex + 1) % 3;

        const frames = [
          'walk1',
          'walk2',
          'walk3'
        ];

        setCharacterImage(
          frames[walkFrameIndex]
        );
      }

      // 歩行時間が終わったら次の行動へ
      if (actionTimer <= 0) {
        chooseNextAction();
      }

      return;
    }

    // ------------------------------------
    // 座る・眠る・挨拶
    // ------------------------------------

    if (actionTimer <= 0) {
      chooseNextAction();
    }
  }

  // ----------------------------------------
  // 水平面かどうかを判定
  // ----------------------------------------

  function isHorizontalSurface(pose) {
    const matrix = new THREE.Matrix4();

    matrix.fromArray(
      pose.transform.matrix
    );

    const quaternion = new THREE.Quaternion();

    quaternion.setFromRotationMatrix(matrix);

    const normal = new THREE.Vector3(0, 1, 0);

    normal.applyQuaternion(quaternion);

    // 床や机など、上向きの面を対象にする
    return normal.y > 0.75;
  }

  // ----------------------------------------
  // キャラクターを配置
  // ----------------------------------------

  function placeCharacter() {
    if (!reticle || !character) return;

    character.position.set(
      reticle.position.x,
      reticle.position.y + 0.005,
      reticle.position.z
    );

    shadow.position.set(
      reticle.position.x,
      reticle.position.y + 0.003,
      reticle.position.z
    );

    basePosition.copy(character.position);

    character.visible = true;
    shadow.visible = true;

    // 輪っかを消す
    reticle.visible = false;

    placed = true;
    pendingPlacement = false;

    // 最初の行動を開始
    startWalking();

    hint.classList.remove('hidden');
    hint.textContent =
      '毒キノコちゃんがおさんぽ中♪ タップすると帰っていくよ。';
  }

  // ----------------------------------------
  // キャラクターを消す
  // ----------------------------------------

  function removeCharacter() {
    if (!character) return;

    character.visible = false;
    shadow.visible = false;

    // 輪っかもいったん非表示にする
    reticle.visible = false;

    placed = false;
    pendingPlacement = false;

    hint.classList.add('hidden');
  }

  // ----------------------------------------
  // 画面タップ
  // ----------------------------------------

  function onCanvasTap(event) {
    if (!arStarted) return;

    // キャラクターが登場している場合は消す
    if (placed) {
      removeCharacter();
      return;
    }

    // 輪っかが表示されている場合は配置予約
    if (reticle && reticle.visible) {
      pendingPlacement = true;
    }
  }

  // ----------------------------------------
  // AR描画処理
  // ----------------------------------------

  function renderFrame(time, frame) {
    if (!renderer || !scene || !camera) return;

    const delta = Math.min(
      clock.getDelta(),
      0.05
    );

    // ------------------------------------
    // ARの認識位置を取得
    // ------------------------------------

    if (frame && hitTestSource && referenceSpace) {
      if (!placed) {
        const hitResults =
          frame.getHitTestResults(hitTestSource);

        let foundSurface = false;

        for (const hit of hitResults) {
          const pose = hit.getPose(referenceSpace);

          if (!pose) continue;

          // 水平面だけを使用
          if (!isHorizontalSurface(pose)) {
            continue;
          }

          const matrix = new THREE.Matrix4();

          matrix.fromArray(
            pose.transform.matrix
          );

          reticle.position.setFromMatrixPosition(matrix);

          reticle.quaternion.setFromRotationMatrix(matrix);

          reticle.visible = true;

          foundSurface = true;

          break;
        }

        if (!foundSurface) {
          reticle.visible = false;
        }

      } else {
        // キャラクターがいる間は輪っかを必ず消す
        reticle.visible = false;
      }
    }

    // ------------------------------------
    // 配置処理
    // ------------------------------------

    if (
      pendingPlacement &&
      reticle &&
      reticle.visible &&
      !placed
    ) {
      placeCharacter();
    }

    // ------------------------------------
    // キャラクターの行動更新
    // ------------------------------------

    updateCharacter(delta);

    renderer.render(scene, camera);
  }

  // ----------------------------------------
  // AR開始
  // ----------------------------------------

  async function startAR() {
    if (arStarted) return;

    errorBox.classList.add('hidden');

    if (!navigator.xr) {
      showError(
        'このブラウザはWebXRに対応していません。対応するスマートフォンのブラウザでお試しください。'
      );
      return;
    }

    try {
      startButton.disabled = true;
      message.textContent = '準備しています。少し待ってね。';

      // ARセッションを開始
      const session = await navigator.xr.requestSession(
        'immersive-ar',
        {
          requiredFeatures: ['hit-test'],
          optionalFeatures: ['dom-overlay'],
          domOverlay: {
            root: document.body
          }
        }
      );

      // 画像読み込み
      await loadTextures();

      // シーン作成
      makeScene();

      // ARセッションを設定
      await renderer.xr.setSession(session);

      // 基準座標を取得
      referenceSpace =
        await session.requestReferenceSpace('local');

      // カメラからの認識用空間
      const viewerSpace =
        await session.requestReferenceSpace('viewer');

      // Hit Test開始
      hitTestSource =
        await session.requestHitTestSource({
          space: viewerSpace
        });

      arStarted = true;

      message.textContent =
        '床や机にカメラをゆっくり向けてね。';

      startButton.classList.add('hidden');

      hint.classList.remove('hidden');
      hint.textContent =
        '床や机の上に出る輪っかを見つけたら、画面をタップしてね。';
        '※AR対応グッズでは、毒キノコちゃん、石ちゃん、若葉ちゃんが、いろいろなお話をしてくれるよ♪';

      // タップイベント
      renderer.domElement.addEventListener(
        'pointerdown',
        onCanvasTap
      );

      // AR終了時の処理
      session.addEventListener('end', () => {
        arStarted = false;
        placed = false;
        pendingPlacement = false;

        if (renderer) {
          renderer.setAnimationLoop(null);
        }

        startButton.classList.remove('hidden');
        startButton.disabled = false;

        message.textContent =
          'また遊びに来てね。';

        hint.classList.add('hidden');

        hitTestSource = null;
        referenceSpace = null;
      });

      // 描画開始
      clock.start();

      renderer.setAnimationLoop(renderFrame);

    } catch (error) {
      console.error('AR開始エラー:', error);

      showError(
        'ARを開始できませんでした。カメラの使用を許可しているか、対応ブラウザかをご確認ください。'
      );

      startButton.disabled = false;
    }
  }

  // ----------------------------------------
  // エラー表示
  // ----------------------------------------

  function showError(text) {
    errorBox.textContent = text;
    errorBox.classList.remove('hidden');

    message.textContent =
      'ARを開始できませんでした。';

    startButton.disabled = false;
  }

  // ----------------------------------------
  // イベント登録
  // ----------------------------------------

  startButton.addEventListener(
    'click',
    startAR
  );

})();
