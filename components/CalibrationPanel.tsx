"use client";

import React from "react";
import { Sliders, Volume2, Music2, Clock } from "lucide-react";
import type { AudioCalibrationSettings } from "@/types/vocal";

interface CalibrationPanelProps {
  calibration: AudioCalibrationSettings;
  onChange: (next: AudioCalibrationSettings) => void;
}

export function CalibrationPanel({
  calibration,
  onChange,
}: CalibrationPanelProps) {
  return (
    <section className="studio-panel rounded-2xl p-3 sm:px-5 sm:py-3.5">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
          <Sliders className="h-3.5 w-3.5 text-indigo-400" />
          <span>Mixer &amp; Sync Calibration</span>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-white/[0.04] px-2.5 py-1 text-xs text-slate-300 ring-1 ring-white/[0.07] transition hover:bg-white/[0.07]">
          <input
            type="checkbox"
            checked={calibration.octaveCorrection}
            onChange={(e) =>
              onChange({ ...calibration, octaveCorrection: e.target.checked })
            }
            className="h-3.5 w-3.5 rounded accent-indigo-500"
          />
          <span>옥타브 보정 (±12 반음)</span>
        </label>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {/* Mic Input Delay */}
        <div className="studio-subpanel rounded-xl p-3.5">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-slate-300">
              <Clock className="h-3.5 w-3.5 text-cyan-400" />
              마이크 싱크 보정
            </span>
            <span className="font-mono font-semibold tabular-nums text-cyan-300">
              {calibration.micDelayMs > 0
                ? `+${calibration.micDelayMs}`
                : calibration.micDelayMs}{" "}
              ms
            </span>
          </div>
          <input
            type="range"
            min={-300}
            max={300}
            step={10}
            value={calibration.micDelayMs}
            onChange={(e) =>
              onChange({
                ...calibration,
                micDelayMs: Number(e.target.value),
              })
            }
            className="studio-slider w-full"
          />
        </div>

        {/* MR Volume */}
        <div className="studio-subpanel rounded-xl p-3.5">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-slate-300">
              <Music2 className="h-3.5 w-3.5 text-emerald-400" />
              반주 (MR)
            </span>
            <span className="font-mono font-semibold tabular-nums text-emerald-300">
              {Math.round(calibration.mrVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={calibration.mrVolume}
            onChange={(e) =>
              onChange({ ...calibration, mrVolume: Number(e.target.value) })
            }
            className="studio-slider w-full"
          />
        </div>

        {/* Vocal Guide Volume */}
        <div className="studio-subpanel rounded-xl p-3.5">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-slate-300">
              <Volume2 className="h-3.5 w-3.5 text-violet-400" />
              가이드 보컬
            </span>
            <span className="font-mono font-semibold tabular-nums text-violet-300">
              {Math.round(calibration.vocalGuideVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={calibration.vocalGuideVolume}
            onChange={(e) =>
              onChange({
                ...calibration,
                vocalGuideVolume: Number(e.target.value),
              })
            }
            className="studio-slider w-full"
          />
        </div>
      </div>
    </section>
  );
}
