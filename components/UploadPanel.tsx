"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Upload,
  Sparkles,
  Loader2,
  Server,
  Cpu,
  Star,
  Trash2,
} from "lucide-react";
import { analyzeVocalFileInBrowser } from "@/lib/clientAudioAnalyzer";
import {
  deleteFavoriteSong,
  listFavoriteSongs,
  loadFavoriteSong,
  saveFavoriteSong,
  type FavoriteSongSummary,
} from "@/lib/storage";
import type { SongAnalysisResponse } from "@/types/vocal";

const KAKERA_SONG_ID = "preset-kakera-vocals";

interface UploadPanelProps {
  currentSong: SongAnalysisResponse;
  backendUrl: string;
  onBackendUrlChange: (url: string) => void;
  onSongLoaded: (song: SongAnalysisResponse) => void;
  onUseDemo: () => void;
}

export function UploadPanel({
  currentSong,
  backendUrl,
  onBackendUrlChange,
  onSongLoaded,
  onUseDemo,
}: UploadPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastBlobRef = useRef<{ songId: string; blob: Blob } | null>(null);

  const [analysisMode, setAnalysisMode] = useState<"browser" | "server">(
    "browser"
  );
  const [separateVocals, setSeparateVocals] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [favorites, setFavorites] = useState<FavoriteSongSummary[]>([]);

  const refreshFavorites = async () => {
    const items = await listFavoriteSongs();
    setFavorites(items);
  };

  useEffect(() => {
    let cancelled = false;
    void listFavoriteSongs().then((items) => {
      if (!cancelled) setFavorites(items);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const isCurrentFavorite = favorites.some(
    (f) => f.songId === currentSong.songId
  );
  const canFavoriteCurrent = currentSong.songId !== "demo-vocal-etude";

  const handleToggleFavorite = async () => {
    if (!canFavoriteCurrent) return;
    if (isCurrentFavorite) {
      await deleteFavoriteSong(currentSong.songId);
    } else {
      const blob =
        lastBlobRef.current?.songId === currentSong.songId
          ? lastBlobRef.current.blob
          : undefined;
      await saveFavoriteSong(currentSong, blob);
    }
    await refreshFavorites();
  };

  const handleSelectFavorite = async (songId: string) => {
    setError(null);
    setIsUploading(true);
    try {
      const loaded = await loadFavoriteSong(songId);
      if (loaded) {
        onSongLoaded(loaded);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "즐겨찾기 곡을 불러오지 못했습니다."
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteFavorite = async (
    e: React.MouseEvent,
    songId: string
  ) => {
    e.stopPropagation();
    await deleteFavoriteSong(songId);
    await refreshFavorites();
  };

  const handleLoadKakeraPreset = async () => {
    setError(null);
    setIsUploading(true);
    try {
      // Check IndexedDB cache first for instant load
      const cached = await loadFavoriteSong(KAKERA_SONG_ID);
      if (cached) {
        onSongLoaded(cached);
        return;
      }

      const res = await fetch("/audio/kakera-vocals.mp3");
      if (!res.ok) {
        throw new Error(`프리셋 오디오 로드 실패 (${res.status})`);
      }
      const blob = await res.blob();
      const analyzed = await analyzeVocalFileInBrowser(blob, "Kakera (Vocals)");
      const presetSong: SongAnalysisResponse = {
        ...analyzed,
        songId: KAKERA_SONG_ID,
        title: "Kakera (Vocals)",
      };
      lastBlobRef.current = { songId: KAKERA_SONG_ID, blob };
      await saveFavoriteSong(presetSong, blob);
      await refreshFavorites();
      onSongLoaded(presetSong);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Kakera 프리셋을 불러오지 못했습니다."
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);
    setIsUploading(true);

    try {
      if (analysisMode === "browser") {
        const data = await analyzeVocalFileInBrowser(file, file.name);
        lastBlobRef.current = { songId: data.songId, blob: file };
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
          : `${msg} — FastAPI 서버가 실행 중인지 확인하거나 '보컬 파일 직접 분석' 모드를 사용하세요.`
      );
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div>
            <div className="text-xs font-medium text-indigo-300">
              현재 선택된 곡
            </div>
            <div className="text-base font-bold text-white">
              {currentSong.title}
            </div>
          </div>

          {canFavoriteCurrent && (
            <button
              type="button"
              onClick={handleToggleFavorite}
              title={isCurrentFavorite ? "즐겨찾기 해제" : "즐겨찾기에 저장"}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition ${
                isCurrentFavorite
                  ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/40"
                  : "bg-slate-800 text-slate-400 hover:text-amber-300"
              }`}
            >
              <Star
                className={`h-3.5 w-3.5 ${isCurrentFavorite ? "fill-amber-400" : ""}`}
              />
              {isCurrentFavorite ? "저장됨" : "즐겨찾기"}
            </button>
          )}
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
            {isUploading ? "피치 분석 중..." : "보컬 음원 업로드"}
          </button>

          <button
            onClick={handleLoadKakeraPreset}
            disabled={isUploading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 px-3.5 py-2 text-xs font-semibold text-amber-300 ring-1 ring-amber-400/40 transition hover:bg-amber-500/30 disabled:opacity-50"
          >
            <Star className="h-3.5 w-3.5 fill-amber-400" />
            Kakera (Vocals)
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

      {/* Saved Favorites Strip */}
      {favorites.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
          <span className="text-[11px] font-medium text-slate-400">
            즐겨찾기:
          </span>
          {favorites.map((fav) => {
            const active = fav.songId === currentSong.songId;
            return (
              <div
                key={fav.songId}
                onClick={() => handleSelectFavorite(fav.songId)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    void handleSelectFavorite(fav.songId);
                  }
                }}
                className={`group inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs transition ${
                  active
                    ? "bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50"
                    : "bg-slate-950/70 text-slate-300 ring-1 ring-slate-800 hover:bg-slate-800"
                }`}
              >
                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                <span>{fav.title}</span>
                <span className="font-mono text-[10px] text-slate-500">
                  {Math.round(fav.duration)}s
                </span>
                <button
                  type="button"
                  onClick={(e) => handleDeleteFavorite(e, fav.songId)}
                  aria-label={`${fav.title} 삭제`}
                  className="ml-0.5 rounded p-0.5 text-slate-500 opacity-70 hover:text-rose-400 hover:opacity-100"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {analysisMode === "browser" && (
        <p className="mt-2 text-[11px] text-slate-400">
          MR이 제거된 순수 보컬 파일(.mp3, .wav, .flac)을 업로드하거나 상단{" "}
          <strong className="text-amber-300">Kakera (Vocals)</strong> 프리셋을
          바로 불러올 수 있습니다. 즐겨찾기에 저장된 곡과 오디오 설정은
          브라우저에 자동 기억됩니다.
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
