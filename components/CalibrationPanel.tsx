"use client";

import React from "react";
import { Sliders, Volume2, Music2 } from "lucide-react";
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
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-200">
          <Sliders className="h-4 w-4 text-indigo-400" />
          <span>오디오 싱크 &amp; 채점 보정 (Calibration)</span>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={calibration.octaveCorrection}
            onChange={(e) =>
              onChange({ ...calibration, octaveCorrection: e.target.checked })
            }
            className="h-4 w-4 rounded border-slate-700 bg-slate-800 text-indigo-500 focus:ring-indigo-500"
          />
          <span>옥타브 보정 (±12 반음 허용)</span>
        </label>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {/* Mic Input Delay */}
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="text-slate-400">마이크 입력 딜레이</span>
            <span className="font-mono font-semibold text-sky-300">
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
            className="w-full accent-sky-400"
          />
          <p className="mt-1 text-[11px] text-slate-500">
            블루투스/오디오 인터페이스 지연 시 값을 조절하세요.
          </p>
        </div>

        {/* MR Volume */}
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-slate-400">
              <Music2 className="h-3.5 w-3.5 text-emerald-400" />
              반주 (MR) 볼륨
            </span>
            <span className="font-mono font-semibold text-emerald-300">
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
            className="w-full accent-emerald-400"
          />
        </div>

        {/* Vocal Guide Volume */}
        <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-3">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-slate-400">
              <Volume2 className="h-3.5 w-3.5 text-violet-400" />
              원곡 가이드 보컬 볼륨
            </span>
            <span className="font-mono font-semibold text-violet-300">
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
            className="w-full accent-violet-400"
          />
        </div>
      </div>
    </div>
  );
}
