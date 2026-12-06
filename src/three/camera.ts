import type { CamPose } from '../lib/types';

export const clamp01 = (v: number) => Math.min(Math.max(v, 0), 1);

export const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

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

/**
 * Deterministic camera position for an act. Shared by the live stage and the
 * film renderer so the exported video matches the preview exactly.
 */
export function cameraPoseAt(pose: { from: CamPose; to: CamPose }, progress: number, time: number): CameraPoint {
  const e = easeInOut(clamp01(progress));
  const r = pose.from.r + (pose.to.r - pose.from.r) * e;
  const theta = pose.from.theta + (pose.to.theta - pose.from.theta) * e + Math.sin(time * 0.9) * 0.05;
  const phi = pose.from.phi + (pose.to.phi - pose.from.phi) * e;

  return {
    x: r * Math.sin(phi) * Math.sin(theta),
    y: r * Math.cos(phi) + Math.sin(time * 1.7) * 0.06,
    z: r * Math.sin(phi) * Math.cos(theta),
  };
}
