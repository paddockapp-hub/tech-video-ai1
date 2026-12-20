import * as THREE from 'three';
import { gsap } from 'gsap';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { buildMotif } from '../three/models';
import { createPostFx } from '../three/postfx';
import { ACT_ZOOM, cameraPoseAt, portraitFov } from '../three/camera';
import { NARRATION_PACE, TOTAL_DURATION, sceneAt } from '../lib/generator';
import { lookForTopic } from '../lib/look';
import { buildBackdrop } from '../three/backdrop';
import { buildStage, buildStageLights } from '../three/stage';
import { applyStudioEnv } from '../three/studioEnv';
import { renderScore } from '../lib/score';
import { fetchNarration, ttsReady } from '../lib/tts';
import { paintFrame } from './overlay2d';
import type { EpisodeScript } from '../lib/types';

export interface RenderOptions {
  script: EpisodeScript;
  duration?: number;
  width?: number;
  height?: number;
  fps?: number;
  music?: boolean;
  /** Element to mount the live render surface into. */
  container?: HTMLElement | null;
  onProgress?: (ratio: number, phase: string) => void;
}

export interface RenderControl {
  cancelled: boolean;
}

export interface RenderResult {
  blob: Blob;
  ext: string;
  fps: number;
}

const SAMPLE_RATE = 48000;
const AUDIO_CHUNK = 1024;

function supportsWebCodecs(): boolean {
  return (
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined' &&
    typeof AudioEncoder !== 'undefined' &&
    typeof AudioData !== 'undefined'
  );
}

// A MessageChannel task beats setTimeout(0): browsers throttle timers in
// background tabs, which would make an export crawl while the user works elsewhere.
const yieldChannel = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
let pendingYield: (() => void) | null = null;
if (yieldChannel) {
  yieldChannel.port1.onmessage = () => {
    const resolve = pendingYield;
    pendingYield = null;
    resolve?.();
  };
}

function yieldToBrowser(): Promise<void> {
  if (!yieldChannel) return new Promise((resolve) => setTimeout(resolve, 0));
  return new Promise((resolve) => {
    pendingYield = resolve;
    yieldChannel.port2.postMessage(0);
  });
}

/**
 * Builds the final audio buffer: procedural score (optional) mixed with NVIDIA
 * Magpie narration per scene. Returns null when there is nothing to encode.
 */
async function buildMixedAudio(
  script: EpisodeScript,
  duration: number,
  music: boolean,
  progress: (ratio: number, phase: string) => void,
): Promise<AudioBuffer | null> {
  const length = Math.ceil(SAMPLE_RATE * duration);
  const ctx = new OfflineAudioContext(2, length, SAMPLE_RATE);

  // ---- narration (NVIDIA TTS through the local /api/tts bridge) -------------
  const takes: { at: number; buffer: AudioBuffer; rate: number }[] = [];
  if (await ttsReady()) {
    progress(0.02, 'Narrating');
    for (const scene of script.scenes) {
      const text = scene.lines?.[0]?.text ?? '';
      if (!text.trim()) continue;
      const buffer = await fetchNarration(ctx, text);
      // One failed take means the narration provider is down; stop asking for
      // the remaining acts and export with score + captions instead of stalling.
      if (!buffer) break;
      // Squeeze (never stretch) the take so it lands inside its own scene, at
      // the same faster pace the live preview uses.
      const window = Math.max(scene.duration - 0.25, 1);
      const rate = Math.min(Math.max(buffer.duration / window, 1) * NARRATION_PACE, 1.7);
      takes.push({ at: scene.start + 0.08, buffer, rate });
    }
  }

  if (!music && takes.length === 0) return null;

  // Master chain: clean fade in/out, then a soft limiter so the voice and the
  // bed never clip the AAC encoder or pump against each other.
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, 0);
  master.gain.exponentialRampToValueAtTime(1, 0.25);
  const fadeStart = Math.max(duration - 0.7, 0.6);
  master.gain.setValueAtTime(1, fadeStart);
  master.gain.exponentialRampToValueAtTime(0.0001, duration);

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 12;
  limiter.ratio.value = 3.5;
  limiter.attack.value = 0.004;
  limiter.release.value = 0.22;
  master.connect(limiter).connect(ctx.destination);

  if (music) {
    // Duck the bed under the voice so the narration stays intelligible.
    const score = await renderScore(script, duration, takes.length ? 0.26 : 0.4);
    if (score) {
      const src = ctx.createBufferSource();
      src.buffer = score;
      src.connect(master);
      src.start(0);
    }
  }

  for (const take of takes) {
    const src = ctx.createBufferSource();
    src.buffer = take.buffer;
    src.playbackRate.value = take.rate;
    const gain = ctx.createGain();
    gain.gain.value = 0.95;
    src.connect(gain).connect(master);
    src.start(Math.min(take.at, duration));
  }

  try {
    return await ctx.startRendering();
  } catch {
    return null;
  }
}

/**
 * Renders the episode to a frame-exact MP4: 1080×1920 at 30 fps with the HUD,
 * kinetic captions and the procedural score encoded in. Runs faster than realtime
 * using WebCodecs + mp4-muxer — no API key and no screen recording involved.
 */
export async function renderEpisode(
  opts: RenderOptions,
  control: RenderControl = { cancelled: false },
): Promise<RenderResult> {
  if (!supportsWebCodecs()) {
    throw new Error('This browser cannot encode video. Use Chrome or Edge.');
  }

  const width = opts.width ?? 1080;
  const height = opts.height ?? 1920;
  const fps = opts.fps ?? 30;
  const duration = opts.duration ?? TOTAL_DURATION;
  const progress = opts.onProgress ?? (() => {});
  const totalFrames = Math.round(duration * fps);

  progress(0.01, 'Preparing');
  await document.fonts.ready;

  progress(0.03, 'Scoring');
  const audio = await buildMixedAudio(opts.script, duration, opts.music !== false, progress);

  // ---- scene -----------------------------------------------------------------
  const glCanvas = document.createElement('canvas');
  glCanvas.width = width;
  glCanvas.height = height;
  glCanvas.style.position = 'absolute';
  glCanvas.style.left = '-99999px';
  glCanvas.style.top = '0';
  document.body.appendChild(glCanvas);

  const renderer = new THREE.WebGLRenderer({
    canvas: glCanvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  // Topic-specific grade: palette, framing bias and model variant are shared
  // with the live stage so the MP4 matches the preview frame for frame.
  const look = lookForTopic(opts.script.topic, opts.script.motif);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(look.bgBottom);
  scene.fog = new THREE.Fog(look.fog, 18, 70);

  const model = buildMotif(opts.script.motif, {
    accent: look.accent,
    alert: look.alert,
    variant: look.variant,
    paint: look.paint,
  });
  model.group.traverse((o: any) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  scene.add(model.group);

  const backdrop = buildBackdrop(look, model.floorY);
  scene.add(backdrop.group);

  // Studio environment (baked softboxes) + hard light rig + topic stage set,
  // shared verbatim with the live preview. The floor meets the subject's own
  // lowest point, so nothing floats over the backdrop.
  const env = applyStudioEnv(renderer, scene, look);
  const stage = buildStage(look, { floorY: model.floorY, footprint: model.footprint });
  scene.add(stage.group);
  const lights = buildStageLights(look);
  scene.add(lights.group);

  const baseFov = portraitFov(width / height);
  const camera = new THREE.PerspectiveCamera(baseFov, width / height, 0.1, 100);
  camera.position.set(5, 3, 5);

  const post = createPostFx(renderer, scene, camera, width, height, {
    bloom: look.bloom,
    grain: look.grain,
  });

  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  out.style.width = '100%';
  out.style.height = 'auto';
  out.style.display = 'block';
  const ctx2d = out.getContext('2d', { alpha: false });
  if (!ctx2d) throw new Error('Could not create the compositing canvas.');

  if (opts.container) opts.container.replaceChildren(out);

  const drawAt = (time: number) => {
    const current = sceneAt(opts.script.scenes, time);
    const ratio = Math.min(Math.max((time - current.start) / Math.max(current.duration, 0.001), 0), 1);

    model.update(current.part, ratio, time);

    const pose = cameraPoseAt(
      current.camera,
      ratio,
      time,
      look.orbit,
      model.focus[current.part - 1] ?? null,
      ACT_ZOOM[current.part] ?? 0.52,
    );
    camera.position.set(pose.x, pose.y, pose.z);
    camera.lookAt(pose.tx, pose.ty, pose.tz);
    camera.fov = baseFov * pose.fovScale;
    camera.updateProjectionMatrix();

    if (post) post.composer.render();
    else renderer.render(scene, camera);

    ctx2d.drawImage(glCanvas, 0, 0, width, height);
    paintFrame(ctx2d, { script: opts.script, scene: current, time, progress: ratio });
  };

  // ---- encoders ---------------------------------------------------------------
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height, frameRate: fps },
    audio: audio ? { codec: 'aac', numberOfChannels: 2, sampleRate: SAMPLE_RATE } : undefined,
    fastStart: 'in-memory',
  });

  let encodeError: unknown = null;
  const fail = (err: unknown) => {
    encodeError = err ?? new Error('Encoder error');
  };

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      try {
        muxer.addVideoChunk(chunk, meta);
      } catch (err) {
        fail(err);
      }
    },
    error: fail,
  });

  const videoConfig: VideoEncoderConfig = {
    codec: 'avc1.640028',
    width,
    height,
    bitrate: 20_000_000,
    framerate: fps,
    avc: { format: 'avc' },
  };

  let supported = await VideoEncoder.isConfigSupported(videoConfig);
  if (!supported.supported) {
    videoConfig.codec = 'avc1.4d0028';
    supported = await VideoEncoder.isConfigSupported(videoConfig);
  }
  if (!supported.supported) {
    videoConfig.codec = 'avc1.42001f';
    supported = await VideoEncoder.isConfigSupported(videoConfig);
  }
  if (!supported.supported) {
    cleanup();
    throw new Error('H.264 encoding is unavailable on this device.');
  }
  videoEncoder.configure(supported.config ?? videoConfig);

  function cleanup() {
    post?.dispose();
    backdrop.dispose();
    stage.dispose();
    lights.dispose();
    env.dispose();
    model.group.removeFromParent();
    renderer.dispose();
    renderer.forceContextLoss();
    glCanvas.remove();
  }

  try {
    if (audio) {
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          try {
            muxer.addAudioChunk(chunk, meta);
          } catch (err) {
            fail(err);
          }
        },
        error: fail,
      });

      const audioConfig: AudioEncoderConfig = {
        codec: 'mp4a.40.2',
        sampleRate: SAMPLE_RATE,
        numberOfChannels: 2,
        bitrate: 256_000,
      };
      const audioSupport = await AudioEncoder.isConfigSupported(audioConfig);
      if (audioSupport.supported) {
        progress(0.05, 'Scoring');
        audioEncoder.configure(audioSupport.config ?? audioConfig);
        const left = audio.getChannelData(0);
        const right = audio.getChannelData(audio.numberOfChannels > 1 ? 1 : 0);

        for (let offset = 0; offset < left.length; offset += AUDIO_CHUNK) {
          const count = Math.min(AUDIO_CHUNK, left.length - offset);
          const planar = new Float32Array(count * 2);
          planar.set(left.subarray(offset, offset + count), 0);
          planar.set(right.subarray(offset, offset + count), count);
          const data = new AudioData({
            format: 'f32-planar',
            sampleRate: SAMPLE_RATE,
            numberOfFrames: count,
            numberOfChannels: 2,
            timestamp: Math.round((offset / SAMPLE_RATE) * 1e6),
            data: planar,
          });
          audioEncoder.encode(data);
          data.close();
        }
        await audioEncoder.flush();
        audioEncoder.close();
      }
    }

    const frameDuration = Math.round(1e6 / fps);

    for (let index = 0; index < totalFrames; index++) {
      if (control.cancelled) throw new Error('cancelled');
      if (encodeError) throw encodeError;

      const time = Math.min(index / fps, duration - 0.001);
      drawAt(time);

      const frame = new VideoFrame(out, {
        timestamp: Math.round((index / fps) * 1e6),
        duration: frameDuration,
      });
      videoEncoder.encode(frame, { keyFrame: index % (fps * 2) === 0 });
      frame.close();

      while (videoEncoder.encodeQueueSize > 12) {
        await yieldToBrowser();
        if (control.cancelled) throw new Error('cancelled');
        if (encodeError) throw encodeError;
      }

      if (index % 5 === 0) {
        progress(0.06 + (index / totalFrames) * 0.93, `Encoding ${Math.round((index / totalFrames) * 100)}%`);
        await yieldToBrowser();
      }
    }

    await videoEncoder.flush();
    videoEncoder.close();
    if (encodeError) throw encodeError;

    progress(0.99, 'Finalising');
    muxer.finalize();

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    return { blob, ext: 'mp4', fps };
  } finally {
    cleanup();
  }
}
