import { Component, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import type { Scene, EpisodeScript } from '../lib/types';
import { buildMotif, type Scene3D } from './models';
import { TOTAL_DURATION, sceneAt } from '../lib/generator';
import { ACT_ZOOM, cameraPoseAt, portraitFov } from './camera';
import { lookForTopic, type Look } from '../lib/look';
import { buildBackdrop } from './backdrop';
import { buildStage, buildStageLights } from './stage';
import { applyStudioEnv } from './studioEnv';
import { createPostFx, type PostFx } from './postfx';
import * as THREE from 'three';
import HudOverlay from './HudOverlay';
import CaptionOverlay from './CaptionOverlay';

interface Stage3DProps {
  script: EpisodeScript;
  time: number;
  playing: boolean;
  muted: boolean;
}

/** Cinematic bloom / tone mapping for the live stage, graded per topic. */
function PostFX({ look }: { look: Look }) {
  const { gl, scene, camera, size } = useThree();
  const fx = useRef<PostFx | null>(null);

  useEffect(() => {
    fx.current = createPostFx(gl, scene, camera, size.width, size.height, {
      bloom: look.bloom,
      grain: look.grain,
    });
    return () => {
      fx.current?.dispose();
      fx.current = null;
    };
  }, [gl, scene, camera, look]);

  useEffect(() => {
    fx.current?.setSize(size.width, size.height);
  }, [size.width, size.height]);

  useFrame(() => {
    fx.current?.composer.render();
  }, 1);

  return null;
}

/** Camera choreography per act, eased across the act's own progress. */
function CameraRig({
  sceneRef,
  progressRef,
  timeRef,
  orbit,
  focus,
}: {
  sceneRef: React.MutableRefObject<Scene>;
  progressRef: React.MutableRefObject<number>;
  timeRef: React.MutableRefObject<number>;
  orbit: number;
  focus: THREE.Vector3[] | null;
}) {
  const { camera } = useThree();
  const baseFov = useRef((camera as THREE.PerspectiveCamera).fov);

  useFrame(() => {
    const part = sceneRef.current.part;
    const pose = cameraPoseAt(
      sceneRef.current.camera,
      progressRef.current,
      timeRef.current,
      orbit,
      focus?.[part - 1] ?? null,
      ACT_ZOOM[part] ?? 0.52,
    );
    camera.position.set(pose.x, pose.y, pose.z);
    camera.lookAt(pose.tx, pose.ty, pose.tz);
    const lens = baseFov.current * pose.fovScale;
    if (Math.abs((camera as THREE.PerspectiveCamera).fov - lens) > 0.001) {
      (camera as THREE.PerspectiveCamera).fov = lens;
      (camera as THREE.PerspectiveCamera).updateProjectionMatrix();
    }
  });

  return null;
}

function ModelRuntime({
  model,
  sceneRef,
  timeRef,
  progressRef,
}: {
  model: Scene3D;
  sceneRef: React.MutableRefObject<Scene>;
  timeRef: React.MutableRefObject<number>;
  progressRef: React.MutableRefObject<number>;
}) {
  const { scene } = useThree();

  useEffect(() => {
    model.group.traverse((o: any) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    scene.add(model.group);
    return () => {
      scene.remove(model.group);
    };
  }, [scene, model]);

  useFrame(() => {
    const sc = sceneRef.current;
    model.update(sc.part, progressRef.current, timeRef.current);
  });

  return null;
}

/**
 * Studio lighting: baked softbox environment (for metal and clearcoat
 * reflections) plus the hard three-point rig and the topic's own stage set.
 */
function StudioRig({ look, floorY, footprint }: { look: Look; floorY: number; footprint: number }) {
  const { gl, scene } = useThree();
  const stage = useMemo(() => buildStage(look, { floorY, footprint }), [look, floorY, footprint]);
  const lights = useMemo(() => buildStageLights(look), [look]);

  useEffect(() => {
    const env = applyStudioEnv(gl, scene, look);
    return () => env.dispose();
  }, [gl, scene, look]);

  useEffect(() => () => stage.dispose(), [stage]);
  useEffect(() => () => lights.dispose(), [lights]);

  return (
    <>
      <primitive object={lights.group} />
      <primitive object={stage.group} />
    </>
  );
}

/** Topic-tinted gradient dome, horizon glow and floor grid. */
function BackdropHost({ look, floorY }: { look: Look; floorY: number }) {
  const { scene } = useThree();
  useEffect(() => {
    const backdrop = buildBackdrop(look, floorY);
    scene.add(backdrop.group);
    return () => {
      scene.remove(backdrop.group);
      backdrop.dispose();
    };
  }, [scene, look, floorY]);
  return null;
}

/** Big type slam at the top of each act. */
function TitleSlam({ scene, time, word, look }: { scene: Scene; time: number; word: string; look: Look }) {
  const local = time - scene.start;
  if (local < 0 || local > 2.4) return null;
  const fade = Math.min(Math.max(local / 0.18, 0), 1) * Math.min(Math.max((2.4 - local) / 0.55, 0), 1);
  if (fade <= 0.01) return null;

  const accent = scene.part === 3 ? look.alert : scene.part === 2 ? look.warm : look.accent;
  const outline = '-3px -3px 0 #0d0f12, 3px -3px 0 #0d0f12, -3px 3px 0 #0d0f12, 3px 3px 0 #0d0f12, 0 3px 0 #0d0f12, 0 -3px 0 #0d0f12, 3px 0 0 #0d0f12, -3px 0 0 #0d0f12, 0 12px 26px rgba(0,0,0,0.5)';

  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-[20%] flex flex-col items-center px-5 text-center"
      style={{ opacity: fade, transform: `translateY(${(1 - Math.min(local / 0.32, 1)) * 14}px)` }}
    >
      <span
        className="font-doc text-[13px] font-semibold uppercase tracking-[0.14em]"
        style={{ color: accent, textShadow: outline }}
      >
        {word} 0{scene.part} · {scene.label}
      </span>
      <span
        className="font-doc mt-1 text-[40px] font-bold uppercase leading-[1.02] text-white"
        style={{ textShadow: outline }}
      >
        {scene.title}
      </span>
    </div>
  );
}

class StageErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 p-6 text-center">
          <p className="font-doc text-sm text-slate-200">3D preview unavailable</p>
          <p className="text-xs text-slate-500">
            This device or browser could not start WebGL. Playback, captions and export still work.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function Stage3D({ script, time, playing, muted }: Stage3DProps) {
  const scene = sceneAt(script.scenes, time);
  const progress = Math.min(Math.max((time - scene.start) / Math.max(scene.duration, 0.001), 0), 1);

  const look = useMemo(() => lookForTopic(script.topic, script.motif), [script.topic, script.motif]);

  const model = useMemo(
    () =>
      buildMotif(script.motif, {
        accent: look.accent,
        alert: look.alert,
        variant: look.variant,
        paint: look.paint,
      }),
    [script.motif, look],
  );
  useEffect(() => () => model.dispose(), [model]);

  const sceneRef = useRef<Scene>(scene);
  const progressRef = useRef(progress);
  const timeRef = useRef(time);

  sceneRef.current = scene;
  progressRef.current = progress;
  timeRef.current = time;

  const line = scene.lines[0] ?? null;

  return (
    <div
      className="relative w-full overflow-hidden rounded-2xl border border-white/10 shadow-2xl shadow-black/60"
      style={{ aspectRatio: '9 / 16', containerType: 'inline-size' }}
    >
      <div className="absolute inset-0">
        <StageErrorBoundary>
          <Canvas
            dpr={[1, 1.6]}
            shadows
            gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
            camera={{ fov: portraitFov(9 / 16), position: [5, 3, 5] }}
            style={{ position: 'absolute', inset: 0 }}
          >
            <color attach="background" args={[look.bgBottom]} />
            <fog attach="fog" args={[look.fog, 18, 70]} />
            <BackdropHost look={look} floorY={model.floorY} />
            <StudioRig look={look} floorY={model.floorY} footprint={model.footprint} />
            <CameraRig
              sceneRef={sceneRef}
              progressRef={progressRef}
              timeRef={timeRef}
              orbit={look.orbit}
              focus={model.focus}
            />
            <ModelRuntime
              model={model}
              sceneRef={sceneRef}
              timeRef={timeRef}
              progressRef={progressRef}
            />
            <PostFX look={look} />
          </Canvas>
        </StageErrorBoundary>
      </div>

      <HudOverlay
        scene={scene}
        time={time}
        progress={progress}
        act={scene.part}
        motif={script.motif}
        mode={script.mode}
        look={look}
      />
      <TitleSlam scene={scene} time={time} word={script.mode === 'build' ? 'STEP' : 'ACT'} look={look} />
      <CaptionOverlay line={line} time={time} look={look} />

      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07] mix-blend-overlay"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3'/></filter><rect width='120' height='120' filter='url(%23n)' opacity='0.6'/></svg>\")",
        }}
      />

      {!playing && (
        <div className="pointer-events-none absolute bottom-2 right-3 font-mono-hud text-[9px] tracking-widest text-white/35">
          {muted ? 'MUTED' : 'READY'}
        </div>
      )}
    </div>
  );
}

function fmtTime(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
