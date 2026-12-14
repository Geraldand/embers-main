// src/background.ts
import OBR, { Image, Item, Vector2 } from "@owlbear-rodeo/sdk";
import { prewarmSelectedSpellInBackground, setupDefaultCasterMenuOption, setupEffectsTool } from "./effectsTool";
import { sendSpellsUpdate, setupGMLocalSpells, setupPlayerLocalSpells } from "./effects/localSpells";
import { constants } from "./constants";
import { setupMessageListener } from "./effects/messageListener";
import { setupTheaterBridge } from "./effects/theaterBridge";
import spellsRecord from "./assets/spells_record.json";
import { APP_KEY } from "./config";
import {
    PREWARM_CHANNEL,
    PrewarmBroadcastPayload,
    broadcastPrewarmAssets,
    cleanupActiveLocalEffects,
    effectMetadataKey,
    getEffect,
    getEffectURL,
    getVariantName,
    prewarmCanvasVideos,
    spellMetadataKey
} from "./effects/effects";
import { getProjectilePose } from "./effects/projectile";
import { resolveSimpleValue } from "./effects/blueprint";
import { getSpell } from "./effects/spells";
import { Variables } from "./types/blueprint";
import { preloadSound, safeJsonParse } from "./utils";
import { storyStore } from "./components/StoryManager/store";
import { log_error } from "./logging";

interface SpellPreloadTask {
    spellId: string;
    params?: Record<string, unknown>;
}

const preloadedTaskKeys = new Set<string>();

function buildSpellVariables(spell: any, spellId: string, customParams?: Record<string, unknown>): Variables {
    const variables: Variables = {};

    if (Array.isArray(spell.parameters)) {
        for (const param of spell.parameters) {
            if (param && param.id && param.defaultValue !== undefined) {
                variables[param.id] = param.defaultValue;
            }
        }
    }

    const savedParams = safeJsonParse<Record<string, unknown>>(
        localStorage.getItem(`${APP_KEY}/spell-parameters/${spellId}`),
        {}
    );
    Object.assign(variables, savedParams);

    if (customParams && typeof customParams === "object") {
        Object.assign(variables, customParams);
    }

    return variables;
}

// Collect ONLY lightweight audio tracks for passive background preload (never flood canvas with 40+ WebM dummies)
function collectBlueprintSounds(
    blueprints: any[] | undefined,
    variables: Variables,
    soundUrls: Set<string>
) {
    if (!Array.isArray(blueprints)) return;

    for (const bp of blueprints) {
        if (!bp) continue;

        if (bp.disabled !== undefined) {
            const disabledStr = JSON.stringify(bp.disabled);
            if (!disabledStr.includes("target")) {
                const disabledRes = resolveSimpleValue<boolean>(bp.disabled, "disabled", "boolean", variables);
                if (!disabledRes.error && disabledRes.value === true) {
                    continue;
                }
            }
        }

        if (bp.sound !== undefined) {
            const soundRes = resolveSimpleValue<string>(bp.sound, "sound", "string", variables);
            if (!soundRes.error && soundRes.value && soundRes.value !== "none") {
                soundUrls.add(soundRes.value);
            }
        }
        if (Array.isArray(bp.sounds)) {
            for (const track of bp.sounds) {
                if (track && typeof track.url === "string" && track.url.trim() && track.url !== "none") {
                    soundUrls.add(track.url.trim());
                }
            }
        }

        if (Array.isArray(bp.blueprints)) {
            collectBlueprintSounds(bp.blueprints, variables, soundUrls);
        }
        if (Array.isArray(bp.instructions)) {
            collectBlueprintSounds(bp.instructions, variables, soundUrls);
        }
    }
}

function collectTasksFromItem(item: Item, tasks: SpellPreloadTask[]) {
    const extractEntry = (entry: any) => {
        if (!entry) return;
        const id = entry.embersId || (typeof entry === "string" ? entry : null);
        if (id && typeof id === "string" && id.trim() !== "") {
            const params = entry.embersVariants || entry.variants || undefined;
            tasks.push({ spellId: id.trim(), params });
        }
    };

    for (const [key, rawValue] of Object.entries(item.metadata || {})) {
        if (!rawValue) continue;
        let val: any = rawValue;
        if (typeof val === "string") {
            if (val.startsWith("{") || val.startsWith("[")) {
                val = safeJsonParse<any>(val, null);
            } else if (key.includes("equipped-spell") || key.includes("spell")) {
                extractEntry(val);
                continue;
            }
        }
        if (Array.isArray(val)) {
            val.forEach(extractEntry);
        } else if (val && typeof val === "object") {
            if (Array.isArray(val.actions)) val.actions.forEach(extractEntry);
            else if (val.actions && typeof val.actions === "object") Object.values(val.actions).forEach(extractEntry);

            if (Array.isArray(val.spells)) val.spells.forEach(extractEntry);
            else if (val.spells && typeof val.spells === "object") Object.values(val.spells).forEach(extractEntry);

            if (val["equipped-spell"]) {
                const eq = val["equipped-spell"];
                if (Array.isArray(eq)) eq.forEach(extractEntry);
                else extractEntry(eq);
            }
            if (val.embersId) extractEntry(val);
        }
    }
}

async function preloadSpellTasks(
    tasks: SpellPreloadTask[],
    isGM: boolean,
    customSpells: Record<string, any> = {},
    options?: { broadcastRemote?: boolean; forceBroadcast?: boolean }
) {
    const soundUrls = new Set<string>();

    for (const task of tasks) {
        if (!task.spellId) continue;
        const taskKey = `${task.spellId}:${JSON.stringify(task.params || {})}`;
        if (!options?.forceBroadcast && preloadedTaskKeys.has(taskKey)) continue;

        const spell = getSpell(task.spellId, isGM) || customSpells[task.spellId];
        if (!spell) continue;

        preloadedTaskKeys.add(taskKey);
        const variables = buildSpellVariables(spell, task.spellId, task.params);
        collectBlueprintSounds(spell.blueprints, variables, soundUrls);
        collectBlueprintSounds(spell.onDestroyBlueprints, variables, soundUrls);
    }

    const soundList = Array.from(soundUrls);
    if (isGM && options?.broadcastRemote && soundList.length > 0) {
        broadcastPrewarmAssets([], soundList, "background", Boolean(options.forceBroadcast)).catch(() => {});
    }

    if (soundList.length > 0) {
        await Promise.all(soundList.map(sound => preloadSound(sound, true).catch(() => {})));
    }
}

async function targetedPreloadAssets(broadcastRemote: boolean = false, forceBroadcast: boolean = false) {
    preloadSound("/click.mp3", false).catch(() => {});

    try {
        const [roomMeta, role, items] = await Promise.all([
            OBR.room.getMetadata(),
            OBR.player.getRole(),
            OBR.scene.items.getItems()
        ]);
        const isGM = role === "GM";
        const customSpells = (roomMeta["embers-custom/spells"] || {}) as Record<string, any>;
        const tasks: SpellPreloadTask[] = [];

        const customList = safeJsonParse<any>(
            localStorage.getItem(`${constants.SPELL_LIST_METADATA_KEY}/${OBR.room.id}`) ||
                localStorage.getItem(constants.SPELL_LIST_METADATA_KEY),
            []
        );
        if (Array.isArray(customList)) {
            customList.forEach((entry: any) => {
                const id = Array.isArray(entry) ? entry[0] : entry;
                if (typeof id === "string") {
                    tasks.push({ spellId: id.startsWith("$.") ? id : `$.${id}` });
                }
            });
        }

        const spellbookGroups = safeJsonParse<Record<string, any[]>>(
            localStorage.getItem(`${APP_KEY}/spellbook/${OBR.room.id}`),
            {}
        );
        for (const group of Object.values(spellbookGroups)) {
            if (Array.isArray(group)) {
                group.forEach((inst: any) => {
                    if (typeof inst === "string") {
                        tasks.push({ spellId: inst });
                    } else if (inst?.baseSpellId) {
                        tasks.push({ spellId: inst.baseSpellId, params: inst.parameters });
                    }
                });
            }
        }

        for (const item of items) {
            collectTasksFromItem(item, tasks);
        }
        await preloadSpellTasks(tasks, isGM, customSpells, {
            broadcastRemote: isGM && broadcastRemote,
            forceBroadcast
        });
    } catch (e) {
        console.warn("[Embers Background] Targeted preload failed:", e);
    }
}

async function syncSpellListMetadataForGM() {
    const spellList = safeJsonParse<string[]>(
        localStorage.getItem(constants.SPELL_LIST_METADATA_KEY),
        []
    );
    if (spellList.length === 0) return;
    try {
        const meta = await OBR.scene.getMetadata();
        if (JSON.stringify(meta[constants.SPELL_LIST_METADATA_KEY]) !== JSON.stringify(spellList)) {
            await OBR.scene.setMetadata({ [constants.SPELL_LIST_METADATA_KEY]: spellList });
        }
    } catch {
        // Ignore scene metadata write errors
    }
}

function setupLocalSpells(role: "GM" | "PLAYER") {
    if (role === "PLAYER") {
        return setupPlayerLocalSpells();
    } else if (role === "GM") {
        return setupGMLocalSpells();
    }
    return null;
}

// O(N) background tracker for persistent tethered beam/wall effects (replaces O(N^2) MovementHandler inside popover)
function setupTetheredMovementTracker(isGM: boolean): () => void {
    if (!isGM) return () => {};

    let dpi = 150;
    const trackedPositions = new Map<string, { pos: Vector2; effectIds: string[] }>();

    OBR.scene.grid.getDpi().then(d => {
        if (d > 0) dpi = d;
    });
    const unsubGrid = OBR.scene.grid.onChange(grid => {
        if (grid.dpi > 0) dpi = grid.dpi;
    });

    const unsubItems = OBR.scene.items.onChange(items => {
        const itemById = new Map<string, Item>();
        for (const item of items) {
            itemById.set(item.id, item);
        }

        const effectsToMove = new Set<string>();
        for (const [trackedId, entry] of trackedPositions.entries()) {
            const current = itemById.get(trackedId);
            if (!current) continue;
            if (current.position.x !== entry.pos.x || current.position.y !== entry.pos.y) {
                for (const effId of entry.effectIds) effectsToMove.add(effId);
            }
        }

        if (effectsToMove.size > 0) {
            const updates: Array<{
                effectItem: Image;
                scale: number;
                position: Vector2;
                rotation: number;
                url: string;
                width: number;
                height: number;
                offset: Vector2;
            }> = [];

            for (const effId of effectsToMove) {
                const effectItem = itemById.get(effId) as Image | undefined;
                if (!effectItem) continue;
                const effectId = effectItem.metadata?.[effectMetadataKey] as string | undefined;
                const spellInfo = effectItem.metadata?.[spellMetadataKey] as
                    | { sourceId?: string; destinationId?: string }
                    | undefined;
                if (!effectId || !spellInfo?.sourceId || !spellInfo?.destinationId) continue;

                const source = itemById.get(spellInfo.sourceId);
                const destination = itemById.get(spellInfo.destinationId);
                if (!source || !destination) continue;

                const effect = getEffect(effectId);
                if (!effect) continue;

                const { position, rotation, distance } = getProjectilePose(
                    source.position,
                    destination.position,
                    dpi
                );
                const variantName = getVariantName(effectId, distance * effect.dpi);
                const variantSize = variantName ? parseInt(variantName) : undefined;
                if (!variantName || !variantSize) continue;
                const effectURL = getEffectURL(effectId, variantName);
                if (!effectURL) continue;

                const scale = distance / (variantSize / effect.dpi);
                if (
                    effectItem.position.x === position.x &&
                    effectItem.position.y === position.y &&
                    effectItem.rotation === rotation &&
                    effectItem.scale.x === scale &&
                    effectItem.scale.y === scale
                ) {
                    continue;
                }

                const vSize = effect.variants[variantName].size;
                updates.push({
                    effectItem,
                    scale,
                    position,
                    rotation,
                    url: effectURL,
                    width: vSize[0],
                    height: vSize[1],
                    offset: { x: vSize[1] * 0.5, y: vSize[1] * 0.5 }
                });
            }

            if (updates.length > 0) {
                const updateMap = new Map(updates.map(u => [u.effectItem.id, u]));
                OBR.scene.items
                    .updateItems<Image>(
                        updates.map(u => u.effectItem.id),
                        drafts => {
                            for (const draft of drafts) {
                                const u = updateMap.get(draft.id);
                                if (!u) continue;
                                draft.scale = { x: u.scale, y: u.scale };
                                draft.position = u.position;
                                draft.rotation = u.rotation;
                                draft.image.url = u.url;
                                draft.image.width = u.width;
                                draft.image.height = u.height;
                                draft.grid.offset = u.offset;
                            }
                        }
                    )
                    .catch(e => log_error("Error updating tethered spell effect:", e));
            }
        }

        // Rebuild tracked tether index in O(N) using itemById Map
        trackedPositions.clear();
        for (const item of items) {
            const spellInfo = item.metadata?.[spellMetadataKey] as
                | { sourceId?: string; destinationId?: string }
                | undefined;
            if (!spellInfo) continue;

            for (const endId of [spellInfo.sourceId, spellInfo.destinationId]) {
                if (!endId) continue;
                const target = itemById.get(endId);
                if (!target) continue;
                const existing = trackedPositions.get(endId);
                if (existing) {
                    existing.effectIds.push(item.id);
                } else {
                    trackedPositions.set(endId, {
                        pos: target.position,
                        effectIds: [item.id]
                    });
                }
            }
        }
    });

    return () => {
        unsubGrid();
        unsubItems();
        trackedPositions.clear();
    };
}

function setupScene() {
    setupDefaultCasterMenuOption();

    let disposed = false;
    let roleInitialized = false;
    let currentRole: "GM" | "PLAYER" = "PLAYER";
    let lastRole: "GM" | "PLAYER" | null = null;
    let lastId: string | null = null;
    let unsubscribeTool: (() => void) | null = null;
    let unsubscribeLocalSpells: (() => void) | null = null;
    let unsubscribeMovement: (() => void) | null = null;
    let preloadTimeoutId: number | undefined;
    let storageSyncTimeoutId: number | undefined;
    let partyJoinTimeoutId: number | undefined;

    // Track per-token spell task signatures so moving tokens never triggers full re-scans
    const itemTaskSignatureMap = new Map<string, string>();
    const knownPartyConnIds = new Set<string>();

    const unsubscribeItems = OBR.scene.items.onChange(items => {
        if (preloadTimeoutId) clearTimeout(preloadTimeoutId);
        preloadTimeoutId = window.setTimeout(async () => {
            if (disposed) return;
            const currentIds = new Set<string>();
            const deltaTasks: SpellPreloadTask[] = [];

            for (const item of items) {
                currentIds.add(item.id);
                const itemTasks: SpellPreloadTask[] = [];
                collectTasksFromItem(item, itemTasks);
                const sig = itemTasks.length > 0 ? JSON.stringify(itemTasks) : "";
                if (itemTaskSignatureMap.get(item.id) !== sig) {
                    itemTaskSignatureMap.set(item.id, sig);
                    if (itemTasks.length > 0) {
                        deltaTasks.push(...itemTasks);
                    }
                }
            }

            for (const existingId of Array.from(itemTaskSignatureMap.keys())) {
                if (!currentIds.has(existingId)) {
                    itemTaskSignatureMap.delete(existingId);
                }
            }

            if (deltaTasks.length > 0) {
                await preloadSpellTasks(deltaTasks, currentRole === "GM", {}, {
                    broadcastRemote: currentRole === "GM"
                });
            }
        }, 550);
    });

    // Event-driven sync when new players join instead of fixed 30-second broadcast spam
    OBR.party.getPlayers().then(players => {
        players.forEach(p => knownPartyConnIds.add(p.connectionId));
    });
    const unsubscribeParty = OBR.party.onChange(players => {
        let hasNewPlayer = false;
        const activeIds = new Set<string>();
        for (const p of players) {
            activeIds.add(p.connectionId);
            if (!knownPartyConnIds.has(p.connectionId)) {
                knownPartyConnIds.add(p.connectionId);
                hasNewPlayer = true;
            }
        }
        for (const oldId of Array.from(knownPartyConnIds)) {
            if (!activeIds.has(oldId)) {
                knownPartyConnIds.delete(oldId);
            }
        }

        if (hasNewPlayer && currentRole === "GM" && !disposed) {
            if (partyJoinTimeoutId) clearTimeout(partyJoinTimeoutId);
            partyJoinTimeoutId = window.setTimeout(() => {
                if (disposed) return;
                sendSpellsUpdate("all");
                targetedPreloadAssets(true, true);
            }, 1200);
        }
    });

    const handleStorageUpdate = (e: StorageEvent) => {
        if (currentRole !== "GM" || !e.key) return;
        const isRelevant =
            e.key === constants.SPELL_LIST_METADATA_KEY ||
            e.key.startsWith(`${APP_KEY}/spells/`) ||
            e.key.startsWith(`${APP_KEY}/spellbook/`);
        if (!isRelevant) return;

        if (storageSyncTimeoutId) clearTimeout(storageSyncTimeoutId);
        storageSyncTimeoutId = window.setTimeout(() => {
            if (disposed) return;
            targetedPreloadAssets(true, false);
        }, 650);
    };
    window.addEventListener("storage", handleStorageUpdate);

    const mountRoleHandlers = (role: "GM" | "PLAYER", id: string) => {
        if (disposed) return;
        if (unsubscribeTool) {
            unsubscribeTool();
            unsubscribeTool = null;
        }
        if (unsubscribeLocalSpells) {
            unsubscribeLocalSpells();
            unsubscribeLocalSpells = null;
        }
        if (unsubscribeMovement) {
            unsubscribeMovement();
            unsubscribeMovement = null;
        }

        currentRole = role;
        lastRole = role;
        lastId = id;
        unsubscribeTool = setupEffectsTool(role, id) ?? null;
        unsubscribeLocalSpells = setupLocalSpells(role);
        unsubscribeMovement = setupTetheredMovementTracker(role === "GM");

        if (role === "GM") {
            syncSpellListMetadataForGM();
            const embersIndex = Object.entries(spellsRecord).map(([spId, data]: [string, any]) => ({
                id: spId,
                name: data.name,
                parameters: data.parameters || []
            }));

            // Split spell index into chunks safely under OBR's 16KB per-key ceiling
            const SPELL_INDEX_LEGACY_KEY = "com.battle-system.smoke/spell-index";
            const SPELL_INDEX_META_KEY = "com.battle-system.smoke/spell-index_meta";
            const SPELL_INDEX_CHUNK_PREFIX = "com.battle-system.smoke/spell-index_c";
            const MAX_CHUNK_BYTES = 11500;
            const encoder = new TextEncoder();

            const chunks: any[][] = [];
            let currentBatch: any[] = [];
            for (const entry of embersIndex) {
                const candidate = [...currentBatch, entry];
                if (
                    encoder.encode(JSON.stringify(candidate)).length > MAX_CHUNK_BYTES &&
                    currentBatch.length > 0
                ) {
                    chunks.push(currentBatch);
                    currentBatch = [entry];
                } else {
                    currentBatch = candidate;
                }
            }
            if (currentBatch.length > 0) chunks.push(currentBatch);

            const indexSignature = `${embersIndex.length}:${chunks.length}:${encoder.encode(JSON.stringify(embersIndex)).length}`;

            OBR.scene
                .getMetadata()
                .then(meta => {
                    const existingMeta = meta[SPELL_INDEX_META_KEY] as { signature?: string; chunkCount?: number } | undefined;
                    const hasLegacyOversized = meta[SPELL_INDEX_LEGACY_KEY] !== undefined;
                    if (existingMeta?.signature === indexSignature && !hasLegacyOversized) {
                        return;
                    }

                    const patch: Record<string, any> = {
                        [SPELL_INDEX_LEGACY_KEY]: undefined,
                        [SPELL_INDEX_META_KEY]: {
                            version: 1,
                            chunkCount: chunks.length,
                            count: embersIndex.length,
                            signature: indexSignature
                        }
                    };

                    // Clear stale chunk keys if chunk count shrank
                    for (const key of Object.keys(meta)) {
                        if (key.startsWith(SPELL_INDEX_CHUNK_PREFIX)) {
                            const idx = Number(key.slice(SPELL_INDEX_CHUNK_PREFIX.length));
                            if (Number.isNaN(idx) || idx >= chunks.length) {
                                patch[key] = undefined;
                            }
                        }
                    }

                    chunks.forEach((chunkData, idx) => {
                        patch[`${SPELL_INDEX_CHUNK_PREFIX}${idx}`] = chunkData;
                    });

                    OBR.scene.setMetadata(patch).catch(() => {});
                })
                .catch(() => {});

            window.setTimeout(() => {
                if (!disposed) {
                    sendSpellsUpdate("all");
                    targetedPreloadAssets(true, false);
                }
            }, 700);
        } else {
            targetedPreloadAssets(false, false);
        }
    };

    Promise.all([OBR.player.getRole(), OBR.player.getId()]).then(([role, id]) => {
        if (disposed) return;
        roleInitialized = true;
        mountRoleHandlers(role, id);
    });

    const unsubscribePlayer = OBR.player.onChange(player => {
        if (!roleInitialized) return;
        if (player.role === lastRole && player.id === lastId) return;
        mountRoleHandlers(player.role, player.id);
    });

    return () => {
        disposed = true;
        if (preloadTimeoutId) clearTimeout(preloadTimeoutId);
        if (storageSyncTimeoutId) clearTimeout(storageSyncTimeoutId);
        if (partyJoinTimeoutId) clearTimeout(partyJoinTimeoutId);
        window.removeEventListener("storage", handleStorageUpdate);
        unsubscribeParty();
        unsubscribePlayer();
        unsubscribeTool?.();
        unsubscribeLocalSpells?.();
        unsubscribeMovement?.();
        unsubscribeItems();
        cleanupActiveLocalEffects();
    };
}

let unsubscribeMessageListener: (() => void) | null = null;
let unsubscribeTheaterBridge: (() => void) | null = null;
let unsubscribePrewarmListener: (() => void) | null = null;
let unsubscribeReadyChange: (() => void) | null = null;
let activeSceneTeardown: (() => void) | null = null;

function mountSceneSafely() {
    if (activeSceneTeardown) {
        activeSceneTeardown();
        activeSceneTeardown = null;
    }
    activeSceneTeardown = setupScene();
}

function setup() {
    if (window.interactionRecord) {
        window.interactionRecord.clear();
    } else {
        window.interactionRecord = new Map();
    }

    if (unsubscribeMessageListener) {
        unsubscribeMessageListener();
    }
    unsubscribeMessageListener = setupMessageListener() as unknown as () => void;

    if (unsubscribeTheaterBridge) {
        unsubscribeTheaterBridge();
    }
    unsubscribeTheaterBridge = setupTheaterBridge();

    // Initialize authoritative background StoryManager sync (handles REQUEST_SYNC, shop/loot txs, and chunked FORCE_OPEN_LEGACY)
    storyStore.init({ roleMode: "background" }).catch(err => {
        console.warn("[Embers Background] StoryStore background init failed:", err);
    });

    // Receive targeted aiming-time asset prewarm notifications on remote clients
    if (unsubscribePrewarmListener) {
        unsubscribePrewarmListener();
    }
    unsubscribePrewarmListener = OBR.broadcast.onMessage(PREWARM_CHANNEL, msg => {
        const raw = msg.data as (PrewarmBroadcastPayload & { type?: string; spellName?: string }) | undefined;
        if (!raw) return;
        if (raw.type === "PREWARM_SELECTED_SPELL" && typeof raw.spellName === "string") {
            prewarmSelectedSpellInBackground(raw.spellName);
            return;
        }
        const isHigh = raw.priority === "high";
        if (Array.isArray(raw.sounds) && raw.sounds.length > 0) {
            for (const s of raw.sounds) {
                preloadSound(s, !isHigh).catch(() => {});
            }
        }
        // Only warm videos on canvas for high-priority aimed spell casts (max 2 videos, never background floods)
        if (isHigh && Array.isArray(raw.videos) && raw.videos.length > 0) {
            prewarmCanvasVideos(raw.videos.slice(0, 2), "high").catch(() => {});
        }
    });

    if (unsubscribeReadyChange) {
        unsubscribeReadyChange();
    }
    unsubscribeReadyChange = OBR.scene.onReadyChange(ready => {
        if (activeSceneTeardown) {
            activeSceneTeardown();
            activeSceneTeardown = null;
        }
        if (ready) {
            mountSceneSafely();
        }
    });

    OBR.scene.isReady().then(ready => {
        if (ready && !activeSceneTeardown) {
            mountSceneSafely();
        }
    });
}

OBR.onReady(setup);
