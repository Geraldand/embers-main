// src/effects/advancedRuntime.ts
import OBR, { Image, isImage, Item, Vector2 } from "@owlbear-rodeo/sdk";
import { EffectColorConfig, EffectMotionConfig, TokenImpactAction } from "../types/effects";
import { LOCAL_STORAGE_KEYS, getSettingsValue } from "../components/Settings/settings";
import { getEasingFunction, waitMs } from "../utils";
import { getActiveEffectGeneration, trackActiveLocalIds, untrackActiveLocalIds } from "./effects";

export interface MotionTransformSample {
    position: Vector2;
    scaleMultiplier: number;
    rotationDelta: number;
    tangentAngleDeg?: number;
}

export function hasAnimatedColorFade(_color?: EffectColorConfig): boolean {
    return false;
}

export function hasActiveColorFilter(color?: EffectColorConfig): boolean {
    if (!color) return false;
    const hue = Math.round(color.hue ?? 0) % 360;
    const sat = color.saturation ?? 1;
    const bright = color.brightness ?? 1;
    const contrast = color.contrast ?? 1;
    const tintStr = color.tintStrength ?? 0;
    const opacity = color.opacity ?? 1;
    return (
        hue !== 0 ||
        Math.abs(sat - 1) > 0.01 ||
        Math.abs(bright - 1) > 0.01 ||
        Math.abs(contrast - 1) > 0.01 ||
        (Boolean(color.tintColor) && tintStr > 0.01) ||
        opacity < 0.99 ||
        Boolean(color.invert) ||
        hasAnimatedColorFade(color)
    );
}

export function hasActiveMotion(motion?: EffectMotionConfig): boolean {
    if (!motion) return false;
    return (
        (motion.mode != null && motion.mode !== "none") ||
        (motion.scaleMode != null && motion.scaleMode !== "none") ||
        Math.abs(motion.spinSpeed ?? 0) > 0.1 ||
        Math.abs(motion.shakeIntensity ?? 0) > 0.005
    );
}

export function evaluateColorOpacity(
    color: EffectColorConfig | undefined,
    elapsedMs: number,
    totalDurationMs: number
): number {
    const baseOpacity = Math.max(0.05, Math.min(1, color?.opacity ?? 1));
    if (!color) return baseOpacity;
    const fadeIn = Math.max(0, color.fadeInMs ?? 0);
    const fadeOut = Math.max(0, color.fadeOutMs ?? 0);
    let factor = 1;

    if (fadeIn > 0 && elapsedMs < fadeIn) {
        factor = Math.min(factor, Math.max(0, elapsedMs / fadeIn));
    }
    if (fadeOut > 0 && totalDurationMs > 0) {
        const remaining = totalDurationMs - elapsedMs;
        if (remaining < fadeOut) {
            factor = Math.min(factor, Math.max(0, remaining / fadeOut));
        }
    }
    return Math.max(0, Math.min(1, baseOpacity * factor));
}

function parseHexColor(hex?: string): [number, number, number] {
    if (!hex) return [1, 1, 1];
    const clean = hex.replace("#", "").trim();
    if (clean.length === 3) {
        const r = parseInt(clean[0] + clean[0], 16) / 255;
        const g = parseInt(clean[1] + clean[1], 16) / 255;
        const b = parseInt(clean[2] + clean[2], 16) / 255;
        return [isNaN(r) ? 1 : r, isNaN(g) ? 1 : g, isNaN(b) ? 1 : b];
    }
    if (clean.length >= 6) {
        const r = parseInt(clean.slice(0, 2), 16) / 255;
        const g = parseInt(clean.slice(2, 4), 16) / 255;
        const b = parseInt(clean.slice(4, 6), 16) / 255;
        return [isNaN(r) ? 1 : r, isNaN(g) ? 1 : g, isNaN(b) ? 1 : b];
    }
    return [1, 1, 1];
}

// Build a GPU-accelerated SkSL shader string with contrast and dynamic opacity uniform
export function createColorFilterSksl(color: EffectColorConfig): string {
    const hueRad = (((color.hue ?? 0) % 360) * Math.PI) / 180;
    const sat = Math.max(0, Math.min(3, color.saturation ?? 1));
    const bright = Math.max(0.1, Math.min(3, color.brightness ?? 1));
    const contrast = Math.max(0.2, Math.min(3, color.contrast ?? 1));
    const [tr, tg, tb] = parseHexColor(color.tintColor);
    const tintStr = color.tintColor ? Math.max(0, Math.min(1, color.tintStrength ?? 0)) : 0;
    const invertFlag = color.invert ? 1.0 : 0.0;

    return `
uniform shader scene;
uniform float uOpacity;
half4 main(float2 coord) {
    half4 c = scene.eval(coord);
    if (c.a <= 0.001) {
        return half4(0.0);
    }
    float3 rgb = float3(c.rgb) / float(c.a);
    float rad = ${hueRad.toFixed(5)};
    if (abs(rad) > 0.0001) {
        float3 k = float3(0.57735027);
        float cosA = cos(rad);
        float sinA = sin(rad);
        rgb = rgb * cosA + cross(k, rgb) * sinA + k * dot(k, rgb) * (1.0 - cosA);
    }
    float lum = dot(rgb, float3(0.2126, 0.7152, 0.0722));
    rgb = mix(float3(lum), rgb, ${sat.toFixed(4)});
    rgb = (rgb - 0.5) * ${contrast.toFixed(4)} + 0.5;
    rgb = rgb * ${bright.toFixed(4)};
    if (${tintStr.toFixed(4)} > 0.001) {
        rgb = mix(rgb, float3(${tr.toFixed(4)}, ${tg.toFixed(4)}, ${tb.toFixed(4)}), ${tintStr.toFixed(4)});
    }
    if (${invertFlag.toFixed(1)} > 0.5) {
        rgb = float3(1.0) - clamp(rgb, 0.0, 1.0);
    }
    rgb = clamp(rgb, 0.0, 1.0);
    float outA = clamp(float(c.a) * uOpacity, 0.0, 1.0);
    return half4(half3(rgb * outA), half(outA));
}
`.trim();
}

// Create an Owlbear Rodeo ATTACHMENT effect item bound to a spawned spell image
// Disabled to prevent opaque black bounding boxes over the map canvas
export function buildColorAttachmentItem(_image: Image, _color?: EffectColorConfig): Item | null {
    return null;
}

// Shared math used by both real-time OBR map playback and workshop preview canvas
export function evaluateMotionSample(
    motion: EffectMotionConfig,
    progressRaw: number,
    elapsedMs: number,
    basePos: Vector2,
    pathSource: Vector2,
    pathDestination: Vector2,
    unitPx: number
): MotionTransformSample {
    const tClamped = Math.max(0, Math.min(1, progressRaw));
    const easeFn = getEasingFunction(motion.easing || "EASE_OUT");
    const t = easeFn(tClamped);

    const startPt = motion.reverse ? pathDestination : pathSource;
    const endPt = motion.reverse ? pathSource : pathDestination;

    let pos: Vector2 = { x: basePos.x, y: basePos.y };
    let tangentAngleDeg: number | undefined = undefined;

    if (motion.mode === "linear") {
        pos = {
            x: startPt.x + (endPt.x - startPt.x) * t,
            y: startPt.y + (endPt.y - startPt.y) * t
        };
        tangentAngleDeg = Math.atan2(endPt.y - startPt.y, endPt.x - startPt.x) * (180 / Math.PI);
    } else if (motion.mode === "arc") {
        const dx = endPt.x - startPt.x;
        const dy = endPt.y - startPt.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const perpX = -dy / len;
        const perpY = dx / len;
        const peak = (motion.arcHeight ?? 1.5) * unitPx;
        const offset = 4 * t * (1 - t) * peak;

        pos = {
            x: startPt.x + dx * t + perpX * offset,
            y: startPt.y + dy * t + perpY * offset
        };

        const dOffsetDt = 4 * (1 - 2 * t) * peak;
        const vx = dx + perpX * dOffsetDt;
        const vy = dy + perpY * dOffsetDt;
        tangentAngleDeg = Math.atan2(vy, vx) * (180 / Math.PI);
    } else if (motion.mode === "boomerang") {
        const dx = endPt.x - startPt.x;
        const dy = endPt.y - startPt.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const perpX = -dy / len;
        const perpY = dx / len;
        const peak = (motion.arcHeight ?? 1.4) * unitPx;

        const phase = tClamped <= 0.5 ? tClamped * 2 : (1 - tClamped) * 2;
        const side = tClamped <= 0.5 ? 1 : -1;
        const offset = Math.sin(phase * Math.PI) * peak * side;

        pos = {
            x: startPt.x + dx * phase + perpX * offset,
            y: startPt.y + dy * phase + perpY * offset
        };
        tangentAngleDeg = Math.atan2(dy, dx) * (180 / Math.PI) + (tClamped > 0.5 ? 180 : 0);
    } else if (motion.mode === "orbit") {
        const radiusPx = (motion.orbitRadius ?? 1.2) * unitPx;
        const turns = motion.orbitTurns ?? 1.5;
        const dir = motion.reverse ? -1 : 1;
        const angle = tClamped * Math.PI * 2 * turns * dir;
        pos = {
            x: basePos.x + Math.cos(angle) * radiusPx,
            y: basePos.y + Math.sin(angle) * radiusPx
        };
    }

    // Apply subtle continuous vibration jitter if configured
    const shakeAmp = Math.max(0, motion.shakeIntensity ?? 0) * unitPx;
    if (shakeAmp > 0.001) {
        pos = {
            x: pos.x + Math.sin(elapsedMs * 0.067) * shakeAmp,
            y: pos.y + Math.cos(elapsedMs * 0.089) * shakeAmp
        };
    }

    let scaleMultiplier = 1;
    if (motion.scaleMode === "pop_in") {
        const p = Math.min(1, tClamped / 0.28);
        const eased = 1 - Math.pow(1 - p, 3);
        scaleMultiplier = 0.15 + 0.85 * eased;
    } else if (motion.scaleMode === "shrink_out") {
        const p = Math.max(0, (tClamped - 0.55) / 0.45);
        scaleMultiplier = Math.max(0.05, 1 - p * p);
    } else if (motion.scaleMode === "pulse") {
        scaleMultiplier = 1 + Math.sin(tClamped * Math.PI * 4) * 0.18;
    } else if (motion.scaleMode === "expand") {
        scaleMultiplier = 0.3 + 1.3 * easeFn(tClamped);
    } else if (motion.scaleMode === "custom_ramp") {
        const s0 = Math.max(0.05, motion.startScale ?? 1);
        const s1 = Math.max(0.05, motion.endScale ?? 1);
        scaleMultiplier = s0 + (s1 - s0) * t;
    }

    const spinSpeed = motion.spinSpeed ?? 0;
    const rotationDelta = (spinSpeed * elapsedMs) / 1000;

    return {
        position: pos,
        scaleMultiplier,
        rotationDelta,
        tangentAngleDeg: motion.orientToPath === false ? undefined : tangentAngleDeg
    };
}

// Drive real-time local animation on spawned effect items using OBR.scene.local fastUpdate (zero network broadcast!)
export async function runAnimatedLocalEffects(
    images: Image[],
    attachments: Item[],
    durationMs: number,
    motion: EffectMotionConfig | undefined,
    pathSource: Vector2,
    pathDestination: Vector2,
    dpi: number,
    color?: EffectColorConfig
): Promise<void> {
    const allItems: Item[] = [...images, ...attachments];
    const allIds = allItems.map(i => i.id);
    const currentGen = getActiveEffectGeneration();
    trackActiveLocalIds(allIds);

    await OBR.scene.local.addItems(allItems);

    const safeDuration = Math.min(27000, Math.max(150, durationMs));
    const motionActive = hasActiveMotion(motion);
    const fadeActive = hasAnimatedColorFade(color);
    const imageMap = new Map(
        images.map(img => [
            img.id,
            {
                position: { x: img.position.x, y: img.position.y },
                scale: { x: img.scale.x, y: img.scale.y },
                rotation: img.rotation ?? 0
            }
        ])
    );

    const rawRate = Number(getSettingsValue(LOCAL_STORAGE_KEYS.ANIMATION_UPDATE_RATE)) || 30;
    const frameIntervalMs = 1000 / Math.max(15, Math.min(60, rawRate));
    let currentTrackedItems: Item[] = fadeActive ? allItems.map(i => ({ ...i })) : images.map(i => ({ ...i }));

    try {
        await new Promise<void>(resolve => {
            const startTime = performance.now();
            let lastEmitTime = -Infinity;
            let updateInFlight = false;
            let finished = false;

            const step = (now: number) => {
                if (finished) return;
                if (currentGen !== getActiveEffectGeneration()) {
                    finished = true;
                    resolve();
                    return;
                }

                const elapsed = now - startTime;
                const isDone = elapsed >= safeDuration;

                if (!updateInFlight && (isDone || now - lastEmitTime >= frameIntervalMs)) {
                    lastEmitTime = now;
                    const progress = Math.min(1, elapsed / safeDuration);
                    const curOpacity = fadeActive
                        ? evaluateColorOpacity(color, elapsed, safeDuration)
                        : 1;

                    const prevSnapshot = currentTrackedItems;
                    const nextValues = new Map<
                        string,
                        { position?: Vector2; scale?: Vector2; rotation?: number; opacity?: number }
                    >();
                    updateInFlight = true;
                    OBR.scene.local
                        .updateItems(
                            prevSnapshot,
                            drafts => {
                                for (const draft of drafts) {
                                    const base = imageMap.get(draft.id);
                                    if (base && motionActive && motion) {
                                        const sample = evaluateMotionSample(
                                            motion,
                                            progress,
                                            elapsed,
                                            base.position,
                                            pathSource,
                                            pathDestination,
                                            dpi || 150
                                        );
                                        const nextScale = {
                                            x: base.scale.x * sample.scaleMultiplier,
                                            y: base.scale.y * sample.scaleMultiplier
                                        };
                                        const nextRot =
                                            sample.tangentAngleDeg !== undefined &&
                                            Math.abs(motion.spinSpeed ?? 0) < 0.1
                                                ? sample.tangentAngleDeg
                                                : base.rotation + sample.rotationDelta;
                                        draft.position = sample.position;
                                        draft.scale = nextScale;
                                        draft.rotation = nextRot;
                                        nextValues.set(draft.id, {
                                            position: sample.position,
                                            scale: nextScale,
                                            rotation: nextRot
                                        });
                                    } else if (fadeActive && draft.type === "EFFECT") {
                                        const effectDraft = draft as any;
                                        if (Array.isArray(effectDraft.uniforms)) {
                                            effectDraft.uniforms = effectDraft.uniforms.map((u: any) =>
                                                u.name === "uOpacity" ? { ...u, value: curOpacity } : u
                                            );
                                            nextValues.set(draft.id, { opacity: curOpacity });
                                        }
                                    }
                                }
                            },
                            true
                        )
                        .then(() => {
                            currentTrackedItems = prevSnapshot.map(item => {
                                const upd = nextValues.get(item.id);
                                if (!upd) return item;
                                return {
                                    ...item,
                                    ...(upd.position ? { position: upd.position } : {}),
                                    ...(upd.scale ? { scale: upd.scale } : {}),
                                    ...(upd.rotation !== undefined ? { rotation: upd.rotation } : {})
                                };
                            });
                        })
                        .catch(() => {})
                        .finally(() => {
                            updateInFlight = false;
                        });
                }

                if (isDone) {
                    finished = true;
                    resolve();
                } else {
                    requestAnimationFrame(step);
                }
            };
            requestAnimationFrame(step);
        });
    } catch (err) {
        console.warn("[Embers] Animated local effect fallback", err);
        await waitMs(safeDuration);
    } finally {
        untrackActiveLocalIds(allIds);
        if (currentGen === getActiveEffectGeneration()) {
            OBR.scene.local.deleteItems(allIds).catch(() => {});
        }
    }
}

// Execute token impact actions such as hit shake, knockback, pull, blink, or flash
export async function runTokenImpactAction(
    action: TokenImpactAction,
    dpi: number,
    canCommitGlobal: boolean
): Promise<void> {
    if (!canCommitGlobal || !action || action.type === "none") return;

    const unitPx = dpi || 150;
    const isCasterAction = action.type === "blink_caster";
    const subjectId = isCasterAction ? action.casterId : action.targetId;
    if (!subjectId) return;

    const items = await OBR.scene.items.getItems([subjectId]);
    if (items.length === 0 || !isImage(items[0])) return;
    const subject = items[0];
    const startPos = { x: subject.position.x, y: subject.position.y };

    if (action.type === "shake_target") {
        let stopFn: (() => void) | null = null;
        try {
            const [update, stop] = await OBR.interaction.startItemInteraction([subject]);
            stopFn = stop;
            const shakeDuration = 300;
            const amp = unitPx * 0.16;
            await new Promise<void>(resolve => {
                const startAt = performance.now();
                let lastTick = -Infinity;
                const tick = (now: number) => {
                    const elapsed = now - startAt;
                    const done = elapsed >= shakeDuration;
                    if (done || now - lastTick >= 33) {
                        lastTick = now;
                        const p = Math.min(1, elapsed / shakeDuration);
                        const decay = 1 - p;
                        const wave = done ? 0 : Math.sin(p * Math.PI * 10) * amp * decay;
                        update(drafts => {
                            if (drafts[0]) {
                                drafts[0].position = { x: startPos.x + wave, y: startPos.y };
                            }
                        });
                    }
                    if (done) resolve();
                    else requestAnimationFrame(tick);
                };
                requestAnimationFrame(tick);
            });
        } finally {
            if (stopFn) stopFn();
        }
        return;
    }

    if (action.type === "flash_target") {
        let stopFn: (() => void) | null = null;
        try {
            const [update, stop] = await OBR.interaction.startItemInteraction([subject]);
            stopFn = stop;
            for (let i = 0; i < 3; i++) {
                update(d => {
                    if (d[0]) d[0].visible = false;
                });
                await waitMs(55);
                update(d => {
                    if (d[0]) d[0].visible = true;
                });
                await waitMs(55);
            }
        } finally {
            if (stopFn) stopFn();
        }
        return;
    }

    let destPos: Vector2 | null = null;
    if (action.type === "blink_caster" && action.targetPos) {
        destPos = { x: action.targetPos.x, y: action.targetPos.y };
    } else if (
        (action.type === "knockback_target" || action.type === "pull_target") &&
        action.casterPos
    ) {
        const dx = startPos.x - action.casterPos.x;
        const dy = startPos.y - action.casterPos.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const distSquares = Math.max(0.5, action.distance ?? 1);
        const dir = action.type === "pull_target" ? -1 : 1;
        const movePx =
            action.type === "pull_target"
                ? Math.min(distSquares * unitPx, Math.max(0, len - unitPx))
                : distSquares * unitPx;
        destPos = {
            x: startPos.x + (dx / len) * movePx * dir,
            y: startPos.y + (dy / len) * movePx * dir
        };
    }

    if (!destPos) return;

    let stopFn: (() => void) | null = null;
    try {
        const [update, stop] = await OBR.interaction.startItemInteraction([subject]);
        stopFn = stop;
        const slideMs = 240;
        const ease = getEasingFunction("EASE_OUT");
        await new Promise<void>(resolve => {
            const startAt = performance.now();
            let lastTick = -Infinity;
            const tick = (now: number) => {
                const elapsed = now - startAt;
                const done = elapsed >= slideMs;
                if (done || now - lastTick >= 33) {
                    lastTick = now;
                    const t = done ? 1 : ease(Math.min(1, elapsed / slideMs));
                    update(drafts => {
                        if (drafts[0]) {
                            drafts[0].position = {
                                x: startPos.x + (destPos!.x - startPos.x) * t,
                                y: startPos.y + (destPos!.y - startPos.y) * t
                            };
                        }
                    });
                }
                if (done) resolve();
                else requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
        });
        await OBR.scene.items.updateItems([subject.id], drafts => {
            if (drafts[0]) {
                drafts[0].position = destPos!;
            }
        });
    } finally {
        if (stopFn) stopFn();
    }
}