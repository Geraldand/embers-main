// src/background.ts
import OBR, { Item } from "@owlbear-rodeo/sdk";
import LZString from "lz-string";
import { setupDefaultCasterMenuOption, setupEffectsTool } from "./effectsTool";
import { sendSpellsUpdate, setupGMLocalSpells, setupPlayerLocalSpells } from "./effects/localSpells";
import { constants } from "./constants";
import { setupMessageListener } from "./effects/messageListener";
import { setupTheaterBridge } from "./effects/theaterBridge";
import spellsRecord from "./assets/spells_record.json";
import { APP_KEY, ASSET_LOCATION } from "./config";
import {
    PREWARM_CHANNEL,
    PrewarmBroadcastPayload,
    broadcastPrewarmAssets,
    cleanupActiveLocalEffects,
    getEffect,
    prefetchAssets
} from "./effects/effects";
import { resolveSimpleValue } from "./effects/blueprint";
import { getSpell } from "./effects/spells";
import { Variables } from "./types/blueprint";
import { preloadSound, safeJsonParse } from "./utils";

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

function collectBlueprintAssets(
    blueprints: any[] | undefined,
    variables: Variables,
    videoUrls: Set<string>,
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
        if (bp.customAsset?.url && typeof bp.customAsset.url === "string") {
            videoUrls.add(bp.customAsset.url);
        } else if (bp.id !== undefined) {
            const idRes = resolveSimpleValue<string>(bp.id, "ID", "string", variables);
            if (!idRes.error && idRes.value && idRes.value !== "none") {
                const effect = getEffect(idRes.value);
                if (effect && effect.basename && effect.variants) {
                    for (const variant of Object.values(effect.variants)) {
                        for (const name of variant.name) {
                            videoUrls.add(`${ASSET_LOCATION}/${effect.basename}_${name}.webm`);
                        }
                    }
                }
            }
        }

        if (Array.isArray(bp.blueprints)) {
            collectBlueprintAssets(bp.blueprints, variables, videoUrls, soundUrls);
        }
        if (Array.isArray(bp.instructions)) {
            collectBlueprintAssets(bp.instructions, variables, videoUrls, soundUrls);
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
    const videoUrls = new Set<string>();
    const soundUrls = new Set<string>();

    for (const task of tasks) {
        if (!task.spellId) continue;
        const taskKey = `${task.spellId}:${JSON.stringify(task.params || {})}`;
        if (!options?.forceBroadcast && preloadedTaskKeys.has(taskKey)) continue;

        const spell = getSpell(task.spellId, isGM) || customSpells[task.spellId];
        if (!spell) continue;

        preloadedTaskKeys.add(taskKey);
        if (spell.thumbnail) {
            const thumbUrl = /^https?:\/\//i.test(spell.thumbnail)
                ? spell.thumbnail
                : `${ASSET_LOCATION}/${spell.thumbnail}`;
            videoUrls.add(thumbUrl);
        }

        const variables = buildSpellVariables(spell, task.spellId, task.params);
        collectBlueprintAssets(spell.blueprints, variables, videoUrls, soundUrls);
        collectBlueprintAssets(spell.onDestroyBlueprints, variables, videoUrls, soundUrls);
    }

    const videoList = Array.from(videoUrls);
    const soundList = Array.from(soundUrls);

    if (isGM && options?.broadcastRemote && (videoList.length > 0 || soundList.length > 0)) {
        broadcastPrewarmAssets(videoList, soundList, "background", Boolean(options.forceBroadcast)).catch(() => {});
    }

    await Promise.all(soundList.map(sound => preloadSound(sound, true).catch(() => {})));

    if (videoList.length > 0) {
        prefetchAssets(videoList, true).catch(() => {});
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

function setupScene() {
    setupDefaultCasterMenuOption();

    let disposed = false;
    let roleInitialized = false;
    let currentRole: "GM" | "PLAYER" = "PLAYER";
    let lastRole: "GM" | "PLAYER" | null = null;
    let lastId: string | null = null;
    let unsubscribeTool: (() => void) | null = null;
    let unsubscribeLocalSpells: (() => void) | null = null;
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

        currentRole = role;
        lastRole = role;
        lastId = id;
        unsubscribeTool = setupEffectsTool(role, id) ?? null;
        unsubscribeLocalSpells = setupLocalSpells(role);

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
        unsubscribeItems();
        cleanupActiveLocalEffects();
    };
}

let unsubscribeMessageListener: (() => void) | null = null;
let unsubscribePrewarmListener: (() => void) | null = null;
let unsubscribeStorySync: (() => void) | null = null;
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
    setupTheaterBridge();

    // Receive room-wide and aiming-time asset prewarm notifications on all clients
    if (unsubscribePrewarmListener) {
        unsubscribePrewarmListener();
    }
    unsubscribePrewarmListener = OBR.broadcast.onMessage(PREWARM_CHANNEL, msg => {
        const data = msg.data as PrewarmBroadcastPayload | undefined;
        if (!data) return;
        const isBackground = data.priority !== "high";
        if (Array.isArray(data.videos) && data.videos.length > 0) {
            prefetchAssets(data.videos, isBackground).catch(() => {});
        }
        if (Array.isArray(data.sounds) && data.sounds.length > 0) {
            for (const s of data.sounds) {
                preloadSound(s, isBackground).catch(() => {});
            }
        }
    });

    if (unsubscribeStorySync) {
        unsubscribeStorySync();
    }
    unsubscribeStorySync = OBR.broadcast.onMessage("eu.armindo.embers/story-sync", async msg => {
        let payload = msg.data as any;

        if (typeof payload === "string") {
            try {
                payload = JSON.parse(LZString.decompressFromUTF16(payload));
            } catch (e) {
                console.warn("Failed to decompress broadcast message", e);
                return;
            }
        }

        if (payload?.type === "FORCE_OPEN_LEGACY") {
            const [role, myId] = await Promise.all([OBR.player.getRole(), OBR.player.getId()]);
            if (role === "GM") return;

            const targets = payload.targets || ["ALL"];
            if (targets.includes("ALL") || targets.includes(myId)) {
                localStorage.setItem(
                    "eu.armindo.embers/current-broadcast-legacy",
                    JSON.stringify(payload.legacy)
                );
                OBR.modal.open({
                    id: "eu.armindo.embers/legacy-reader",
                    url: "/?view=legacy-reader",
                    width: 500,
                    height: 650
                });
            }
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