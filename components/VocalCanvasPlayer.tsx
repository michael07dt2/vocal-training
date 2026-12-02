"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Flame, Mic, Play, Square, Sparkles, Radio } from "lucide-react";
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

const PLAYHEAD_X_RATIO = 0.25;
const PIXELS_PER_SECOND = 165;
const DEFAULT_MIN_MIDI = 48; // C3
const DEFAULT_MAX_MIDI = 84; // C6
const KEYBOARD_WIDTH = 56;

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
  const hitGaugeRef = useRef<number>(0);

  const [hudState, setHudState] = useState({
    currentTime: 0,
    userNote: "--",
    targetNote: "--",
    centDiff: null as number | null,
    isHit: false,
    combo: 0,
    gauge: 0,
    micLevel: 0,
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
      const pad = 26;
      return height - pad - norm * (height - pad * 2);
    };

    const spawnParticles = (x: number, y: number, count: number) => {
      for (let i = 0; i < count; i++) {
        particlesRef.current.push({
          x,
          y: y + (Math.random() - 0.5) * 8,
          vx: -70 - Math.random() * 100,
          vy: (Math.random() - 0.5) * 90 - 15,
          life: 1,
          maxLife: 0.45 + Math.random() * 0.3,
          size: 2.5 + Math.random() * 3.5,
          hue: 28 + Math.random() * 32,
        });
      }
    };

    const renderFrame = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      const width = rect.width;
      const height = rect.height;
      const playheadX =
        width < 500
          ? Math.max(KEYBOARD_WIDTH + 28, width * 0.24)
          : Math.max(KEYBOARD_WIDTH + 60, width * PLAYHEAD_X_RATIO);
      const currentTime = isPlaying ? getCurrentTime() : 0;

      if (isPlaying && currentTime >= song.duration) {
        onStop();
        onSessionComplete(userPointsRef.current, maxComboRef.current);
        return;
      }

      let currentSample: LivePitchSample = {
        hz: null,
        midi: null,
        clarity: 0,
        level: 0,
      };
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

        userPointsRef.current.push({
          timestamp: compensatedTime,
          midi: currentSample.midi,
          hz: currentSample.hz,
          clarity: currentSample.clarity,
          centDiff: currentCentDiff,
          isHit,
        });

        if (isHit && currentSample.midi !== null) {
          comboRef.current += 1;
          maxComboRef.current = Math.max(maxComboRef.current, comboRef.current);
          hitGaugeRef.current = Math.min(100, hitGaugeRef.current + 0.65);
          spawnParticles(playheadX, midiToY(currentSample.midi, height), 2);
        } else if (refFrame?.midi !== null) {
          comboRef.current = 0;
          hitGaugeRef.current = Math.max(0, hitGaugeRef.current - 0.15);
        }
      }

      // 1. Background
      ctx.fillStyle = "#080b12";
      ctx.fillRect(0, 0, width, height);

      // 2. Horizontal pitch lanes + Piano key sidebar
      const semitoneStep = (height - 52) / Math.max(1, maxMidi - minMidi);
      for (let m = minMidi; m <= maxMidi; m++) {
        const y = midiToY(m, height);
        const isC = m % 12 === 0;
        const isSharp = [1, 3, 6, 8, 10].includes(m % 12);

        if (isSharp) {
          ctx.fillStyle = "rgba(255, 255, 255, 0.016)";
          ctx.fillRect(
            KEYBOARD_WIDTH,
            y - semitoneStep / 2,
            width - KEYBOARD_WIDTH,
            semitoneStep
          );
        }

        ctx.strokeStyle = isC
          ? "rgba(99, 102, 241, 0.28)"
          : "rgba(255, 255, 255, 0.04)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(KEYBOARD_WIDTH, y);
        ctx.lineTo(width, y);
        ctx.stroke();

        // Piano key indicator
        ctx.fillStyle = isSharp
          ? "#0f1420"
          : isC
            ? "rgba(99, 102, 241, 0.16)"
            : "rgba(255, 255, 255, 0.04)";
        ctx.fillRect(
          0,
          y - semitoneStep / 2 + 0.5,
          KEYBOARD_WIDTH - 2,
          Math.max(2, semitoneStep - 1)
        );

        if (isC || m % 12 === 7) {
          ctx.fillStyle = isC ? "#a5b4fc" : "#64748b";
          ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.fillText(midiToNoteName(m), 8, y + 3.5);
        }
      }

      // Keyboard divider
      ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
      ctx.beginPath();
      ctx.moveTo(KEYBOARD_WIDTH, 0);
      ctx.lineTo(KEYBOARD_WIDTH, height);
      ctx.stroke();

      // 3. Vertical beat grid (0.5s)
      const startVisibleTime = currentTime - playheadX / PIXELS_PER_SECOND;
      const endVisibleTime =
        currentTime + (width - playheadX) / PIXELS_PER_SECOND;
      const firstBeat = Math.floor(startVisibleTime * 2) / 2;

      for (let t = firstBeat; t <= endVisibleTime; t += 0.5) {
        if (t < 0) continue;
        const x = playheadX + (t - currentTime) * PIXELS_PER_SECOND;
        if (x < KEYBOARD_WIDTH) continue;
        const isMeasure = Math.abs(t % 2) < 0.01;
        ctx.strokeStyle = isMeasure
          ? "rgba(255, 255, 255, 0.08)"
          : "rgba(255, 255, 255, 0.03)";
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }

      // 4. Reference Guide Bars
      drawReferenceGuide(
        ctx,
        song.frames,
        currentTime,
        playheadX,
        width,
        height,
        midiToY
      );

      // 5. User Pitch Trajectory Line
      drawUserPitchLine(
        ctx,
        userPointsRef.current,
        currentTime,
        playheadX,
        height,
        midiToY
      );

      // 6. Playhead Laser Line
      ctx.save();
      const grad = ctx.createLinearGradient(playheadX, 0, playheadX, height);
      grad.addColorStop(0, "rgba(34, 211, 238, 0.05)");
      grad.addColorStop(0.5, "rgba(34, 211, 238, 0.95)");
      grad.addColorStop(1, "rgba(34, 211, 238, 0.05)");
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
        ctx.arc(playheadX, cursorY, isHit ? 7.5 : 5.5, 0, Math.PI * 2);
        ctx.fillStyle = isHit ? "#fbbf24" : "#22d3ee";
        ctx.shadowColor = isHit ? "#f59e0b" : "#22d3ee";
        ctx.shadowBlur = isHit ? 18 : 12;
        ctx.fill();
        ctx.restore();
      }

      // 7. Particles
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
          micLevel: currentSample.level,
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

  // Clamp cent meter indicator between -100 and +100
  const centMeterPct =
    hudState.centDiff === null
      ? 50
      : Math.max(5, Math.min(95, 50 + (hudState.centDiff / 100) * 45));

  return (
    <section className="studio-panel overflow-hidden rounded-2xl">
      {/* DAW Transport & Telemetry Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.07] bg-white/[0.02] px-3 py-2.5 sm:gap-4 sm:px-5 sm:py-3">
        <div className="flex items-center gap-3">
          {!isPlaying ? (
            <button
              onClick={onStart}
              disabled={isLoadingAudio}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {isLoadingAudio ? "오디오 디코딩 중..." : "가창 시작"}
            </button>
          ) : (
            <button
              onClick={handleStopClick}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-rose-500/90 px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-rose-500/25 transition hover:bg-rose-400"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              종료 및 채점
            </button>
          )}

          {/* Live Pitch Readout & Mic Level */}
          <div className="studio-subpanel flex items-center gap-2.5 rounded-xl px-3 py-1.5 text-xs">
            <span className="flex items-center gap-1.5 text-slate-400">
              {isPlaying ? (
                <Radio className="h-3.5 w-3.5 animate-pulse text-cyan-400" />
              ) : (
                <Mic className="h-3.5 w-3.5 text-slate-400" />
              )}
              <span className="hidden sm:inline">내 음정</span>
            </span>
            <div
              title={`마이크 입력 레벨: ${hudState.micLevel}%`}
              className="h-2 w-8 overflow-hidden rounded-full bg-white/10"
            >
              <div
                className="h-full rounded-full bg-emerald-400 transition-all duration-75"
                style={{ width: `${hudState.micLevel}%` }}
              />
            </div>
            <span className="font-mono text-sm font-bold tabular-nums text-cyan-300">
              {hudState.userNote}
            </span>
            <span className="h-3 w-px bg-white/10" />
            <span className="text-slate-400">목표</span>
            <span className="font-mono text-sm font-bold tabular-nums text-emerald-300">
              {hudState.targetNote}
            </span>
          </div>

          {/* Cent Deviation Mini-Tuner */}
          <div className="studio-subpanel hidden items-center gap-2.5 rounded-xl px-3 py-1.5 sm:flex">
            <div className="relative h-1.5 w-24 rounded-full bg-white/10">
              <div className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-white/30" />
              <div
                className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-75 ${
                  hudState.centDiff === null
                    ? "bg-slate-600"
                    : hudState.isHit
                      ? "bg-amber-400 shadow-[0_0_8px_#fbbf24]"
                      : "bg-cyan-400"
                }`}
                style={{ left: `${centMeterPct}%` }}
              />
            </div>
            <span className="w-16 text-right font-mono text-[11px] tabular-nums text-slate-300">
              {hudState.centDiff !== null
                ? `${hudState.centDiff > 0 ? "+" : ""}${hudState.centDiff}c`
                : "--"}
            </span>
          </div>
        </div>

        {/* Combo & Perfect Gauge */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 rounded-lg bg-amber-500/10 px-2.5 py-1 text-xs font-bold tabular-nums text-amber-300 ring-1 ring-amber-400/20">
            <Flame className="h-3.5 w-3.5 text-amber-400" />
            <span>{hudState.combo}</span>
            <span className="text-[10px] font-medium text-amber-400/80">
              COMBO
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            <div className="h-2 w-28 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-400 transition-all duration-100"
                style={{ width: `${hudState.gauge}%` }}
              />
            </div>
            <span className="w-9 text-right font-mono text-xs font-semibold tabular-nums text-slate-300">
              {hudState.gauge}%
            </span>
          </div>
        </div>
      </div>

      {micError && (
        <div className="border-b border-rose-500/30 bg-rose-500/10 px-5 py-2 text-xs text-rose-300">
          마이크 오류: {micError}
        </div>
      )}

      {/* 60fps Canvas Piano Roll */}
      <div className="relative h-[250px] w-full bg-[#080b12] sm:h-[300px] lg:h-[320px] xl:h-[350px]">
        <canvas ref={canvasRef} className="block h-full w-full" />

        {/* Floating Legend Pill */}
        <div className="pointer-events-none absolute right-2 top-2 flex flex-wrap items-center gap-1.5 rounded-full border border-white/10 bg-[#080b12]/85 px-2.5 py-0.5 text-[10px] backdrop-blur-md sm:right-3 sm:top-3 sm:gap-2 sm:px-3 sm:py-1 sm:text-[11px]">
          <span className="flex items-center gap-1 text-emerald-300">
            <span className="h-1.5 w-3 rounded-full bg-emerald-400" />
            일반
          </span>
          <span className="flex items-center gap-1 text-violet-300">
            <span className="h-1.5 w-3 rounded-full bg-violet-400" />
            바이브레이션
          </span>
          <span className="flex items-center gap-1 text-amber-300">
            <span className="h-1.5 w-3 rounded-full bg-amber-400" />
            폴링·벤딩
          </span>
          <span className="flex items-center gap-1 text-cyan-300">
            <span className="h-2 w-2 rounded-full bg-cyan-400" />내 음정
          </span>
        </div>
      </div>

      {/* Timeline Footer */}
      <div className="flex items-center gap-3 border-t border-white/[0.06] bg-white/[0.015] px-5 py-2.5 text-[11px] text-slate-400">
        <span className="w-11 font-mono tabular-nums text-slate-300">
          {hudState.currentTime.toFixed(1)}s
        </span>
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400 transition-all duration-100"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <span className="w-11 text-right font-mono tabular-nums">
          {song.duration.toFixed(1)}s
        </span>
      </div>
    </section>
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
  const minTime = currentTime - (playheadX - KEYBOARD_WIDTH) / PIXELS_PER_SECOND;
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
      ctx.lineWidth = 9;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.48;
      ctx.moveTo(x, y);
      inSegment = true;
    } else {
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

  const minTime = currentTime - (playheadX - KEYBOARD_WIDTH) / PIXELS_PER_SECOND;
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
      continue;
    }

    const x = playheadX + (pt.timestamp - currentTime) * PIXELS_PER_SECOND;
    const y = midiToY(pt.midi, height);

    if (!drawing || pt.timestamp - lastTimestamp > 0.08) {
      if (drawing) ctx.stroke();
      ctx.beginPath();
      ctx.strokeStyle = pt.isHit ? "#fbbf24" : "#22d3ee";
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
