import * as THREE from 'three';
import type { Look } from '../lib/look';

export const FLOOR_Y = -2.9;

export interface StageOptions {
  /** World Y the subject rests on. Defaults to the shared stage floor. */
  floorY?: number;
  /** Footprint (world units) used to size the contact shadow. */
  footprint?: number;
}

function canvasTexture(draw: (ctx: CanvasRenderingContext2D, size: number) => void, size = 256): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, size);
  return new THREE.CanvasTexture(canvas);
}

/** Soft elliptical blob used as a contact shadow under the subject. */
function shadowTexture(): THREE.CanvasTexture {
  return canvasTexture((ctx, size) => {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(0.42, 'rgba(0,0,0,0.26)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  });
}

/** Mottled surface so a flat ground plane reads as grass, gravel or asphalt. */
function groundTexture(base: string): THREE.CanvasTexture {
  return canvasTexture((ctx, size) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 900; i++) {
      const r = 2 + Math.random() * 7;
      ctx.fillStyle = `rgba(0,0,0,${0.02 + Math.random() * 0.05})`;
      ctx.beginPath();
      ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 700; i++) {
      const r = 1 + Math.random() * 4;
      ctx.fillStyle = `rgba(255,255,255,${0.02 + Math.random() * 0.05})`;
      ctx.beginPath();
      ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }, 512);
}

export interface Stage {
  group: THREE.Group;
  dispose: () => void;
}

function tree(x: number, z: number, scale: number, floorY: number, trunk: THREE.Material, leaf: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.18, 1.4, 8), trunk);
  stem.position.y = 0.7;
  g.add(stem);
  for (let i = 0; i < 3; i++) {
    const blob = new THREE.Mesh(new THREE.SphereGeometry(0.72 - i * 0.12, 14, 10), leaf);
    blob.position.set((i - 1) * 0.32, 1.5 + i * 0.36, (i % 2) * 0.2 - 0.1);
    g.add(blob);
  }
  g.position.set(x, floorY, z);
  g.scale.setScalar(scale);
  return g;
}

/**
 * The set the subject stands on: a daylight ground plane plus topic-specific
 * dressing (picket fence and houses, hangar truss, tunnel rings, plant piping,
 * showroom light bars, orbit stars). Every episode gets its own diorama.
 */
export function buildStage(look: Look, options: StageOptions = {}): Stage {
  const floorY = options.floorY ?? FLOOR_Y;
  const footprint = Math.max(options.footprint ?? 4, 1.6);
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const isWater = look.stage === 'deep';
  const isSpace = look.stage === 'orbit';

  // ---- ground -------------------------------------------------------------
  const groundTex = groundTexture(look.ground);
  groundTex.wrapS = THREE.RepeatWrapping;
  groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(9, 9);
  textures.push(groundTex);

  const groundMat = isWater
    ? new THREE.MeshStandardMaterial({
        color: look.ground,
        roughness: 0.14,
        metalness: 0.35,
        envMapIntensity: 1.2,
      })
    : new THREE.MeshStandardMaterial({
        map: isSpace ? null : groundTex,
        color: isSpace ? look.ground : '#ffffff',
        roughness: look.stage === 'showroom' || look.stage === 'cell' ? 0.46 : 0.94,
        metalness: look.stage === 'showroom' || look.stage === 'cell' ? 0.12 : 0.02,
        envMapIntensity: look.stage === 'showroom' || look.stage === 'cell' ? 0.35 : 0.5,
      });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(64, 80), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = floorY;
  ground.receiveShadow = true;
  group.add(ground);

  // ---- contact shadow -----------------------------------------------------
  const shadowTex = shadowTexture();
  textures.push(shadowTex);
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(footprint * 1.5, footprint * 1.5),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = floorY + 0.006;
  group.add(contact);

  // ---- shared dressing materials -----------------------------------------
  const paint = (hex: string, rough = 0.85) =>
    new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: 0.04 });
  const white = paint('#f6f7f4');
  const dark = paint('#4a5157', 0.7);
  const trunkMat = paint('#8a6a45');
  const leafMat = paint('#4f8f3d');
  const roofMat = paint('#9a5b4a');

  // ---- family dressing ----------------------------------------------------
  if (look.stage === 'showroom') {
    // Bright overhead strips: the reflection you see on a car in a showroom.
    const barGeo = new THREE.PlaneGeometry(0.5, 16);
    for (let i = 0; i < 5; i++) {
      const x = -7 + i * 3.5;
      const bar = new THREE.Mesh(barGeo, white);
      bar.position.set(x, floorY + 10, -6);
      bar.lookAt(x, floorY, 0);
      group.add(bar);
    }
  } else if (look.stage === 'hangar') {
    for (let i = 0; i < 7; i++) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 24), dark);
      beam.position.set(-9 + i * 3, floorY + 9.5, -6);
      group.add(beam);
    }
    for (const x of [-9.5, 9.5]) {
      const column = new THREE.Mesh(new THREE.BoxGeometry(0.55, 13, 0.55), white);
      column.position.set(x, floorY + 6.2, -9);
      group.add(column);
    }
  } else if (look.stage === 'tunnel') {
    for (let i = 0; i < 6; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.16, 8, 48), paint('#8e8b84'));
      ring.position.set(0, floorY + 2.6, -7 - i * 4.4);
      group.add(ring);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.1), white);
      lamp.position.set(0, floorY + 5.3, -7 - i * 4.4);
      group.add(lamp);
    }
  } else if (look.stage === 'skyline') {
    // Suburban diorama: picket fence, pastel houses, trees.
    const picketGeo = new THREE.BoxGeometry(0.16, 1.1, 0.1);
    for (let i = -30; i <= 30; i++) {
      const picket = new THREE.Mesh(picketGeo, white);
      picket.position.set(i * 0.55, floorY + 0.55, -11);
      group.add(picket);
    }
    for (const y of [0.35, 0.75]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(34, 0.12, 0.09), white);
      rail.position.set(0, floorY + y, -11.04);
      group.add(rail);
    }
    const houseColors = ['#f2efe6', '#e6d7c4', '#dfe6ef', '#efe0d6'];
    for (let i = 0; i < 4; i++) {
      const w = 4 + (i % 2);
      const h = 2.6 + (i % 3) * 0.5;
      const x = -14 + i * 9;
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 4), paint(houseColors[i % 4]));
      body.position.set(x, floorY + h / 2, -18);
      body.castShadow = true;
      group.add(body);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.82, 1.8, 4), roofMat);
      roof.position.set(x, floorY + h + 0.9, -18);
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      group.add(roof);
    }
    group.add(tree(-6.5, -9, 1.6, floorY, trunkMat, leafMat));
    group.add(tree(9.5, -12, 2.1, floorY, trunkMat, leafMat));
    group.add(tree(-20, -6, 1.3, floorY, trunkMat, leafMat));
  } else if (look.stage === 'cell' || look.stage === 'plant') {
    for (let i = 0; i < 5; i++) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 18, 14), paint('#b9bec4', 0.5));
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(0, floorY + 1 + i * 0.95, -13 - i * 0.3);
      group.add(pipe);
    }
    for (const x of [-8, 8]) {
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 7, 26), white);
      tank.position.set(x, floorY + 3.5, -12);
      tank.castShadow = true;
      group.add(tank);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(1.8, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), white);
      cap.position.set(x, floorY + 7, -12);
      group.add(cap);
    }
  } else if (look.stage === 'orbit') {
    const count = 700;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(30 + Math.random() * 24);
      positions.set([v.x, Math.abs(v.y) * 0.8 + 2, v.z], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    group.add(
      new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          color: '#ffffff',
          size: 0.16,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
          fog: false,
        }),
      ),
    );
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(9, 40, 28),
      new THREE.MeshStandardMaterial({ color: '#3f6fa8', roughness: 0.85, metalness: 0.1 }),
    );
    planet.position.set(-16, floorY + 2, -34);
    group.add(planet);
  } else if (look.stage === 'deep') {
    for (let i = 0; i < 4; i++) {
      const buoy = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 1.2, 14), paint('#e2b23c'));
      buoy.position.set(-9 + i * 6, floorY + 0.6, -9 - i * 2.5);
      group.add(buoy);
    }
  }

  return {
    group,
    dispose: () => {
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          obj.geometry.dispose();
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          mats.forEach((m) => m.dispose());
        }
      });
      textures.forEach((t) => t.dispose());
    },
  };
}

export interface StageLights {
  group: THREE.Group;
  dispose: () => void;
}

/** Daylight rig: warm sun with a real shadow, blue sky bounce, cool fill. */
export function buildStageLights(look: Look): StageLights {
  const group = new THREE.Group();

  const ambient = new THREE.AmbientLight(0xffffff, look.stage === 'orbit' ? 0.16 : 0.1);
  group.add(ambient);

  const hemi = new THREE.HemisphereLight(
    new THREE.Color(look.bgBottom),
    new THREE.Color(look.ground),
    look.stage === 'orbit' ? 0.3 : 0.26,
  );
  group.add(hemi);

  const sun = new THREE.DirectionalLight(new THREE.Color('#fff3d6'), look.stage === 'orbit' ? 1.7 : 1.3);
  sun.position.set(9, 15, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 46;
  sun.shadow.camera.left = -11;
  sun.shadow.camera.right = 11;
  sun.shadow.camera.top = 11;
  sun.shadow.camera.bottom = -11;
  sun.shadow.bias = -0.0009;
  sun.shadow.radius = 3;
  group.add(sun);

  // Cool sky fill from the shadow side keeps the dark flank readable.
  const fill = new THREE.DirectionalLight(new THREE.Color('#cfe2ff'), 0.22);
  fill.position.set(-8, 5, -6);
  group.add(fill);

  const bounce = new THREE.DirectionalLight(new THREE.Color(look.ground), 0.2);
  bounce.position.set(0, -6, 3);
  group.add(bounce);

  return {
    group,
    dispose: () => {
      sun.shadow.dispose();
      group.clear();
    },
  };
}
