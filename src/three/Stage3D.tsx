import { Component, useEffect, useRef, type ReactNode } from 'react';
import { Canvas, useThree, useFrame } from '@react-three/fiber';
import type { Scene, EpisodeScript } from '../lib/types';
import { buildMotif, type Scene3D } from './models';
import { TOTAL_DURATION, sceneAt } from '../lib/generator';
import { cameraPoseAt, portraitFov } from './camera';
import { createPostFx, type PostFx } from './postfx';
import HudOverlay from './HudOverlay';
import CaptionOverlay from './CaptionOverlay';

interface Stage3DProps {
  script: EpisodeScript;
  time: number;
  playing: boolean;
  muted: boolean;
}

/** Cinematic bloom / tone mapping for the live stage. */
function PostFX() {
  const { gl, scene, camera, size } = useThree();
  const fx = useRef<PostFx | null>(null);

  useEffect(() => {
    fx.current = createPostFx(gl, scene, camera, size.width, size.height);
    return () => {
      fx.current?.dispose();
      fx.current = null;
    };
  }, [gl, scene, camera]);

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
}: {
  sceneRef: React.MutableRefObject<Scene>;
  progressRef: React.MutableRefObject<number>;
  timeRef: React.MutableRefObject<number>;
}) {
  const { camera } = useThree();

  useFrame(() => {
    const pose = cameraPoseAt(sceneRef.current.camera, progressRef.current, timeRef.current);
    camera.position.set(pose.x, pose.y, pose.z);
    camera.lookAt(0, 0, 0);
  });

  return null;
}

function ModelHost({
  motifRef,
  sceneRef,
  timeRef,
  progressRef,
}: {
  motifRef: React.MutableRefObject<string>;
  sceneRef: React.MutableRefObject<Scene>;
  timeRef: React.MutableRefObject<number>;
  progressRef: React.MutableRefObject<number>;
}) {
  const { scene } = useThree();
  const modelRef = useRef<Scene3D | null>(null);
  const currentMotif = useRef<string>('');

  useFrame(() => {
    const motif = motifRef.current;

    if (modelRef.current && motif !== currentMotif.current) {
      scene.remove(modelRef.current.group);
      modelRef.current.dispose();
      modelRef.current = null;
    }
    if (!modelRef.current) {
      modelRef.current = buildMotif(motif);
      currentMotif.current = motif;
      modelRef.current.group.traverse((o: any) => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      scene.add(modelRef.current.group);
    }

    const sc = sceneRef.current;
    modelRef.current.update(sc.part, progressRef.current, timeRef.current);
  });

  return null;
}

function Lights() {
  return (
    <>
      <ambientLight intensity={0.55} />
      <directionalLight position={[4, 7, 4]} intensity={1.8} castShadow shadow-mapSize-width={2048} shadow-mapSize-height={2048} />
      <directionalLight position={[-5, 3, -4]} intensity={0.45} color="#8899bb" />
      <directionalLight position={[0, 2, -6]} intensity={0.9} color="#2fd4e5" />
      <pointLight position={[0, -2, 3]} intensity={14} color="#00F0FF" distance={24} />
      <pointLight position={[2, 2, -2]} intensity={9} color="#FF2A4B" distance={22} />
      <pointLight position={[-3, 4, 3]} intensity={7} color="#ffe8c4" distance={26} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2.9, 0]} receiveShadow>
        <circleGeometry args={[9, 64]} />
        <meshStandardMaterial color="#0a0c0e" roughness={0.95} metalness={0.05} />
      </mesh>
    </>
  );
}

/** Big type slam at the top of each act. */
function TitleSlam({ scene, time, word }: { scene: Scene; time: number; word: string }) {
  const local = time - scene.start;
  if (local < 0 || local > 2.4) return null;
  const fade = Math.min(Math.max(local / 0.18, 0), 1) * Math.min(Math.max((2.4 - local) / 0.55, 0), 1);
  if (fade <= 0.01) return null;

  const accent = scene.part === 3 ? '#FF2A4B' : scene.part === 2 ? '#FFB454' : '#00F0FF';

  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-[26%] flex flex-col items-center px-5 text-center"
      style={{ opacity: fade, transform: `translateY(${(1 - Math.min(local / 0.32, 1)) * 12}px)` }}
    >
      <span className="font-mono-hud text-[10px] tracking-[0.3em]" style={{ color: accent }}>
        {word} 0{scene.part} · {scene.label}
      </span>
      <span
        className="font-doc mt-1 text-[34px] font-bold uppercase leading-[1.05] text-white"
        style={{ textShadow: '0 6px 24px rgba(0,0,0,0.95)' }}
      >
        {scene.title}
      </span>
      <span className="mt-2 h-[3px] w-16 rounded" style={{ background: accent, boxShadow: `0 0 12px ${accent}` }} />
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

  const sceneRef = useRef<Scene>(scene);
  const progressRef = useRef(progress);
  const timeRef = useRef(time);
  const motifRef = useRef(script.motif);

  sceneRef.current = scene;
  progressRef.current = progress;
  timeRef.current = time;
  motifRef.current = script.motif;

  const line = scene.lines[0] ?? null;

  return (
    <div
      className="relative w-full overflow-hidden rounded-2xl border border-white/10 shadow-2xl shadow-black/60"
      style={{ aspectRatio: '9 / 16' }}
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
            <color attach="background" args={['#0a0c0e']} />
            <fog attach="fog" args={['#0a0c0e', 8, 22]} />
            <Lights />
            <CameraRig sceneRef={sceneRef} progressRef={progressRef} timeRef={timeRef} />
            <ModelHost
              motifRef={motifRef}
              sceneRef={sceneRef}
              timeRef={timeRef}
              progressRef={progressRef}
            />
            <PostFX />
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
      />
      <TitleSlam scene={scene} time={time} word={script.mode === 'build' ? 'STEP' : 'ACT'} />
      <CaptionOverlay line={line} time={time} />

      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07] mix-blend-overlay"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3'/></filter><rect width='120' height='120' filter='url(%23n)' opacity='0.6'/></svg>\")",
        }}
      />

      <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2">
        <span className="rounded bg-black/60 px-1.5 py-0.5 font-mono-hud text-[9px] font-semibold tracking-widest text-red-400">
          ● REC
        </span>
        <span className="rounded bg-black/60 px-1.5 py-0.5 font-mono-hud text-[9px] tracking-widest text-cyan-300">
          9:16 DOC · 3D
        </span>
      </div>
      <div className="pointer-events-none absolute right-3 top-3 font-mono-hud text-[9px] tracking-widest text-white/40">
        {fmtTime(time)} / {fmtTime(TOTAL_DURATION)}
      </div>
      {!playing && (
        <div className="pointer-events-none absolute bottom-3 right-3 font-mono-hud text-[9px] tracking-widest text-white/30">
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
