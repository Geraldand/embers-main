// src/utils.ts
import OBR from "@owlbear-rodeo/sdk";
import { log_error } from "./logging";

const MASTER_VOLUME_STORAGE_KEY = "eu.armindo.embers/master-sound-volume";
const DEFAULT_MASTER_VOLUME = 0.35;

export function safeJsonParse<T>(jsonString: string | null, fallback: T): T {
    if (!jsonString) return fallback;
    try {
        return JSON.parse(jsonString) as T;
    } catch {
        return fallback;
    }
}

export function getMasterSoundVolume(): number {
    try {
        const raw = localStorage.getItem(MASTER_VOLUME_STORAGE_KEY);
        if (raw == null) return DEFAULT_MASTER_VOLUME;
        const parsed = parseFloat(raw);
        if (!Number.isFinite(parsed)) return DEFAULT_MASTER_VOLUME;
        return Math.max(0, Math.min(1, parsed));
    } catch {
        return DEFAULT_MASTER_VOLUME;
    }
}

export function setMasterSoundVolume(volume: number): number {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : DEFAULT_MASTER_VOLUME));
    try {
        localStorage.setItem(MASTER_VOLUME_STORAGE_KEY, clamped.toFixed(2));
    } catch {
        // Ignore storage write errors
    }
    return clamped;
}

// Global audio unlocker and cached UI click sound
let isAudioUnlocked = false;
let clickAudio: HTMLAudioElement | null = null;

function getClickAudio(): HTMLAudioElement {
    if (!clickAudio) {
        clickAudio = new Audio("/click.mp3");
        clickAudio.preload = "auto";
        clickAudio.volume = 0.1;
    }
    return clickAudio;
}

export function playClickSound() {
    try {
        const audio = getClickAudio();
        audio.volume = Math.min(0.15, 0.25 * getMasterSoundVolume());
        audio.currentTime = 0;
        audio.play().catch(() => {});
    } catch {
        // Ignore playback errors
    }
}

export function unlockAudio() {
    if (isAudioUnlocked) return;
    getClickAudio().load();
    const audio = new Audio(
        "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA"
    );
    audio.volume = 0;
    audio
        .play()
        .then(() => {
            isAudioUnlocked = true;
        })
        .catch(() => {});
    document.removeEventListener("pointerdown", unlockAudio);
}

export function setupAudioUnlock() {
    document.addEventListener("pointerdown", unlockAudio);
}

export interface SizedItem {
    image?: {
        width: number;
        height: number;
    };
    scale: {
        x: number;
        y: number;
    };
    grid?: {
        dpi: number;
    };
}

export type EasingFunction = "LINEAR" | "EASE_IN" | "EASE_OUT" | "EASE_IN_OUT" | "EASE_IN_QUAD";

export function getItemSize(item: SizedItem) {
    const gridFactor =
        item.image && item.grid ? Math.max(item.image.width, item.image.height) / item.grid.dpi : 1;
    const scale = Math.max(item.scale.x, item.scale.y) * gridFactor;
    return scale;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function loadJSONFile(event: React.ChangeEvent<HTMLInputElement>, onComplete: (json: any) => void) {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();

    reader.onload = e => {
        try {
            const content = e.target?.result as string;
            const json = JSON.parse(content);
            onComplete(json);
        } catch (error) {
            OBR.notification.show("解析 JSON 檔案失敗", "ERROR");
            log_error("Error parsing JSON:", error);
        } finally {
            if (event.target) {
                event.target.value = "";
            }
        }
    };

    reader.onerror = () => {
        OBR.notification.show("讀取檔案失敗", "ERROR");
        log_error("Error loading file");
    };

    reader.readAsText(file);
}

export function downloadFileFromString(content: string, filename: string, MIMEType: string = "text/plain") {
    const blob = new Blob([content], { type: MIMEType });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
}

export function setDifference<T>(a: Set<T>, b: Set<T>): Set<T> {
    return new Set([...a].filter(x => !b.has(x)));
}

function linear(t: number): number {
    return t;
}

function inQuad(t: number): number {
    return t * t;
}

function outQuad(t: number): number {
    return 1 - (1 - t) * (1 - t);
}

function inOutQuad(t: number): number {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export function getEasingFunction(name: EasingFunction) {
    let easingFunc = easingFunctions.linear;
    switch (name) {
        case "EASE_IN":
            easingFunc = easingFunctions.inQuad;
            break;
        case "EASE_OUT":
            easingFunc = easingFunctions.outQuad;
            break;
        case "EASE_IN_OUT":
            easingFunc = easingFunctions.inOutQuad;
            break;
    }
    return easingFunc;
}

export function waitMs(ms: number): Promise<void> {
    return new Promise(resolve => {
        setTimeout(resolve, ms);
    });
}

export const easingFunctions = {
    linear,
    inQuad,
    outQuad,
    inOutQuad
};

const soundLastPlayMap = new Map<string, number>();
const preloadedAudioMap = new Map<string, Promise<string>>();
const audioBlobUrlMap = new Map<string, string>();
const soundQueue: (() => Promise<void>)[] = [];
let activeSoundDownloads = 0;
const MAX_CONCURRENT_SOUNDS = 3;

function processSoundQueue() {
    while (activeSoundDownloads < MAX_CONCURRENT_SOUNDS && soundQueue.length > 0) {
        const nextTask = soundQueue.shift();
        if (nextTask) {
            activeSoundDownloads++;
            nextTask().finally(() => {
                activeSoundDownloads--;
                processSoundQueue();
            });
        }
    }
}

export function clearAudioPreloadCache(soundUrl?: string) {
    if (!soundUrl) {
        preloadedAudioMap.clear();
        return;
    }
    const resolved = resolveSoundFullUrl(soundUrl);
    preloadedAudioMap.delete(resolved);
    const oldBlob = audioBlobUrlMap.get(resolved);
    if (oldBlob) {
        URL.revokeObjectURL(oldBlob);
        audioBlobUrlMap.delete(resolved);
    }
}

function resolveSoundFullUrl(soundUrl: string): string {
    const trimmed = soundUrl.trim();
    if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
        return trimmed;
    }
    if (trimmed.startsWith("/")) {
        return `${window.location.origin}${trimmed}`;
    }
    return `${window.location.origin}/sounds/${trimmed}`;
}

// Download sound into an in-memory Blob URL for zero-latency playback and clear cache on failure
export function preloadSound(soundUrl: string, isBackground: boolean = false): Promise<string> {
    if (!soundUrl || soundUrl === "none") {
        return Promise.resolve("");
    }
    const fullUrl = resolveSoundFullUrl(soundUrl);

    const cachedBlobUrl = audioBlobUrlMap.get(fullUrl);
    if (cachedBlobUrl) {
        return Promise.resolve(cachedBlobUrl);
    }

    const existing = preloadedAudioMap.get(fullUrl);
    if (existing) {
        return existing;
    }

    const runFetch = async (): Promise<string> => {
        try {
            const response = await fetch(fullUrl, { mode: "cors", cache: "force-cache" });
            if (!response.ok) {
                preloadedAudioMap.delete(fullUrl);
                console.warn(`[Embers] Audio HTTP ${response.status}:`, fullUrl);
                return fullUrl;
            }
            const blob = await response.blob();
            if (blob.size > 0) {
                const blobUrl = URL.createObjectURL(blob);
                audioBlobUrlMap.set(fullUrl, blobUrl);
                return blobUrl;
            }
        } catch (e) {
            preloadedAudioMap.delete(fullUrl);
            console.warn("[Embers] Audio preload failed:", fullUrl, e);
        }
        return fullUrl;
    };

    const promise = isBackground
        ? new Promise<string>(resolve => {
              soundQueue.push(async () => {
                  const res = await runFetch();
                  resolve(res);
              });
              processSoundQueue();
          })
        : runFetch();

    preloadedAudioMap.set(fullUrl, promise);
    return promise;
}

export async function prepareSpellSound(
    soundUrl: string,
    durationMs?: number,
    playbackRate: number = 1.0,
    volume?: number,
    options?: { clipToDuration?: boolean; skipThrottle?: boolean }
): Promise<(() => void) | null> {
    if (!soundUrl || soundUrl === "none") return null;

    const playableUrl = await preloadSound(soundUrl, false);
    if (!playableUrl) return null;

    const audio = new Audio(playableUrl);
    if (!playableUrl.startsWith("blob:") && !playableUrl.startsWith("data:")) {
        audio.crossOrigin = "anonymous";
    }
    audio.preload = "auto";
    audio.playbackRate = playbackRate;

    const masterVol = getMasterSoundVolume();
    // Apply master volume scaling to avoid loud raw MP3 clipping
    const trackVol = volume !== undefined ? Math.max(0, Math.min(1, volume)) : 0.14;
    const finalVolume = Math.max(0, Math.min(1, trackVol * masterVol));
    audio.volume = finalVolume;

    if (audio.readyState < 3) {
        await new Promise<void>(resolve => {
            const cleanup = () => {
                audio.removeEventListener("canplaythrough", onReady);
                audio.removeEventListener("loadeddata", onReady);
                audio.removeEventListener("error", onReady);
            };
            const onReady = () => {
                cleanup();
                resolve();
            };
            audio.addEventListener("canplaythrough", onReady, { once: true });
            audio.addEventListener("loadeddata", onReady, { once: true });
            audio.addEventListener("error", onReady, { once: true });
            window.setTimeout(onReady, 1600);
            audio.load();
        });
    }

    return () => {
        if (finalVolume <= 0.001) return;

        if (!options?.skipThrottle) {
            const now = Date.now();
            const lastPlay = soundLastPlayMap.get(soundUrl) ?? 0;
            if (now - lastPlay < 40) {
                return;
            }
            soundLastPlayMap.set(soundUrl, now);
        }

        audio.currentTime = 0;
        audio.play().catch(e => {
            console.warn("[Embers] Audio playback blocked:", e);
        });

        // Only hard-cut audio when explicitly requested so natural reverb tails are preserved
        if (options?.clipToDuration && durationMs && durationMs > 0) {
            window.setTimeout(() => {
                audio.pause();
                audio.currentTime = 0;
            }, durationMs);
        }
    };
}

export function playSpellSound(
    soundUrl: string,
    durationMs?: number,
    playbackRate: number = 1.0,
    volume?: number
) {
    prepareSpellSound(soundUrl, durationMs, playbackRate, volume).then(play => {
        if (play) play();
    });
}