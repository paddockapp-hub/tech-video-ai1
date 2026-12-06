import * as THREE from 'three';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { buildMotif } from '../three/models';
import { createPostFx } from '../three/postfx';
import { cameraPoseAt, portraitFov } from '../three/camera';
import { TOTAL_DURATION, sceneAt } from '../lib/generator';
import { renderScore } from '../lib/score';
import { ttsConfig, fetchNarration } from '../lib/tts';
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
 * Builds the final audio buffer: procedural score (optional) mixed with optional
 * ElevenLabs narration per scene. Returns null when there is nothing to encode.
 */
async function buildMixedAudio(
  script: EpisodeScript,
  duration: number,
  music: boolean,
  progress: (ratio: number, phase: string) => void,
): Promise<AudioBuffer | null> {
  const cfg = ttsConfig();
  const wantMusic = music;
  const wantTts = cfg !== null;
  if (!wantMusic && !wantTts) return null;

  const length = Math.ceil(SAMPLE_RATE * duration);
  const ctx = new OfflineAudioContext(2, length, SAMPLE_RATE);

  if (wantMusic) {
    const score = await renderScore(script, duration);
    if (score) {
      const src = ctx.createBufferSource();
      src.buffer = score;
      src.connect(ctx.destination);
      src.start(0);
    }
  }

  if (wantTts && cfg) {
    progress(0.04, 'Narrating');
    for (const scene of script.scenes) {
      const text = scene.lines?.[0]?.text ?? '';
      if (!text.trim()) continue;
      const buf = await fetchNarration(ctx, text, cfg);
      if (!buf) continue;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const gain = ctx.createGain();
      gain.gain.value = 0.95;
      src.connect(gain).connect(ctx.destination);
      src.start(Math.max(0, scene.start));
    }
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
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0a0c0e');
  scene.fog = new THREE.Fog('#0a0c0e', 8, 22);

  scene.add(new THREE.AmbientLight(0xffffff, 0.5));
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.8);
  keyLight.position.set(4, 7, 4);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 0.5;
  keyLight.shadow.camera.far = 30;
  keyLight.shadow.camera.left = -8;
  keyLight.shadow.camera.right = 8;
  keyLight.shadow.camera.top = 8;
  keyLight.shadow.camera.bottom = -8;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0x8899bb, 0.4);
  fillLight.position.set(-5, 3, -4);
  scene.add(fillLight);
  const rimLight = new THREE.DirectionalLight(0x2fd4e5, 0.9);
  rimLight.position.set(0, 2, -6);
  rimLight.castShadow = true;
  scene.add(rimLight);
  const cyanLight = new THREE.PointLight(0x00f0ff, 24, 24);
  cyanLight.position.set(0, -2, 3);
  scene.add(cyanLight);
  const crimsonLight = new THREE.PointLight(0xff2a4b, 14, 22);
  crimsonLight.position.set(2, 2, -2);
  scene.add(crimsonLight);

  const model = buildMotif(opts.script.motif);
  model.group.traverse((o: any) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  scene.add(model.group);

  // Ground plane for contact shadows / depth.
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(9, 64),
    new THREE.MeshStandardMaterial({ color: '#0a0c0e', roughness: 0.95, metalness: 0.05 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -2.9;
  ground.receiveShadow = true;
  scene.add(ground);

  const camera = new THREE.PerspectiveCamera(portraitFov(width / height), width / height, 0.1, 100);
  camera.position.set(5, 3, 5);

  const post = createPostFx(renderer, scene, camera, width, height);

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

    const pose = cameraPoseAt(current.camera, ratio, time);
    camera.position.set(pose.x, pose.y, pose.z);
    camera.lookAt(0, 0, 0);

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
    bitrate: 14_000_000,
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
        bitrate: 160_000,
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
