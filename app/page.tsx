"use client";

import React, { useCallback, useMemo, useState } from "react";
import { Mic2 } from "lucide-react";
import { CalibrationPanel } from "@/components/CalibrationPanel";
import { ScoreReport } from "@/components/ScoreReport";
import { UploadPanel } from "@/components/UploadPanel";
import { VocalCanvasPlayer } from "@/components/VocalCanvasPlayer";
import { useAudioEngine } from "@/hooks/useAudioEngine";
import { createDemoSong } from "@/lib/demoSong";
import { computeVocalScore } from "@/lib/pitchUtils";
import type {
  AudioCalibrationSettings,
  SongAnalysisResponse,
  UserPitchPoint,
  VocalScoreBreakdown,
} from "@/types/vocal";

export default function VocalStudioPage() {
  const initialDemo = useMemo(() => createDemoSong(), []);
  const [song, setSong] = useState<SongAnalysisResponse>(initialDemo);
  const [backendUrl, setBackendUrl] = useState(
    process.env.NEXT_PUBLIC_BACKEND_URL ?? "http://localhost:8000"
  );
  const [scoreReport, setScoreReport] = useState<VocalScoreBreakdown | null>(
    null
  );

  const [calibration, setCalibration] = useState<AudioCalibrationSettings>({
    micDelayMs: 0,
    octaveCorrection: true,
    mrVolume: 0.75,
    vocalGuideVolume: 0.45,
  });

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
    <main className="min-h-screen bg-[#050811] text-slate-100">
      <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 lg:px-8">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-sky-500 text-white shadow-lg shadow-indigo-500/25">
              <Mic2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">
                Vocal Studio · 퍼펙트 스코어
              </h1>
              <p className="text-xs text-slate-400">
                실시간 60fps 피치 트래킹 · 바이브레이션/폴링/박자 정밀 채점
              </p>
            </div>
          </div>
        </header>

        {/* Upload / Song Selector */}
        <UploadPanel
          currentSongTitle={song.title}
          backendUrl={backendUrl}
          onBackendUrlChange={setBackendUrl}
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
          onChange={setCalibration}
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
