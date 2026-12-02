import type {
  MistakeHighlight,
  PitchFrame,
  UserPitchPoint,
  VocalScoreBreakdown,
} from "@/types/vocal";

const NOTE_NAMES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
];

/** Convert frequency in Hz to continuous MIDI note number (A4 = 440Hz = 69). */
export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440);
}

/** Convert MIDI note number to frequency in Hz. */
export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Convert MIDI note number to readable note name (e.g., 60 -> "C4"). */
export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const octave = Math.floor(rounded / 12) - 1;
  const note = NOTE_NAMES[((rounded % 12) + 12) % 12];
  return `${note}${octave}`;
}

/**
 * Calculate signed cent difference (userMidi - targetMidi) * 100.
 * If octaveCorrection is enabled, folds ±12 semitone octave offsets to find the closest octave.
 */
export function calcCentDiff(
  userMidi: number,
  targetMidi: number,
  octaveCorrection: boolean
): number {
  let diffSemitones = userMidi - targetMidi;
  if (octaveCorrection) {
    // Fold into [-6, +6] semitones to forgive octave-shifted singing
    while (diffSemitones > 6) diffSemitones -= 12;
    while (diffSemitones < -6) diffSemitones += 12;
  }
  return diffSemitones * 100;
}

/**
 * Find the reference PitchFrame closest to a given timestamp (10ms grid).
 */
export function getReferenceFrameAt(
  frames: PitchFrame[],
  timestamp: number
): PitchFrame | null {
  if (frames.length === 0) return null;
  const idx = Math.round(timestamp / 0.01);
  if (idx >= 0 && idx < frames.length) {
    return frames[idx];
  }
  return null;
}

/**
 * Detect whether a sequence of user MIDI values exhibits vibrato (4–7 Hz oscillation).
 * Uses zero-crossing rate of the detrended MIDI contour.
 */
export function detectUserVibrato(points: UserPitchPoint[]): boolean {
  const voiced = points.filter((p) => p.midi !== null) as Array<
    UserPitchPoint & { midi: number }
  >;
  if (voiced.length < 12) return false;

  const duration = voiced[voiced.length - 1].timestamp - voiced[0].timestamp;
  if (duration < 0.25) return false;

  const mean = voiced.reduce((acc, p) => acc + p.midi, 0) / voiced.length;
  const detrended = voiced.map((p) => p.midi - mean);

  // Check amplitude: vibrato typically spans at least ±0.15 semitones (15 cents)
  const maxAmp = Math.max(...detrended.map((v) => Math.abs(v)));
  if (maxAmp < 0.12 || maxAmp > 2.5) return false;

  let zeroCrossings = 0;
  for (let i = 1; i < detrended.length; i++) {
    if (
      (detrended[i - 1] < 0 && detrended[i] >= 0) ||
      (detrended[i - 1] >= 0 && detrended[i] < 0)
    ) {
      zeroCrossings++;
    }
  }

  // Each full oscillation cycle has 2 zero crossings
  const freqHz = zeroCrossings / (2 * duration);
  return freqHz >= 3.8 && freqHz <= 7.5;
}

/**
 * Compute linear slope (semitones per second) for a slice of UserPitchPoints.
 */
function computeMidiSlope(points: UserPitchPoint[]): number | null {
  const voiced = points.filter((p) => p.midi !== null) as Array<
    UserPitchPoint & { midi: number }
  >;
  if (voiced.length < 4) return null;

  const t0 = voiced[0].timestamp;
  const n = voiced.length;
  let sumT = 0;
  let sumM = 0;
  let sumTT = 0;
  let sumTM = 0;

  for (const p of voiced) {
    const t = p.timestamp - t0;
    sumT += t;
    sumM += p.midi;
    sumTT += t * t;
    sumTM += t * p.midi;
  }

  const denom = n * sumTT - sumT * sumT;
  if (Math.abs(denom) < 1e-6) return null;
  return (n * sumTM - sumT * sumM) / denom;
}

interface Segment {
  startIdx: number;
  endIdx: number;
  technique: PitchFrame["technique"];
}

/**
 * Group consecutive reference frames into contiguous voiced segments by technique.
 */
function extractTechniqueSegments(
  frames: PitchFrame[],
  technique: PitchFrame["technique"]
): Segment[] {
  const segments: Segment[] = [];
  let start = -1;

  for (let i = 0; i < frames.length; i++) {
    const match = frames[i].midi !== null && frames[i].technique === technique;
    if (match && start === -1) {
      start = i;
    } else if (!match && start !== -1) {
      if (i - start >= 5) {
        segments.push({ startIdx: start, endIdx: i - 1, technique });
      }
      start = -1;
    }
  }
  if (start !== -1 && frames.length - start >= 5) {
    segments.push({ startIdx: start, endIdx: frames.length - 1, technique });
  }
  return segments;
}

/**
 * Extract voiced note onset timestamps from reference frames (transitions from null -> voiced).
 */
function extractOnsets(frames: PitchFrame[]): number[] {
  const onsets: number[] = [];
  for (let i = 0; i < frames.length; i++) {
    const prevNull = i === 0 || frames[i - 1].midi === null;
    if (prevNull && frames[i].midi !== null) {
      onsets.push(frames[i].timestamp);
    }
  }
  return onsets;
}

/**
 * Compute full vocal performance score breakdown:
 * - Pitch accuracy: 70%
 * - Technique (vibrato + falling/bending): 20%
 * - Rhythm / Onset timing: 10%
 */
export function computeVocalScore(
  referenceFrames: PitchFrame[],
  userPoints: UserPitchPoint[],
  octaveCorrection: boolean,
  maxCombo: number
): VocalScoreBreakdown {
  if (referenceFrames.length === 0) {
    return {
      totalScore: 0,
      pitchScore: 0,
      techniqueScore: 0,
      rhythmScore: 0,
      pitchAccuracyPct: 0,
      vibratoScorePct: 0,
      fallingBendingScorePct: 0,
      onsetAccuracyPct: 0,
      stabilityPct: 0,
      hitCount: 0,
      totalVoicedFrames: 0,
      maxCombo,
      highlights: [],
    };
  }

  // 1. Pitch Accuracy (70%)
  let voicedRefCount = 0;
  let pitchScoreSum = 0;
  let hitCount = 0;
  const centErrors: Array<{
    timestamp: number;
    absCent: number;
    targetMidi: number;
    userMidi: number;
  }> = [];

  // Index user points by 10ms bucket for O(1) lookup
  const userBucket = new Map<number, UserPitchPoint>();
  for (const pt of userPoints) {
    const bucket = Math.round(pt.timestamp / 0.01);
    userBucket.set(bucket, pt);
  }

  for (let i = 0; i < referenceFrames.length; i++) {
    const ref = referenceFrames[i];
    if (ref.midi === null) continue;
    voicedRefCount++;

    // Check ±20ms window for nearest user reading
    const userPt =
      userBucket.get(i) ?? userBucket.get(i - 1) ?? userBucket.get(i + 1);
    if (!userPt || userPt.midi === null) continue;

    const centDiff = Math.abs(
      calcCentDiff(userPt.midi, ref.midi, octaveCorrection)
    );

    if (centDiff <= 40) {
      hitCount++;
      pitchScoreSum += 1.0;
    } else if (centDiff <= 100) {
      // Linear falloff between 40 cents and 100 cents
      pitchScoreSum += Math.max(0, 1 - (centDiff - 40) / 80);
    }

    centErrors.push({
      timestamp: ref.timestamp,
      absCent: centDiff,
      targetMidi: ref.midi,
      userMidi: userPt.midi,
    });
  }

  const pitchAccuracyPct =
    voicedRefCount > 0 ? (pitchScoreSum / voicedRefCount) * 100 : 0;
  const pitchScore = (pitchAccuracyPct / 100) * 70;

  // Stability: percentage of voiced user frames within ±40 cents
  const stabilityPct =
    centErrors.length > 0
      ? (centErrors.filter((e) => e.absCent <= 40).length / centErrors.length) *
        100
      : 0;

  // 2. Technique Score (20%): Vibrato + Falling / Bending
  const vibratoSegments = extractTechniqueSegments(referenceFrames, "vibrato");
  let vibratoHits = 0;
  for (const seg of vibratoSegments) {
    const startT = referenceFrames[seg.startIdx].timestamp;
    const endT = referenceFrames[seg.endIdx].timestamp;
    const slice = userPoints.filter(
      (p) => p.timestamp >= startT && p.timestamp <= endT
    );
    if (detectUserVibrato(slice)) {
      vibratoHits++;
    }
  }
  const vibratoScorePct =
    vibratoSegments.length > 0
      ? (vibratoHits / vibratoSegments.length) * 100
      : 100;

  const fallingSegments = extractTechniqueSegments(referenceFrames, "falling");
  const bendingSegments = extractTechniqueSegments(referenceFrames, "bending");
  let fbHits = 0;
  const fbTotal = fallingSegments.length + bendingSegments.length;

  for (const seg of fallingSegments) {
    const startT = referenceFrames[seg.startIdx].timestamp;
    const endT = referenceFrames[seg.endIdx].timestamp;
    const slice = userPoints.filter(
      (p) => p.timestamp >= startT && p.timestamp <= endT
    );
    const slope = computeMidiSlope(slice);
    if (slope !== null && slope < -1.5) {
      fbHits++;
    }
  }
  for (const seg of bendingSegments) {
    const startT = referenceFrames[seg.startIdx].timestamp;
    const endT = referenceFrames[seg.endIdx].timestamp;
    const slice = userPoints.filter(
      (p) => p.timestamp >= startT && p.timestamp <= endT
    );
    const slope = computeMidiSlope(slice);
    if (slope !== null && slope > 1.5) {
      fbHits++;
    }
  }
  const fallingBendingScorePct = fbTotal > 0 ? (fbHits / fbTotal) * 100 : 100;

  const techniqueCombinedPct =
    vibratoSegments.length === 0 && fbTotal === 0
      ? pitchAccuracyPct
      : (vibratoScorePct + fallingBendingScorePct) / 2;
  const techniqueScore = (techniqueCombinedPct / 100) * 20;

  // 3. Rhythm / Onset Timing (10%)
  const refOnsets = extractOnsets(referenceFrames);
  let onsetScoreSum = 0;
  for (const onsetT of refOnsets) {
    // Look for first voiced user frame within [-0.25s, +0.35s] of reference onset
    const windowPts = userPoints.filter(
      (p) =>
        p.midi !== null &&
        p.timestamp >= onsetT - 0.25 &&
        p.timestamp <= onsetT + 0.35
    );
    if (windowPts.length > 0) {
      const firstUserT = windowPts[0].timestamp;
      const offsetMs = Math.abs(firstUserT - onsetT) * 1000;
      if (offsetMs <= 60) {
        onsetScoreSum += 1;
      } else if (offsetMs <= 250) {
        onsetScoreSum += Math.max(0, 1 - (offsetMs - 60) / 190);
      }
    }
  }
  const onsetAccuracyPct =
    refOnsets.length > 0 ? (onsetScoreSum / refOnsets.length) * 100 : 100;
  const rhythmScore = (onsetAccuracyPct / 100) * 10;

  // 4. Mistake Highlights (top 3 worst 2-second windows)
  const highlights = extractMistakeHighlights(centErrors);

  const totalScore = Math.min(
    100,
    Math.round((pitchScore + techniqueScore + rhythmScore) * 10) / 10
  );

  return {
    totalScore,
    pitchScore: Math.round(pitchScore * 10) / 10,
    techniqueScore: Math.round(techniqueScore * 10) / 10,
    rhythmScore: Math.round(rhythmScore * 10) / 10,
    pitchAccuracyPct: Math.round(pitchAccuracyPct),
    vibratoScorePct: Math.round(vibratoScorePct),
    fallingBendingScorePct: Math.round(fallingBendingScorePct),
    onsetAccuracyPct: Math.round(onsetAccuracyPct),
    stabilityPct: Math.round(stabilityPct),
    hitCount,
    totalVoicedFrames: voicedRefCount,
    maxCombo,
    highlights,
  };
}

function extractMistakeHighlights(
  centErrors: Array<{
    timestamp: number;
    absCent: number;
    targetMidi: number;
    userMidi: number;
  }>
): MistakeHighlight[] {
  if (centErrors.length === 0) return [];

  // Bucket into 2-second windows
  const windows = new Map<
    number,
    { sumCent: number; count: number; targetSum: number; userSum: number }
  >();

  for (const err of centErrors) {
    const winIdx = Math.floor(err.timestamp / 2);
    const cur = windows.get(winIdx) ?? {
      sumCent: 0,
      count: 0,
      targetSum: 0,
      userSum: 0,
    };
    cur.sumCent += err.absCent;
    cur.count += 1;
    cur.targetSum += err.targetMidi;
    cur.userSum += err.userMidi;
    windows.set(winIdx, cur);
  }

  const ranked = Array.from(windows.entries())
    .filter(([, w]) => w.count >= 15 && w.sumCent / w.count > 45)
    .map(([winIdx, w]) => {
      const avgCentError = Math.round(w.sumCent / w.count);
      const targetMidi = w.targetSum / w.count;
      const userMidi = w.userSum / w.count;
      const direction = userMidi > targetMidi ? "높게" : "낮게";
      return {
        id: `highlight-${winIdx}`,
        startTime: winIdx * 2,
        endTime: winIdx * 2 + 2,
        avgCentError,
        targetNote: midiToNoteName(targetMidi),
        userNote: midiToNoteName(userMidi),
        description: `목표 음정(${midiToNoteName(targetMidi)})보다 평균 ${avgCentError} Cent ${direction} 발성함`,
      };
    })
    .sort((a, b) => b.avgCentError - a.avgCentError)
    .slice(0, 3);

  return ranked;
}
