// src/effects/messageListener.ts
import { EffectInstruction, InteractionData, MessageType } from "../types/messageListener";
import { LOCAL_STORAGE_KEYS, getSettingsValue } from "../components/Settings/settings";
import OBR, { Image, InteractionManager, Vector2, isImage } from "@owlbear-rodeo/sdk";
import { log_error } from "../logging";

import { AOEEffectMessage } from "../types/aoe";
import { APP_KEY } from "../config";
import { ConeMessage } from "../types/cone";
import { ProjectileMessage } from "../types/projectile";
import { actions } from "./actions";
import {
    EffectVisualOptions,
    buildCustomAssetImage,
    getDistance,
    getEffect,
    getEffectURL,
    getRotation,
    getVariantName,
    isBuiltinTrustedUrl,
    isCanvasPrewarmed,
    nextVideoVariantSeq,
    prefetchAssets,
    registerEffect,
    spellMetadataKey
} from "./effects";

import { projectile } from "./projectile";
import { cone } from "./cone";
import { aoe } from "./aoe";
import { runTokenImpactAction } from "./advancedRuntime";
import { createChunkedReceiver } from "../components/StoryManager/storySyncCodec";
import { waitMs, preloadSound, scheduleSpellSound, ScheduledSoundHandle } from "../utils";

export const MESSAGE_CHANNEL = `${APP_KEY}/effects`;
export const BLUEPRINTS_CHANNEL = `${APP_KEY}/blueprints`;
const WARM_AUDIO_SYNC_OFFSET_MS = 30;
const COLD_AUDIO_SYNC_OFFSET_MS = 65;
const SOUND_PRELOAD_BARRIER_TIMEOUT_MS = 220;
const INTERACTION_WATCHDOG_MS = 28000;
export type InteractionUpdateFunc = (items: Image[], elapsed: number) => boolean;

export interface Interaction {
    manager: InteractionManager<Image[]>;
    registerUpdates: (items: Image[], onUpdate: InteractionUpdateFunc) => Promise<Image[]>;
    trackedIDs: string[];
    getLastKnownState: (items: string[]) => Image[];
    active: () => boolean;
}


const processedCastIds: string[] = [];
const processedCastIdSet = new Set<string>();

function markCastIdProcessed(castId?: string): boolean {
    if (!castId) return true;
    if (processedCastIdSet.has(castId)) return false;
    processedCastIdSet.add(castId);
    processedCastIds.push(castId);
    if (processedCastIds.length > 80) {
        const oldest = processedCastIds.shift();
        if (oldest) processedCastIdSet.delete(oldest);
    }
    return true;
}

function collectAllSoundUrls(instructions: EffectInstruction[], out: Set<string>) {
    for (const inst of instructions) {
        if (!inst) continue;
        if (inst.sound && inst.sound !== "none") {
            out.add(inst.sound);
        }
        if (Array.isArray(inst.sounds)) {
            for (const track of inst.sounds) {
                if (track?.url && track.url !== "none") {
                    out.add(track.url);
                }
            }
        }
        if (Array.isArray(inst.instructions) && inst.instructions.length > 0) {
            collectAllSoundUrls(inst.instructions, out);
        }
    }
}
function resolveInstructionVideoUrls(instruction: EffectInstruction, dpi: number): string[] {
    if (instruction.type !== "effect") {
        return [];
    }
    if (instruction.customAsset?.url) {
        return [instruction.customAsset.url];
    }
    if (typeof instruction.id !== "string") {
        return [];
    }
    const effect = getEffect(instruction.id);
    if (!effect || !instruction.effectProperties) {
        return [];
    }

    const urls: string[] = [];
    if (effect.type === "TARGET" || effect.type === "WALL") {
        const props = instruction.effectProperties as ProjectileMessage;
        if (props.source && props.destination) {
            const distance = getDistance(props.source, props.destination) / (dpi || 200);
            const variantName = getVariantName(instruction.id, distance * effect.dpi);
            if (variantName) {
                const copies = props.copies && props.copies > 0 ? props.copies : 1;
                for (let i = 0; i < copies; i++) {
                    const url = getEffectURL(
                        instruction.id,
                        variantName,
                        i % effect.variants[variantName].name.length
                    );
                    if (url) urls.push(url);
                }
            }
        }
    } else if (effect.type === "CONE" || effect.type === "CIRCLE") {
        const props = instruction.effectProperties as AOEEffectMessage | ConeMessage;
        const size = props.size && props.size > 0 ? props.size : 1;
        const variantName = getVariantName(instruction.id, size * effect.dpi);
        if (variantName) {
            const forcedVariant = instruction.forceVariant;
            const variantIndex = forcedVariant ? forcedVariant % effect.variants[variantName].name.length : undefined;
            const url = getEffectURL(instruction.id, variantName, variantIndex);
            if (url) urls.push(url);
        }
    }
    return urls;
}

function collectAllVideoUrls(instructions: EffectInstruction[], dpi: number, out: Set<string>) {
    for (const inst of instructions) {
        if (!inst) continue;
        if (inst.type === "effect") {
            const expanded = expandPatternInstances(inst, dpi);
            for (const entry of expanded) {
                for (const url of resolveInstructionVideoUrls(entry.instruction, dpi)) {
                    out.add(url.split("#")[0]);
                }
            }
        } else {
            for (const url of resolveInstructionVideoUrls(inst, dpi)) {
                out.add(url.split("#")[0]);
            }
        }
        if (Array.isArray(inst.instructions) && inst.instructions.length > 0) {
            collectAllVideoUrls(inst.instructions, dpi, out);
        }
    }
}

async function createItemInteractions({ ids, count }: InteractionData, localOnly: boolean): Promise<Interaction> {
    const originalItems = await OBR.scene.items.getItems(ids);
    const localItems = originalItems
        .map(item => ({ ...item, id: `embers-copy-${item.id}`, visible: true }))
        .filter(item => isImage(item));
    const localItemIDs = localItems.map(item => item.id);
    const originalItemIDs = originalItems.map(item => item.id);

    const setupPromises = [OBR.scene.local.addItems(localItems)];
    if (!localOnly) {
        setupPromises.push(
            OBR.scene.items.updateItems(originalItems, items => {
                for (const item of items) {
                    item.visible = false;
                }
            })
        );
    }
    await Promise.all(setupPromises);

    const [update, stop] = await OBR.interaction.startItemInteraction(localItems);
    const ongoingUpdaters: {
        start: number;
        onUpdate: InteractionUpdateFunc;
        items: Image[];
        resolve: (items: Image[]) => void;
        resolved: boolean;
    }[] = [];

    const updateDelay = 1000 / Math.max(15, Math.min(60, Number(getSettingsValue(LOCAL_STORAGE_KEYS.ANIMATION_UPDATE_RATE)) || 30));

    let latestItems: Image[] = [];
    let lastUpdateTime = 0;
    let stopped = false;
    let rafId = 0;

    const finalizeInteraction = () => {
        if (stopped) return;
        stopped = true;
        if (rafId) cancelAnimationFrame(rafId);
        window.clearTimeout(watchdogTimer);
        for (const updater of ongoingUpdaters) {
            if (!updater.resolved) {
                updater.resolved = true;
                updater.resolve(updater.items);
            }
        }
        ongoingUpdaters.length = 0;
        try {
            stop();
        } catch {
            // Ignore stop errors
        }
        if (!localOnly) {
            OBR.scene.items
                .updateItems(originalItemIDs, items => {
                    for (const item of items) {
                        const localItem = latestItems.find(
                            latestItem => latestItem.id === `embers-copy-${item.id}`
                        );
                        if (!localItem) {
                            item.visible = true;
                            continue;
                        }
                        item.visible = localItem.visible ?? true;
                        item.position = localItem.position;
                        item.scale = localItem.scale;
                        item.rotation = localItem.rotation;
                        item.locked = localItem.locked;
                    }
                })
                .catch(() => {});
        }
        OBR.scene.local.deleteItems(localItemIDs).catch(() => {});
    };

    const watchdogTimer = window.setTimeout(() => {
        if (count > 0) {
            count = 0;
            finalizeInteraction();
        }
    }, INTERACTION_WATCHDOG_MS);

    const afterDelay = (timestamp: number) => {
        if (stopped) return;
        if (timestamp - lastUpdateTime >= updateDelay) {
            lastUpdateTime = timestamp;
            const now = Date.now();
            latestItems = update(itemsToUpdate => {
                for (const updater of ongoingUpdaters) {
                    const elapsed = now - updater.start;
                    const updaterItemIDs = updater.items.map(item =>
                        item.id.startsWith("embers-copy-") ? item.id : `embers-copy-${item.id}`
                    );
                    const matched = itemsToUpdate.filter(itemToUpdate =>
                        updaterItemIDs.includes(itemToUpdate.id.toString())
                    );
                    if (matched.length === 0) {
                        count--;
                        updater.resolve(updater.items);
                        updater.resolved = true;
                        continue;
                    }
                    const keepGoing = updater.onUpdate(matched, elapsed);
                    if (!keepGoing) {
                        count--;
                        updater.resolve(updater.items);
                        updater.resolved = true;
                    }
                }
            });

            for (let i = ongoingUpdaters.length - 1; i >= 0; i--) {
                if (ongoingUpdaters[i].resolved === true) {
                    ongoingUpdaters.splice(i, 1);
                }
            }
        }

        if (count > 0) {
            rafId = requestAnimationFrame(afterDelay);
        } else {
            finalizeInteraction();
        }
    };

    rafId = requestAnimationFrame(afterDelay);

    const registerUpdates = async (items: Image[], onUpdate: InteractionUpdateFunc) => {
        return new Promise<Image[]>(resolve => {
            ongoingUpdaters.push({
                start: new Date().getTime(),
                items,
                onUpdate,
                resolve,
                resolved: false
            });
        });
    };

    const getLastKnownState = (items: string[]) => {
        if (count > 0) {
            return latestItems.filter(item => items.includes(item.id));
        }
        return [];
    };

    const onUserCalledStop = () => {
        count = 0;
        finalizeInteraction();
    };

    return {
        manager: [update, onUserCalledStop],
        registerUpdates,
        trackedIDs: ids,
        getLastKnownState,
        active: () => count > 0
    };
}

// Compute combined screen-space and cast-axis offset in pixels
function computeCombinedOffsetPx(instruction: EffectInstruction, dpi: number): Vector2 {
    const unitPx = dpi || 150;
    let dx = (instruction.offsetX ?? 0) * unitPx;
    let dy = (instruction.offsetY ?? 0) * unitPx;

    const axialForward = (instruction.axialOffsetX ?? 0) * unitPx;
    const axialSide = (instruction.axialOffsetY ?? 0) * unitPx;

    if (Math.abs(axialForward) > 0.001 || Math.abs(axialSide) > 0.001) {
        const props = instruction.effectProperties as any;
        const src: Vector2 | undefined = instruction.pathSource ?? props?.source;
        const dst: Vector2 | undefined = instruction.pathDestination ?? props?.destination;
        let angleRad = 0;
        if (src && dst && (Math.abs(dst.x - src.x) > 0.01 || Math.abs(dst.y - src.y) > 0.01)) {
            angleRad = Math.atan2(dst.y - src.y, dst.x - src.x);
        } else if (typeof props?.rotation === "number") {
            angleRad = (props.rotation * Math.PI) / 180;
        }
        const cosA = Math.cos(angleRad);
        const sinA = Math.sin(angleRad);
        dx += cosA * axialForward - sinA * axialSide;
        dy += sinA * axialForward + cosA * axialSide;
    }

    return { x: dx, y: dy };
}

function buildVisualOptions(
    instruction: EffectInstruction,
    dpi: number,
    dx: number,
    dy: number,
    deterministicId?: string
): EffectVisualOptions {
    const hasCustomDurationCutoff = instruction.duration != undefined;
    const isExplicitDuration =
        hasCustomDurationCutoff ||
        (instruction.loops != undefined && instruction.loops > 1);

    return {
        flipX: instruction.flipX,
        flipY: instruction.flipY,
        scaleX: instruction.scaleX,
        scaleY: instruction.scaleY,
        rotationOffset: instruction.rotationOffset,
        color: instruction.color,
        motion: instruction.motion,
        pathSource: instruction.pathSource
            ? { x: instruction.pathSource.x + dx, y: instruction.pathSource.y + dy }
            : undefined,
        pathDestination: instruction.pathDestination
            ? { x: instruction.pathDestination.x + dx, y: instruction.pathDestination.y + dy }
            : undefined,
        dpi,
        isExplicitDuration,
        hasCustomDurationCutoff,
        deterministicId
    };
}

function resolveEffectGeometryType(instruction: EffectInstruction): "CIRCLE" | "CONE" | "TARGET" | "WALL" {
    if (instruction.customAsset) {
        return instruction.customAsset.effectType;
    }
    if (typeof instruction.id === "string") {
        const eff = getEffect(instruction.id);
        if (eff) return eff.type;
    }
    return "CIRCLE";
}

function applyRandomInstanceScale(inst: EffectInstruction): EffectInstruction {
    const minS = inst.pattern?.minScale;
    const maxS = inst.pattern?.maxScale;
    if (minS == undefined && maxS == undefined) return inst;
    const lo = Math.max(0.1, minS ?? 1);
    const hi = Math.max(lo, maxS ?? lo);
    if (Math.abs(hi - lo) < 0.01 && Math.abs(lo - 1) < 0.01) return inst;
    const factor = lo + Math.random() * (hi - lo);
    return {
        ...inst,
        scaleX: (inst.scaleX ?? 1) * factor,
        scaleY: (inst.scaleY ?? 1) * factor
    };
}

// Expand pattern config into concrete staggered effect instances including multi-target chaining and waves
function expandPatternInstances(
    rawInstruction: EffectInstruction,
    dpi: number
): Array<{ instruction: EffectInstruction; extraDelay: number }> {
    const unitPx = dpi || 150;
    const effType = resolveEffectGeometryType(rawInstruction);

    // Apply pathRatio interpolation for AOE or Cone positioned along the cast line
    let instruction = rawInstruction;
    if (
        instruction.pathRatio != undefined &&
        instruction.pathSource &&
        instruction.pathDestination &&
        instruction.effectProperties &&
        (effType === "CIRCLE" || effType === "CONE")
    ) {
        const r = instruction.pathRatio;
        const interpPos: Vector2 = {
            x: instruction.pathSource.x + (instruction.pathDestination.x - instruction.pathSource.x) * r,
            y: instruction.pathSource.y + (instruction.pathDestination.y - instruction.pathSource.y) * r
        };
        instruction = {
            ...instruction,
            effectProperties: {
                ...(instruction.effectProperties as any),
                source: interpPos
            }
        };
    }

    const pattern = instruction.pattern;
    const mode = pattern?.mode ?? "single";
    const scatterPx = Math.max(0, pattern?.scatterRadius ?? 0) * unitPx;
    const waves = Math.max(1, Math.min(8, Math.round(pattern?.waves ?? 1)));
    const waveDelayMs = Math.max(0, pattern?.waveDelayMs ?? 350);

    const jitterPoint = (pt: Vector2): Vector2 => {
        if (scatterPx <= 0) return pt;
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * scatterPx;
        return { x: pt.x + Math.cos(a) * r, y: pt.y + Math.sin(a) * r };
    };

    const buildSingleWave = (): Array<{ instruction: EffectInstruction; extraDelay: number }> => {
        if (!instruction.effectProperties) {
            return [{ instruction, extraDelay: 0 }];
        }

        const props = instruction.effectProperties as any;

        // Multi-target sequential bounce such as Chain Lightning: T0 -> T1 -> T2 -> T3
        if (mode === "chain_bounce") {
            const chain = instruction.chainTargets;
            const staggerMs = Math.max(0, pattern?.staggerMs ?? 180);
            const points: Vector2[] =
                chain && chain.length >= 2
                    ? chain
                    : [
                          instruction.pathSource ?? props.source ?? { x: 0, y: 0 },
                          instruction.pathDestination ?? props.destination ?? { x: unitPx * 4, y: 0 }
                      ];

            const instances: Array<{ instruction: EffectInstruction; extraDelay: number }> = [];
            for (let i = 0; i < points.length - 1; i++) {
                const segStart = points[i];
                const segEnd = jitterPoint(points[i + 1]);
                const segAngle = Math.atan2(segEnd.y - segStart.y, segEnd.x - segStart.x) * (180 / Math.PI);

                if (effType === "TARGET" || effType === "WALL") {
                    instances.push({
                        extraDelay: staggerMs * i,
                        instruction: applyRandomInstanceScale({
                            ...instruction,
                            effectProperties: { ...props, source: segStart, destination: segEnd },
                            pathSource: segStart,
                            pathDestination: segEnd
                        })
                    });
                } else if (effType === "CONE") {
                    instances.push({
                        extraDelay: staggerMs * i,
                        instruction: applyRandomInstanceScale({
                            ...instruction,
                            effectProperties: { ...props, source: segStart, rotation: segAngle },
                            pathSource: segStart,
                            pathDestination: segEnd
                        })
                    });
                } else {
                    const fliesAlong =
                        instruction.motion?.mode === "linear" ||
                        instruction.motion?.mode === "arc" ||
                        instruction.motion?.mode === "boomerang";
                    instances.push({
                        extraDelay: staggerMs * i,
                        instruction: applyRandomInstanceScale({
                            ...instruction,
                            effectProperties: {
                                ...props,
                                source: fliesAlong ? segStart : segEnd,
                                rotation: segAngle
                            },
                            pathSource: segStart,
                            pathDestination: segEnd
                        })
                    });
                }
            }
            return instances;
        }

        // Primary target forks simultaneously or staggered to all secondary targets: T1 -> T2, T1 -> T3, ...
        if (mode === "target_fork") {
            const chain = instruction.chainTargets;
            const staggerMs = Math.max(0, pattern?.staggerMs ?? 60);
            const instances: Array<{ instruction: EffectInstruction; extraDelay: number }> = [];

            if (chain && chain.length >= 3) {
                const hub = chain[1];
                const branches = chain.slice(2);
                for (let i = 0; i < branches.length; i++) {
                    const branchEnd = jitterPoint(branches[i]);
                    const branchAngle = Math.atan2(branchEnd.y - hub.y, branchEnd.x - hub.x) * (180 / Math.PI);
                    if (effType === "TARGET" || effType === "WALL") {
                        instances.push({
                            extraDelay: staggerMs * i,
                            instruction: applyRandomInstanceScale({
                                ...instruction,
                                effectProperties: { ...props, source: hub, destination: branchEnd },
                                pathSource: hub,
                                pathDestination: branchEnd
                            })
                        });
                    } else if (effType === "CONE") {
                        instances.push({
                            extraDelay: staggerMs * i,
                            instruction: applyRandomInstanceScale({
                                ...instruction,
                                effectProperties: { ...props, source: hub, rotation: branchAngle },
                                pathSource: hub,
                                pathDestination: branchEnd
                            })
                        });
                    } else {
                        const fliesAlong =
                            instruction.motion?.mode === "linear" ||
                            instruction.motion?.mode === "arc" ||
                            instruction.motion?.mode === "boomerang";
                        instances.push({
                            extraDelay: staggerMs * i,
                            instruction: applyRandomInstanceScale({
                                ...instruction,
                                effectProperties: {
                                    ...props,
                                    source: fliesAlong ? hub : branchEnd,
                                    rotation: branchAngle
                                },
                                pathSource: hub,
                                pathDestination: branchEnd
                            })
                        });
                    }
                }
                return instances;
            }
            // Fallback when fewer than 3 targets exist: fire caster -> target
            return [{ instruction: applyRandomInstanceScale(instruction), extraDelay: 0 }];
        }

        // Spawn on every selected target token when spawnOnAllTargets is enabled
        if (mode === "single" && instruction.spawnOnAllTargets && instruction.chainTargets && instruction.chainTargets.length > 0) {
            const targetsToHit =
                instruction.chainTargets.length > 1
                    ? instruction.chainTargets.slice(1)
                    : instruction.chainTargets;
            const staggerMs = Math.max(0, pattern?.staggerMs ?? 0);
            const casterOrigin = instruction.chainTargets[0];
            return targetsToHit.map((pt, idx) => {
                const hitPt = jitterPoint(pt);
                const angle = Math.atan2(hitPt.y - casterOrigin.y, hitPt.x - casterOrigin.x) * (180 / Math.PI);
                return {
                    extraDelay: staggerMs * idx,
                    instruction: applyRandomInstanceScale({
                        ...instruction,
                        effectProperties:
                            effType === "TARGET" || effType === "WALL"
                                ? { ...props, source: casterOrigin, destination: hitPt }
                                : { ...props, source: hitPt, rotation: props.rotation ?? angle },
                        pathSource: casterOrigin,
                        pathDestination: hitPt
                    })
                };
            });
        }

        if (mode === "single") {
            const nextProps =
                scatterPx > 0
                    ? effType === "TARGET" || effType === "WALL"
                        ? { ...props, destination: jitterPoint(props.destination) }
                        : { ...props, source: jitterPoint(props.source) }
                    : props;
            return [
                {
                    instruction: applyRandomInstanceScale({ ...instruction, effectProperties: nextProps }),
                    extraDelay: 0
                }
            ];
        }

        if (mode === "radial_burst") {
            const count = Math.max(1, Math.min(24, Math.round(pattern?.count ?? 6)));
            const radiusPx = Math.max(0.25, pattern?.radius ?? 2) * unitPx;
            const staggerMs = Math.max(0, pattern?.staggerMs ?? 0);
            const startAngleDeg = pattern?.startAngleDeg ?? 0;
            const spreadAngleDeg = Math.max(15, Math.min(360, pattern?.spreadAngleDeg ?? 360));
            const dirSign = pattern?.clockwise === false ? -1 : 1;
            const center: Vector2 = props.source ?? { x: 0, y: 0 };
            const instances: Array<{ instruction: EffectInstruction; extraDelay: number }> = [];

            for (let i = 0; i < count; i++) {
                const frac =
                    spreadAngleDeg >= 359
                        ? i / count
                        : count > 1
                        ? i / (count - 1) - 0.5
                        : 0;
                const angleDeg = startAngleDeg + dirSign * frac * spreadAngleDeg;
                const angleRad = (angleDeg * Math.PI) / 180;
                const ringPt = jitterPoint({
                    x: center.x + Math.cos(angleRad) * radiusPx,
                    y: center.y + Math.sin(angleRad) * radiusPx
                });

                if (effType === "TARGET" || effType === "WALL") {
                    instances.push({
                        extraDelay: staggerMs * i,
                        instruction: applyRandomInstanceScale({
                            ...instruction,
                            effectProperties: { ...props, source: center, destination: ringPt },
                            pathSource: center,
                            pathDestination: ringPt
                        })
                    });
                } else if (effType === "CONE") {
                    instances.push({
                        extraDelay: staggerMs * i,
                        instruction: applyRandomInstanceScale({
                            ...instruction,
                            effectProperties: { ...props, source: jitterPoint(center), rotation: angleDeg }
                        })
                    });
                } else {
                    const fliesOutward =
                        instruction.motion?.mode === "linear" ||
                        instruction.motion?.mode === "arc" ||
                        instruction.motion?.mode === "boomerang";
                    instances.push({
                        extraDelay: staggerMs * i,
                        instruction: applyRandomInstanceScale({
                            ...instruction,
                            effectProperties: {
                                ...props,
                                source: fliesOutward ? center : ringPt,
                                rotation: angleDeg
                            },
                            pathSource: fliesOutward ? center : instruction.pathSource,
                            pathDestination: fliesOutward ? ringPt : instruction.pathDestination
                        })
                    });
                }
            }
            return instances;
        }

        if (mode === "rain_zone") {
            const count = Math.max(1, Math.min(30, Math.round(pattern?.count ?? 6)));
            const radiusPx = Math.max(0.5, pattern?.radius ?? 2.5) * unitPx;
            const staggerMs = Math.max(0, pattern?.staggerMs ?? 150);
            const center: Vector2 =
                effType === "TARGET" || effType === "WALL"
                    ? props.destination ?? props.source ?? { x: 0, y: 0 }
                    : props.source ?? { x: 0, y: 0 };
            const instances: Array<{ instruction: EffectInstruction; extraDelay: number }> = [];

            for (let i = 0; i < count; i++) {
                const a = Math.random() * Math.PI * 2;
                const r = Math.sqrt(Math.random()) * radiusPx;
                const dropPt: Vector2 = {
                    x: center.x + Math.cos(a) * r,
                    y: center.y + Math.sin(a) * r
                };
                const skyPt: Vector2 = {
                    x: dropPt.x - unitPx * 1.1,
                    y: dropPt.y - unitPx * 2.2
                };

                if (effType === "TARGET" || effType === "WALL") {
                    instances.push({
                        extraDelay: staggerMs * i,
                        instruction: applyRandomInstanceScale({
                            ...instruction,
                            effectProperties: { ...props, source: skyPt, destination: dropPt },
                            pathSource: skyPt,
                            pathDestination: dropPt
                        })
                    });
                } else {
                    const fallsFromSky =
                        instruction.motion?.mode === "linear" || instruction.motion?.mode === "arc";
                    instances.push({
                        extraDelay: staggerMs * i,
                        instruction: applyRandomInstanceScale({
                            ...instruction,
                            effectProperties: { ...props, source: fallsFromSky ? skyPt : dropPt },
                            pathSource: fallsFromSky ? skyPt : instruction.pathSource,
                            pathDestination: fallsFromSky ? dropPt : instruction.pathDestination
                        })
                    });
                }
            }
            return instances;
        }

        if (mode === "line_march") {
            const count = Math.max(1, Math.min(20, Math.round(pattern?.count ?? 5)));
            const staggerMs = Math.max(0, pattern?.staggerMs ?? 120);
            const startPt: Vector2 = instruction.pathSource ?? props.source ?? { x: 0, y: 0 };
            const endPt: Vector2 =
                instruction.pathDestination ??
                props.destination ?? {
                    x: startPt.x + unitPx * 4,
                    y: startPt.y
                };
            const lineAngleDeg = Math.atan2(endPt.y - startPt.y, endPt.x - startPt.x) * (180 / Math.PI);
            const instances: Array<{ instruction: EffectInstruction; extraDelay: number }> = [];

            for (let i = 0; i < count; i++) {
                const t = count > 1 ? i / (count - 1) : 0.5;
                const stepPt = jitterPoint({
                    x: startPt.x + (endPt.x - startPt.x) * t,
                    y: startPt.y + (endPt.y - startPt.y) * t
                });

                if (effType === "TARGET" || effType === "WALL") {
                    const nextT = count > 1 ? Math.min(1, (i + 1) / (count - 1)) : 1;
                    const nextPt: Vector2 = {
                        x: startPt.x + (endPt.x - startPt.x) * nextT,
                        y: startPt.y + (endPt.y - startPt.y) * nextT
                    };
                    instances.push({
                        extraDelay: staggerMs * i,
                        instruction: applyRandomInstanceScale({
                            ...instruction,
                            effectProperties: { ...props, source: stepPt, destination: nextPt },
                            pathSource: stepPt,
                            pathDestination: nextPt
                        })
                    });
                } else {
                    instances.push({
                        extraDelay: staggerMs * i,
                        instruction: applyRandomInstanceScale({
                            ...instruction,
                            effectProperties: { ...props, source: stepPt, rotation: lineAngleDeg }
                        })
                    });
                }
            }
            return instances;
        }

        return [{ instruction, extraDelay: 0 }];
    };

    const allWaveInstances: Array<{ instruction: EffectInstruction; extraDelay: number }> = [];
    for (let w = 0; w < waves; w++) {
        const waveOffset = w * waveDelayMs;
        for (const item of buildSingleWave()) {
            allWaveInstances.push({
                instruction: item.instruction,
                extraDelay: item.extraDelay + waveOffset
            });
        }
    }
    return allWaveInstances;
}

async function renderCustomAssetInstruction(
    instruction: EffectInstruction,
    dpi: number,
    spellName?: string,
    spellCaster?: string,
    deterministicId?: string
) {
    const asset = instruction.customAsset;
    if (!asset || !asset.url || !instruction.effectProperties) return;

    const { x: dx, y: dy } = computeCombinedOffsetPx(instruction, dpi);
    const rotExtra = instruction.rotationOffset ?? 0;
    const visualOpts = buildVisualOptions(instruction, dpi, dx, dy, deterministicId);

    if (asset.effectType === "TARGET" || asset.effectType === "WALL") {
        const props = instruction.effectProperties as ProjectileMessage;
        if (!props.source || !props.destination) return;

        const src = { x: props.source.x + dx, y: props.source.y + dy };
        const dst = { x: props.destination.x + dx, y: props.destination.y + dy };
        const distance = getDistance(src, dst) / (dpi || 150);
        const rotation = getRotation(src, dst) + rotExtra;
        const copies = props.copies && props.copies > 0 ? props.copies : 1;

        const images: Image[] = [];
        let finalDuration = 0;
        for (let i = 0; i < copies; i++) {
            const built = buildCustomAssetImage(
                asset,
                distance,
                src,
                rotation,
                props.disableHit,
                props.attachedTo,
                instruction.duration,
                instruction.loops,
                instruction.metadata,
                instruction.layer,
                instruction.zIndex,
                spellName,
                spellCaster,
                visualOpts
            );
            finalDuration =
                finalDuration === -1 || built.effectDuration === -1
                    ? -1
                    : Math.max(finalDuration, built.effectDuration);
            const img = built.image.build();
            if (props.sourceId || props.destinationId) {
                img.metadata[spellMetadataKey] = {
                    ...((img.metadata[spellMetadataKey] as Record<string, unknown>) ?? {}),
                    sourceId: props.sourceId,
                    destinationId: props.destinationId
                };
            }
            images.push(img);
        }
        if (images.length > 0) {
            await registerEffect(images, finalDuration, spellCaster, {
                ...visualOpts,
                pathSource: visualOpts.pathSource ?? src,
                pathDestination: visualOpts.pathDestination ?? dst
            });
        }
    } else if (asset.effectType === "CONE") {
        const props = instruction.effectProperties as ConeMessage;
        if (!props.source) return;
        const src = { x: props.source.x + dx, y: props.source.y + dy };
        const built = buildCustomAssetImage(
            asset,
            props.size > 0 ? props.size : 3,
            src,
            (props.rotation ?? 0) + rotExtra,
            props.disableHit,
            props.attachedTo,
            instruction.duration,
            instruction.loops,
            instruction.metadata,
            instruction.layer,
            instruction.zIndex,
            spellName,
            spellCaster,
            visualOpts
        );
        await registerEffect([built.image.build()], built.effectDuration, spellCaster, visualOpts);
    } else {
        const props = instruction.effectProperties as AOEEffectMessage;
        if (!props.source) return;
        const src = { x: props.source.x + dx, y: props.source.y + dy };
        const built = buildCustomAssetImage(
            asset,
            props.size > 0 ? props.size : 2,
            src,
            (props.rotation ?? 0) + rotExtra,
            props.disableHit,
            props.attachedTo,
            instruction.duration,
            instruction.loops,
            instruction.metadata,
            instruction.layer || "ATTACHMENT",
            instruction.zIndex ?? 100,
            spellName,
            spellCaster,
            visualOpts
        );
        await registerEffect([built.image.build()], built.effectDuration, spellCaster, visualOpts);
    }
}

async function renderSingleEffect(
    instruction: EffectInstruction,
    dpi: number,
    spellName?: string,
    spellCaster?: string,
    deterministicId?: string
) {
    if (instruction.customAsset) {
        await renderCustomAssetInstruction(instruction, dpi, spellName, spellCaster, deterministicId);
        return;
    }

    if (typeof instruction.id !== "string") {
        log_error(`Instruction id must be a string, not a "${typeof instruction.id}"`);
        return;
    }

    const effect = getEffect(instruction.id);
    if (effect == undefined) {
        log_error(`Couldn't find effect "${instruction.id}"`);
        return;
    }

    const variant = nextVideoVariantSeq();
    const { x: dx, y: dy } = computeCombinedOffsetPx(instruction, dpi);
    const rotExtra = instruction.rotationOffset ?? 0;
    const visualOpts = buildVisualOptions(instruction, dpi, dx, dy, deterministicId);

    if (instruction.duration != undefined && typeof instruction.duration !== "number") {
        log_error("Effect duration must be a number");
        return;
    }
    if (instruction.loops != undefined && typeof instruction.loops !== "number") {
        log_error("Effect loops must be a number");
        return;
    }

    if (effect.type === "TARGET" || effect.type === "WALL") {
        const projectileMessage = instruction.effectProperties as ProjectileMessage;
        if (projectileMessage.copies == undefined) {
            projectileMessage.copies = 1;
        }
        if (typeof projectileMessage.copies !== "number" || projectileMessage.copies <= 0) {
            log_error("The number of projectile copies must be a number >= 1");
            return;
        }
        if (
            typeof projectileMessage.destination !== "object" ||
            typeof projectileMessage.destination.x !== "number" ||
            typeof projectileMessage.destination.y !== "number"
        ) {
            log_error("The destination of a projectile must be a Vector2");
            return;
        }
        if (
            typeof projectileMessage.source !== "object" ||
            typeof projectileMessage.source.x !== "number" ||
            typeof projectileMessage.source.y !== "number"
        ) {
            log_error("The source of a projectile must be a Vector2");
            return;
        }

        await projectile(
            {
                name: instruction.id,
                dpi,
                ...projectileMessage,
                source: { x: projectileMessage.source.x + dx, y: projectileMessage.source.y + dy },
                destination: { x: projectileMessage.destination.x + dx, y: projectileMessage.destination.y + dy }
            },
            instruction.duration,
            instruction.loops,
            instruction.metadata,
            instruction.layer,
            instruction.zIndex,
            variant,
            spellName,
            spellCaster,
            visualOpts
        );
    } else if (effect.type === "CONE") {
        const coneMessage = instruction.effectProperties as ConeMessage;
        if (typeof coneMessage.size !== "number" || typeof coneMessage.rotation !== "number") {
            log_error("Cone size and rotation must be numbers");
            return;
        }
        if (
            typeof coneMessage.source !== "object" ||
            typeof coneMessage.source.x !== "number" ||
            typeof coneMessage.source.y !== "number"
        ) {
            log_error("Cone source must be a Vector2");
            return;
        }

        await cone(
            {
                name: instruction.id,
                dpi,
                ...coneMessage,
                source: { x: coneMessage.source.x + dx, y: coneMessage.source.y + dy },
                rotation: coneMessage.rotation + rotExtra
            },
            instruction.duration,
            instruction.loops,
            instruction.metadata,
            instruction.layer,
            instruction.zIndex,
            variant,
            spellName,
            spellCaster,
            visualOpts
        );
    } else if (effect.type === "CIRCLE") {
        const aoeEffectMessage = instruction.effectProperties as AOEEffectMessage;
        if (typeof aoeEffectMessage.size !== "number") {
            log_error("AOE size must be a number");
            return;
        }
        if (aoeEffectMessage.rotation != undefined && typeof aoeEffectMessage.rotation !== "number") {
            log_error("AOE rotation must be a number");
            return;
        }
        if (
            typeof aoeEffectMessage.source !== "object" ||
            typeof aoeEffectMessage.source.x !== "number" ||
            typeof aoeEffectMessage.source.y !== "number"
        ) {
            log_error("AOE source must be a Vector2");
            return;
        }

        await aoe(
            {
                name: instruction.id,
                dpi,
                ...aoeEffectMessage,
                source: { x: aoeEffectMessage.source.x + dx, y: aoeEffectMessage.source.y + dy },
                rotation: (aoeEffectMessage.rotation ?? 0) + rotExtra
            },
            instruction.duration,
            instruction.loops,
            instruction.metadata,
            instruction.layer,
            instruction.zIndex,
            variant,
            instruction.forceVariant,
            spellName,
            spellCaster,
            visualOpts
        );
    }
}

interface NormalizedSoundTrack {
    url: string;
    delay: number;
    volume?: number;
    perInstance: boolean;
}

function getNormalizedSoundTracks(instruction: EffectInstruction, instanceCount: number): NormalizedSoundTrack[] {
    const tracks: NormalizedSoundTrack[] = [];
    if (Array.isArray(instruction.sounds) && instruction.sounds.length > 0) {
        for (const s of instruction.sounds) {
            if (!s?.url || s.url === "none") continue;
            tracks.push({
                url: s.url,
                delay: Math.max(0, s.delay ?? 0),
                volume: s.volume,
                perInstance: s.perInstance === true
            });
        }
        return tracks;
    }

    if (instruction.sound && instruction.sound !== "none") {
        const autoPerInstance =
            instruction.soundPerInstance === true ||
            (instruction.soundPerInstance !== false &&
                instanceCount > 1 &&
                (instruction.pattern?.staggerMs ?? 0) >= 120);
        tracks.push({
            url: instruction.sound,
            delay: Math.max(0, instruction.soundDelay ?? 0),
            volume: instruction.volume,
            perInstance: autoPerInstance
        });
    }
    return tracks;
}

async function processInstruction(
    instruction: EffectInstruction,
    dpi: number,
    playerId: string,
    playerRole: "GM" | "PLAYER",
    pendingTimers: Set<number>,
    activeSounds: Set<ScheduledSoundHandle>,
    castStartPerfMs: number,
    baseOffsetMs: number,
    spellName?: string,
    spellCaster?: string,
    interaction?: Interaction,
    castKey?: string
) {
    const doMoreWork = async (instructions?: EffectInstruction[], nextBaseMs?: number) => {
        if (instructions == undefined || !Array.isArray(instructions) || instructions.length === 0) return;
        const childBase = nextBaseMs ?? performance.now() - castStartPerfMs;
        await Promise.allSettled(
            instructions.map((child, childIdx) =>
                processInstruction(
                    child,
                    dpi,
                    playerId,
                    playerRole,
                    pendingTimers,
                    activeSounds,
                    castStartPerfMs,
                    childBase,
                    spellName,
                    spellCaster,
                    interaction,
                    castKey ? `${castKey}-c${childIdx}` : undefined
                )
            )
        );
    };

    const delayMs =
        typeof instruction.delay === "number" && instruction.delay > 0 ? instruction.delay : 0;
    if (typeof instruction.delay === "number" && instruction.delay < 0) return;

    const instructionStartMs = baseOffsetMs + delayMs;
    const waitInitial = instructionStartMs - (performance.now() - castStartPerfMs);
    if (waitInitial > 0) {
        await waitMs(waitInitial);
    }

    const shouldSkipEffect =
        instruction.type === "effect" &&
        ((instruction.for === "GM" && playerRole !== "GM") ||
            (instruction.for === "CASTER" && spellCaster !== playerId));

    const instances =
        instruction.type === "effect" && !shouldSkipEffect
            ? expandPatternInstances(instruction, dpi)
            : [{ instruction, extraDelay: 0 }];

    const soundTracks = !shouldSkipEffect ? getNormalizedSoundTracks(instruction, instances.length) : [];
    const singleTracks = soundTracks.filter(t => !t.perInstance);
    const perInstanceTracks = soundTracks.filter(t => t.perInstance);

    const audioSyncOffsetMs = (() => {
        const instUrls = resolveInstructionVideoUrls(instruction, dpi);
        if (instUrls.length === 0) return WARM_AUDIO_SYNC_OFFSET_MS;
        return instUrls.every(u => isCanvasPrewarmed(u))
            ? WARM_AUDIO_SYNC_OFFSET_MS
            : COLD_AUDIO_SYNC_OFFSET_MS;
    })();

    const trackScheduledSound = (promise: Promise<ScheduledSoundHandle | null>) => {
        promise
            .then(handle => {
                if (!handle) return;
                activeSounds.add(handle);
                // Prevent unbounded growth of activeSounds over long sessions
                if (activeSounds.size > 64) {
                    const oldest = activeSounds.values().next().value;
                    if (oldest) activeSounds.delete(oldest);
                }
            })
            .catch(() => {});
    };

    // Pre-schedule all single and per-instance tracks on the hardware clock right at instruction start
    for (const track of singleTracks) {
        const triggerOffsetMs = Math.max(0, track.delay + audioSyncOffsetMs);
        trackScheduledSound(
            scheduleSpellSound(track.url, triggerOffsetMs, instruction.duration, 1.0, track.volume, {
                skipThrottle: true
            })
        );
    }

    if (instruction.type === "effect") {
        if (shouldSkipEffect) return;

        if (perInstanceTracks.length > 0) {
            for (const { instruction: inst, extraDelay } of instances) {
                for (const track of perInstanceTracks) {
                    const triggerOffsetMs = Math.max(
                        0,
                        extraDelay + track.delay + audioSyncOffsetMs
                    );
                    trackScheduledSound(
                        scheduleSpellSound(track.url, triggerOffsetMs, inst.duration, 1.0, track.volume, {
                            skipThrottle: true
                        })
                    );
                }
            }
        }

        // Trigger token impact action (shake / knockback / pull / blink / flash) if configured
        if (instruction.tokenAction && instruction.tokenAction.type !== "none") {
            const canCommitGlobal =
                (spellCaster != undefined && spellCaster === playerId) ||
                (!spellCaster && playerRole === "GM");
            runTokenImpactAction(instruction.tokenAction, dpi, canCommitGlobal).catch(() => {});
        }

        await Promise.allSettled(
            instances.map(async ({ instruction: inst, extraDelay }, instIdx) => {
                if (extraDelay > 0) {
                    const targetInstMs = instructionStartMs + extraDelay;
                    const waitInst = targetInstMs - (performance.now() - castStartPerfMs);
                    if (waitInst > 0) {
                        await waitMs(waitInst);
                    }
                }
                const detId = castKey ? `embers-${castKey}-i${instIdx}` : undefined;
                await renderSingleEffect(inst, dpi, spellName, spellCaster, detId);
            })
        );

        const nextBaseOffsetMs = Math.max(instructionStartMs, performance.now() - castStartPerfMs);
        await doMoreWork(instruction.instructions, nextBaseOffsetMs);
        return;
    }

    if (instruction.type === "action" && instruction.id != undefined) {
        if (instruction.id === "none") return;
        const localOnly =
            (instruction.for === "GM" && playerRole !== "GM") ||
            (instruction.for === "CASTER" && spellCaster !== playerId);
        const actionObject = actions[instruction.id];
        const action = actionObject?.action;
        if (action == undefined) {
            log_error(`Invalid blueprint: undefined action "${instruction.id}"`);
            return;
        }
        await action(interaction, localOnly, ...(instruction.arguments ?? []));
    }
}

export function setupMessageListener() {
    let cachedPlayerId: string | undefined;
    let cachedPlayerRole: "GM" | "PLAYER" | undefined;
    let cachedDpi: number | undefined;
    let cachedParty: any[] = [];
    const pendingTimers = new Set<number>();
    const activeSounds = new Set<ScheduledSoundHandle>();

    OBR.player.getId().then(id => (cachedPlayerId = id));
    OBR.player.getRole().then(role => (cachedPlayerRole = role));
    OBR.scene.grid.getDpi().then(dpi => (cachedDpi = dpi));
    OBR.party.getPlayers().then(players => (cachedParty = players));

    const unsubPlayer = OBR.player.onChange(player => {
        cachedPlayerId = player.id;
        cachedPlayerRole = player.role;
    });
    const unsubGrid = OBR.scene.grid.onChange(grid => (cachedDpi = grid.dpi));
    const unsubParty = OBR.party.onChange(players => (cachedParty = players));

    const decodeCastMessage = createChunkedReceiver();
    const unsubMessage = OBR.broadcast.onMessage(MESSAGE_CHANNEL, async message => {
        const messageData = decodeCastMessage<MessageType>(message.data);
        if (!messageData) {
            return;
        }
        if (!Array.isArray(messageData.instructions)) {
            log_error("Malformatted message: message.instructions is not an array");
            return;
        }

        // Prevent duplicate processing when multiple listeners or retries emit the same cast
        if (!markCastIdProcessed(messageData.castId)) {
            return;
        }

        let spellName = messageData.spellData ? messageData.spellData.name : undefined;
        let spellCaster = messageData.spellData ? messageData.spellData.caster : undefined;

        const playerId = cachedPlayerId ?? (await OBR.player.getId());
        const playerRole = cachedPlayerRole ?? (await OBR.player.getRole());
        const dpi = cachedDpi ?? (await OBR.scene.grid.getDpi());

        if (!spellCaster) {
            const myConnectionId = await OBR.player.getConnectionId();
            if (message.connectionId === myConnectionId) {
                spellCaster = playerId;
            } else {
                const sender = cachedParty.find(p => p.connectionId === message.connectionId);
                if (sender) spellCaster = sender.id;
            }
        }

        if (!spellName && messageData.instructions && messageData.instructions.length > 0) {
            spellName = messageData.instructions[0].id;
        }

        let interaction: Interaction | undefined;
        try {
            // Fast pre-cast barrier: built-in videos take 0ms; cap sound preload wait so visuals never stall
            const allVideoUrls = new Set<string>();
            const allSoundUrls = new Set<string>();
            collectAllVideoUrls(messageData.instructions, dpi, allVideoUrls);
            collectAllSoundUrls(messageData.instructions, allSoundUrls);

            const externalVideoList = Array.from(allVideoUrls).filter(u => !isBuiltinTrustedUrl(u));
            const soundList = Array.from(allSoundUrls);

            const barrierTasks: Promise<unknown>[] = [];
            if (externalVideoList.length > 0) {
                barrierTasks.push(prefetchAssets(externalVideoList, false));
            }
            if (soundList.length > 0) {
                barrierTasks.push(
                    Promise.race([
                        Promise.all(soundList.map(s => preloadSound(s, false).catch(() => ""))),
                        waitMs(SOUND_PRELOAD_BARRIER_TIMEOUT_MS)
                    ])
                );
            }
            if (barrierTasks.length > 0) {
                await Promise.all(barrierTasks);
            }

            const interactions = messageData.interactions;
            interaction = await (interactions === undefined || interactions.ids.length === 0
                ? Promise.resolve(undefined)
                : createItemInteractions(
                      interactions,
                      spellCaster != undefined && playerId !== spellCaster
                  ));

            // Start the unified cast timeline immediately without artificial 520ms prewarm sleep
            const castStartPerfMs = performance.now();
            const baseCastKey = messageData.castId;
            await Promise.allSettled(
                messageData.instructions.map(async (instruction, idx) => {
                    await processInstruction(
                        instruction,
                        dpi,
                        playerId,
                        playerRole,
                        pendingTimers,
                        activeSounds,
                        castStartPerfMs,
                        0,
                        spellName,
                        spellCaster,
                        interaction,
                        baseCastKey ? `${baseCastKey}-r${idx}` : undefined
                    );
                })
            );
        } catch (error) {
            log_error(error);
        } finally {
            if (interaction && interaction.active()) {
                interaction.manager[1]();
            }
        }
    });

    return () => {
        pendingTimers.forEach(handle => window.clearTimeout(handle));
        pendingTimers.clear();
        activeSounds.forEach(handle => handle.cancel());
        activeSounds.clear();
        unsubPlayer();
        unsubGrid();
        unsubParty();
        unsubMessage();
    };
}