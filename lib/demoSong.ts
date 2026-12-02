import type { PitchFrame, PitchTechnique, SongAnalysisResponse } from "@/types/vocal";
import { midiToHz } from "@/lib/pitchUtils";

interface NoteSpec {
  start: number;
  end: number;
  midi: number;
  technique: PitchTechnique;
}

const DEMO_MELODY: NoteSpec[] = [
  // Phrase 1: Warm-up ascending scale with vibrato ending
  { start: 0.8, end: 1.5, midi: 60, technique: "normal" }, // C4
  { start: 1.6, end: 2.3, midi: 62, technique: "normal" }, // D4
  { start: 2.4, end: 3.1, midi: 64, technique: "normal" }, // E4
  { start: 3.2, end: 4.5, midi: 67, technique: "vibrato" }, // G4 vibrato

  // Phrase 2: Bending into A4, then falling off G4
  { start: 5.0, end: 5.8, midi: 69, technique: "bending" }, // A4 bending
  { start: 5.9, end: 6.7, midi: 67, technique: "normal" }, // G4
  { start: 6.8, end: 7.5, midi: 65, technique: "normal" }, // F4
  { start: 7.6, end: 8.8, midi: 64, technique: "falling" }, // E4 falling

  // Phrase 3: Chorus peak with vibrato & falling
  { start: 9.4, end: 10.1, midi: 67, technique: "normal" }, // G4
  { start: 10.2, end: 11.0, midi: 71, technique: "bending" }, // B4
  { start: 11.1, end: 12.6, midi: 72, technique: "vibrato" }, // C5 vibrato
  { start: 12.8, end: 13.5, midi: 69, technique: "normal" }, // A4
  { start: 13.6, end: 14.9, midi: 67, technique: "falling" }, // G4 falling

  // Phrase 4: Resolution
  { start: 15.4, end: 16.2, midi: 64, technique: "normal" }, // E4
  { start: 16.3, end: 17.1, midi: 62, technique: "normal" }, // D4
  { start: 17.2, end: 19.2, midi: 60, technique: "vibrato" }, // C4 vibrato
];

/**
 * Generate a 20-second demo song with 10ms PitchFrame resolution
 * covering normal, vibrato, falling, and bending techniques.
 */
export function createDemoSong(): SongAnalysisResponse {
  const duration = 20.0;
  const totalFrames = Math.round(duration / 0.01);
  const frames: PitchFrame[] = [];

  for (let i = 0; i < totalFrames; i++) {
    const t = Math.round(i * 0.01 * 100) / 100;
    const note = DEMO_MELODY.find((n) => t >= n.start && t <= n.end);

    if (!note) {
      frames.push({ timestamp: t, midi: null, technique: "normal" });
      continue;
    }

    const progress = (t - note.start) / Math.max(0.01, note.end - note.start);
    let midi = note.midi;

    if (note.technique === "vibrato") {
      // 5.5 Hz vibrato modulation (±0.35 semitone)
      midi += 0.35 * Math.sin(2 * Math.PI * 5.5 * (t - note.start));
    } else if (note.technique === "falling" && progress > 0.55) {
      // Smooth downward pitch drop at the tail
      const tailProgress = (progress - 0.55) / 0.45;
      midi -= 2.2 * tailProgress * tailProgress;
    } else if (note.technique === "bending" && progress < 0.35) {
      // Scoop upward into the target pitch
      const scoopProgress = progress / 0.35;
      midi -= 1.5 * (1 - scoopProgress);
    }

    frames.push({
      timestamp: t,
      midi: Math.round(midi * 100) / 100,
      technique: note.technique,
    });
  }

  return {
    songId: "demo-vocal-etude",
    title: "Demo: Vocal Etude (C Major · Vibrato & Falling)",
    duration,
    frames,
  };
}

/**
 * Render the demo melody + gentle chordal accompaniment into an AudioBuffer
 * so users can sing along with audio even without a backend.
 */
export function synthesizeDemoAudioBuffer(
  audioCtx: AudioContext,
  frames: PitchFrame[],
  duration: number
): { vocalBuffer: AudioBuffer; mrBuffer: AudioBuffer } {
  const sampleRate = audioCtx.sampleRate;
  const length = Math.ceil(duration * sampleRate);

  const vocalBuffer = audioCtx.createBuffer(1, length, sampleRate);
  const mrBuffer = audioCtx.createBuffer(1, length, sampleRate);

  const vocalData = vocalBuffer.getChannelData(0);
  const mrData = mrBuffer.getChannelData(0);

  let phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const frameIdx = Math.min(frames.length - 1, Math.floor(t / 0.01));
    const frame = frames[frameIdx];

    if (frame && frame.midi !== null) {
      const hz = midiToHz(frame.midi);
      phase += (2 * Math.PI * hz) / sampleRate;
      // Soft flute/vocal-like harmonic blend
      const sample =
        0.55 * Math.sin(phase) +
        0.2 * Math.sin(2 * phase) +
        0.08 * Math.sin(3 * phase);
      vocalData[i] = sample * 0.25;
    }

    // Simple 120 BPM metronome + warm pad chord (C-G-Am-F feel)
    const beatPos = (t * 2) % 1;
    const isDownbeat = Math.floor(t * 2) % 4 === 0;
    const clickEnv = beatPos < 0.04 ? Math.exp(-beatPos * 90) : 0;
    const clickFreq = isDownbeat ? 880 : 587.33;
    const click = Math.sin(2 * Math.PI * clickFreq * t) * clickEnv * 0.14;

    const pad =
      0.04 * Math.sin(2 * Math.PI * 130.81 * t) +
      0.03 * Math.sin(2 * Math.PI * 196.0 * t);

    mrData[i] = click + pad;
  }

  return { vocalBuffer, mrBuffer };
}
