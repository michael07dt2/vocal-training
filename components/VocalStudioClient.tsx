"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Mic2 } from "lucide-react";
import { CalibrationPanel } from "@/components/CalibrationPanel";
import { ScoreReport } from "@/components/ScoreReport";
import { UploadPanel } from "@/components/UploadPanel";
import { VocalCanvasPlayer } from "@/components/VocalCanvasPlayer";
import { useAudioEngine } from "@/hooks/useAudioEngine";
import { createDemoSong } from "@/lib/demoSong";
import { computeVocalScore } from "@/lib/pitchUtils";
import {
  DEFAULT_CALIBRATION,
  loadCalibrationSettings,
  loadSavedBackendUrl,
  saveBackendUrl,
  saveCalibrationSettings,
} from "@/lib/storage";
import type {
  AudioCalibrationSettings,
  SongAnalysisResponse,
  UserPitchPoint,
  VocalScoreBreakdown,
} from "@/types/vocal";

interface VocalStudioClientProps {
  initialDemo: SongAnalysisResponse;
  defaultBackendUrl: string;
}

export function VocalStudioClient({
  initialDemo,
  defaultBackendUrl,
}: VocalStudioClientProps) {
  const [song, setSong] = useState<SongAnalysisResponse>(initialDemo);
  const [backendUrl, setBackendUrl] = useState(defaultBackendUrl);
  const [scoreReport, setScoreReport] = useState<VocalScoreBreakdown | null>(
    null
  );
  const [calibration, setCalibration] =
    useState<AudioCalibrationSettings>(DEFAULT_CALIBRATION);

  // Restore saved calibration & backend URL after hydration
  useEffect(() => {
    const id = window.setTimeout(() => {
      setCalibration(loadCalibrationSettings());
      setBackendUrl(loadSavedBackendUrl(defaultBackendUrl));
    }, 0);
    return () => window.clearTimeout(id);
  }, [defaultBackendUrl]);

  const handleCalibrationChange = useCallback(
    (next: AudioCalibrationSettings) => {
      setCalibration(next);
      saveCalibrationSettings(next);
    },
    []
  );

  const handleBackendUrlChange = useCallback((url: string) => {
    setBackendUrl(url);
    saveBackendUrl(url);
  }, []);

  const {
    isPlaying,
    isLoadingAudio,
    micError,
    userRecordingUrl,
    startSession,
    stopSession,
    playSegment,
    getCurrentTime,
    samplePitch,
  } = useAudioEngine({
    song,
    backendBaseUrl: backendUrl,
    calibration,
  });

  const handleSongLoaded = useCallback(
    (nextSong: SongAnalysisResponse) => {
      stopSession();
      setScoreReport(null);
      setSong(nextSong);
    },
    [stopSession]
  );

  const handleUseDemo = useCallback(() => {
    stopSession();
    setScoreReport(null);
    setSong(createDemoSong());
  }, [stopSession]);

  const handleStart = useCallback(async () => {
    setScoreReport(null);
    return startSession();
  }, [startSession]);

  const handleSessionComplete = useCallback(
    (points: UserPitchPoint[], maxCombo: number) => {
      const report = computeVocalScore(
        song.frames,
        points,
        calibration.octaveCorrection,
        maxCombo
      );
      setScoreReport(report);
    },
    [song.frames, calibration.octaveCorrection]
  );

  return (
    <main className="min-h-screen text-slate-100">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-3 py-3 sm:gap-4 sm:px-6 sm:py-4 lg:px-8">
        {/* Top Studio Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-1">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 text-white shadow-lg shadow-indigo-500/25">
              <Mic2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-white">
                  Vocal Studio
                </h1>
                <span className="rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-indigo-300 ring-1 ring-indigo-500/30">
                  Perfect Score
                </span>
              </div>
              <p className="text-xs text-slate-400">
                실시간 60fps 피치 트래킹 · 바이브레이션 · 폴링 · 박자 정밀 채점
              </p>
            </div>
          </div>
        </header>

        {/* Upload / Favorites / Song Selector */}
        <UploadPanel
          currentSong={song}
          backendUrl={backendUrl}
          onBackendUrlChange={handleBackendUrlChange}
          onSongLoaded={handleSongLoaded}
          onUseDemo={handleUseDemo}
        />

        {/* Core 60fps Piano Roll Canvas Player */}
        <VocalCanvasPlayer
          song={song}
          calibration={calibration}
          isPlaying={isPlaying}
          isLoadingAudio={isLoadingAudio}
          micError={micError}
          getCurrentTime={getCurrentTime}
          samplePitch={samplePitch}
          onStart={handleStart}
          onStop={stopSession}
          onSessionComplete={handleSessionComplete}
        />

        {/* Audio Sync & Mix Calibration */}
        <CalibrationPanel
          calibration={calibration}
          onChange={handleCalibrationChange}
        />

        {/* Post-Song Score Report & Highlight Replay */}
        {scoreReport && (
          <ScoreReport
            score={scoreReport}
            userRecordingUrl={userRecordingUrl}
            onReplaySegment={playSegment}
            onRetry={handleStart}
          />
        )}
      </div>
    </main>
  );
}
