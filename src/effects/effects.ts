// src/effects/effects.ts
import { APP_KEY, ASSET_LOCATION } from "../config";
import { CustomEffectAsset, Effect, EffectColorConfig, EffectMotionConfig, Effects } from "../types/effects";
import { GLOBAL_STORAGE_KEYS, getGlobalSettingsValue } from "../components/Settings/settings";
import OBR, { Image, Item, Layer, Metadata, Vector2, buildImage } from "@owlbear-rodeo/sdk";
import { getSortedTargets, getTargetCount } from "../effectsTool";

import { MESSAGE_CHANNEL } from "./messageListener";
import effectsJSON from "../assets/effect_record.json";
import { getItemSize, waitMs } from "../utils";
import { log_error } from "../logging";
import {
    buildColorAttachmentItem,
    hasActiveColorFilter,
    hasActiveMotion,
    hasAnimatedColorFade,
    runAnimatedLocalEffects
} from "./advancedRuntime";

export interface EffectVisualOptions {
    flipX?: boolean;
    flipY?: boolean;
    scaleX?: number;
    scaleY?: number;
    rotationOffset?: number;
    color?: EffectColorConfig;
    motion?: EffectMotionConfig;
    pathSource?: Vector2;
    pathDestination?: Vector2;
    dpi?: number;
    isExplicitDuration?: boolean;
    hasCustomDurationCutoff?: boolean;
    deterministicId?: string;
}

export interface PrewarmBroadcastPayload {
    videos: string[];
    sounds: string[];
    priority: "high" | "background";
}

export const PREWARM_CHANNEL = `${APP_KEY}/asset-prewarm`;
export const effects = effectsJSON as unknown as Effects;
export const effectNames = gatherEffectNames();
export const effectMetadataKey = `${APP_KEY}/effect-id`;
export const spellMetadataKey = `${APP_KEY}/spell-id`;
export const prewarmMetadataKey = `${APP_KEY}/asset-prewarm-dummy`;

// Trim a calibrated tail margin before Owlbear Rodeo's looping <video> wraps back to frame 0
const WEBM_LOOP_GUARD_MIN_MS = 45;
const WEBM_LOOP_GUARD_MAX_MS = 85;
const WEBM_LOOP_GUARD_RATIO = 0.045;
const WEBM_EXPLICIT_IPC_TRIM_MS = 25;
const MAX_VIDEO_SLOTS = 32;
const MAX_PREWARM_QUEUE_SIZE = 6;

const inFlightExternalChecks = new Map<string, Promise<boolean>>();
const verifiedExternalUrls = new Set<string>();
const actualExternalVideoDurations = new Map<string, number>();
const broadcastedPrewarmUrls = new Set<string>();
const activeLocalEffectIds = new Set<string>();
const canvasWarmUrls = new Set<string>();
const inFlightCanvasPrewarms = new Map<string, Promise<void>>();
const activePrewarmItemIds = new Set<string>();

// Bounded slot pool per clean URL to avoid leaking unlimited #v=N asset keys in OBR
const activeSlotsByUrl = new Map<string, Set<number>>();
const lastSlotByUrl = new Map<string, number>();

let activeEffectGeneration = 0;
let globalVideoVariantSeq = 0;

export function nextVideoVariantSeq(): number {
    globalVideoVariantSeq = (globalVideoVariantSeq + 1) % MAX_VIDEO_SLOTS;
    return globalVideoVariantSeq;
}

export function getActiveEffectGeneration(): number {
    return activeEffectGeneration;
}

export function trackActiveLocalIds(ids: string[]) {
    for (const id of ids) activeLocalEffectIds.add(id);
}

export function untrackActiveLocalIds(ids: string[]) {
    for (const id of ids) activeLocalEffectIds.delete(id);
}

export function isBuiltinTrustedUrl(url: string): boolean {
    const clean = (url || "").split("#")[0].trim();
    if (!clean) return false;
    if (clean.startsWith("data:") || clean.startsWith("blob:")) return true;
    if (clean.startsWith(`${ASSET_LOCATION}/`)) return true;
    if (typeof window !== "undefined" && clean.startsWith(`${window.location.origin}/`)) {
        return true;
    }
    return false;
}

export function isAssetVerifiedOrInline(url: string): boolean {
    const clean = (url || "").split("#")[0].trim();
    if (!clean) return false;
    if (isBuiltinTrustedUrl(clean)) return true;
    return verifiedExternalUrls.has(clean);
}

export function isCanvasPrewarmed(url: string): boolean {
    const clean = (url || "").split("#")[0].trim();
    if (!clean) return true;
    if (clean.startsWith("data:") || clean.startsWith("blob:")) return true;
    return canvasWarmUrls.has(clean);
}

export function markCanvasPrewarmed(url: string) {
    const clean = (url || "").split("#")[0].trim();
    if (clean && !clean.startsWith("data:") && !clean.startsWith("blob:")) {
        canvasWarmUrls.add(clean);
    }
}

function acquireVideoSlot(cleanUrl: string): number {
    const active = activeSlotsByUrl.get(cleanUrl) ?? new Set<number>();
    const last = lastSlotByUrl.get(cleanUrl) ?? -1;
    // Start searching right after the last slot so back-to-back casts never reuse a mid-loop video element
    for (let offset = 1; offset <= MAX_VIDEO_SLOTS; offset++) {
        const candidate = (last + offset) % MAX_VIDEO_SLOTS;
        if (!active.has(candidate)) {
            active.add(candidate);
            activeSlotsByUrl.set(cleanUrl, active);
            lastSlotByUrl.set(cleanUrl, candidate);
            return candidate;
        }
    }
    const fallback = (last + 1) % MAX_VIDEO_SLOTS;
    lastSlotByUrl.set(cleanUrl, fallback);
    return fallback;
}

function releaseVideoSlot(cleanUrl: string, slot: number) {
    const active = activeSlotsByUrl.get(cleanUrl);
    if (!active) return;
    active.delete(slot);
    if (active.size === 0) {
        activeSlotsByUrl.delete(cleanUrl);
    }
}

function assignPlaybackSlotUrls(images: Image[]): Array<{ cleanUrl: string; slot: number }> {
    const acquired: Array<{ cleanUrl: string; slot: number }> = [];
    for (const img of images) {
        const rawUrl = img.image?.url || "";
        const isWebm = img.image?.mime === "video/webm" || rawUrl.toLowerCase().includes(".webm");
        if (!isWebm || rawUrl.startsWith("data:") || rawUrl.startsWith("blob:")) {
            continue;
        }
        const cleanUrl = rawUrl.split("#")[0].trim();
        if (!cleanUrl) continue;
        const slot = acquireVideoSlot(cleanUrl);
        img.image.url = `${cleanUrl}#v=${slot}`;
        acquired.push({ cleanUrl, slot });
    }
    return acquired;
}

// Clear any leftover local temporary effects and prewarm dummies when switching scenes
export function cleanupActiveLocalEffects() {
    activeEffectGeneration++;
    const idsToDelete = [...Array.from(activeLocalEffectIds), ...Array.from(activePrewarmItemIds)];
    activeLocalEffectIds.clear();
    activePrewarmItemIds.clear();
    activeSlotsByUrl.clear();
    prewarmQueue.length = 0;
    if (idsToDelete.length === 0) return;
    OBR.scene.local.deleteItems(idsToDelete).catch(() => {});
}

// Strictly sequential, low-impact canvas prewarm queue (max 1-2 videos at a time, never starves decoders)
const prewarmQueue: Array<{ urls: string[]; holdMs: number; resolve: () => void }> = [];
let isProcessingPrewarmQueue = false;

function processPrewarmQueue() {
    if (isProcessingPrewarmQueue) return;
    isProcessingPrewarmQueue = true;
    const step = async () => {
        while (prewarmQueue.length > 0) {
            const job = prewarmQueue.shift();
            if (!job) continue;
            const stillCold = job.urls.filter(u => !canvasWarmUrls.has(u));
            if (stillCold.length > 0) {
                await mountCanvasPrewarmBatch(stillCold, job.holdMs).catch(() => {});
            }
            job.urls.forEach(u => inFlightCanvasPrewarms.delete(u));
            job.resolve();
            // Yield briefly between batches so user clicks and map panning stay 100% responsive
            if (prewarmQueue.length > 0) {
                await waitMs(120);
            }
        }
        isProcessingPrewarmQueue = false;
    };
    step();
}

async function resolveViewportPrewarmAnchor(): Promise<Vector2> {
    try {
        const [vw, vh] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]);
        return await OBR.viewport.inverseTransformPoint({ x: vw / 2, y: vh / 2 });
    } catch {
        return { x: 0, y: 0 };
    }
}

async function mountCanvasPrewarmBatch(urls: string[], holdMs: number): Promise<void> {
    const sceneReady = await OBR.scene.isReady().catch(() => false);
    if (!sceneReady || urls.length === 0) return;

    const anchor = await resolveViewportPrewarmAnchor();
    const currentGen = activeEffectGeneration;
    const dummyItems: Image[] = urls.map(cleanUrl => {
        const isWebm = cleanUrl.toLowerCase().includes(".webm");
        return buildImage(
            {
                width: 16,
                height: 16,
                url: cleanUrl,
                mime: isWebm ? "video/webm" : "image/webp"
            },
            {
                dpi: 150,
                offset: { x: 8, y: 8 }
            }
        )
            .scale({ x: 0.001, y: 0.001 })
            .position(anchor)
            .layer("ATTACHMENT")
            .zIndex(-99999)
            .disableHit(true)
            .locked(true)
            .visible(true)
            .metadata({ [prewarmMetadataKey]: true })
            .build();
    });

    const ids = dummyItems.map(item => item.id);
    ids.forEach(id => activePrewarmItemIds.add(id));

    try {
        await OBR.scene.local.addItems(dummyItems);
        await waitMs(holdMs);
        if (currentGen === activeEffectGeneration) {
            urls.forEach(u => canvasWarmUrls.add(u));
        }
    } catch {
        // Ignore prewarm failures so casting is never blocked
    } finally {
        ids.forEach(id => activePrewarmItemIds.delete(id));
        if (currentGen === activeEffectGeneration) {
            OBR.scene.local.deleteItems(ids).catch(() => {});
        }
    }
}

// Gently warm at most a few targeted URLs on OBR's main canvas (strictly sequential, never decoder-starving)
export async function prewarmCanvasVideos(
    rawUrls: string[],
    priority: "high" | "background" = "background",
    holdMs?: number
): Promise<void> {
    const cleanUrls = Array.from(
        new Set(
            rawUrls
                .map(u => (u || "").split("#")[0].trim())
                .filter(u => u && !u.startsWith("data:") && !u.startsWith("blob:"))
        )
    );

    const pendingPromises: Promise<void>[] = [];
    const coldUrls: string[] = [];

    for (const url of cleanUrls) {
        if (canvasWarmUrls.has(url)) continue;
        const existing = inFlightCanvasPrewarms.get(url);
        if (existing) {
            pendingPromises.push(existing);
        } else {
            coldUrls.push(url);
        }
    }

    if (coldUrls.length === 0) {
        if (pendingPromises.length > 0 && priority === "high") {
            await Promise.allSettled(pendingPromises);
        }
        return;
    }

    // Never flood OBR with huge batches: keep max 2 per sequential step and drop stale backlog on high priority
    const maxBatch = priority === "high" ? 2 : 1;
    const effectiveHoldMs = holdMs ?? (priority === "high" ? 850 : 950);

    if (priority === "high" && prewarmQueue.length > 2) {
        // Drop queued low-priority background items so the user's current target warms first
        const dropped = prewarmQueue.splice(0, prewarmQueue.length);
        for (const item of dropped) {
            item.urls.forEach(u => inFlightCanvasPrewarms.delete(u));
            item.resolve();
        }
    }

    const cappedUrls = coldUrls.slice(0, MAX_PREWARM_QUEUE_SIZE);
    for (let i = 0; i < cappedUrls.length; i += maxBatch) {
        if (prewarmQueue.length >= MAX_PREWARM_QUEUE_SIZE) break;
        const batch = cappedUrls.slice(i, i + maxBatch);
        const jobPromise = new Promise<void>(resolve => {
            if (priority === "high") {
                prewarmQueue.unshift({ urls: batch, holdMs: effectiveHoldMs, resolve });
            } else {
                prewarmQueue.push({ urls: batch, holdMs: effectiveHoldMs, resolve });
            }
            processPrewarmQueue();
        });
        batch.forEach(u => inFlightCanvasPrewarms.set(u, jobPromise));
        pendingPromises.push(jobPromise);
    }

    if (priority === "high" && pendingPromises.length > 0) {
        await Promise.allSettled(pendingPromises);
    }
}

// Send lightweight chunked prewarm URL lists to remote players without touching metadata
export async function broadcastPrewarmAssets(
    videoUrls: string[],
    soundUrls: string[],
    priority: "high" | "background" = "background",
    force: boolean = false
) {
    const cleanVideos = Array.from(
        new Set(
            videoUrls
                .map(u => (u || "").split("#")[0].trim())
                .filter(u => u && !u.startsWith("data:") && !u.startsWith("blob:"))
        )
    );
    const cleanSounds = Array.from(
        new Set(
            soundUrls
                .map(u => (u || "").trim())
                .filter(u => u && u !== "none" && !u.startsWith("data:") && !u.startsWith("blob:"))
        )
    );

    const videosToSend = force
        ? cleanVideos
        : cleanVideos.filter(u => !broadcastedPrewarmUrls.has(`v:${u}`));
    const soundsToSend = force
        ? cleanSounds
        : cleanSounds.filter(u => !broadcastedPrewarmUrls.has(`s:${u}`));

    if (videosToSend.length === 0 && soundsToSend.length === 0) return;

    videosToSend.forEach(u => broadcastedPrewarmUrls.add(`v:${u}`));
    soundsToSend.forEach(u => broadcastedPrewarmUrls.add(`s:${u}`));

    const CHUNK_SIZE = 12;
    const maxLen = Math.max(videosToSend.length, soundsToSend.length);
    for (let i = 0; i < maxLen; i += CHUNK_SIZE) {
        const payload: PrewarmBroadcastPayload = {
            videos: videosToSend.slice(i, i + CHUNK_SIZE),
            sounds: soundsToSend.slice(i, i + CHUNK_SIZE),
            priority
        };
        await OBR.broadcast
            .sendMessage(PREWARM_CHANNEL, payload, { destination: "REMOTE" })
            .catch(() => {});
    }
}

function isEffect(obj: unknown): obj is Effect {
    const effectObject = obj as Effect;
    return effectObject.basename != undefined && effectObject.type != undefined && effectObject.variants != undefined;
}

function getKeysFromEffectName(name: string) {
    return name.split(".");
}

function gatherEffectNames() {
    const names: string[] = [];
    function gatherNames(effectsMap: Effects | Effect, prefix: string) {
        if (isEffect(effectsMap)) {
            names.push(prefix);
            return;
        }
        for (const key of Object.keys(effectsMap)) {
            if (isEffect(effectsMap[key])) {
                names.push(`${prefix}${key}`);
            } else if (effectsMap[key] != undefined) {
                gatherNames(effectsMap[key], `${prefix}${key}.`);
            }
        }
    }
    gatherNames(effects, "");
    return names;
}

const effectCache = new Map<string, Effect | undefined>();

export function getEffect(name: string): Effect | undefined {
    if (effectCache.has(name)) {
        return effectCache.get(name);
    }
    const keys = getKeysFromEffectName(name);
    let effect: Effects | Effect = effects;
    for (const key of keys) {
        if ((effect as Effects)[key] == undefined || isEffect(effect)) {
            effectCache.set(name, undefined);
            return undefined;
        }
        effect = effect[key];
    }
    if (isEffect(effect)) {
        effectCache.set(name, effect);
        return effect;
    }
    effectCache.set(name, undefined);
    return undefined;
}

export function getEffectURL(name: string, variantName: string, variantIndex?: number) {
    const effect = getEffect(name);
    if (effect == undefined) {
        return undefined;
    }
    const variant = effect.variants[variantName];
    if (variant == undefined) {
        return undefined;
    }
    const variantPath = variant.name[variantIndex ?? 0];
    if (variantPath == undefined) {
        return undefined;
    }

    return `${ASSET_LOCATION}/${effect.basename}_${variantPath}.webm`;
}

export function urlVariant(url: string, variant?: number) {
    if (variant !== undefined) {
        const base = url.split("#")[0];
        return `${base}#v=${variant}`;
    }
    return url;
}

export function getVariantName(effectName: string, distance: number) {
    const effect = getEffect(effectName);
    if (effect == undefined) {
        return undefined;
    }
    const closest: { name: string | undefined; distance: number } = { name: undefined, distance: 0 };

    for (const key of Object.keys(effect.variants)) {
        const variantLength = parseInt(key);
        if (variantLength < 0 || isNaN(variantLength)) {
            continue;
        }
        const newDistance = Math.abs(distance - variantLength);
        if (closest.name == undefined || newDistance < closest.distance) {
            closest.name = key;
            closest.distance = newDistance;
        }
    }
    return closest.name;
}

export function getRotation(source: Vector2, destination: Vector2) {
    const deltaX = destination.x - source.x;
    const deltaY = destination.y - source.y;
    const angleRadians = Math.atan2(deltaY, deltaX);
    return angleRadians * (180 / Math.PI);
}

export function getDistance(source: Vector2, destination: Vector2) {
    return Math.sqrt(Math.pow(source.x - destination.x, 2) + Math.pow(source.y - destination.y, 2));
}

export async function registerEffect(
    images: Image[],
    duration: number,
    spellCaster?: string,
    visualOpts?: EffectVisualOptions
) {
    const externalUrls = images
        .map(img => img.image.url)
        .filter(u => u && !isBuiltinTrustedUrl(u));
    if (externalUrls.length > 0) {
        await prefetchAssets(externalUrls, false);
    }

    // Block only broken external media URLs before adding to canvas
    const validImages = images.filter(img => isAssetVerifiedOrInline(img.image.url));
    if (validImages.length === 0) {
        if (images.length > 0) {
            console.warn(
                "[Embers] Skipped unreadable external effect asset:",
                images.map(i => i.image.url)
            );
            OBR.player
                .getId()
                .then(myId => {
                    if (!spellCaster || myId === spellCaster) {
                        OBR.notification.show("部分外部法術素材無法讀取，已略過避免顯示錯誤框", "WARNING");
                    }
                })
                .catch(() => {});
        }
        return;
    }

    const validUrls = validImages.map(img => img.image.url).filter(Boolean);
    const attachments: Item[] = [];
    if (visualOpts?.color && hasActiveColorFilter(visualOpts.color)) {
        for (const img of validImages) {
            const attachment = buildColorAttachmentItem(img, visualOpts.color);
            if (attachment) {
                attachments.push(attachment);
            }
        }
    }

    if (duration > 0) {
        let effectiveDuration = Math.max(120, duration);
        const isWebm = validImages.some(
            img => img.image.mime === "video/webm" || (img.image.url || "").toLowerCase().includes(".webm")
        );

        // Clamp auto-computed external custom WebM durations to probed metadata so inflated durations never loop-flash
        if (isWebm && !visualOpts?.isExplicitDuration && validUrls.length > 0) {
            const cleanFirst = validUrls[0].split("#")[0].trim();
            const probedDur = actualExternalVideoDurations.get(cleanFirst);
            if (probedDur && probedDur > 120) {
                effectiveDuration = Math.min(effectiveDuration, probedDur);
            }
        }

        // Assign bounded active video slots so overlapping/back-to-back casts always start at frame 0
        const acquiredSlots = assignPlaybackSlotUrls(validImages);

        // Send visual spawn data to any open cutscene theater modal on this client
        OBR.broadcast
            .sendMessage(
                `${APP_KEY}/theater-bridge`,
                {
                    type: "EFFECT_VISUAL_SPAWN",
                    spawnId:
                        visualOpts?.deterministicId ||
                        `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
                    durationMs: effectiveDuration,
                    dpi: visualOpts?.dpi ?? 150,
                    motion: visualOpts?.motion,
                    pathSource: visualOpts?.pathSource,
                    pathDestination: visualOpts?.pathDestination,
                    items: validImages.map(img => ({
                        id: img.id,
                        url: img.image.url.split("#")[0],
                        mime: img.image.mime || "video/webm",
                        width: img.image.width,
                        height: img.image.height,
                        dpi: img.grid?.dpi || 150,
                        offsetX: img.grid?.offset?.x || 0,
                        offsetY: img.grid?.offset?.y || 0,
                        x: img.position.x,
                        y: img.position.y,
                        rotation: img.rotation || 0,
                        scaleX: img.scale?.x ?? 1,
                        scaleY: img.scale?.y ?? 1,
                        zIndex: img.zIndex ?? 100
                    }))
                },
                { destination: "LOCAL" }
            )
            .catch(() => {});

        // Owlbear Rodeo auto-loops every WebM <video> item: remove just before the loop boundary
        // (and cancel deleteItems IPC latency) so Frame 0 never flashes back after the animation ends.
        const loopGuardTrimMs = !isWebm
            ? 0
            : visualOpts?.hasCustomDurationCutoff
            ? Math.min(WEBM_EXPLICIT_IPC_TRIM_MS, Math.floor(effectiveDuration * 0.02))
            : Math.min(
                  WEBM_LOOP_GUARD_MAX_MS,
                  Math.max(WEBM_LOOP_GUARD_MIN_MS, Math.floor(effectiveDuration * WEBM_LOOP_GUARD_RATIO))
              );
        const playbackHoldMs = Math.max(90, effectiveDuration - loopGuardTrimMs);

        const needsMotion = Boolean(visualOpts?.motion && hasActiveMotion(visualOpts.motion));
        const needsFade = hasAnimatedColorFade(visualOpts?.color);
        if (needsMotion || needsFade) {
            const fallbackPos = validImages[0]?.position ?? { x: 0, y: 0 };
            const pathSrc = visualOpts?.pathSource ?? fallbackPos;
            const pathDst = visualOpts?.pathDestination ?? fallbackPos;
            try {
                await runAnimatedLocalEffects(
                    validImages,
                    attachments,
                    playbackHoldMs,
                    visualOpts?.motion,
                    pathSrc,
                    pathDst,
                    visualOpts?.dpi ?? 150,
                    visualOpts?.color
                );
                validUrls.forEach(markCanvasPrewarmed);
            } finally {
                for (const { cleanUrl, slot } of acquiredSlots) {
                    releaseVideoSlot(cleanUrl, slot);
                }
            }
            return;
        }

        const allLocalItems: Item[] = [...validImages, ...attachments];
        const allIds = allLocalItems.map(item => item.id);
        const currentGen = activeEffectGeneration;
        trackActiveLocalIds(allIds);

        const addStartMs = performance.now();
        await OBR.scene.local.addItems(allLocalItems);
        const addHalfElapsedMs = isWebm ? Math.min(35, Math.round((performance.now() - addStartMs) * 0.5)) : 0;
        const remainingHoldMs = Math.max(70, playbackHoldMs - addHalfElapsedMs);

        try {
            await waitMs(remainingHoldMs);
            if (currentGen === activeEffectGeneration) {
                validUrls.forEach(markCanvasPrewarmed);
            }
        } finally {
            untrackActiveLocalIds(allIds);
            for (const { cleanUrl, slot } of acquiredSlots) {
                releaseVideoSlot(cleanUrl, slot);
            }
            if (currentGen === activeEffectGeneration) {
                // Delete asynchronously so chained stitched layers start immediately with zero IPC gap
                OBR.scene.local.deleteItems(allIds).catch(() => {});
            }
        }
    } else {
        const allGlobalItems: Item[] = [...validImages, ...attachments];
        const commitGlobalItems = async () => {
            // Deduplicate persistent global items across multiple open GM tabs
            const ids = allGlobalItems.map(item => item.id);
            const existing = await OBR.scene.items.getItems(ids);
            if (existing.length > 0) {
                return;
            }
            await OBR.scene.items.addItems(allGlobalItems);
        };

        try {
            const summonRuleSetting = await getGlobalSettingsValue(GLOBAL_STORAGE_KEYS.SUMMONED_ENTITIES_RULE);
            const summonRule = summonRuleSetting || "caster";
            const [id, role] = await Promise.all([OBR.player.getId(), OBR.player.getRole()]);

            if (
                (summonRule === "caster" && id === spellCaster) ||
                (summonRule === "gm-only" && role === "GM") ||
                summonRule === "all" ||
                !spellCaster
            ) {
                await commitGlobalItems();
            }
        } catch {
            await commitGlobalItems();
        }
    }
}

export function buildEffectImage(
    effectName: string,
    effect: Effect,
    size: number,
    offset: Vector2,
    position: Vector2,
    rotation: number,
    variant?: number,
    variantIndex?: number,
    disableHit?: boolean,
    attachedTo?: string,
    duration?: number,
    loops?: number,
    metadata?: Metadata,
    layer?: Layer,
    zIndex?: number,
    spellName?: string,
    spellCaster?: string,
    visualOpts?: EffectVisualOptions
) {
    const effectVariantName = getVariantName(effectName, size * effect.dpi);
    if (effectVariantName == undefined) {
        log_error(`Could not find adequate variant for effect "${effectName}"`);
        return undefined;
    }
    const variantDistance = parseInt(effectVariantName);
    const scale = size / (variantDistance / effect.dpi);
    const scaleXFactor = (visualOpts?.scaleX ?? 1) * (visualOpts?.flipX ? -1 : 1);
    const scaleYFactor = (visualOpts?.scaleY ?? 1) * (visualOpts?.flipY ? -1 : 1);
    const scaleVector = {
        x: scale * scaleXFactor,
        y: scale * scaleYFactor
    };

    const variantNames = effect.variants[effectVariantName].name;
    const resolvedVariantIdx =
        variantIndex !== undefined && variantNames.length > 0
            ? ((variantIndex % variantNames.length) + variantNames.length) % variantNames.length
            : 0;

    const effectDurationArray = effect.variants[effectVariantName].duration;
    const baseDuration =
        effectDurationArray.length > 0
            ? effectDurationArray[resolvedVariantIdx % effectDurationArray.length] ?? effectDurationArray[0]
            : 0;

    const actualLoops = loops !== undefined && loops > 0 ? loops : 1;
    let effectDuration = -1;

    // Treat zero or negative duration or loops as persistent effects
    if ((duration !== undefined && duration <= 0) || baseDuration <= 0 || loops === 0) {
        effectDuration = -1;
    } else if (duration !== undefined && duration > 0) {
        effectDuration = duration;
    } else {
        effectDuration = baseDuration * actualLoops;
    }

    const url = getEffectURL(
        effectName,
        effectVariantName,
        variantIndex !== undefined ? resolvedVariantIdx : undefined
    );
    if (url == undefined) {
        log_error(`Could not find URL for effect "${effectName}" (selected variant: ${effectVariantName})`);
        return undefined;
    }

    const gatheredMetadata: Metadata = { ...metadata, [effectMetadataKey]: effectName };
    if (spellName != undefined) {
        gatheredMetadata[spellMetadataKey] = { name: spellName, caster: spellCaster };
    }

    const isCompanion = effectDuration < 0 && attachedTo == undefined && disableHit != true;

    const image = buildImage(
        {
            width: effect.variants[effectVariantName].size[0],
            height: effect.variants[effectVariantName].size[1],
            url: effectDuration < 0 ? url : urlVariant(url, variant),
            mime: "video/webm"
        },
        {
            dpi: effect.dpi,
            offset: {
                x: effect.variants[effectVariantName].size[1] * offset.x,
                y: effect.variants[effectVariantName].size[1] * offset.y
            }
        }
    )
        .scale(scaleVector)
        .position(position)
        .rotation(rotation)
        .disableHit(disableHit != undefined ? disableHit : effectDuration >= 0)
        .locked(effectDuration >= 0)
        .metadata(gatheredMetadata)
        .layer(layer ?? (isCompanion ? "CHARACTER" : "ATTACHMENT"));

    if (attachedTo != undefined) {
        image.attachedTo(attachedTo);
    }
    if (zIndex != undefined) {
        image.zIndex(zIndex);
    }
    if (effectDuration < 0 && visualOpts?.deterministicId) {
        const suffix = variantIndex ? `-${variantIndex}` : "";
        image.id(`${visualOpts.deterministicId}${suffix}`);
    }
    return { image, effectDuration };
}

export function buildCustomAssetImage(
    asset: CustomEffectAsset,
    sizeInSquares: number,
    position: Vector2,
    rotation: number,
    disableHit?: boolean,
    attachedTo?: string,
    duration?: number,
    loops?: number,
    metadata?: Metadata,
    layer?: Layer,
    zIndex?: number,
    spellName?: string,
    spellCaster?: string,
    visualOpts?: EffectVisualOptions
) {
    const safeWidth = Math.max(16, asset.width || 400);
    const safeHeight = Math.max(16, asset.height || 400);
    const baseDpi = 150;
    const paddingRatio = asset.paddingRatio && asset.paddingRatio > 0 ? asset.paddingRatio : 1;
    const activePx = Math.max(16, safeWidth * paddingRatio);
    const safeSize = sizeInSquares > 0 ? sizeInSquares : 1;
    const scale = (safeSize * baseDpi) / activePx;
    const scaleXFactor = (visualOpts?.scaleX ?? 1) * (visualOpts?.flipX ? -1 : 1);
    const scaleYFactor = (visualOpts?.scaleY ?? 1) * (visualOpts?.flipY ? -1 : 1);

    const defaultAnchorX =
        asset.effectType === "CIRCLE"
            ? 0.5
            : asset.effectType === "TARGET"
            ? 0.12
            : 0;
    const anchorX = typeof asset.anchorX === "number" ? asset.anchorX : defaultAnchorX;
    const anchorY = typeof asset.anchorY === "number" ? asset.anchorY : 0.5;

    const baseDuration = asset.duration > 0 ? asset.duration : 1800;
    const actualLoops = loops !== undefined && loops > 0 ? loops : 1;
    let effectDuration = -1;

    if ((duration !== undefined && duration <= 0) || loops === 0) {
        effectDuration = -1;
    } else if (duration !== undefined && duration > 0) {
        effectDuration = duration;
    } else {
        effectDuration = baseDuration * actualLoops;
    }

    const mime =
        asset.mime ||
        (asset.url.toLowerCase().includes(".webm") ? "video/webm" : "image/webp");

    const gatheredMetadata: Metadata = {
        ...metadata,
        [effectMetadataKey]: `custom:${asset.url}`
    };
    if (spellName != undefined) {
        gatheredMetadata[spellMetadataKey] = { name: spellName, caster: spellCaster };
    }

    const isCompanion = effectDuration < 0 && attachedTo == undefined && disableHit != true;

    const image = buildImage(
        {
            width: safeWidth,
            height: safeHeight,
            url: asset.url,
            mime
        },
        {
            dpi: baseDpi,
            offset: { x: safeWidth * anchorX, y: safeHeight * anchorY }
        }
    )
        .scale({ x: scale * scaleXFactor, y: scale * scaleYFactor })
        .position(position)
        .rotation(rotation)
        .disableHit(disableHit != undefined ? disableHit : effectDuration >= 0)
        .locked(effectDuration >= 0)
        .metadata(gatheredMetadata)
        .layer(layer ?? (isCompanion ? "CHARACTER" : "ATTACHMENT"));

    if (attachedTo != undefined) {
        image.attachedTo(attachedTo);
    }
    if (zIndex != undefined) {
        image.zIndex(zIndex);
    }
    if (effectDuration < 0 && visualOpts?.deterministicId) {
        image.id(visualOpts.deterministicId);
    }
    return { image, effectDuration };
}

// Lightweight media probe for external third-party hosts that disallow CORS HEAD
function probeMediaElementFallback(url: string): Promise<boolean> {
    return new Promise(resolve => {
        const isWebm = url.toLowerCase().includes(".webm");
        if (isWebm) {
            const video = document.createElement("video");
            video.preload = "metadata";
            video.muted = true;
            let settled = false;

            const finish = (ok: boolean) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                video.removeAttribute("src");
                video.load();
                resolve(ok);
            };

            const timer = window.setTimeout(() => finish(false), 2500);
            video.onloadedmetadata = () => {
                if (Number.isFinite(video.duration) && video.duration > 0) {
                    const cleanUrl = url.split("#")[0].trim();
                    if (cleanUrl && !actualExternalVideoDurations.has(cleanUrl)) {
                        actualExternalVideoDurations.set(cleanUrl, Math.round(video.duration * 1000));
                    }
                }
                finish(true);
            };
            video.onerror = () => finish(false);
            video.src = url;
            video.load();
        } else {
            const img = new window.Image();
            let settled = false;
            const finish = (ok: boolean) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(ok);
            };
            const timer = window.setTimeout(() => finish(false), 2500);
            img.onload = () => finish(true);
            img.onerror = () => finish(false);
            img.src = url;
        }
    });
}

// Verify external URL reachability with lightweight HEAD instead of double-downloading full multi-MB blobs
async function verifyExternalAssetUrl(asset: string): Promise<boolean> {
    try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 2500);
        try {
            const response = await fetch(asset, {
                method: "HEAD",
                mode: "cors",
                cache: "force-cache",
                signal: controller.signal
            });
            clearTimeout(timer);
            if (!response.ok) return false;
            const contentType = (response.headers.get("content-type") || "").toLowerCase();
            if (contentType.includes("text/html")) return false;
            verifiedExternalUrls.add(asset);
            return true;
        } catch {
            clearTimeout(timer);
            const fallbackOk = await probeMediaElementFallback(asset);
            if (fallbackOk) {
                verifiedExternalUrls.add(asset);
                return true;
            }
            return false;
        }
    } catch {
        return false;
    }
}

// Lightweight asset verifier: trusted built-in Library assets pass in 0ms without iframe blob duplication
export function prefetchAssets(assets: string[], _isBackground: boolean = false): Promise<boolean[]> {
    const checks = assets.map(rawAsset => {
        const asset = (rawAsset || "").split("#")[0].trim();
        if (!asset || isBuiltinTrustedUrl(asset)) {
            return Promise.resolve(true);
        }
        if (verifiedExternalUrls.has(asset)) {
            return Promise.resolve(true);
        }
        const existing = inFlightExternalChecks.get(asset);
        if (existing) {
            return existing;
        }
        const promise = verifyExternalAssetUrl(asset).then(ok => {
            if (!ok) {
                inFlightExternalChecks.delete(asset);
            }
            return ok;
        });
        inFlightExternalChecks.set(asset, promise);
        return promise;
    });
    return Promise.all(checks);
}

export function doEffect(effectName: string, effect?: Effect) {
    if (effect == undefined) {
        effect = getEffect(effectName);
    }
    if (effect == undefined) {
        log_error(`Unknown effect "${effectName}"`);
        return;
    }
    const castId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    getSortedTargets().then(targets => {
        OBR.scene.local.deleteItems(targets.map(item => item.id)).catch(() => {});

        if (effect.type === "TARGET" || effect.type === "WALL") {
            if (targets.length < 2) {
                OBR.notification.show(`Embers: 特效「${effectName}」至少需要 2 個目標`, "ERROR");
                return;
            }

            OBR.broadcast.sendMessage(
                MESSAGE_CHANNEL,
                {
                    castId,
                    instructions: targets.slice(1).map(target => ({
                        type: "effect",
                        id: effectName,
                        effectProperties: {
                            copies: getTargetCount(target) ?? 1,
                            source: targets[0].position,
                            destination: target.position
                        }
                    }))
                },
                { destination: "ALL" }
            );
        } else if (effect.type === "CIRCLE") {
            if (targets.length < 1) {
                OBR.notification.show(`Embers: 特效「${effectName}」至少需要 1 個目標`, "ERROR");
                return;
            }

            const attachmentIds = targets.map(t => t.attachedTo).filter((id): id is string => id != undefined);
            OBR.scene.items.getItems(attachmentIds).then(items => {
                const itemMap = new Map(items.map(i => [i.id, i]));

                OBR.broadcast.sendMessage(
                    MESSAGE_CHANNEL,
                    {
                        castId,
                        instructions: targets.map(target => {
                            const attachment = target.attachedTo ? itemMap.get(target.attachedTo) : undefined;
                            return {
                                type: "effect",
                                id: effectName,
                                effectProperties: {
                                    source: target.position,
                                    size: attachment ? getItemSize(attachment) : 3
                                }
                            };
                        })
                    },
                    { destination: "ALL" }
                );
            });
        } else if (effect.type === "CONE") {
            if (targets.length != 2) {
                OBR.notification.show(`Embers: 特效「${effectName}」需要剛好 2 個目標`, "ERROR");
                return;
            }

            const rot = getRotation(targets[0].position, targets[1].position);
            OBR.scene.grid.getDpi().then(dpi => {
                const distSquares = Math.max(1, getDistance(targets[0].position, targets[1].position) / (dpi || 150));
                OBR.broadcast.sendMessage(
                    MESSAGE_CHANNEL,
                    {
                        castId,
                        instructions: [
                            {
                                type: "effect",
                                id: effectName,
                                effectProperties: {
                                    source: targets[0].position,
                                    size: distSquares,
                                    rotation: rot
                                }
                            }
                        ]
                    },
                    { destination: "ALL" }
                );
            });
        }
    });
}
