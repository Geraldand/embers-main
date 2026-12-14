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

// Global audio unlocker, shared Web Audio context, and cached UI click sound
let isAudioUnlocked = false;
let clickAudio: HTMLAudioElement | null = null;
let sharedAudioContext: AudioContext | null = null;
let hasNotifiedAutoplayBlocked = false;

function getAudioContext(): AudioContext | null {
    if (sharedAudioContext) return sharedAudioContext;
    const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
        sharedAudioContext = new AudioCtx();
    } catch {
        sharedAudioContext = null;
    }
    return sharedAudioContext;
}

// Race resume against a short timeout so hidden background iframes never hang
async function tryResumeAudioContext(ctx: AudioContext | null): Promise<boolean> {
    if (!ctx) return false;
    if (ctx.state === "running") return true;
    try {
        await Promise.race([
            ctx.resume().catch(() => {}),
            waitMs(60)
        ]);
    } catch {
        return false;
    }
    return ctx.state === "running";
}

function notifyAudioUnlockOnce() {
    if (hasNotifiedAutoplayBlocked) return;
    hasNotifiedAutoplayBlocked = true;
    OBR.notification
        .show("瀏覽器尚未解鎖音效播放，請點擊一次擴充功能圖示以啟用音效", "INFO")
        .catch(() => {});
}

function getClickAudio(): HTMLAudioElement {
    if (!clickAudio) {
        clickAudio = new Audio("/click.mp3");
        clickAudio.preload = "auto";
        clickAudio.volume = 0.1;
    }
    return clickAudio;
}

// Cached lightweight UI sound players to avoid allocating new Audio() on every click
const uiSoundCache = new Map<string, HTMLAudioElement>();
const uiSoundLastPlay = new Map<string, number>();

export function playUiSound(url: string, volume: number = 0.25, throttleMs: number = 120) {
    try {
        const now = Date.now();
        const last = uiSoundLastPlay.get(url) ?? 0;
        if (now - last < throttleMs) return;
        uiSoundLastPlay.set(url, now);

        let audio = uiSoundCache.get(url);
        if (!audio) {
            audio = new Audio(url);
            audio.preload = "auto";
            uiSoundCache.set(url, audio);
        }
        audio.volume = Math.max(0, Math.min(1, volume));
        audio.currentTime = 0;
        audio.play().catch(() => {});
    } catch {
        // Ignore playback errors
    }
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
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") {
        ctx.resume().catch(() => {});
    }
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
const queuedBackgroundSounds = new Set<string>();
const audioBlobUrlMap = new Map<string, string>();
const audioBufferCache = new Map<string, AudioBuffer>();
const audioDecodePromises = new Map<string, Promise<AudioBuffer | null>>();
const MAX_AUDIO_BUFFER_CACHE = 64;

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

function getCachedAudioBuffer(fullUrl: string): AudioBuffer | undefined {
    const buf = audioBufferCache.get(fullUrl);
    if (!buf) return undefined;
    // Refresh LRU order on hit
    audioBufferCache.delete(fullUrl);
    audioBufferCache.set(fullUrl, buf);
    return buf;
}

function setCachedAudioBuffer(fullUrl: string, buffer: AudioBuffer) {
    if (audioBufferCache.has(fullUrl)) {
        audioBufferCache.delete(fullUrl);
    }
    audioBufferCache.set(fullUrl, buffer);
    while (audioBufferCache.size > MAX_AUDIO_BUFFER_CACHE) {
        const oldestKey = audioBufferCache.keys().next().value;
        if (!oldestKey) break;
        audioBufferCache.delete(oldestKey);
    }
}

export function clearAudioPreloadCache(soundUrl?: string) {
    if (!soundUrl) {
        preloadedAudioMap.clear();
        audioDecodePromises.clear();
        audioBufferCache.clear();
        for (const blobUrl of audioBlobUrlMap.values()) {
            URL.revokeObjectURL(blobUrl);
        }
        audioBlobUrlMap.clear();
        return;
    }
    const resolved = resolveSoundFullUrl(soundUrl);
    preloadedAudioMap.delete(resolved);
    audioDecodePromises.delete(resolved);
    audioBufferCache.delete(resolved);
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

function decodeIntoAudioBuffer(fullUrl: string, arrayBuffer: ArrayBuffer): Promise<AudioBuffer | null> {
    const existingBuf = getCachedAudioBuffer(fullUrl);
    if (existingBuf) return Promise.resolve(existingBuf);

    const existingPromise = audioDecodePromises.get(fullUrl);
    if (existingPromise) return existingPromise;

    const ctx = getAudioContext();
    if (!ctx) return Promise.resolve(null);

    const promise = ctx
        .decodeAudioData(arrayBuffer.slice(0))
        .then(decoded => {
            setCachedAudioBuffer(fullUrl, decoded);
            audioDecodePromises.delete(fullUrl);
            return decoded;
        })
        .catch(() => {
            audioDecodePromises.delete(fullUrl);
            return null;
        });

    audioDecodePromises.set(fullUrl, promise);
    return promise;
}

// Download sound into both decoded AudioBuffer and fallback Blob URL for zero-latency playback
export function preloadSound(soundUrl: string, isBackground: boolean = false): Promise<string> {
    if (!soundUrl || soundUrl === "none") {
        return Promise.resolve("");
    }
    const fullUrl = resolveSoundFullUrl(soundUrl);

    const cachedBlobUrl = audioBlobUrlMap.get(fullUrl);
    if (cachedBlobUrl && (audioBufferCache.has(fullUrl) || !getAudioContext())) {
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
                return "";
            }
            const contentType = (response.headers.get("content-type") || "").toLowerCase();
            if (contentType.includes("text/html")) {
                preloadedAudioMap.delete(fullUrl);
                console.warn("[Embers] Audio URL returned HTML instead of audio:", fullUrl);
                return "";
            }
            const arrayBuffer = await response.arrayBuffer();
            if (arrayBuffer.byteLength > 0) {
                const mime = contentType || "audio/mpeg";
                let blobUrl = audioBlobUrlMap.get(fullUrl);
                if (!blobUrl) {
                    const blob = new Blob([arrayBuffer], { type: mime });
                    blobUrl = URL.createObjectURL(blob);
                    audioBlobUrlMap.set(fullUrl, blobUrl);
                }
                await decodeIntoAudioBuffer(fullUrl, arrayBuffer);
                return blobUrl;
            }
        } catch (e) {
            preloadedAudioMap.delete(fullUrl);
            console.warn("[Embers] Audio preload failed:", fullUrl, e);
        }
        return "";
    };

    if (!isBackground) {
        queuedBackgroundSounds.delete(fullUrl);
        const urgentPromise = runFetch();
        preloadedAudioMap.set(fullUrl, urgentPromise);
        return urgentPromise;
    }

    if (queuedBackgroundSounds.has(fullUrl)) {
        return Promise.resolve("");
    }
    queuedBackgroundSounds.add(fullUrl);

    return new Promise<string>(resolve => {
        soundQueue.push(async () => {
            queuedBackgroundSounds.delete(fullUrl);
            if (audioBlobUrlMap.has(fullUrl) && (audioBufferCache.has(fullUrl) || !getAudioContext())) {
                resolve(audioBlobUrlMap.get(fullUrl) || "");
                return;
            }
            const active = preloadedAudioMap.get(fullUrl);
            if (active) {
                resolve(await active);
                return;
            }
            const p = runFetch();
            preloadedAudioMap.set(fullUrl, p);
            resolve(await p);
        });
        processSoundQueue();
    });
}

export interface ScheduledSoundHandle {
    cancel: () => void;
}

function computeFinalSoundVolume(volume?: number): number {
    const masterVol = getMasterSoundVolume();
    const trackVol = volume !== undefined ? Math.max(0, Math.min(1, volume)) : 0.14;
    return Math.max(0, Math.min(1, trackVol * masterVol));
}

function playBufferWithWebAudio(
    ctx: AudioContext,
    buffer: AudioBuffer,
    delayMs: number,
    finalVolume: number,
    playbackRate: number,
    durationMs?: number,
    clipToDuration?: boolean
): ScheduledSoundHandle {
    const source = ctx.createBufferSource();
    const gainNode = ctx.createGain();
    source.buffer = buffer;
    source.playbackRate.value = playbackRate;
    gainNode.gain.value = finalVolume;
    source.connect(gainNode);
    gainNode.connect(ctx.destination);

    const startAt = ctx.currentTime + Math.max(0, delayMs) / 1000;
    let stopped = false;

    source.onended = () => {
        stopped = true;
        try {
            source.disconnect();
            gainNode.disconnect();
        } catch {
            // Ignore cleanup errors
        }
    };

    source.start(startAt);
    if (clipToDuration && durationMs && durationMs > 0) {
        source.stop(startAt + durationMs / 1000);
    }

    return {
        cancel: () => {
            if (stopped) return;
            stopped = true;
            try {
                source.stop();
                source.disconnect();
                gainNode.disconnect();
            } catch {
                // Ignore stop errors
            }
        }
    };
}

function playHtmlAudioFallback(
    playableUrl: string,
    delayMs: number,
    finalVolume: number,
    playbackRate: number,
    durationMs?: number,
    clipToDuration?: boolean
): ScheduledSoundHandle {
    const audio = new Audio(playableUrl);
    if (!playableUrl.startsWith("blob:") && !playableUrl.startsWith("data:")) {
        audio.crossOrigin = "anonymous";
    }
    audio.preload = "auto";
    audio.playbackRate = playbackRate;
    audio.volume = finalVolume;

    let cancelled = false;
    let startTimer: number | undefined;
    let stopTimer: number | undefined;

    const trigger = () => {
        if (cancelled) return;
        audio.currentTime = 0;
        audio.play().catch(err => {
            if (err && (err.name === "NotAllowedError" || String(err).includes("NotAllowed"))) {
                notifyAudioUnlockOnce();
            } else {
                console.warn("[Embers] Audio playback blocked:", err);
            }
        });
        if (clipToDuration && durationMs && durationMs > 0) {
            stopTimer = window.setTimeout(() => {
                audio.pause();
                audio.currentTime = 0;
            }, durationMs);
        }
    };

    if (delayMs > 0) {
        startTimer = window.setTimeout(trigger, delayMs);
    } else {
        trigger();
    }

    return {
        cancel: () => {
            cancelled = true;
            if (startTimer !== undefined) window.clearTimeout(startTimer);
            if (stopTimer !== undefined) window.clearTimeout(stopTimer);
            try {
                audio.pause();
                audio.currentTime = 0;
            } catch {
                // Ignore stop errors
            }
        }
    };
}

// Schedule a sound on the Web Audio hardware clock with HTMLAudio fallback
export async function scheduleSpellSound(
    soundUrl: string,
    delayMs: number = 0,
    durationMs?: number,
    playbackRate: number = 1.0,
    volume?: number,
    options?: { clipToDuration?: boolean; skipThrottle?: boolean }
): Promise<ScheduledSoundHandle | null> {
    if (!soundUrl || soundUrl === "none") return null;

    const finalVolume = computeFinalSoundVolume(volume);
    if (finalVolume <= 0.001) return null;

    const fullUrl = resolveSoundFullUrl(soundUrl);
    const scheduleRequestedAt = performance.now();

    let buffer = getCachedAudioBuffer(fullUrl);
    let playableUrl = audioBlobUrlMap.get(fullUrl) || "";

    if (!buffer) {
        playableUrl = await preloadSound(soundUrl, false);
        buffer = getCachedAudioBuffer(fullUrl);
    }

    const elapsedPrepMs = performance.now() - scheduleRequestedAt;
    const adjustedDelayMs = Math.max(0, delayMs - elapsedPrepMs);

    if (!options?.skipThrottle && adjustedDelayMs === 0) {
        const now = Date.now();
        const lastPlay = soundLastPlayMap.get(fullUrl) ?? 0;
        if (now - lastPlay < 40) {
            return null;
        }
        soundLastPlayMap.set(fullUrl, now);
    }

    const ctx = getAudioContext();
    if (buffer && ctx && (await tryResumeAudioContext(ctx))) {
        return playBufferWithWebAudio(
            ctx,
            buffer,
            adjustedDelayMs,
            finalVolume,
            playbackRate,
            durationMs,
            options?.clipToDuration
        );
    }

    if (!playableUrl) {
        playableUrl = fullUrl;
    }
    return playHtmlAudioFallback(
        playableUrl,
        adjustedDelayMs,
        finalVolume,
        playbackRate,
        durationMs,
        options?.clipToDuration
    );
}

export async function prepareSpellSound(
    soundUrl: string,
    durationMs?: number,
    playbackRate: number = 1.0,
    volume?: number,
    options?: { clipToDuration?: boolean; skipThrottle?: boolean }
): Promise<(() => void) | null> {
    if (!soundUrl || soundUrl === "none") return null;

    const fullUrl = resolveSoundFullUrl(soundUrl);
    const playableUrl = await preloadSound(soundUrl, false);
    if (!playableUrl) return null;

    const finalVolume = computeFinalSoundVolume(volume);
    const cachedBuffer = getCachedAudioBuffer(fullUrl);

    if (cachedBuffer) {
        return () => {
            if (finalVolume <= 0.001) return;
            if (!options?.skipThrottle) {
                const now = Date.now();
                const lastPlay = soundLastPlayMap.get(fullUrl) ?? 0;
                if (now - lastPlay < 40) return;
                soundLastPlayMap.set(fullUrl, now);
            }
            const ctx = getAudioContext();
            if (ctx && ctx.state === "running") {
                playBufferWithWebAudio(
                    ctx,
                    cachedBuffer,
                    0,
                    finalVolume,
                    playbackRate,
                    durationMs,
                    options?.clipToDuration
                );
                return;
            }
            // Attempt instant resume and fall back to HTMLAudio if suspended
            if (ctx) {
                tryResumeAudioContext(ctx).then(running => {
                    if (running) {
                        playBufferWithWebAudio(
                            ctx,
                            cachedBuffer,
                            0,
                            finalVolume,
                            playbackRate,
                            durationMs,
                            options?.clipToDuration
                        );
                    } else {
                        playHtmlAudioFallback(
                            playableUrl,
                            0,
                            finalVolume,
                            playbackRate,
                            durationMs,
                            options?.clipToDuration
                        );
                    }
                });
                return;
            }
            playHtmlAudioFallback(
                playableUrl,
                0,
                finalVolume,
                playbackRate,
                durationMs,
                options?.clipToDuration
            );
        };
    }

    return () => {
        if (finalVolume <= 0.001) return;
        if (!options?.skipThrottle) {
            const now = Date.now();
            const lastPlay = soundLastPlayMap.get(fullUrl) ?? 0;
            if (now - lastPlay < 40) return;
            soundLastPlayMap.set(fullUrl, now);
        }
        playHtmlAudioFallback(
            playableUrl,
            0,
            finalVolume,
            playbackRate,
            durationMs,
            options?.clipToDuration
        );
    };
}

export function playSpellSound(
    soundUrl: string,
    durationMs?: number,
    playbackRate: number = 1.0,
    volume?: number
) {
    scheduleSpellSound(soundUrl, 0, durationMs, playbackRate, volume).catch(() => {});
}