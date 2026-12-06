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

const inFlightPrefetches = new Map<string, Promise<boolean>>();
const verifiedAssetUrls = new Set<string>();
const queuedBackgroundUrls = new Set<string>();
const actualVideoDurations = new Map<string, number>();
const broadcastedPrewarmUrls = new Set<string>();
const activeLocalEffectIds = new Set<string>();
let activeEffectGeneration = 0;
let globalVideoVariantSeq = 0;

export function nextVideoVariantSeq(): number {
    globalVideoVariantSeq = (globalVideoVariantSeq + 1) % 1000000;
    return globalVideoVariantSeq;
}

export function isAssetVerifiedOrInline(url: string): boolean {
    const clean = (url || "").split("#")[0].trim();
    if (!clean) return false;
    if (clean.startsWith("data:") || clean.startsWith("blob:")) return true;
    return verifiedAssetUrls.has(clean);
}

// Clear any leftover local temporary effects when switching scenes
export function cleanupActiveLocalEffects() {
    activeEffectGeneration++;
    if (activeLocalEffectIds.size === 0) return;
    const idsToDelete = Array.from(activeLocalEffectIds);
    activeLocalEffectIds.clear();
    OBR.scene.local.deleteItems(idsToDelete).catch(() => {});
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

    const CHUNK_SIZE = 18;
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
    // Use a hash fragment so HTTP cache still hits while OBR starts each video from frame zero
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
    const urls = images.map(img => img.image.url).filter(Boolean);
    if (urls.length > 0) {
        await prefetchAssets(urls, false);
    }

    // Block missing or broken media URLs before adding to canvas to prevent red error boxes
    const validImages = images.filter(img => isAssetVerifiedOrInline(img.image.url));
    if (validImages.length === 0) {
        if (urls.length > 0) {
            console.warn("[Embers] Skipped missing or unreadable effect asset:", urls);
            OBR.player
                .getId()
                .then(myId => {
                    if (!spellCaster || myId === spellCaster) {
                        OBR.notification.show("部分法術素材暫時無法載入，已略過避免顯示錯誤框", "WARNING");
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
        let effectiveDuration = duration;
        // Clamp only auto-computed one-shot durations so explicit duration or multi-loop settings are respected
        if (!visualOpts?.isExplicitDuration && validUrls.length > 0) {
            const cleanUrl = validUrls[0].split("#")[0];
            const detectedDuration = actualVideoDurations.get(cleanUrl);
            if (detectedDuration && detectedDuration > 0) {
                effectiveDuration = Math.min(effectiveDuration, detectedDuration);
            }
        }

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

        const needsMotion = Boolean(visualOpts?.motion && hasActiveMotion(visualOpts.motion));
        const needsFade = hasAnimatedColorFade(visualOpts?.color);
        if (needsMotion || needsFade) {
            const fallbackPos = validImages[0]?.position ?? { x: 0, y: 0 };
            const pathSrc = visualOpts?.pathSource ?? fallbackPos;
            const pathDst = visualOpts?.pathDestination ?? fallbackPos;
            await runAnimatedLocalEffects(
                validImages,
                attachments,
                effectiveDuration,
                visualOpts?.motion,
                pathSrc,
                pathDst,
                visualOpts?.dpi ?? 150,
                visualOpts?.color
            );
            return;
        }

        const allLocalItems: Item[] = [...validImages, ...attachments];
        const allIds = allLocalItems.map(item => item.id);
        const currentGen = activeEffectGeneration;
        allIds.forEach(id => activeLocalEffectIds.add(id));

        await OBR.scene.local.addItems(allLocalItems);

        try {
            // Trim a small tail margin for WebM videos so they never flash back to frame zero
            const isWebm = validUrls.length > 0 && validUrls[0].toLowerCase().includes(".webm");
            const safetyMargin = isWebm ? Math.min(110, Math.floor(effectiveDuration * 0.08)) : 0;
            const waitTime = Math.max(90, effectiveDuration - safetyMargin);
            await waitMs(waitTime);
        } finally {
            allIds.forEach(id => activeLocalEffectIds.delete(id));
            if (currentGen === activeEffectGeneration) {
                await OBR.scene.local.deleteItems(allIds).catch(() => {});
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

    const effectDurationArray = effect.variants[effectVariantName].duration;
    let baseDuration = effectDurationArray[0];
    if (variantIndex !== undefined && effectDurationArray.length > variantIndex) {
        baseDuration = effectDurationArray[variantIndex];
    }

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
        variantIndex ? variantIndex % effect.variants[effectVariantName].name.length : undefined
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
            url: urlVariant(url, variant),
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

    const isWebmAsset = mime === "video/webm";
    const finalUrl = isWebmAsset
        ? urlVariant(asset.url, nextVideoVariantSeq())
        : asset.url;

    const image = buildImage(
        {
            width: safeWidth,
            height: safeHeight,
            url: finalUrl,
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

function probeVideoDuration(blob: Blob): Promise<number | null> {
    return new Promise((resolve) => {
        const objectUrl = URL.createObjectURL(blob);
        const video = document.createElement("video");
        video.preload = "metadata";
        video.muted = true;

        const cleanup = () => {
            video.removeAttribute("src");
            video.load();
            URL.revokeObjectURL(objectUrl);
        };

        const timer = window.setTimeout(() => {
            cleanup();
            resolve(null);
        }, 3000);

        video.onloadedmetadata = () => {
            clearTimeout(timer);
            const dur = video.duration;
            cleanup();
            if (Number.isFinite(dur) && dur > 0) {
                resolve(Math.round(dur * 1000));
            } else {
                resolve(null);
            }
        };

        video.onerror = () => {
            clearTimeout(timer);
            cleanup();
            resolve(null);
        };

        video.src = objectUrl;
    });
}

// Fallback media verification for valid hosts that disallow CORS fetch
function probeMediaElementFallback(url: string): Promise<boolean> {
    return new Promise(resolve => {
        const isWebm = url.toLowerCase().includes(".webm");
        if (isWebm) {
            const video = document.createElement("video");
            video.preload = "auto";
            video.muted = true;
            let settled = false;

            const finish = (ok: boolean) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                if (ok && Number.isFinite(video.duration) && video.duration > 0 && !actualVideoDurations.has(url)) {
                    actualVideoDurations.set(url, Math.round(video.duration * 1000));
                }
                video.removeAttribute("src");
                video.load();
                resolve(ok);
            };

            const timer = window.setTimeout(() => finish(false), 4000);
            video.onloadeddata = () => finish(true);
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
            const timer = window.setTimeout(() => finish(false), 4000);
            img.onload = () => finish(true);
            img.onerror = () => finish(false);
            img.src = url;
        }
    });
}

async function fetchAndVerifySingleAsset(asset: string, allowRetry: boolean): Promise<boolean> {
    const attemptFetch = async (cacheMode: RequestCache): Promise<"ok" | "http_fail" | "network_error"> => {
        try {
            const response = await fetch(asset, { mode: "cors", cache: cacheMode });
            if (!response.ok) {
                return "http_fail";
            }
            const contentType = (response.headers.get("content-type") || "").toLowerCase();
            if (contentType.includes("text/html")) {
                return "http_fail";
            }
            const blob = await response.blob();
            if (blob.size === 0) {
                return "http_fail";
            }
            verifiedAssetUrls.add(asset);
            if (asset.toLowerCase().includes(".webm") && !actualVideoDurations.has(asset)) {
                const realDuration = await probeVideoDuration(blob);
                if (realDuration) {
                    actualVideoDurations.set(asset, realDuration);
                }
            }
            return "ok";
        } catch {
            return "network_error";
        }
    };

    const first = await attemptFetch("force-cache");
    if (first === "ok") return true;

    if (allowRetry) {
        await waitMs(220);
        const second = await attemptFetch("no-store");
        if (second === "ok") return true;
        if (second === "network_error") {
            const fallbackOk = await probeMediaElementFallback(asset);
            if (fallbackOk) {
                verifiedAssetUrls.add(asset);
                return true;
            }
        }
    } else if (first === "network_error") {
        const fallbackOk = await probeMediaElementFallback(asset);
        if (fallbackOk) {
            verifiedAssetUrls.add(asset);
            return true;
        }
    }

    return false;
}

const backgroundVideoQueue: (() => Promise<void>)[] = [];
let activeVideoDownloads = 0;
const MAX_CONCURRENT_VIDEOS = 2;

function processVideoQueue() {
    while (activeVideoDownloads < MAX_CONCURRENT_VIDEOS && backgroundVideoQueue.length > 0) {
        const nextTask = backgroundVideoQueue.shift();
        if (nextTask) {
            activeVideoDownloads++;
            nextTask().finally(() => {
                activeVideoDownloads--;
                processVideoQueue();
            });
        }
    }
}

export function prefetchAssets(assets: string[], isBackground: boolean = false): Promise<boolean[]> {
    const fetches = assets.map(rawAsset => {
        const asset = (rawAsset || "").split("#")[0].trim();
        if (!asset || asset.startsWith("data:") || asset.startsWith("blob:")) {
            return Promise.resolve(true);
        }
        if (verifiedAssetUrls.has(asset)) {
            return Promise.resolve(true);
        }

        const existing = inFlightPrefetches.get(asset);
        if (existing) {
            return existing;
        }

        const startDownload = (allowRetry: boolean): Promise<boolean> => {
            const active = inFlightPrefetches.get(asset);
            if (active) return active;

            const promise = fetchAndVerifySingleAsset(asset, allowRetry).then(ok => {
                if (!ok) {
                    inFlightPrefetches.delete(asset);
                }
                return ok;
            });
            inFlightPrefetches.set(asset, promise);
            return promise;
        };

        // Urgent casts and aiming prewarms bypass the background queue immediately
        if (!isBackground) {
            queuedBackgroundUrls.delete(asset);
            return startDownload(true);
        }

        if (queuedBackgroundUrls.has(asset)) {
            return Promise.resolve(false);
        }
        queuedBackgroundUrls.add(asset);

        return new Promise<boolean>(resolve => {
            backgroundVideoQueue.push(async () => {
                queuedBackgroundUrls.delete(asset);
                if (verifiedAssetUrls.has(asset)) {
                    resolve(true);
                    return;
                }
                const ok = await startDownload(false);
                resolve(ok);
            });
            processVideoQueue();
        });
    });
    return Promise.all(fetches);
}

export function doEffect(effectName: string, effect?: Effect) {
    if (effect == undefined) {
        effect = getEffect(effectName);
    }
    if (effect == undefined) {
        log_error(`Unknown effect "${effectName}"`);
        return;
    }
    getSortedTargets().then(targets => {
        OBR.scene.local.deleteItems(targets.map(item => item.id));

        if (effect.type === "TARGET" || effect.type === "WALL") {
            if (targets.length < 2) {
                OBR.notification.show(`Embers: The effect "${effectName}" requires at least 2 targets`, "ERROR");
                return;
            }

            OBR.broadcast.sendMessage(
                MESSAGE_CHANNEL,
                {
                    instructions: targets.slice(1).map(target => ({
                        id: effectName,
                        effectProperties: {
                            copies: getTargetCount(target),
                            source: targets[0].position,
                            destination: target.position
                        }
                    }))
                },
                { destination: "ALL" }
            );
        } else if (effect.type === "CIRCLE") {
            if (targets.length < 1) {
                OBR.notification.show(`Embers: The effect "${effectName}" requires at least 1 target`, "ERROR");
                return;
            }

            const attachmentIds = targets.map(t => t.attachedTo).filter((id): id is string => id != undefined);
            OBR.scene.items.getItems(attachmentIds).then(items => {
                const itemMap = new Map(items.map(i => [i.id, i]));

                OBR.broadcast.sendMessage(
                    MESSAGE_CHANNEL,
                    {
                        instructions: targets.map((target) => {
                            const attachment = target.attachedTo ? itemMap.get(target.attachedTo) : undefined;
                            return {
                                id: effectName,
                                effectProperties: {
                                    position: target.position,
                                    size: attachment ? getItemSize(attachment) : 5
                                }
                            };
                        })
                    },
                    { destination: "ALL" }
                );
            });
        } else if (effect.type === "CONE") {
            if (targets.length != 2) {
                OBR.notification.show(`Embers: The effect "${effectName}" requires exactly 2 targets`, "ERROR");
                return;
            }

            OBR.broadcast.sendMessage(
                MESSAGE_CHANNEL,
                {
                    instructions: [
                        {
                            id: effectName,
                            effectProperties: {
                                source: targets[0].position,
                                destination: targets[1].position
                            }
                        }
                    ]
                },
                { destination: "ALL" }
            );
        }
    });
}