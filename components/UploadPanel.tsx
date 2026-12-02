"use client";

import React, { useRef, useState } from "react";
import { Upload, Sparkles, Loader2, Server, Cpu } from "lucide-react";
import { analyzeVocalFileInBrowser } from "@/lib/clientAudioAnalyzer";
import type { SongAnalysisResponse } from "@/types/vocal";

interface UploadPanelProps {
  currentSongTitle: string;
  backendUrl: string;
  onBackendUrlChange: (url: string) => void;
  onSongLoaded: (song: SongAnalysisResponse) => void;
  onUseDemo: () => void;
}

export function UploadPanel({
  currentSongTitle,
  backendUrl,
  onBackendUrlChange,
  onSongLoaded,
  onUseDemo,
}: UploadPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [analysisMode, setAnalysisMode] = useState<"browser" | "server">(
    "browser"
  );
  const [separateVocals, setSeparateVocals] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setIsUploading(true);

    try {
      if (analysisMode === "browser") {
        const data = await analyzeVocalFileInBrowser(file);
        onSongLoaded(data);
        return;
      }

      const formData = new FormData();
      formData.append("file", file);

      const endpoint = `${backendUrl.replace(/\/$/, "")}/api/analyze?separate_vocals=${separateVocals}`;
      const res = await fetch(endpoint, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(text || `서버 오류 (${res.status})`);
      }

      const data = (await res.json()) as SongAnalysisResponse;
      onSongLoaded(data);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "오디오 분석 중 오류가 발생했습니다.";
      setError(
        analysisMode === "browser"
          ? `브라우저 오디오 디코딩/분석 실패: ${msg}`
          : `${msg} — FastAPI 서버가 실행 중인지 확인하거나 '브라우저 직접 분석' 모드를 사용하세요.`
      );
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-medium text-indigo-300">
            현재 선택된 곡
          </div>
          <div className="text-base font-bold text-white">
            {currentSongTitle}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Analysis mode toggle */}
          <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950/70 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setAnalysisMode("browser")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition ${
                analysisMode === "browser"
                  ? "bg-indigo-500 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              보컬 파일 직접 분석
            </button>
            <button
              type="button"
              onClick={() => setAnalysisMode("server")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition ${
                analysisMode === "server"
                  ? "bg-indigo-500 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Server className="h-3.5 w-3.5" />
              외부 서버 (TODO)
            </button>
          </div>

          {analysisMode === "server" && (
            <>
              <div className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-xs">
                <Server className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={backendUrl}
                  onChange={(e) => onBackendUrlChange(e.target.value)}
                  placeholder="http://localhost:8000"
                  className="w-40 bg-transparent font-mono text-slate-200 outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-1.5 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={separateVocals}
                  onChange={(e) => setSeparateVocals(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-800 text-indigo-500"
                />
                <span>Demucs 보컬 분리</span>
              </label>
            </>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".mp3,.wav,.m4a,.flac,.ogg"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
          >
            {isUploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Upload className="h-3.5 w-3.5" />
            )}
            {isUploading
              ? "피치 분석 중..."
              : analysisMode === "browser"
                ? "보컬 음원 업로드 (.mp3/.wav)"
                : "음원 업로드 (.mp3/.wav)"}
          </button>

          <button
            onClick={onUseDemo}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500/20 px-3.5 py-2 text-xs font-semibold text-indigo-300 ring-1 ring-indigo-500/40 transition hover:bg-indigo-500/30"
          >
            <Sparkles className="h-3.5 w-3.5" />
            데모 곡
          </button>
        </div>
      </div>

      {analysisMode === "browser" && (
        <p className="mt-2 text-[11px] text-slate-400">
          MR이 제거된 순수 보컬 파일(.mp3, .wav)을 업로드하면 서버 전송 없이
          브라우저에서 즉시 10ms 피치 및 기교를 분석합니다.
        </p>
      )}

      {error && (
        <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {error}
        </div>
      )}
    </div>
  );
}
