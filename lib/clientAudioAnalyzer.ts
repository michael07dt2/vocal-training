import { PitchDetector } from "pitchy";
import { hzToMidi } from "@/lib/pitchUtils";
import type {
  PitchFrame,
  PitchTechnique,
  SongAnalysisResponse,
} from "@/types/vocal";

const WINDOW_SIZE = 2048;
const HOP_SEC = 0.01; // 10ms resolution
const CLARITY_THRESHOLD = 0.72;
const MIN_VOLUME_DB = -48;
const MIN_RMS_GATE = 0.008; // Suppress breath/background noise bursts

/**
 * Analyze a File or Blob in the browser and return 10ms PitchFrames.
 */
export async function analyzeVocalFileInBrowser(
  file: Blob,
  title = "Uploaded Vocal"
): Promise<SongAnalysisResponse> {
  const arrayBuffer = await file.arrayBuffer();
  const audioCtx = new AudioContext();

  try {
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const sampleRate = audioBuffer.sampleRate;
    const duration = Math.round(audioBuffer.duration * 100) / 100;

    const mono = downmixToMono(audioBuffer);
    const hopSamples = Math.max(1, Math.round(sampleRate * HOP_SEC));
    const detector = PitchDetector.forFloat32Array(WINDOW_SIZE);
    detector.clarityThreshold = CLARITY_THRESHOLD;
    detector.minVolumeDecibels = MIN_VOLUME_DB;

    const windowBuf = new Float32Array(WINDOW_SIZE);
    const rawMidis: Array<number | null> = [];

    for (
      let offset = 0;
      offset + WINDOW_SIZE <= mono.length;
      offset += hopSamples
    ) {
      windowBuf.set(mono.subarray(offset, offset + WINDOW_SIZE));

      // RMS noise gate before pitch detection
      let sumSq = 0;
      for (let k = 0; k < WINDOW_SIZE; k++) {
        sumSq += windowBuf[k] * windowBuf[k];
      }
      const rms = Math.sqrt(sumSq / WINDOW_SIZE);
      if (rms < MIN_RMS_GATE) {
        rawMidis.push(null);
        continue;
      }

      const [hz, clarity] = detector.findPitch(windowBuf, sampleRate);
      const isVoiced = clarity >= CLARITY_THRESHOLD && hz >= 75 && hz <= 1200;
      rawMidis.push(isVoiced ? hzToMidi(hz) : null);
    }

    const smoothedMidis = smoothAndDenoisePitch(rawMidis);
    const rawFrames: PitchFrame[] = smoothedMidis.map((midi, frameIdx) => ({
      timestamp: Math.round(frameIdx * HOP_SEC * 100) / 100,
      midi: midi === null ? null : Math.round(midi * 100) / 100,
      technique: "normal",
    }));

    const frames = tagTechniquesInPlace(rawFrames);
    const vocalUrl = URL.createObjectURL(file);

    return {
      songId: `local-${Date.now()}`,
      title: title.replace(/\.[^/.]+$/, ""),
      duration,
      sampleRate,
      frames,
      vocalUrl,
    };
  } finally {
    await audioCtx.close();
  }
}

/**
 * Post-process raw 10ms MIDI predictions:
 * 1. Suppress isolated spikes & ±12 semitone octave flips via 5-point median
 * 2. Bridge short unvoiced gaps (<= 80ms) between compatible pitches
 * 3. Drop tiny noise islands (< 5 frames = 50ms)
 * 4. Apply light 3-point weighted moving average for smooth contours
 */
function smoothAndDenoisePitch(
  rawMidis: Array<number | null>
): Array<number | null> {
  const n = rawMidis.length;
  if (n === 0) return [];

  // 1. 5-point median despike & octave flip correction
  const despiked = [...rawMidis];
  for (let i = 2; i < n - 2; i++) {
    const cur = rawMidis[i];
    if (cur === null) continue;
    const neighbors: number[] = [];
    for (let k = i - 2; k <= i + 2; k++) {
      const val = rawMidis[k];
      if (val !== null) neighbors.push(val);
    }
    if (neighbors.length >= 3) {
      neighbors.sort((a, b) => a - b);
      const med = neighbors[Math.floor(neighbors.length / 2)];
      const diff = cur - med;
      if (Math.abs(diff) > 10 && Math.abs(diff) < 14) {
        // Fold octave jump back to median octave
        despiked[i] = diff > 0 ? cur - 12 : cur + 12;
      } else if (Math.abs(diff) > 4.0) {
        despiked[i] = med;
      }
    }
  }

  // 2. Bridge short gaps <= 8 frames (80ms) if pitch difference <= 5 semitones
  const bridged = [...despiked];
  let idx = 0;
  while (idx < n) {
    if (bridged[idx] === null) {
      const gapStart = idx;
      while (idx < n && bridged[idx] === null) idx++;
      const gapEnd = idx;
      const gapLen = gapEnd - gapStart;

      if (gapLen <= 8 && gapStart > 0 && gapEnd < n) {
        const m0 = bridged[gapStart - 1];
        const m1 = bridged[gapEnd];
        if (m0 !== null && m1 !== null && Math.abs(m1 - m0) <= 5) {
          for (let g = 0; g < gapLen; g++) {
            const t = (g + 1) / (gapLen + 1);
            bridged[gapStart + g] = m0 + (m1 - m0) * t;
          }
        }
      }
    } else {
      idx++;
    }
  }

  // 3. Remove tiny noise islands (< 5 frames = 50ms)
  let s = 0;
  while (s < n) {
    if (bridged[s] === null) {
      s++;
      continue;
    }
    const start = s;
    while (s < n && bridged[s] !== null) s++;
    if (s - start < 5) {
      for (let k = start; k < s; k++) bridged[k] = null;
    }
  }

  // 4. Light 3-point weighted smoothing [0.25, 0.5, 0.25] within continuous voiced runs
  const smoothed = [...bridged];
  for (let i = 1; i < n - 1; i++) {
    const prev = bridged[i - 1];
    const cur = bridged[i];
    const next = bridged[i + 1];
    if (prev !== null && cur !== null && next !== null) {
      smoothed[i] = 0.25 * prev + 0.5 * cur + 0.25 * next;
    }
  }

  return smoothed;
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
