"use client";

import React from "react";
import { Award, Play, RotateCcw, AlertTriangle, Headphones } from "lucide-react";
import type { VocalScoreBreakdown } from "@/types/vocal";

interface ScoreReportProps {
  score: VocalScoreBreakdown;
  userRecordingUrl: string | null;
  onReplaySegment: (startTime: number, endTime: number) => void;
  onRetry: () => void;
}

export function ScoreReport({
  score,
  userRecordingUrl,
  onReplaySegment,
  onRetry,
}: ScoreReportProps) {
  const grade =
    score.totalScore >= 95
      ? "SSS"
      : score.totalScore >= 90
        ? "S"
        : score.totalScore >= 80
          ? "A"
          : score.totalScore >= 70
            ? "B"
            : "C";

  const radarAxes = [
    { label: "음정 정확도", value: score.pitchAccuracyPct },
    { label: "바이브레이션", value: score.vibratoScorePct },
    { label: "폴링/벤딩", value: score.fallingBendingScorePct },
    { label: "박자", value: score.onsetAccuracyPct },
    { label: "안정성", value: score.stabilityPct },
  ];

  return (
    <section className="studio-panel rounded-2xl p-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-5">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-slate-950 shadow-lg shadow-amber-500/20">
            <Award className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">
              퍼펙트 스코어 리포트
            </h2>
            <p className="text-xs text-slate-400">
              최대 콤보 {score.maxCombo} · 적중 프레임 {score.hitCount}/
              {score.totalVoicedFrames}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-right">
            <div className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
              Total Score
            </div>
            <div className="flex items-baseline gap-2">
              <span className="bg-gradient-to-r from-amber-300 to-orange-400 bg-clip-text font-mono text-4xl font-extrabold tabular-nums text-transparent">
                {score.totalScore.toFixed(1)}
              </span>
              <span className="text-xs text-slate-500">/ 100</span>
              <span className="ml-1 rounded-lg bg-indigo-500/20 px-2.5 py-0.5 font-mono text-base font-bold text-indigo-300 ring-1 ring-indigo-400/30">
                {grade}
              </span>
            </div>
          </div>

          <button
            onClick={onRetry}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-xs font-semibold text-white ring-1 ring-white/10 transition hover:bg-white/15"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            다시 부르기
          </button>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Left: Radar Chart + 70/20/10 Breakdown */}
        <div className="studio-subpanel flex flex-col items-center justify-center rounded-xl p-5">
          <RadarChart axes={radarAxes} />

          <div className="mt-4 grid w-full grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <div className="text-[11px] text-slate-400">음정 (70%)</div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-cyan-300">
                {score.pitchScore.toFixed(1)}
                <span className="text-xs text-slate-500">/70</span>
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <div className="text-[11px] text-slate-400">기교 (20%)</div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-violet-300">
                {score.techniqueScore.toFixed(1)}
                <span className="text-xs text-slate-500">/20</span>
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <div className="text-[11px] text-slate-400">박자 (10%)</div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-emerald-300">
                {score.rhythmScore.toFixed(1)}
                <span className="text-xs text-slate-500">/10</span>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Mistake Highlights & Replay */}
        <div className="studio-subpanel flex flex-col justify-between rounded-xl p-5">
          <div>
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
              <AlertTriangle className="h-4 w-4" />
              <span>음정 오차 하이라이트</span>
            </div>

            {score.highlights.length === 0 ? (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4 text-xs text-emerald-300">
                크게 벗어난 구간이 없습니다! 안정적인 피치 컨트롤입니다.
              </div>
            ) : (
              <div className="space-y-2.5">
                {score.highlights.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3"
                  >
                    <div>
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                        <span className="font-mono text-indigo-300">
                          {h.startTime.toFixed(1)}s – {h.endTime.toFixed(1)}s
                        </span>
                        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[11px] text-rose-300">
                          오차 {h.avgCentError}c
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        {h.description} (내 음정: {h.userNote})
                      </p>
                    </div>

                    <button
                      onClick={() => onReplaySegment(h.startTime, h.endTime)}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-500/20 px-3 py-1.5 text-xs font-semibold text-indigo-300 ring-1 ring-indigo-500/30 transition hover:bg-indigo-500/30"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      원곡 듣기
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {userRecordingUrl && (
            <div className="mt-4 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-cyan-300">
                <Headphones className="h-3.5 w-3.5" />
                <span>내 녹음 다시 듣기</span>
              </div>
              <audio controls src={userRecordingUrl} className="h-8 w-full" />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function RadarChart({
  axes,
}: {
  axes: Array<{ label: string; value: number }>;
}) {
  const size = 250;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 82;
  const count = axes.length;

  const pointAt = (index: number, pct: number) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    const r = (Math.max(0, Math.min(100, pct)) / 100) * radius;
    return {
      x: cx + r * Math.cos(angle),
      y: cy + r * Math.sin(angle),
    };
  };

  const rings = [25, 50, 75, 100];
  const dataPoints = axes.map((a, idx) => pointAt(idx, a.value));
  const polygonPoints = dataPoints.map((p) => `${p.x},${p.y}`).join(" ");

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {rings.map((ring) => {
        const pts = axes
          .map((_, idx) => {
            const p = pointAt(idx, ring);
            return `${p.x},${p.y}`;
          })
          .join(" ");
        return (
          <polygon
            key={ring}
            points={pts}
            fill="none"
            stroke="rgba(255, 255, 255, 0.08)"
            strokeWidth={1}
          />
        );
      })}

      {axes.map((_, idx) => {
        const outer = pointAt(idx, 100);
        return (
          <line
            key={idx}
            x1={cx}
            y1={cy}
            x2={outer.x}
            y2={outer.y}
            stroke="rgba(255, 255, 255, 0.1)"
            strokeWidth={1}
          />
        );
      })}

      <polygon
        points={polygonPoints}
        fill="rgba(99, 102, 241, 0.3)"
        stroke="#818cf8"
        strokeWidth={2}
      />

      {dataPoints.map((p, idx) => (
        <circle key={idx} cx={p.x} cy={p.y} r={3.5} fill="#fbbf24" />
      ))}

      {axes.map((a, idx) => {
        const labelPos = pointAt(idx, 124);
        return (
          <text
            key={a.label}
            x={labelPos.x}
            y={labelPos.y}
            textAnchor="middle"
            dominantBaseline="middle"
            fill="#cbd5e1"
            fontSize={10}
            fontWeight={600}
          >
            {a.label} ({a.value}%)
          </text>
        );
      })}
    </svg>
  );
}
