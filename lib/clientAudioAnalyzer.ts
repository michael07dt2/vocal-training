import { PitchDetector } from "pitchy";
import { hzToMidi } from "@/lib/pitchUtils";
import type {
  PitchFrame,
  PitchTechnique,
  SongAnalysisResponse,
} from "@/types/vocal";

const WINDOW_SIZE = 2048;
const HOP_SEC = 0.01; // 10ms resolution

/**
 * Decode an uploaded vocal audio file (.mp3, .wav, etc.) directly in the browser,
 * extract 10ms (0.01s) pitch frames via Pitchy, and tag vibrato / falling / bending.
 */
export async function analyzeVocalFileInBrowser(
  file: File
): Promise<SongAnalysisResponse> {
  const arrayBuffer = await file.arrayBuffer();
  const audioCtx = new AudioContext();

  try {
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const sampleRate = audioBuffer.sampleRate;
    const duration = Math.round(audioBuffer.duration * 100) / 100;

    // Downmix to mono
    const mono = downmixToMono(audioBuffer);
    const hopSamples = Math.max(1, Math.round(sampleRate * HOP_SEC));
    const detector = PitchDetector.forFloat32Array(WINDOW_SIZE);
    detector.clarityThreshold = 0.82;
    detector.minVolumeDecibels = -45;

    const windowBuf = new Float32Array(WINDOW_SIZE);
    const rawFrames: PitchFrame[] = [];

    for (
      let offset = 0, frameIdx = 0;
      offset + WINDOW_SIZE <= mono.length;
      offset += hopSamples, frameIdx++
    ) {
      windowBuf.set(mono.subarray(offset, offset + WINDOW_SIZE));
      const [hz, clarity] = detector.findPitch(windowBuf, sampleRate);

      const isVoiced = clarity >= 0.82 && hz >= 65 && hz <= 1100;
      const midi = isVoiced ? Math.round(hzToMidi(hz) * 100) / 100 : null;

      rawFrames.push({
        timestamp: Math.round(frameIdx * HOP_SEC * 100) / 100,
        midi,
        technique: "normal",
      });
    }

    const frames = tagTechniquesInPlace(rawFrames);
    const vocalUrl = URL.createObjectURL(file);

    return {
      songId: `local-${Date.now()}`,
      title: file.name.replace(/\.[^/.]+$/, ""),
      duration,
      sampleRate,
      frames,
      vocalUrl,
    };
  } finally {
    await audioCtx.close();
  }
}

function downmixToMono(buffer: AudioBuffer): Float32Array {
  const { numberOfChannels, length } = buffer;
  if (numberOfChannels === 1) {
    return buffer.getChannelData(0);
  }
  const mono = new Float32Array(length);
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const channelData = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += channelData[i] / numberOfChannels;
    }
  }
  return mono;
}

/**
 * Tag contiguous voiced segments with vibrato (4-7Hz oscillation),
 * bending (upward attack scoop), and falling (downward tail drop).
 */
function tagTechniquesInPlace(frames: PitchFrame[]): PitchFrame[] {
  const n = frames.length;
  let i = 0;

  while (i < n) {
    if (frames[i].midi === null) {
      i++;
      continue;
    }

    const start = i;
    while (i < n && frames[i].midi !== null) {
      i++;
    }
    const end = i;
    const segLen = end - start;
    if (segLen < 10) continue;

    // 1. Vibrato on rolling 40-frame (0.40s) windows
    const win = 40;
    if (segLen >= win) {
      for (let offset = 0; offset <= segLen - win; offset += 5) {
        const sub = frames.slice(start + offset, start + offset + win);
        const dur = sub[sub.length - 1].timestamp - sub[0].timestamp;
        if (dur <= 0.2) continue;

        const detrended = detrendLinear(sub);
        const maxAmp = Math.max(...detrended.map((v) => Math.abs(v)));
        if (maxAmp < 0.12 || maxAmp > 2.5) continue;

        let crossings = 0;
        for (let k = 1; k < detrended.length; k++) {
          if (
            (detrended[k - 1] < 0 && detrended[k] >= 0) ||
            (detrended[k - 1] >= 0 && detrended[k] < 0)
          ) {
            crossings++;
          }
        }
        const oscHz = crossings / (2 * dur);
        if (oscHz >= 4.0 && oscHz <= 7.0) {
          for (let idx = start + offset; idx < start + offset + win; idx++) {
            frames[idx].technique = "vibrato";
          }
        }
      }
    }

    // 2. Bending at note attack (first 25 frames / 250ms)
    const attackLen = Math.min(25, Math.floor(segLen / 2));
    if (attackLen >= 8) {
      const slopeAtk = computeSlope(frames.slice(start, start + attackLen));
      if (slopeAtk > 2.2) {
        for (let idx = start; idx < start + attackLen; idx++) {
          if (frames[idx].technique === "normal") {
            frames[idx].technique = "bending";
          }
        }
      }
    }

    // 3. Falling at note tail (last 30 frames / 300ms)
    const tailLen = Math.min(30, Math.floor(segLen / 2));
    if (tailLen >= 8) {
      const slopeTail = computeSlope(frames.slice(end - tailLen, end));
      if (slopeTail < -2.2) {
        for (let idx = end - tailLen; idx < end; idx++) {
          if (frames[idx].technique === "normal") {
            frames[idx].technique = "falling";
          }
        }
      }
    }
  }

  return frames;
}

function detrendLinear(slice: PitchFrame[]): number[] {
  const t0 = slice[0].timestamp;
  const slope = computeSlope(slice);
  const meanT =
    slice.reduce((acc, f) => acc + (f.timestamp - t0), 0) / slice.length;
  const meanM =
    slice.reduce((acc, f) => acc + (f.midi ?? 0), 0) / slice.length;

  return slice.map((f) => {
    const t = f.timestamp - t0;
    const trend = meanM + slope * (t - meanT);
    return (f.midi ?? 0) - trend;
  });
}

function computeSlope(slice: PitchFrame[]): number {
  const n = slice.length;
  if (n < 2) return 0;
  const t0 = slice[0].timestamp;
  let sumT = 0;
  let sumM = 0;
  let sumTT = 0;
  let sumTM = 0;

  for (const f of slice) {
    const t = f.timestamp - t0;
    const m = f.midi ?? 0;
    sumT += t;
    sumM += m;
    sumTT += t * t;
    sumTM += t * m;
  }

  const denom = n * sumTT - sumT * sumT;
  return Math.abs(denom) < 1e-6 ? 0 : (n * sumTM - sumT * sumM) / denom;
}

export type { PitchTechnique };
