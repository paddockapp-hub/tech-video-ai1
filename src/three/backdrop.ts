import * as THREE from 'three';
import type { Look } from '../lib/look';

export interface Backdrop {
  group: THREE.Group;
  dispose: () => void;
}

/** Soft white blob used for cloud puffs and the sun halo. */
function radialTexture(size = 256, stops: [number, string][] = [
  [0, 'rgba(255,255,255,1)'],
  [0.5, 'rgba(255,255,255,0.55)'],
  [1, 'rgba(255,255,255,0)'],
]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, color] of stops) grad.addColorStop(at, color);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Lumpy cloud puff: overlapping radial blobs on a transparent card. */
function cloudTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const puffs = 16;
    for (let i = 0; i < puffs; i++) {
      const t = i / puffs;
      const x = w * (0.12 + t * 0.76) + (Math.random() - 0.5) * 40;
      const y = h * (0.62 - Math.sin(t * Math.PI) * 0.28) + (Math.random() - 0.5) * 24;
      const r = 34 + Math.sin(t * Math.PI) * 54 + Math.random() * 16;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.55, 'rgba(255,255,255,0.62)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Daylight backdrop: a vertical sky gradient with a modelled sun, a haze band on
 * the horizon and a few cloud cards. Bright and clean, so the subject reads
 * against real weather instead of a black stage.
 */
export function buildBackdrop(look: Look, floorY = -2.9): Backdrop {
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];

  const sunDir = new THREE.Vector3(0.34, 0.46, -0.82).normalize();

  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(look.bgTop) },
      bottomColor: { value: new THREE.Color(look.bgBottom) },
      sunColor: { value: new THREE.Color('#fff6dc') },
      sunDir: { value: sunDir },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      uniform vec3 sunColor;
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(bottomColor, topColor, smoothstep(0.44, 0.74, h));
        // Sun: a tight disc plus a modest atmospheric bloom around it.
        float d = max(dot(dir, normalize(sunDir)), 0.0);
        col += sunColor * pow(d, 700.0) * 0.7;
        col += sunColor * pow(d, 40.0) * 0.03;
        // Haze sitting on the horizon line.
        float haze = exp(-pow((h - 0.5) * 6.0, 2.0));
        col = mix(col, bottomColor * 1.06, haze * 0.35);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(80, 40, 28), domeMat);
  group.add(dome);

  // ---- clouds -------------------------------------------------------------
  const cloudTex = cloudTexture();
  textures.push(cloudTex);
  const cloudMat = new THREE.SpriteMaterial({
    map: cloudTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.85,
    fog: false,
  });
  const clouds: [number, number, number, number][] = [
    [-26, 16, -34, 30],
    [14, 21, -40, 40],
    [38, 13, -26, 24],
    [-44, 20, -14, 26],
    [6, 26, -52, 46],
  ];
  for (const [x, y, z, s] of clouds) {
    const sprite = new THREE.Sprite(cloudMat);
    sprite.position.set(x, floorY + y, z);
    sprite.scale.set(s, s * 0.5, 1);
    sprite.renderOrder = -1;
    group.add(sprite);
  }

  return {
    group,
    dispose: () => {
      dome.geometry.dispose();
      domeMat.dispose();
      cloudMat.dispose();
      textures.forEach((t) => t.dispose());
    },
  };
}
