"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PitchDetector } from "pitchy";
import { synthesizeDemoAudioBuffer } from "@/lib/demoSong";
import { hzToMidi } from "@/lib/pitchUtils";
import type { AudioCalibrationSettings, SongAnalysisResponse } from "@/types/vocal";

interface UseAudioEngineProps {
  song: SongAnalysisResponse;
  backendBaseUrl: string;
  calibration: AudioCalibrationSettings;
}

export interface LivePitchSample {
  hz: number | null;
  midi: number | null;
  clarity: number;
  level: number; // 0..100 normalized input volume
}

export function useAudioEngine({
  song,
  backendBaseUrl,
  calibration,
}: UseAudioEngineProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMicReady, setIsMicReady] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [userRecordingUrl, setUserRecordingUrl] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const detectorRef = useRef<PitchDetector<Float32Array> | null>(null);
  const timeDomainBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);

  const micStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const vocalBufferRef = useRef<AudioBuffer | null>(null);
  const mrBufferRef = useRef<AudioBuffer | null>(null);
  const vocalSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const mrSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const vocalGainRef = useRef<GainNode | null>(null);
  const mrGainRef = useRef<GainNode | null>(null);

  const startTimeRef = useRef<number>(0);
  const segmentStopTimerRef = useRef<number | null>(null);
  const lastLiveMidiRef = useRef<number | null>(null);

  const ensureAudioContext = useCallback(async (resume = true) => {
    if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
      audioCtxRef.current = new AudioContext();
    }
    if (resume && audioCtxRef.current.state === "suspended") {
      await audioCtxRef.current.resume();
    }
    return audioCtxRef.current;
  }, []);

  // Load or synthesize audio buffers whenever the song changes
  useEffect(() => {
    let cancelled = false;

    async function prepareBuffers() {
      setIsLoadingAudio(true);
      try {
        // Do not call resume() during passive mount effect (requires user gesture in browsers)
        const ctx = await ensureAudioContext(false);

        if (song.songId === "demo-vocal-etude" || (!song.vocalUrl && !song.mrUrl)) {
          const { vocalBuffer, mrBuffer } = synthesizeDemoAudioBuffer(
            ctx,
            song.frames,
            song.duration
          );
          if (!cancelled) {
            vocalBufferRef.current = vocalBuffer;
            mrBufferRef.current = mrBuffer;
          }
          return;
        }

        const fetchDecode = async (url?: string): Promise<AudioBuffer | null> => {
          if (!url) return null;
          const fullUrl =
            url.startsWith("http") || url.startsWith("blob:")
              ? url
              : `${backendBaseUrl}${url}`;
          const res = await fetch(fullUrl);
          if (!res.ok) return null;
          const arr = await res.arrayBuffer();
          return ctx.decodeAudioData(arr);
        };

        const [vBuf, mBuf] = await Promise.all([
          fetchDecode(song.vocalUrl),
          fetchDecode(song.mrUrl),
        ]);

        if (!cancelled) {
          vocalBufferRef.current = vBuf;
          mrBufferRef.current = mBuf;
        }
      } catch (err) {
        console.error("Failed to prepare audio buffers:", err);
      } finally {
        if (!cancelled) setIsLoadingAudio(false);
      }
    }

    prepareBuffers();
    return () => {
      cancelled = true;
    };
  }, [song, backendBaseUrl, ensureAudioContext]);

  // Update live gain levels when calibration sliders move
  useEffect(() => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    if (vocalGainRef.current) {
      vocalGainRef.current.gain.setTargetAtTime(
        calibration.vocalGuideVolume,
        ctx.currentTime,
        0.02
      );
    }
    if (mrGainRef.current) {
      mrGainRef.current.gain.setTargetAtTime(
        calibration.mrVolume,
        ctx.currentTime,
        0.02
      );
    }
  }, [calibration.vocalGuideVolume, calibration.mrVolume]);

  const initMicrophone = useCallback(async (): Promise<boolean> => {
    try {
      setMicError(null);
      const ctx = await ensureAudioContext();

      if (!micStreamRef.current) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        micStreamRef.current = stream;

        const source = ctx.createMediaStreamSource(stream);

        // Gentle vocal band-pass (65Hz..4000Hz): removes rumble while keeping harmonics for Pitchy
        const highpass = ctx.createBiquadFilter();
        highpass.type = "highpass";
        highpass.frequency.value = 65;

        const lowpass = ctx.createBiquadFilter();
        lowpass.type = "lowpass";
        lowpass.frequency.value = 4000;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048;
        source.connect(highpass);
        highpass.connect(lowpass);
        lowpass.connect(analyser);

        analyserRef.current = analyser;
        const detector = PitchDetector.forFloat32Array(analyser.fftSize);
        detector.clarityThreshold = 0.6;
        detector.minVolumeDecibels = -60;
        detectorRef.current = detector;
        timeDomainBufRef.current = new Float32Array(analyser.fftSize);
      }

      setIsMicReady(true);
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "마이크 권한을 허용해주세요.";
      setMicError(message);
      setIsMicReady(false);
      return false;
    }
  }, [ensureAudioContext]);

  const stopSources = useCallback(() => {
    if (segmentStopTimerRef.current !== null) {
      window.clearTimeout(segmentStopTimerRef.current);
      segmentStopTimerRef.current = null;
    }
    try {
      vocalSourceRef.current?.stop();
    } catch {
      // ignore already stopped
    }
    try {
      mrSourceRef.current?.stop();
    } catch {
      // ignore already stopped
    }
    vocalSourceRef.current = null;
    mrSourceRef.current = null;
  }, []);

  const stopSession = useCallback(() => {
    stopSources();
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    }
    setIsPlaying(false);
  }, [stopSources]);

  const startSession = useCallback(async (): Promise<boolean> => {
    const micOk = await initMicrophone();
    if (!micOk) return false;

    const ctx = await ensureAudioContext();
    stopSources();

    // Start recording user's mic for post-song highlight replay
    if (micStreamRef.current && typeof MediaRecorder !== "undefined") {
      recordedChunksRef.current = [];
      const recorder = new MediaRecorder(micStreamRef.current);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        if (recordedChunksRef.current.length > 0) {
          const blob = new Blob(recordedChunksRef.current, {
            type: recorder.mimeType || "audio/webm",
          });
          setUserRecordingUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return URL.createObjectURL(blob);
          });
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start(100);
    }

    const startAt = ctx.currentTime + 0.05;
    startTimeRef.current = startAt;

    if (vocalBufferRef.current) {
      const vSrc = ctx.createBufferSource();
      vSrc.buffer = vocalBufferRef.current;
      const vGain = ctx.createGain();
      vGain.gain.value = calibration.vocalGuideVolume;
      vSrc.connect(vGain).connect(ctx.destination);
      vSrc.start(startAt);
      vocalSourceRef.current = vSrc;
      vocalGainRef.current = vGain;
    }

    if (mrBufferRef.current) {
      const mSrc = ctx.createBufferSource();
      mSrc.buffer = mrBufferRef.current;
      const mGain = ctx.createGain();
      mGain.gain.value = calibration.mrVolume;
      mSrc.connect(mGain).connect(ctx.destination);
      mSrc.start(startAt);
      mrSourceRef.current = mSrc;
      mrGainRef.current = mGain;
    }

    setIsPlaying(true);
    return true;
  }, [
    initMicrophone,
    ensureAudioContext,
    stopSources,
    calibration.vocalGuideVolume,
    calibration.mrVolume,
  ]);

  /**
   * Replay a specific time segment of the reference track (used for Mistake Highlights).
   */
  const playSegment = useCallback(
    async (startSec: number, endSec: number) => {
      const ctx = await ensureAudioContext();
      stopSources();

      const duration = Math.max(0.5, endSec - startSec);
      const startAt = ctx.currentTime + 0.02;

      if (vocalBufferRef.current) {
        const vSrc = ctx.createBufferSource();
        vSrc.buffer = vocalBufferRef.current;
        const vGain = ctx.createGain();
        vGain.gain.value = 0.85;
        vSrc.connect(vGain).connect(ctx.destination);
        vSrc.start(startAt, Math.max(0, startSec), duration);
        vocalSourceRef.current = vSrc;
      }

      if (mrBufferRef.current) {
        const mSrc = ctx.createBufferSource();
        mSrc.buffer = mrBufferRef.current;
        const mGain = ctx.createGain();
        mGain.gain.value = 0.5;
        mSrc.connect(mGain).connect(ctx.destination);
        mSrc.start(startAt, Math.max(0, startSec), duration);
        mrSourceRef.current = mSrc;
      }

      segmentStopTimerRef.current = window.setTimeout(() => {
        stopSources();
      }, duration * 1000 + 100);
    },
    [ensureAudioContext, stopSources]
  );

  /** Current playback time in seconds */
  const getCurrentTime = useCallback((): number => {
    const ctx = audioCtxRef.current;
    if (!ctx || !isPlaying) return 0;
    return Math.max(0, ctx.currentTime - startTimeRef.current);
  }, [isPlaying]);

  /** Sample live microphone pitch via Pitchy (MPM/YIN-family) */
  const samplePitch = useCallback((): LivePitchSample => {
    const analyser = analyserRef.current;
    const detector = detectorRef.current;
    const buf = timeDomainBufRef.current;
    const ctx = audioCtxRef.current;

    if (!analyser || !detector || !buf || !ctx) {
      return { hz: null, midi: null, clarity: 0, level: 0 };
    }

    analyser.getFloatTimeDomainData(buf);

    let sumSq = 0;
    for (let i = 0; i < buf.length; i++) {
      sumSq += buf[i] * buf[i];
    }
    const rms = Math.sqrt(sumSq / buf.length);
    const level = Math.min(100, Math.round(rms * 900));

    // Gentle RMS noise gate (-56 dBFS) so normal singing volumes are always captured
    if (rms < 0.0015) {
      lastLiveMidiRef.current = null;
      return { hz: null, midi: null, clarity: 0, level };
    }

    const [hz, clarity] = detector.findPitch(buf, ctx.sampleRate);

    // Filter out non-vocal frequencies (outside 65Hz .. 1300Hz) and low clarity
    if (clarity < 0.6 || hz < 65 || hz > 1300) {
      return { hz: null, midi: null, clarity, level };
    }

    let midi = hzToMidi(hz);
    // Smooth single-frame ±12 semitone octave glitch against previous live frame
    if (lastLiveMidiRef.current !== null) {
      const diff = midi - lastLiveMidiRef.current;
      if (Math.abs(diff) > 10 && Math.abs(diff) < 14) {
        midi = diff > 0 ? midi - 12 : midi + 12;
      }
    }
    lastLiveMidiRef.current = midi;

    return {
      hz,
      midi,
      clarity,
      level,
    };
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopSources();
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
      audioCtxRef.current = null;
    };
  }, [stopSources]);

  return {
    isPlaying,
    isMicReady,
    micError,
    isLoadingAudio,
    userRecordingUrl,
    initMicrophone,
    startSession,
    stopSession,
    playSegment,
    getCurrentTime,
    samplePitch,
  };
}
