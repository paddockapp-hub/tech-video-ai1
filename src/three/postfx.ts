import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { ColorCorrectionShader } from 'three/examples/jsm/shaders/ColorCorrectionShader.js';
import { VignetteShader } from 'three/examples/jsm/shaders/VignetteShader.js';
import { FilmPass } from 'three/examples/jsm/postprocessing/FilmPass.js';

export interface PostFx {
  composer: EffectComposer;
  setSize: (width: number, height: number) => void;
  dispose: () => void;
}

export interface PostFxOptions {
  /** HDR bloom strength on the emissive parts. */
  bloom?: number;
  /** Film grain amount, 0 = clean, 1 = heavy. */
  grain?: number;
  /** Per-channel contrast/saturation grade multiplier. */
  grade?: { pow: [number, number, number]; mul: [number, number, number]; add: [number, number, number] };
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
  options: PostFxOptions = {},
): PostFx | null {
  if (!width || !height || width < 1 || height < 1) return null;
  try {
    // Multisampled HDR target: post-processing bypasses the canvas MSAA, so
    // the composer resolves 4x samples itself. Edges stay clean in the export.
    const ratio = renderer.getPixelRatio();
    const target = new THREE.WebGLRenderTarget(
      Math.max(1, Math.round(width * ratio)),
      Math.max(1, Math.round(height * ratio)),
      { type: THREE.HalfFloatType, samples: 4 },
    );
    const composer = new EffectComposer(renderer, target);
    composer.setSize(width, height);
    composer.addPass(new RenderPass(scene, camera));

    // Tight bloom: only the brightest speculars and the emissive accents bleed,
    // which keeps the metal crisp instead of washing the frame out.
    const bloom = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      options.bloom ?? 0.65,
      0.45,
      0.86,
    );
    composer.addPass(bloom);

    // Vignette pulls the eye to the subject, the way a shot is lit on set.
    const vignette = new ShaderPass(VignetteShader);
    vignette.uniforms.offset.value = 0.92;
    vignette.uniforms.darkness.value = 0.72;
    composer.addPass(vignette);

    // Film grain for a documentary look.
    const film = new FilmPass(options.grain ?? 0.22, false);
    composer.addPass(film);

    // Cinematic grade: slight contrast lift, a touch of saturation and a cool
    // shadow tint so the car reads against the dark stage.
    const grade = new ShaderPass(ColorCorrectionShader);
    const g = options.grade;
    grade.uniforms.powRGB.value.set(...(g?.pow ?? [1.14, 1.14, 1.16]));
    grade.uniforms.mulRGB.value.set(...(g?.mul ?? [1.1, 1.08, 1.04]));
    grade.uniforms.addRGB.value.set(...(g?.add ?? [0.014, 0.014, 0.026]));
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
        vignette.dispose();
        film.dispose();
        grade.dispose();
      },
    };
  } catch (err) {
    console.warn('FORGE: post-processing unavailable, falling back to a straight render.', err);
    return null;
  }
}
