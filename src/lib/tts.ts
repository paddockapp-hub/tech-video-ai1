/**
 * Optional narration TTS for the MP4 export.
 *
 * Uses ElevenLabs when `VITE_ELEVENLABS_API_KEY` is set. Returns decoded
 * AudioBuffers keyed by scene; returns null buffers (and a null map) when the
 * key is missing or a request fails, so the render falls back to score-only
 * audio + captions. No API key is required for the app to work.
 */

export interface TtsConfig {
  apiKey: string;
  voiceId: string;
}

export function ttsConfig(): TtsConfig | null {
  const apiKey = (import.meta as any).env?.VITE_ELEVENLABS_API_KEY;
  if (!apiKey) return null;
  return { apiKey, voiceId: '21m00Tcm4TlvDq8ikWAM' }; // "Rachel"
}

export async function fetchNarration(
  ctx: BaseAudioContext,
  text: string,
  cfg: TtsConfig,
): Promise<AudioBuffer | null> {
  if (!text.trim()) return null;
  try {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${cfg.voiceId}?output_format=mp3_44100_128`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': cfg.apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: 'eleven_multilingual_v2',
          voice_settings: { stability: 0.5, similarity_boost: 0.75 },
        }),
      },
    );
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return await ctx.decodeAudioData(buf.slice(0));
  } catch {
    return null;
  }
}
