import type {
  AudioCalibrationSettings,
  PitchFrame,
  SongAnalysisResponse,
} from "@/types/vocal";

const CALIBRATION_KEY = "vocal-studio:calibration:v1";
const BACKEND_URL_KEY = "vocal-studio:backend-url:v1";
const DB_NAME = "vocal-studio-db";
const DB_VERSION = 1;
const STORE_NAME = "favorites";

export interface FavoriteSongSummary {
  songId: string;
  title: string;
  duration: number;
  createdAt: number;
}

interface StoredFavoriteRecord extends FavoriteSongSummary {
  sampleRate?: number;
  frames: PitchFrame[];
  audioBlob?: Blob;
}

export const DEFAULT_CALIBRATION: AudioCalibrationSettings = {
  micDelayMs: 0,
  octaveCorrection: true,
  mrVolume: 0.75,
  vocalGuideVolume: 0.45,
};

export function loadCalibrationSettings(): AudioCalibrationSettings {
  if (typeof window === "undefined") return DEFAULT_CALIBRATION;
  try {
    const raw = window.localStorage.getItem(CALIBRATION_KEY);
    if (!raw) return DEFAULT_CALIBRATION;
    const parsed = JSON.parse(raw) as Partial<AudioCalibrationSettings>;
    return {
      micDelayMs:
        typeof parsed.micDelayMs === "number"
          ? parsed.micDelayMs
          : DEFAULT_CALIBRATION.micDelayMs,
      octaveCorrection:
        typeof parsed.octaveCorrection === "boolean"
          ? parsed.octaveCorrection
          : DEFAULT_CALIBRATION.octaveCorrection,
      mrVolume:
        typeof parsed.mrVolume === "number"
          ? parsed.mrVolume
          : DEFAULT_CALIBRATION.mrVolume,
      vocalGuideVolume:
        typeof parsed.vocalGuideVolume === "number"
          ? parsed.vocalGuideVolume
          : DEFAULT_CALIBRATION.vocalGuideVolume,
    };
  } catch {
    return DEFAULT_CALIBRATION;
  }
}

export function saveCalibrationSettings(
  settings: AudioCalibrationSettings
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CALIBRATION_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

export function loadSavedBackendUrl(fallback: string): string {
  if (typeof window === "undefined") return fallback;
  try {
    return window.localStorage.getItem(BACKEND_URL_KEY) || fallback;
  } catch {
    return fallback;
  }
}

export function saveBackendUrl(url: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(BACKEND_URL_KEY, url);
  } catch {
    // ignore
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "songId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveFavoriteSong(
  song: SongAnalysisResponse,
  audioBlob?: Blob
): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const record: StoredFavoriteRecord = {
      songId: song.songId,
      title: song.title,
      duration: song.duration,
      sampleRate: song.sampleRate,
      frames: song.frames,
      audioBlob,
      createdAt: Date.now(),
    };
    store.put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export async function listFavoriteSongs(): Promise<FavoriteSongSummary[]> {
  if (typeof indexedDB === "undefined") return [];
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const rows = (req.result as StoredFavoriteRecord[])
          .map(({ songId, title, duration, createdAt }) => ({
            songId,
            title,
            duration,
            createdAt,
          }))
          .sort((a, b) => b.createdAt - a.createdAt);
        resolve(rows);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return [];
  }
}

export async function loadFavoriteSong(
  songId: string
): Promise<SongAnalysisResponse | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const req = tx.objectStore(STORE_NAME).get(songId);
    req.onsuccess = () => {
      db.close();
      const rec = req.result as StoredFavoriteRecord | undefined;
      if (!rec) {
        resolve(null);
        return;
      }
      const vocalUrl = rec.audioBlob
        ? URL.createObjectURL(rec.audioBlob)
        : undefined;
      resolve({
        songId: rec.songId,
        title: rec.title,
        duration: rec.duration,
        sampleRate: rec.sampleRate,
        frames: rec.frames,
        vocalUrl,
      });
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

export async function deleteFavoriteSong(songId: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(songId);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}
