"""
FastAPI Backend for Real-Time Vocal Training & Perfect Score App.

Features:
- Accepts .mp3 / .wav uploads
- Separates vocals and MR accompaniment using Demucs (htdemucs --two-stems=vocals)
- Extracts 10ms (0.01s) pitch frames (Hz -> MIDI) via CREPE or librosa.pyin
- Tags vocal techniques: normal, vibrato (4-7Hz), falling, bending
- Serves separated audio stems for synchronized frontend playback
"""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
import uuid
from pathlib import Path
from typing import Literal, Optional

import librosa
import numpy as np
import soundfile as sf
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("vocal-backend")

BASE_DIR = Path(__file__).resolve().parent
WORK_DIR = BASE_DIR / "workspace"
STEMS_DIR = WORK_DIR / "stems"
UPLOADS_DIR = WORK_DIR / "uploads"

STEMS_DIR.mkdir(parents=True, exist_ok=True)
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(
    title="Vocal Training Pitch & Technique Analyzer",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/stems", StaticFiles(directory=str(STEMS_DIR)), name="stems")

TechniqueType = Literal["normal", "vibrato", "falling", "bending"]


class PitchFrame(BaseModel):
    timestamp: float
    midi: Optional[float]
    technique: TechniqueType


class SongAnalysisResponse(BaseModel):
    songId: str
    title: str
    duration: float
    sampleRate: int
    frames: list[PitchFrame]
    vocalUrl: Optional[str] = None
    mrUrl: Optional[str] = None


def hz_to_midi(hz: float) -> float:
    return float(69.0 + 12.0 * np.log2(hz / 440.0))


def separate_with_demucs(input_path: Path, song_dir: Path) -> tuple[Path, Optional[Path]]:
    """
    Run demucs two-stems vocal separation.
    Returns (vocal_path, mr_path). Falls back to original audio if demucs is unavailable.
    """
    demucs_out = song_dir / "demucs_tmp"
    demucs_out.mkdir(parents=True, exist_ok=True)

    cmd = [
        "demucs",
        "--two-stems=vocals",
        "-n",
        "htdemucs",
        "-o",
        str(demucs_out),
        str(input_path),
    ]

    try:
        logger.info("Running Demucs: %s", " ".join(cmd))
        subprocess.run(cmd, check=True, capture_output=True, text=True)
        # Demucs outputs to <out>/htdemucs/<stem_name>/{vocals,no_vocals}.wav
        track_name = input_path.stem
        model_dir = demucs_out / "htdemucs" / track_name
        vocals_src = model_dir / "vocals.wav"
        mr_src = model_dir / "no_vocals.wav"

        if vocals_src.exists() and mr_src.exists():
            vocals_dst = song_dir / "vocals.wav"
            mr_dst = song_dir / "mr.wav"
            shutil.move(str(vocals_src), str(vocals_dst))
            shutil.move(str(mr_src), str(mr_dst))
            shutil.rmtree(demucs_out, ignore_errors=True)
            return vocals_dst, mr_dst
    except FileNotFoundError:
        logger.warning("Demucs CLI not found; falling back to original audio.")
    except subprocess.CalledProcessError as exc:
        logger.warning("Demucs failed (%s); falling back to original audio.", exc.stderr)

    # Fallback: convert/copy input to vocals.wav
    fallback_vocal = song_dir / "vocals.wav"
    y, sr = librosa.load(str(input_path), sr=22050, mono=True)
    sf.write(str(fallback_vocal), y, sr)
    return fallback_vocal, None


def extract_pitch_10ms(
    vocal_path: Path,
    use_crepe: bool = False,
) -> tuple[np.ndarray, np.ndarray, int, float]:
    """
    Extract pitch at strict 10ms (0.01s) intervals.
    Returns (timestamps, midi_values_with_nan, sample_rate, duration).
    """
    y, sr = librosa.load(str(vocal_path), sr=16000 if use_crepe else 22050, mono=True)
    duration = float(librosa.get_duration(y=y, sr=sr))
    hop_length = int(round(sr * 0.01))  # 10ms hop

    if use_crepe:
        try:
            import crepe  # type: ignore

            time, frequency, confidence, _ = crepe.predict(
                y, sr, viterbi=True, step_size=10, verbose=0
            )
            f0 = np.where(confidence >= 0.5, frequency, np.nan)
            midi = np.where(np.isnan(f0), np.nan, 69.0 + 12.0 * np.log2(np.maximum(f0, 1e-6) / 440.0))
            return time, midi, sr, duration
        except ImportError:
            logger.warning("CREPE not installed; using librosa.pyin instead.")

    f0, voiced_flag, voiced_probs = librosa.pyin(
        y,
        fmin=float(librosa.note_to_hz("C2")),
        fmax=float(librosa.note_to_hz("C6")),
        sr=sr,
        hop_length=hop_length,
        frame_length=2048,
    )

    times = librosa.frames_to_time(np.arange(len(f0)), sr=sr, hop_length=hop_length)
    valid = voiced_flag & (voiced_probs >= 0.45) & ~np.isnan(f0) & (f0 > 0)
    midi = np.full_like(f0, np.nan, dtype=np.float64)
    midi[valid] = 69.0 + 12.0 * np.log2(f0[valid] / 440.0)
    return times, midi, sr, duration


def tag_techniques(times: np.ndarray, midi: np.ndarray) -> list[TechniqueType]:
    """
    Classify each 10ms frame into: normal, vibrato, falling, or bending.
    """
    n = len(midi)
    techniques: list[TechniqueType] = ["normal"] * n

    # Find contiguous voiced segments
    i = 0
    while i < n:
        if np.isnan(midi[i]):
            i += 1
            continue
        start = i
        while i < n and not np.isnan(midi[i]):
            i += 1
        end = i  # exclusive
        seg_len = end - start

        if seg_len < 10:
            continue

        seg_midi = midi[start:end]
        seg_times = times[start:end]

        # 1. Vibrato detection on rolling 0.40s (40-frame) windows
        win = 40
        if seg_len >= win:
            for offset in range(0, seg_len - win + 1, 5):
                sub_m = seg_midi[offset : offset + win]
                sub_t = seg_times[offset : offset + win]
                dur = float(sub_t[-1] - sub_t[0])
                if dur <= 0.2:
                    continue
                # Detrend linearly to isolate oscillation
                coeffs = np.polyfit(sub_t - sub_t[0], sub_m, 1)
                trend = np.polyval(coeffs, sub_t - sub_t[0])
                detrended = sub_m - trend
                amp = float(np.max(np.abs(detrended)))
                if 0.12 <= amp <= 2.5:
                    crossings = int(np.sum(np.diff(np.signbit(detrended))))
                    osc_hz = crossings / (2.0 * dur)
                    if 4.0 <= osc_hz <= 7.0:
                        for idx in range(start + offset, start + offset + win):
                            techniques[idx] = "vibrato"

        # 2. Bending detection at note attack (first 25 frames / 250ms)
        attack_len = min(25, seg_len // 2)
        if attack_len >= 8:
            t_atk = seg_times[:attack_len] - seg_times[0]
            slope_atk = float(np.polyfit(t_atk, seg_midi[:attack_len], 1)[0])
            if slope_atk > 2.2:
                for idx in range(start, start + attack_len):
                    if techniques[idx] == "normal":
                        techniques[idx] = "bending"

        # 3. Falling detection at note tail (last 30 frames / 300ms)
        tail_len = min(30, seg_len // 2)
        if tail_len >= 8:
            t_tail = seg_times[-tail_len:] - seg_times[-tail_len]
            slope_tail = float(np.polyfit(t_tail, seg_midi[-tail_len:], 1)[0])
            if slope_tail < -2.2:
                for idx in range(end - tail_len, end):
                    if techniques[idx] == "normal":
                        techniques[idx] = "falling"

    return techniques


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/analyze", response_model=SongAnalysisResponse)
async def analyze_audio(
    file: UploadFile = File(...),
    separate_vocals: bool = Query(default=True, description="Separate vocals using Demucs"),
    use_crepe: bool = Query(default=False, description="Use CREPE instead of librosa.pyin"),
) -> SongAnalysisResponse:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename.")

    ext = Path(file.filename).suffix.lower()
    if ext not in {".mp3", ".wav", ".m4a", ".flac", ".ogg"}:
        raise HTTPException(
            status_code=400,
            detail="Unsupported audio format. Please upload .mp3 or .wav.",
        )

    song_id = uuid.uuid4().hex[:12]
    upload_path = UPLOADS_DIR / f"{song_id}{ext}"
    song_dir = STEMS_DIR / song_id
    song_dir.mkdir(parents=True, exist_ok=True)

    with open(upload_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    if separate_vocals:
        vocal_path, mr_path = separate_with_demucs(upload_path, song_dir)
    else:
        vocal_path = song_dir / "vocals.wav"
        y, sr = librosa.load(str(upload_path), sr=22050, mono=True)
        sf.write(str(vocal_path), y, sr)
        mr_path = None

    times, midi_arr, sr, duration = extract_pitch_10ms(vocal_path, use_crepe=use_crepe)
    techniques = tag_techniques(times, midi_arr)

    frames: list[PitchFrame] = []
    for t, m, tech in zip(times, midi_arr, techniques):
        frames.append(
            PitchFrame(
                timestamp=round(float(t), 2),
                midi=None if np.isnan(m) else round(float(m), 2),
                technique=tech,
            )
        )

    return SongAnalysisResponse(
        songId=song_id,
        title=Path(file.filename).stem,
        duration=round(duration, 2),
        sampleRate=sr,
        frames=frames,
        vocalUrl=f"/stems/{song_id}/vocals.wav",
        mrUrl=f"/stems/{song_id}/mr.wav" if mr_path else None,
    )


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", "8000"))
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=True)
