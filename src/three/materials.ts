import * as THREE from 'three';

export const CRIMSON = '#FF2A4B';
export const CYAN = '#00F0FF';

/**
 * Topic-derived body paint. Metallic base + clearcoat, so a vehicle reads as a
 * painted panel reflecting a studio instead of a grey plastic model.
 */
export function bodyPaint(color?: string): THREE.MeshPhysicalMaterial {
  const mat = materialSet.carPaint.clone();
  if (color) mat.color.set(color);
  return mat;
}

export const materialSet = {
  brushedAluminum: new THREE.MeshStandardMaterial({
    color: '#c3c8d0',
    metalness: 0.94,
    roughness: 0.3,
    envMapIntensity: 1.35,
  }),
  rivetedSkin: new THREE.MeshStandardMaterial({
    color: '#a9b1bc',
    metalness: 0.82,
    roughness: 0.38,
    envMapIntensity: 1.2,
  }),
  weatheredConcrete: new THREE.MeshStandardMaterial({
    color: '#8f8f8a',
    metalness: 0.06,
    roughness: 0.9,
    envMapIntensity: 0.7,
  }),
  steelCable: new THREE.MeshStandardMaterial({
    color: '#7b8290',
    metalness: 0.97,
    roughness: 0.24,
    envMapIntensity: 1.5,
  }),
  // Real glass: mostly transmissive, thin, with a polished clearcoat so the
  // studio strips wipe across it instead of showing as flat grey.
  glass: new THREE.MeshPhysicalMaterial({
    color: '#cfe4ee',
    metalness: 0.0,
    roughness: 0.04,
    envMapIntensity: 1.8,
    transparent: true,
    opacity: 0.42,
    transmission: 0.72,
    thickness: 0.35,
    ior: 1.52,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    side: THREE.DoubleSide,
  }),
  water: new THREE.MeshPhysicalMaterial({
    color: '#1d5a70',
    metalness: 0.15,
    roughness: 0.08,
    envMapIntensity: 1.6,
    transparent: true,
    opacity: 0.72,
    clearcoat: 1,
  }),
  darkSteel: new THREE.MeshStandardMaterial({
    color: '#454b55',
    metalness: 0.9,
    roughness: 0.36,
    envMapIntensity: 1.25,
  }),
  rubber: new THREE.MeshStandardMaterial({
    color: '#1b1d21',
    metalness: 0.0,
    roughness: 0.88,
    envMapIntensity: 0.5,
  }),
  // Automotive two-stage paint: metallic base under a glossy clearcoat.
  carPaint: new THREE.MeshPhysicalMaterial({
    color: '#3a3f47',
    metalness: 0.72,
    roughness: 0.26,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMapIntensity: 0.9,
  }),
  chrome: new THREE.MeshStandardMaterial({
    color: '#e2e6ee',
    metalness: 1.0,
    roughness: 0.06,
    envMapIntensity: 1.8,
  }),
};

export function heatMaterial(opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: CRIMSON,
    emissive: CRIMSON,
    emissiveIntensity: 2.4 * opacity,
    transparent: true,
    opacity: 0.25 + 0.6 * opacity,
    metalness: 0.2,
    roughness: 0.5,
  });
}

export function flowMaterial(opacity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: CYAN,
    emissive: CYAN,
    emissiveIntensity: 2.0 * opacity,
    transparent: true,
    opacity: 0.3 + 0.6 * opacity,
    metalness: 0.2,
    roughness: 0.4,
  });
}

export function disposeMaterialSet(): void {
  Object.values(materialSet).forEach((m) => m.dispose());
}
