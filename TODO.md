# TODO

## Vocal Separation & Backend Integration

- [ ] **Demucs 보컬/MR 자동 분리 연동**
  - 현재는 사용자가 분리된 순수 보컬 파일(`.mp3`, `.wav`)을 업로드하면 브라우저(`lib/clientAudioAnalyzer.ts`)에서 직접 10ms 피치 및 기교(`vibrato`, `falling`, `bending`)를 분석합니다.
  - 추후 원곡(MR 포함 음원) 업로드를 지원할 때 [backend/main.py](backend/main.py)와 [backend/Dockerfile](backend/Dockerfile)을 GPU 서버리스(Modal/RunPod) 또는 OCI A1(ARM64 24GB RAM) / Hugging Face PRO Space에 배포하고 `NEXT_PUBLIC_BACKEND_URL`로 연결합니다.
- [ ] **Web Worker 기반 대용량 오디오 분석 오프로드**
  - 긴 곡(4~5분 이상) 업로드 시 UI 블로킹을 줄이기 위해 `analyzeVocalFileInBrowser` 연산을 Web Worker로 분리합니다.
