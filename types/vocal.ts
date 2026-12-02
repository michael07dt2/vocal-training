export type PitchTechnique = "normal" | "vibrato" | "falling" | "bending";

export interface PitchFrame {
  /** Time in seconds (10ms / 0.01s resolution) */
  timestamp: number;
  /** MIDI note number (float for microtonal precision), null for silence/unvoiced */
  midi: number | null;
  /** Vocal technique tag */
  technique: PitchTechnique;
}

export interface SongAnalysisResponse {
  songId: string;
  title: string;
  duration: number;
  sampleRate?: number;
  frames: PitchFrame[];
  vocalUrl?: string;
  mrUrl?: string;
}

export interface UserPitchPoint {
  /** Song-relative timestamp in seconds (after calibration offset) */
  timestamp: number;
  /** Detected MIDI note number, null if below clarity/volume threshold */
  midi: number | null;
  /** Detected frequency in Hz */
  hz: number | null;
  /** Pitchy clarity score (0..1) */
  clarity: number;
  /** Cent difference against nearest reference frame (null if unvoiced or reference is null) */
  centDiff: number | null;
  /** Whether this frame is within ±40 cents of the reference */
  isHit: boolean;
}

export interface MistakeHighlight {
  id: string;
  startTime: number;
  endTime: number;
  avgCentError: number;
  targetNote: string;
  userNote: string;
  description: string;
}

export interface VocalScoreBreakdown {
  totalScore: number; // 0 - 100
  pitchScore: number; // 0 - 70
  techniqueScore: number; // 0 - 20
  rhythmScore: number; // 0 - 10
  pitchAccuracyPct: number; // 0 - 100
  vibratoScorePct: number; // 0 - 100
  fallingBendingScorePct: number; // 0 - 100
  onsetAccuracyPct: number; // 0 - 100
  stabilityPct: number; // 0 - 100
  hitCount: number;
  totalVoicedFrames: number;
  maxCombo: number;
  highlights: MistakeHighlight[];
}

export interface AudioCalibrationSettings {
  /** Microphone input delay compensation in milliseconds (-300 to +300) */
  micDelayMs: number;
  /** Allow ±12 semitone octave correction when scoring */
  octaveCorrection: boolean;
  /** MR accompaniment volume (0..1) */
  mrVolume: number;
  /** Original vocal guide volume (0..1) */
  vocalGuideVolume: number;
}
