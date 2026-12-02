---
title: Vocal Training API
emoji: 🎤
colorFrom: indigo
colorTo: sky
sdk: docker
app_port: 7860
pinned: false
---

# Vocal Training Backend (FastAPI)

Audio preprocessing server that separates vocals from accompaniment (`demucs`) and extracts 10ms (`0.01s`) pitch & technique metadata (`librosa` / `crepe`).

## Setup

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## Run Server

```bash
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

## API Endpoints

- `GET /health`: Health check
- `POST /api/analyze`: Upload `.mp3` or `.wav` file and receive 10ms `PitchFrame` JSON plus separated stem URLs (`/stems/{songId}/vocals.wav`, `/stems/{songId}/mr.wav`)
