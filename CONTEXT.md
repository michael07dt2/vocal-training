# Vocal Studio Project Context

웹 기반 실시간 보컬 트레이닝 & 퍼펙트 스코어 애플리케이션(`vocal-training`)의 현재 아키텍처, 배포 상태, 구현 세부 사항을 정리한 문서입니다.

## 1. 배포 및 저장소

- **GitHub:** [michael07dt2/vocal-training](https://github.com/michael07dt2/vocal-training) (`main`)
- **Production URL:** [vocal-training-six.vercel.app](https://vocal-training-six.vercel.app/)
- **Hosting:** Vercel (`Next.js 16.4.6` + `Partial Prerender` SSR + `@vercel/analytics` + `@vercel/speed-insights` + `botid`)

## 2. 기술 스택 및 아키텍처

- **Frontend / SSR:** Next.js App Router, React 19, TypeScript, Tailwind CSS v4, HTML5 Canvas (60fps)
- **Web Audio & Pitch Detection:** Web Audio API (`AudioContext`, `BiquadFilterNode`, `AnalyserNode`, `MediaRecorder`), `pitchy` (MPM/YIN 기반 피치 검출)
- **Persistence:** `IndexedDB` (`vocal-studio-db` — 즐겨찾기 곡·오디오 Blob 저장), `localStorage` (마이크 딜레이·옥타브 보정·볼륨·백엔드 URL 기억)
- **Backend (보관/TODO):** Python FastAPI (`demucs` + `librosa`), 현재는 순수 보컬 파일 업로드 시 브라우저 자체 분석을 기본으로 사용

## 3. 주요 파일 구성

| 영역 | 파일 | 역할 |
| --- | --- | --- |
| SSR 엔트리 | `app/page.tsx` | `connection()` + `<Suspense>` 기반 동적 Server Component |
| 전역 레이아웃 | `app/layout.tsx` | `BotIdClient`, `Analytics`, `SpeedInsights` 및 메타데이터 설정 |
| 스타일 시스템 | `app/globals.css` | 다크 DAW 스튜디오 디자인 토큰, `.studio-panel`, `.studio-slider` |
| 설정 | `next.config.ts` | `withBotId` 래핑, `cacheComponents: true` |
| 메인 클라이언트 | `components/VocalStudioClient.tsx` | 상태 관리, `localStorage` 설정 복원/저장, 오디오 엔진 연결 |
| 60fps 캔버스 | `components/VocalCanvasPlayer.tsx` | 피아노 롤 레인, 동적 음역대, ±40 Cent 파티클, 마이크 레벨 바 |
| 트랙/즐겨찾기 | `components/UploadPanel.tsx` | 로컬 보컬 파일 분석, `Kakera (Vocals)` 프리셋, IndexedDB 즐겨찾기 |
| 싱크/믹서 | `components/CalibrationPanel.tsx` | 마이크 입력 딜레이(`-300ms ~ +300ms`), 옥타브 보정, MR/가이드 볼륨 |
| 결과 리포트 | `components/ScoreReport.tsx` | 100점 총점, 5축 SVG 레이더 차트, 오차 하이라이트 다시 듣기 |
| 오디오 엔진 | `hooks/useAudioEngine.ts` | `65Hz~4000Hz` 대역 필터, `clarityThreshold=0.60`, RMS 게이트(`0.0015`) |
| 브라우저 분석기 | `lib/clientAudioAnalyzer.ts` | 10ms 피치 추출, 옥타브 플립 보정, 80ms 갭 보간, 기교 태깅 |
| 채점 유틸 | `lib/pitchUtils.ts` | Cent 오차(±12 보정), 4~7Hz 바이브레이션, 폴링/벤딩, Onset 채점 |
| 저장소 유틸 | `lib/storage.ts` | `localStorage` 설정 및 `IndexedDB` 즐겨찾기 CRUD |
| 프리셋 자산 | `public/audio/kakera-vocals.mp3` | 내장 `Kakera (Vocals)` 128kbps 모노 MP3 (2.2MB) |

## 4. 백엔드 & 인프라 결정 사항

- **서버리스 전환 이유:** 보유 중인 `qed-oci`(498 MiB RAM)와 `qed-gcp`(953 MiB RAM)는 `demucs`/`torch` 실행 메모리가 부족하고, Hugging Face Docker Space는 무료 계정에서 `402 Payment Required`로 제한되어 브라우저 직접 피치 분석 방식을 기본 채택함.
- **남은 작업:** [TODO.md](TODO.md) 참조 (`demucs` 보컬/MR 자동 분리 서버 연동 및 Web Worker 오프로드).
