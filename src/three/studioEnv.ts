import * as THREE from 'three';
import type { Look } from '../lib/look';

/**
 * Procedural studio HDR.
 *
 * Metal, clearcoat paint and chrome only look real when they have something
 * shaped to reflect. A handful of directional lights gives flat, plastic-looking
 * surfaces, so instead we build a small dark room with big over-driven softbox
 * panels and bake it into a PMREM environment. The long vertical strips are what
 * produce the hard streak highlights down a car flank — the "studio render" read.
 */
function panel(
  width: number,
  height: number,
  color: string,
  intensity: number,
  position: [number, number, number],
  aimAtOrigin = true,
): THREE.Mesh {
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(intensity),
    side: THREE.DoubleSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  mesh.position.set(...position);
  if (aimAtOrigin) mesh.lookAt(0, 0, 0);
  return mesh;
}

function buildEnvScene(look: Look): THREE.Scene {
  const env = new THREE.Scene();

  // Room shell: dark enough that the baked environment does not act like a
  // second ambient light. Only the panels are over-driven, so surfaces keep
  // their saturation and the highlights still have shape.
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(38, 32, 20),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(look.bgTop).multiplyScalar(0.32),
      side: THREE.BackSide,
      fog: false,
    }),
  );
  env.add(shell);

  // Overhead key softbox: kept compact so it lands as a shaped highlight
  // instead of blowing the whole roof out to white.
  env.add(panel(7, 3.4, '#ffffff', 1.7, [0, 14, 5]));
  // A long thin strip over the length of the subject: the streak down a roof
  // and hood that reads instantly as a studio car render.
  env.add(panel(19, 0.9, '#ffffff', 1.5, [0, 15, -2]));
  // Two narrow strips low left/right: the signature flank streaks.
  env.add(panel(1.8, 18, look.accent, 1.5, [-15, 2, 3]));
  env.add(panel(1.4, 18, '#dfe9ff', 1.5, [15, 1, -1]));
  // Back rim strip.
  env.add(panel(11, 2.6, look.accent, 1.1, [0, 3.5, -15]));
  // Warm bounce from the floor.
  const bounce = panel(16, 16, look.warm, 0.3, [0, -15, 2]);
  bounce.rotation.x = -Math.PI / 2;
  bounce.lookAt(0, 0, 2);
  env.add(bounce);
  // Ceiling wash so the roof of a vehicle never goes to pure black.
  const ceiling = panel(18, 18, '#ffffff', 0.45, [0, 17, 0]);
  ceiling.rotation.x = Math.PI / 2;
  env.add(ceiling);

  return env;
}

export interface StudioEnv {
  texture: THREE.Texture;
  dispose: () => void;
}

/** Bakes the studio rig into an environment map and applies it to `scene`. */
export function applyStudioEnv(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  look: Look,
): StudioEnv {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = buildEnvScene(look);
  const target = pmrem.fromScene(envScene, 0.02, 0.5, 60);

  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  pmrem.dispose();

  scene.environment = target.texture;
  return {
    texture: target.texture,
    dispose: () => {
      if (scene.environment === target.texture) scene.environment = null;
      target.dispose();
    },
  };
}
