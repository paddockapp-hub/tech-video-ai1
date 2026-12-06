import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { ColorCorrectionShader } from 'three/examples/jsm/shaders/ColorCorrectionShader.js';

export interface PostFx {
  composer: EffectComposer;
  setSize: (width: number, height: number) => void;
  dispose: () => void;
}

/**
 * Cinematic grade: HDR bloom on the emissive HUD parts, then tone mapping and
 * sRGB conversion. Returns null when the device cannot host a composer, so the
 * caller can fall back to a straight render.
 */
export function createPostFx(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
): PostFx | null {
  if (!width || !height || width < 1 || height < 1) return null;
  try {
    const composer = new EffectComposer(renderer);
    composer.setSize(width, height);
    composer.addPass(new RenderPass(scene, camera));

    const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.5, 0.5, 0.85);
    composer.addPass(bloom);

    // Cinematic grade: slight contrast lift, a touch of saturation and a cool
    // shadow tint so the car reads against the dark stage.
    const grade = new ShaderPass(ColorCorrectionShader);
    grade.uniforms.powRGB.value.set(1.12, 1.12, 1.14);
    grade.uniforms.mulRGB.value.set(1.08, 1.06, 1.02);
    grade.uniforms.addRGB.value.set(0.012, 0.012, 0.022);
    composer.addPass(grade);

    composer.addPass(new OutputPass());

    return {
      composer,
      setSize(w: number, h: number) {
        if (!w || !h || w < 1 || h < 1) return;
        composer.setSize(w, h);
        bloom.setSize(w, h);
      },
      dispose() {
        composer.dispose();
        bloom.dispose();
        grade.dispose();
      },
    };
  } catch (err) {
    console.warn('FORGE: post-processing unavailable, falling back to a straight render.', err);
    return null;
  }
}
