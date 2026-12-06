import * as THREE from 'three';

export const CRIMSON = '#FF2A4B';
export const CYAN = '#00F0FF';

export const materialSet = {
  brushedAluminum: new THREE.MeshStandardMaterial({
    color: '#b8bcc4',
    metalness: 0.9,
    roughness: 0.35,
  }),
  rivetedSkin: new THREE.MeshStandardMaterial({
    color: '#9aa2ad',
    metalness: 0.75,
    roughness: 0.5,
  }),
  weatheredConcrete: new THREE.MeshStandardMaterial({
    color: '#8a8a86',
    metalness: 0.05,
    roughness: 0.92,
  }),
  steelCable: new THREE.MeshStandardMaterial({
    color: '#6a707a',
    metalness: 0.95,
    roughness: 0.28,
  }),
  glass: new THREE.MeshPhysicalMaterial({
    color: '#9fc8d4',
    metalness: 0.1,
    roughness: 0.06,
    transparent: true,
    opacity: 0.4,
    transmission: 0.6,
  }),
  water: new THREE.MeshPhysicalMaterial({
    color: '#1a4a5c',
    metalness: 0.1,
    roughness: 0.15,
    transparent: true,
    opacity: 0.75,
  }),
  darkSteel: new THREE.MeshStandardMaterial({
    color: '#3d434c',
    metalness: 0.85,
    roughness: 0.42,
  }),
  rubber: new THREE.MeshStandardMaterial({
    color: '#22252a',
    metalness: 0.0,
    roughness: 0.95,
  }),
  carPaint: new THREE.MeshStandardMaterial({
    color: '#3a3f47',
    metalness: 0.92,
    roughness: 0.22,
    envMapIntensity: 1.2,
  }),
  chrome: new THREE.MeshStandardMaterial({
    color: '#d6dae2',
    metalness: 1.0,
    roughness: 0.1,
    envMapIntensity: 1.4,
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
