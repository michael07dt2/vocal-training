"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Flame, Mic, Play, Square, Sparkles } from "lucide-react";
import {
  calcCentDiff,
  getReferenceFrameAt,
  midiToNoteName,
} from "@/lib/pitchUtils";
import type { LivePitchSample } from "@/hooks/useAudioEngine";
import type {
  AudioCalibrationSettings,
  PitchFrame,
  SongAnalysisResponse,
  UserPitchPoint,
} from "@/types/vocal";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  hue: number;
}

interface VocalCanvasPlayerProps {
  song: SongAnalysisResponse;
  calibration: AudioCalibrationSettings;
  isPlaying: boolean;
  isLoadingAudio: boolean;
  micError: string | null;
  getCurrentTime: () => number;
  samplePitch: () => LivePitchSample;
  onStart: () => Promise<boolean>;
  onStop: () => void;
  onSessionComplete: (points: UserPitchPoint[], maxCombo: number) => void;
}

const PLAYHEAD_X_RATIO = 0.26;
const PIXELS_PER_SECOND = 160;
const DEFAULT_MIN_MIDI = 48; // C3
const DEFAULT_MAX_MIDI = 84; // C6

export function VocalCanvasPlayer({
  song,
  calibration,
  isPlaying,
  isLoadingAudio,
  micError,
  getCurrentTime,
  samplePitch,
  onStart,
  onStop,
  onSessionComplete,
}: VocalCanvasPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const userPointsRef = useRef<UserPitchPoint[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const comboRef = useRef<number>(0);
  const maxComboRef = useRef<number>(0);
  const hitGaugeRef = useRef<number>(0); // 0..100 live gauge

  const [hudState, setHudState] = useState({
    currentTime: 0,
    userNote: "--",
    targetNote: "--",
    centDiff: null as number | null,
    isHit: false,
    combo: 0,
    gauge: 0,
  });

  const { minMidi, maxMidi } = useMemo(() => {
    let min = DEFAULT_MIN_MIDI;
    let max = DEFAULT_MAX_MIDI;
    for (const f of song.frames) {
      if (f.midi !== null) {
        if (f.midi < min + 2) min = Math.floor(f.midi) - 3;
        if (f.midi > max - 2) max = Math.ceil(f.midi) + 3;
      }
    }
    return { minMidi: Math.max(36, min), maxMidi: Math.min(96, max) };
  }, [song.frames]);

  // Reset session buffers when song changes or playback starts
  useEffect(() => {
    if (isPlaying) {
      userPointsRef.current = [];
      particlesRef.current = [];
      comboRef.current = 0;
      maxComboRef.current = 0;
      hitGaugeRef.current = 0;
    }
  }, [isPlaying, song.songId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let lastHudUpdate = 0;

    const resizeCanvas = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = window.devicePixelRatio || 1;
      const rect = parent.getBoundingClientRect();
      canvas.width = Math.floor(rect.width * dpr);
      canvas.height = Math.floor(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resizeCanvas();
    window.addEventListener("resize", resizeCanvas);

    const midiToY = (midi: number, height: number): number => {
      const clamped = Math.max(minMidi - 1, Math.min(maxMidi + 1, midi));
      const norm = (clamped - minMidi) / Math.max(1, maxMidi - minMidi);
      const pad = 28;
      return height - pad - norm * (height - pad * 2);
    };

    const spawnParticles = (x: number, y: number, count: number) => {
      for (let i = 0; i < count; i++) {
        particlesRef.current.push({
          x,
          y: y + (Math.random() - 0.5) * 10,
          vx: -60 - Math.random() * 90,
          vy: (Math.random() - 0.5) * 90 - 20,
          life: 1,
          maxLife: 0.45 + Math.random() * 0.35,
          size: 2.5 + Math.random() * 4,
          hue: 25 + Math.random() * 35, // fiery gold-orange
        });
      }
    };

    const renderFrame = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      const playheadX = width * PLAYHEAD_X_RATIO;

      const currentTime = isPlaying ? getCurrentTime() : 0;

      // Auto-finish when song ends
      if (isPlaying && currentTime >= song.duration) {
        onStop();
        onSessionComplete(userPointsRef.current, maxComboRef.current);
        return;
      }

      // 1. Sample live mic pitch during playback
      let currentSample: LivePitchSample = { hz: null, midi: null, clarity: 0 };
      let currentCentDiff: number | null = null;
      let isHit = false;
      const compensatedTime = Math.max(
        0,
        currentTime - calibration.micDelayMs / 1000
      );
      const refFrame = getReferenceFrameAt(song.frames, compensatedTime);

      if (isPlaying) {
        currentSample = samplePitch();
        if (
          currentSample.midi !== null &&
          refFrame &&
          refFrame.midi !== null
        ) {
          currentCentDiff = calcCentDiff(
            currentSample.midi,
            refFrame.midi,
            calibration.octaveCorrection
          );
          isHit = Math.abs(currentCentDiff) <= 40;
        }

        const point: UserPitchPoint = {
          timestamp: compensatedTime,
          midi: currentSample.midi,
          hz: currentSample.hz,
          clarity: currentSample.clarity,
          centDiff: currentCentDiff,
          isHit,
        };
        userPointsRef.current.push(point);

        if (isHit && currentSample.midi !== null) {
          comboRef.current += 1;
          maxComboRef.current = Math.max(maxComboRef.current, comboRef.current);
          hitGaugeRef.current = Math.min(100, hitGaugeRef.current + 0.65);
          spawnParticles(
            playheadX,
            midiToY(currentSample.midi, height),
            2
          );
        } else if (refFrame?.midi !== null) {
          comboRef.current = 0;
          hitGaugeRef.current = Math.max(0, hitGaugeRef.current - 0.15);
        }
      }

      // 2. Clear & draw background piano-roll grid
      ctx.fillStyle = "#090d16";
      ctx.fillRect(0, 0, width, height);

      // Subtle semitone horizontal lines + C-note labels
      ctx.lineWidth = 1;
      for (let m = minMidi; m <= maxMidi; m++) {
        const y = midiToY(m, height);
        const isC = m % 12 === 0;
        const isSharp = [1, 3, 6, 8, 10].includes(m % 12);

        if (isSharp) {
          ctx.fillStyle = "rgba(255,255,255,0.018)";
          ctx.fillRect(52, y - 5, width - 52, 10);
        }

        ctx.strokeStyle = isC
          ? "rgba(99, 102, 241, 0.25)"
          : "rgba(255, 255, 255, 0.04)";
        ctx.beginPath();
        ctx.moveTo(52, y);
        ctx.lineTo(width, y);
        ctx.stroke();

        if (isC || m % 12 === 7) {
          ctx.fillStyle = isC ? "#a5b4fc" : "#64748b";
          ctx.font = "11px monospace";
          ctx.fillText(midiToNoteName(m), 10, y + 4);
        }
      }

      // Vertical beat grid (every 0.5s)
      const startVisibleTime = currentTime - playheadX / PIXELS_PER_SECOND;
      const endVisibleTime =
        currentTime + (width - playheadX) / PIXELS_PER_SECOND;
      const firstBeat = Math.floor(startVisibleTime * 2) / 2;

      ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
      for (let t = firstBeat; t <= endVisibleTime; t += 0.5) {
        if (t < 0) continue;
        const x = playheadX + (t - currentTime) * PIXELS_PER_SECOND;
        if (x < 52) continue;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }

      // 3. Draw Reference Guide Bars (from 10ms PitchFrames)
      drawReferenceGuide(
        ctx,
        song.frames,
        currentTime,
        playheadX,
        width,
        height,
        midiToY
      );

      // 4. Draw User Pitch Trajectory Line
      drawUserPitchLine(
        ctx,
        userPointsRef.current,
        currentTime,
        playheadX,
        height,
        midiToY
      );

      // 5. Draw Playhead Line & Live Cursor
      ctx.save();
      const grad = ctx.createLinearGradient(playheadX, 0, playheadX, height);
      grad.addColorStop(0, "rgba(56, 189, 248, 0.1)");
      grad.addColorStop(0.5, "rgba(56, 189, 248, 0.9)");
      grad.addColorStop(1, "rgba(56, 189, 248, 0.1)");
      ctx.strokeStyle = grad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(playheadX, 0);
      ctx.lineTo(playheadX, height);
      ctx.stroke();
      ctx.restore();

      if (isPlaying && currentSample.midi !== null) {
        const cursorY = midiToY(currentSample.midi, height);
        ctx.save();
        ctx.beginPath();
        ctx.arc(playheadX, cursorY, isHit ? 8 : 6, 0, Math.PI * 2);
        ctx.fillStyle = isHit ? "#fbbf24" : "#38bdf8";
        ctx.shadowColor = isHit ? "#f59e0b" : "#38bdf8";
        ctx.shadowBlur = isHit ? 18 : 10;
        ctx.fill();
        ctx.restore();
      }

      // 6. Update & Draw Particles (Flame / Sparkle effect on ±40 cent hit)
      const dt = 1 / 60;
      const alive: Particle[] = [];
      for (const p of particlesRef.current) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt / p.maxLife;
        if (p.life > 0) {
          alive.push(p);
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.life);
          ctx.fillStyle = `hsl(${p.hue}, 95%, 60%)`;
          ctx.shadowColor = `hsl(${p.hue}, 100%, 55%)`;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
      particlesRef.current = alive;

      // Throttle React HUD updates to ~15fps
      if (now - lastHudUpdate > 66) {
        lastHudUpdate = now;
        setHudState({
          currentTime,
          userNote:
            currentSample.midi !== null
              ? midiToNoteName(currentSample.midi)
              : "--",
          targetNote:
            refFrame && refFrame.midi !== null
              ? midiToNoteName(refFrame.midi)
              : "--",
          centDiff:
            currentCentDiff !== null ? Math.round(currentCentDiff) : null,
          isHit,
          combo: comboRef.current,
          gauge: Math.round(hitGaugeRef.current),
        });
      }

      if (isPlaying) {
        rafRef.current = requestAnimationFrame(renderFrame);
      }
    };

    rafRef.current = requestAnimationFrame(renderFrame);

    return () => {
      window.removeEventListener("resize", resizeCanvas);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [
    isPlaying,
    song,
    minMidi,
    maxMidi,
    calibration.micDelayMs,
    calibration.octaveCorrection,
    getCurrentTime,
    samplePitch,
    onStop,
    onSessionComplete,
  ]);

  const handleStopClick = () => {
    onStop();
    onSessionComplete(userPointsRef.current, maxComboRef.current);
  };

  const progressPct = Math.min(
    100,
    Math.round((hudState.currentTime / Math.max(0.1, song.duration)) * 100)
  );

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/90 p-4 shadow-2xl">
      {/* Top HUD */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {!isPlaying ? (
            <button
              onClick={onStart}
              disabled={isLoadingAudio}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-400 disabled:opacity-50"
            >
              <Play className="h-4 w-4 fill-current" />
              {isLoadingAudio ? "오디오 준비 중..." : "가창 시작"}
            </button>
          ) : (
            <button
              onClick={handleStopClick}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-rose-500/25 transition hover:bg-rose-400"
            >
              <Square className="h-4 w-4 fill-current" />
              종료 및 채점
            </button>
          )}

          <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs">
            <Mic className="h-3.5 w-3.5 text-sky-400" />
            <span className="text-slate-400">내 음정:</span>
            <span className="font-mono text-sm font-bold text-sky-300">
              {hudState.userNote}
            </span>
            <span className="text-slate-600">/</span>
            <span className="text-slate-400">목표:</span>
            <span className="font-mono text-sm font-bold text-emerald-300">
              {hudState.targetNote}
            </span>
          </div>

          {hudState.centDiff !== null && (
            <div
              className={`rounded-xl px-2.5 py-1 font-mono text-xs font-semibold ${
                hudState.isHit
                  ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40"
                  : "bg-slate-800 text-slate-300"
              }`}
            >
              {hudState.centDiff > 0
                ? `+${hudState.centDiff}`
                : hudState.centDiff}{" "}
              Cent
            </div>
          )}
        </div>

        {/* Combo & Perfect Gauge */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 text-sm font-bold text-amber-400">
            <Flame className="h-4 w-4" />
            <span>{hudState.combo} COMBO</span>
          </div>
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            <div className="h-2.5 w-32 overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-400 transition-all duration-100"
                style={{ width: `${hudState.gauge}%` }}
              />
            </div>
            <span className="font-mono text-xs text-slate-300">
              {hudState.gauge}%
            </span>
          </div>
        </div>
      </div>

      {micError && (
        <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          마이크 오류: {micError}
        </div>
      )}

      {/* 60fps Canvas Piano Roll */}
      <div className="relative h-[360px] w-full overflow-hidden rounded-xl border border-slate-800/80 bg-[#090d16]">
        <canvas ref={canvasRef} className="h-full w-full block" />

        {/* Legend overlay */}
        <div className="pointer-events-none absolute right-3 top-3 flex flex-wrap gap-2 text-[11px]">
          <span className="rounded-md bg-slate-900/80 px-2 py-0.5 text-emerald-300 ring-1 ring-emerald-500/30">
            ━ 일반 음정
          </span>
          <span className="rounded-md bg-slate-900/80 px-2 py-0.5 text-violet-300 ring-1 ring-violet-500/30">
            〰 바이브레이션
          </span>
          <span className="rounded-md bg-slate-900/80 px-2 py-0.5 text-amber-300 ring-1 ring-amber-500/30">
            ⤵ 폴링 / ⤴ 벤딩
          </span>
          <span className="rounded-md bg-slate-900/80 px-2 py-0.5 text-sky-300 ring-1 ring-sky-500/30">
            ● 내 목소리
          </span>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mt-3 flex items-center gap-3 text-xs text-slate-400">
        <span className="font-mono">{hudState.currentTime.toFixed(1)}s</span>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
          <div
            className="h-full bg-indigo-500 transition-all duration-100"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <span className="font-mono">{song.duration.toFixed(1)}s</span>
      </div>
    </div>
  );
}

function drawReferenceGuide(
  ctx: CanvasRenderingContext2D,
  frames: PitchFrame[],
  currentTime: number,
  playheadX: number,
  width: number,
  height: number,
  midiToY: (midi: number, height: number) => number
) {
  const minTime = currentTime - (playheadX - 52) / PIXELS_PER_SECOND;
  const maxTime = currentTime + (width - playheadX) / PIXELS_PER_SECOND;

  const startIdx = Math.max(0, Math.floor(minTime / 0.01));
  const endIdx = Math.min(frames.length - 1, Math.ceil(maxTime / 0.01));

  let inSegment = false;
  let prevX = 0;
  let prevY = 0;

  for (let i = startIdx; i <= endIdx; i++) {
    const f = frames[i];
    if (f.midi === null) {
      if (inSegment) {
        ctx.stroke();
        inSegment = false;
      }
      continue;
    }

    const x = playheadX + (f.timestamp - currentTime) * PIXELS_PER_SECOND;
    let y = midiToY(f.midi, height);

    // Visual emphasis for vibrato wave if backend didn't modulate raw midi
    if (f.technique === "vibrato") {
      y += Math.sin(f.timestamp * Math.PI * 11) * 2.5;
    }

    const color =
      f.technique === "vibrato"
        ? "#a78bfa"
        : f.technique === "falling" || f.technique === "bending"
          ? "#fbbf24"
          : "#34d399";

    if (!inSegment) {
      ctx.beginPath();
      ctx.lineWidth = 10;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.35;
      ctx.moveTo(x, y);
      inSegment = true;
    } else {
      // Split stroke if technique color changes mid-phrase
      const prevTech = frames[i - 1]?.technique;
      if (prevTech !== f.technique) {
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.moveTo(x, y);
      } else {
        ctx.quadraticCurveTo(prevX, prevY, x, y);
      }
    }

    prevX = x;
    prevY = y;
  }

  if (inSegment) {
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawUserPitchLine(
  ctx: CanvasRenderingContext2D,
  points: UserPitchPoint[],
  currentTime: number,
  playheadX: number,
  height: number,
  midiToY: (midi: number, height: number) => number
) {
  if (points.length < 2) return;

  const minTime = currentTime - (playheadX - 52) / PIXELS_PER_SECOND;
  ctx.save();
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  let drawing = false;
  let lastTimestamp = 0;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (pt.timestamp < minTime) continue;
    if (pt.midi === null) {
      // Allow bridging tiny <= 60ms gaps without cutting the user trajectory
      continue;
    }

    const x = playheadX + (pt.timestamp - currentTime) * PIXELS_PER_SECOND;
    const y = midiToY(pt.midi, height);

    if (!drawing || pt.timestamp - lastTimestamp > 0.08) {
      if (drawing) ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle = pt.isHit ? "#fbbf24" : "#38bdf8";
      ctx.moveTo(x, y);
      drawing = true;
    } else {
      ctx.lineTo(x, y);
    }
    lastTimestamp = pt.timestamp;
  }
  if (drawing) {
    ctx.stroke();
  }
  ctx.restore();
}
