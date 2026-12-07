import { gsap } from 'gsap';
import type { CamPose } from '../lib/types';

// GSAP easing curves give smoother, more cinematic motion than the hand-rolled
// cubic. We resolve them once and reuse across every frame.
const EASE_IN_OUT = gsap.parseEase('power3.inOut');
const EASE_OUT = gsap.parseEase('expo.out');
const EASE_IN = gsap.parseEase('power2.in');

export const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

export const easeInOut = (t: number) => EASE_IN_OUT(t);

/**
 * Vertical FOV that keeps a target horizontal framing on a portrait frame.
 * A 42° vertical lens on a 9:16 canvas would crop to a ~24° horizontal view.
 */
export function portraitFov(aspect: number, horizontalDeg = 40): number {
  const half = (horizontalDeg * Math.PI) / 360;
  return (2 * Math.atan(Math.tan(half) / Math.max(aspect, 0.2)) * 180) / Math.PI;
}

export interface CameraPoint {
  x: number;
  y: number;
  z: number;
}

export interface CameraView extends CameraPoint {
  /** Look-at target; slides onto the explained part during the push-in. */
  tx: number;
  ty: number;
  tz: number;
  /** Lens multiplier: <1 tightens the FOV for the close-up, so the push-in
   *  magnifies the part without walking the camera into the geometry. */
  fovScale: number;
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * How deep into its act the lens is locked onto the part being explained:
 * settle from the wide shot, hold on the detail, then release for the next act.
 */
export function focusWeight(progress: number): number {
  return smoothstep(0.1, 0.42, progress) * (1 - smoothstep(0.74, 0.96, progress));
}

// Per-act push-in strength. Acts 3–4 are the close inspections; the open and the
// close of the film stay wide enough that the whole subject still reads, which is
// what a studio render does before it cuts in.
export const ACT_ZOOM: Record<number, number> = { 1: 0.3, 2: 0.34, 3: 0.62, 4: 0.62, 5: 0.34 };

/**
 * Deterministic camera position for an act. Shared by the live stage and the
 * film renderer so the exported video matches the preview exactly.
 */
export function cameraPoseAt(
  pose: { from: CamPose; to: CamPose },
  progress: number,
  time: number,
  orbit = 0,
  focus: CameraPoint | null = null,
  zoom = 0.52,
): CameraView {
  const e = easeInOut(clamp01(progress));
  const r = pose.from.r + (pose.to.r - pose.from.r) * e;
  // GSAP expo easing on the theta gives a snappier whip-pan into each act.
  const thetaEase = gsap.parseEase('expo.out')(clamp01(progress));
  const theta = pose.from.theta + (pose.to.theta - pose.from.theta) * thetaEase + Math.sin(time * 0.9) * 0.04;
  const phi = pose.from.phi + (pose.to.phi - pose.from.phi) * e;

  // A locked-off push-in should feel deliberate, so the handheld drift calms
  // down as the lens arrives on the detail.
  const lock = focus ? focusWeight(progress) * clamp01(zoom) : 0;
  const shake = (0.02 + (Math.abs(theta) > 1.2 ? 0.03 : 0)) * (1 - lock * 0.6);
  const jitterX = Math.sin(time * 13.7) * shake;
  const jitterY = Math.cos(time * 11.3) * shake * 0.6;

  let x = r * Math.sin(phi) * Math.sin(theta) + jitterX;
  let z = r * Math.sin(phi) * Math.cos(theta);
  let y = r * Math.cos(phi) + Math.sin(time * 1.7) * 0.05 + jitterY;
  if (orbit) {
    // Per-topic yaw bias: each subject is inspected from its own angle.
    const c = Math.cos(orbit);
    const s = Math.sin(orbit);
    const rx = x * c + z * s;
    const rz = -x * s + z * c;
    x = rx;
    z = rz;
  }

  if (!focus || lock <= 0.0005) return { x, y, z, tx: 0, ty: 0, tz: 0, fovScale: 1 };

  // Aim, then dolly: the lens swings onto the part and the camera walks in on
  // it, the way a presenter leans in to explain one detail.
  const eased = smoothstep(0, 1, lock);
  const aim = eased * 0.9;
  const tx = focus.x * aim;
  const ty = focus.y * aim;
  const tz = focus.z * aim;

  const dx = x - tx;
  const dy = y - ty;
  const dz = z - tz;
  const dist = Math.hypot(dx, dy, dz) || 1;
  // Never let the dolly run inside the subject: a close-up still needs room
  // for the geometry around the part to read. The rest of the magnification
  // comes from the lens instead of the tracks.
  const pulled = Math.max(dist * (1 - 0.26 * lock), 4.6);
  const k = pulled / dist;

  return {
    x: tx + dx * k,
    y: ty + dy * k,
    z: tz + dz * k,
    tx,
    ty,
    tz,
    fovScale: 1 - 0.26 * eased,
  };
}
