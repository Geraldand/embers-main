// src/components/Settings/fullBackup.ts
import OBR from "@owlbear-rodeo/sdk";
import { APP_KEY } from "../../config";
import { constants } from "../../constants";
import { sendSpellsUpdate } from "../../effects/localSpells";
import { storyStore } from "../StoryManager/store";
import { playerMetadataSpellbookKey } from "../SpellBook";
import { Spell, SpellInstance, Spells } from "../../types/spells";
import {
    getMasterSoundVolume,
    safeJsonParse,
    setMasterSoundVolume
} from "../../utils";
import {
    getGlobalSettingsValue,
    getSettingsValue,
    GLOBAL_STORAGE_KEYS,
    LOCAL_STORAGE_KEYS,
    setGlobalSettingsValue,
    setSettingsValue,
    SETTINGS_CHANNEL
} from "./settings";

export const FULL_BACKUP_RESTORED_EVENT = "embers-full-backup-restored";

export interface EmbersFullBackupPayload {
    schemaVersion: number;
    project: "embers-story-hub";
    exportedAt: string;
    storyData?: typeof storyStore.data;
    spellbook?: Record<string, SpellInstance[]>;
    customSpells?: Spells;
    workshopAndLocalExtras?: Record<string, string>;
    settings?: {
        local: {
            masterVolume: number;
            gridScalingFactor: number | null;
            keepSelectedTargets: boolean;
            defaultCaster: unknown[];
        };
        room: {
            playersCanCastSpells: boolean;
            summonedEntitiesRule: string;
        };
    };
}

export interface EmbersBackupSelection {
    includeStory: boolean;
    includeSpellbook: boolean;
    includeCustomSpells: boolean;
    includeSettings: boolean;
}

export interface EmbersBackupSummary {
    questCount: number;
    shopCount: number;
    lootCount: number;
    legacyCount: number;
    spellbookGroupCount: number;
    customSpellCount: number;
    extraKeyCount: number;
}

// Identify extra workshop and parameter localStorage keys under APP_KEY
function isWorkshopExtraStorageKey(key: string): boolean {
    if (!key.startsWith(`${APP_KEY}/`)) return false;
    const excludedPrefixes = [
        `${APP_KEY}/story-data`,
        `${APP_KEY}/story-last-tx`,
        `${APP_KEY}/story-idb-ping`,
        `${APP_KEY}/current-broadcast-legacy`,
        `${APP_KEY}/spellbook/`,
        `${APP_KEY}/spells/`,
        `${APP_KEY}/master-sound-volume`
    ];
    if (excludedPrefixes.some(prefix => key.startsWith(prefix))) return false;
    if (key === constants.SPELL_LIST_METADATA_KEY) return false;
    if (
        key === LOCAL_STORAGE_KEYS.GRID_SCALING_FACTOR ||
        key === LOCAL_STORAGE_KEYS.KEEP_SELECTED_TARGETS ||
        key === LOCAL_STORAGE_KEYS.DEFAULT_CASTER
    ) {
        return false;
    }
    return true;
}

function readCustomSpellListIds(): string[] {
    const raw = safeJsonParse<string[]>(
        localStorage.getItem(constants.SPELL_LIST_METADATA_KEY),
        []
    );
    return Array.isArray(raw) ? Array.from(new Set(raw.filter(Boolean))) : [];
}

function readCustomSpellsMap(): Spells {
    const ids = readCustomSpellListIds();
    const map: Spells = {};
    for (const id of ids) {
        const raw = localStorage.getItem(`${APP_KEY}/spells/${id}`);
        if (!raw) continue;
        const parsed = safeJsonParse<Spell | null>(raw, null);
        if (parsed) map[id] = parsed;
    }
    return map;
}

function readWorkshopExtras(): Record<string, string> {
    const extras: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !isWorkshopExtraStorageKey(key)) continue;
        const val = localStorage.getItem(key);
        if (val !== null) extras[key] = val;
    }
    return extras;
}

function readCurrentSpellbook(): Record<string, SpellInstance[]> {
    const roomId = OBR.isReady ? OBR.room.id : "default";
    const raw = localStorage.getItem(`${playerMetadataSpellbookKey}/${roomId}`);
    const parsed = safeJsonParse<Record<string, SpellInstance[]>>(raw, {});
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
}

export function getEmbersBackupSummary(): EmbersBackupSummary {
    const story = storyStore.data;
    const spellbook = readCurrentSpellbook();
    const customIds = readCustomSpellListIds();
    const extras = readWorkshopExtras();
    return {
        questCount: story.quests?.length || 0,
        shopCount: story.shops?.length || 0,
        lootCount: story.loots?.length || 0,
        legacyCount: story.legacies?.length || 0,
        spellbookGroupCount: Object.keys(spellbook).length,
        customSpellCount: customIds.length,
        extraKeyCount: Object.keys(extras).length
    };
}

// Build a complete snapshot of story data, spellbook, custom spells, workshop extras, and settings
export async function collectFullEmbersBackup(
    selection: EmbersBackupSelection
): Promise<EmbersFullBackupPayload> {
    const payload: EmbersFullBackupPayload = {
        schemaVersion: 1,
        project: "embers-story-hub",
        exportedAt: new Date().toISOString()
    };

    if (selection.includeStory) {
        await storyStore.ensureReady("ui");
        payload.storyData = JSON.parse(JSON.stringify(storyStore.data));
    }

    if (selection.includeSpellbook) {
        payload.spellbook = readCurrentSpellbook();
    }

    if (selection.includeCustomSpells) {
        payload.customSpells = readCustomSpellsMap();
        payload.workshopAndLocalExtras = readWorkshopExtras();
    }

    if (selection.includeSettings) {
        const storedScale = getSettingsValue(LOCAL_STORAGE_KEYS.GRID_SCALING_FACTOR);
        const storedCaster = getSettingsValue(LOCAL_STORAGE_KEYS.DEFAULT_CASTER);
        let playersCanCast = true;
        let summonRule = "caster";
        try {
            const [pVal, sVal] = await Promise.all([
                getGlobalSettingsValue(GLOBAL_STORAGE_KEYS.PLAYERS_CAN_CAST_SPELLS),
                getGlobalSettingsValue(GLOBAL_STORAGE_KEYS.SUMMONED_ENTITIES_RULE)
            ]);
            playersCanCast = Boolean(pVal);
            summonRule = typeof sVal === "string" ? sVal : "caster";
        } catch {
            // Keep default room values if scene is not ready
        }

        payload.settings = {
            local: {
                masterVolume: getMasterSoundVolume(),
                gridScalingFactor:
                    typeof storedScale === "number" && storedScale > 0 ? storedScale : null,
                keepSelectedTargets: Boolean(
                    getSettingsValue(LOCAL_STORAGE_KEYS.KEEP_SELECTED_TARGETS)
                ),
                defaultCaster: Array.isArray(storedCaster) ? storedCaster : []
            },
            room: {
                playersCanCastSpells: playersCanCast,
                summonedEntitiesRule: summonRule
            }
        };
    }

    return payload;
}

// Restore a full backup payload or legacy single-module JSON with merge or overwrite mode
export async function restoreFullEmbersBackup(
    raw: unknown,
    selection: EmbersBackupSelection,
    mode: "merge" | "overwrite",
    isGM: boolean
): Promise<string[]> {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        throw new Error("無效的 JSON 備份格式");
    }

    const obj = raw as Record<string, any>;
    const restoredParts: string[] = [];

    // Support both unified backup payloads and legacy story-only exports
    const incomingStory =
        obj.storyData && typeof obj.storyData === "object"
            ? obj.storyData
            : obj.quests && obj.recaps && obj.shops
            ? obj
            : null;

    if (selection.includeStory && incomingStory && isGM) {
        await storyStore.ensureReady("ui");
        storyStore.importData(incomingStory);
        restoredParts.push("故事商店與戰利品");
    }

    if (selection.includeSpellbook && obj.spellbook && typeof obj.spellbook === "object" && !Array.isArray(obj.spellbook)) {
        const roomId = OBR.isReady ? OBR.room.id : "default";
        const storageKey = `${playerMetadataSpellbookKey}/${roomId}`;
        const existing = readCurrentSpellbook();
        const nextSpellbook: Record<string, SpellInstance[]> =
            mode === "overwrite" ? {} : { ...existing };

        for (const [groupName, list] of Object.entries(obj.spellbook)) {
            if (!Array.isArray(list)) continue;
            if (mode === "overwrite" || !Array.isArray(nextSpellbook[groupName])) {
                nextSpellbook[groupName] = list as SpellInstance[];
            } else {
                const seen = new Set(nextSpellbook[groupName].map(i => i.instanceId));
                const merged = [...nextSpellbook[groupName]];
                for (const inst of list as SpellInstance[]) {
                    if (inst && inst.instanceId && !seen.has(inst.instanceId)) {
                        seen.add(inst.instanceId);
                        merged.push(inst);
                    }
                }
                nextSpellbook[groupName] = merged;
            }
        }
        localStorage.setItem(storageKey, JSON.stringify(nextSpellbook));
        restoredParts.push(`${Object.keys(nextSpellbook).length} 組法術書`);
    }

    if (selection.includeCustomSpells && isGM) {
        let customTouched = false;
        if (obj.customSpells && typeof obj.customSpells === "object" && !Array.isArray(obj.customSpells)) {
            const existingIds = readCustomSpellListIds();
            if (mode === "overwrite") {
                for (const oldId of existingIds) {
                    localStorage.removeItem(`${APP_KEY}/spells/${oldId}`);
                }
            }
            const nextIds = mode === "overwrite" ? [] : [...existingIds];
            let count = 0;
            for (const [id, spell] of Object.entries(obj.customSpells as Spells)) {
                const cleanId = id.replace(/^\$\./, "").trim();
                if (!cleanId || !spell || typeof spell !== "object") continue;
                localStorage.setItem(`${APP_KEY}/spells/${cleanId}`, JSON.stringify(spell));
                if (!nextIds.includes(cleanId)) nextIds.push(cleanId);
                count++;
            }
            const cleanList = Array.from(new Set(nextIds));
            localStorage.setItem(constants.SPELL_LIST_METADATA_KEY, JSON.stringify(cleanList));
            try {
                await Promise.all([
                    OBR.scene.setMetadata({ [constants.SPELL_LIST_METADATA_KEY]: cleanList }),
                    OBR.room.setMetadata({ [constants.SPELL_LIST_METADATA_KEY]: cleanList })
                ]);
                sendSpellsUpdate("all");
            } catch {
                // Scene may not be ready; localStorage copy is saved
            }
            customTouched = true;
            restoredParts.push(`${count} 項自訂法術`);
        }

        if (
            obj.workshopAndLocalExtras &&
            typeof obj.workshopAndLocalExtras === "object" &&
            !Array.isArray(obj.workshopAndLocalExtras)
        ) {
            if (mode === "overwrite") {
                const toRemove: string[] = [];
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && isWorkshopExtraStorageKey(k)) toRemove.push(k);
                }
                toRemove.forEach(k => localStorage.removeItem(k));
            }
            let extraCount = 0;
            for (const [k, v] of Object.entries(obj.workshopAndLocalExtras)) {
                if (typeof k === "string" && typeof v === "string" && isWorkshopExtraStorageKey(k)) {
                    localStorage.setItem(k, v);
                    extraCount++;
                }
            }
            if (extraCount > 0) {
                customTouched = true;
                restoredParts.push("工坊外部素材與音效設定");
            }
        }

        if (customTouched) {
            sendSpellsUpdate("all");
        }
    }

    if (selection.includeSettings && obj.settings && typeof obj.settings === "object") {
        const local = obj.settings.local;
        if (local && typeof local === "object") {
            if (typeof local.masterVolume === "number") {
                setMasterSoundVolume(local.masterVolume);
            }
            if (local.gridScalingFactor === null || typeof local.gridScalingFactor === "number") {
                setSettingsValue(LOCAL_STORAGE_KEYS.GRID_SCALING_FACTOR, local.gridScalingFactor);
            }
            if (typeof local.keepSelectedTargets === "boolean") {
                setSettingsValue(LOCAL_STORAGE_KEYS.KEEP_SELECTED_TARGETS, local.keepSelectedTargets);
            }
            if (Array.isArray(local.defaultCaster)) {
                setSettingsValue(LOCAL_STORAGE_KEYS.DEFAULT_CASTER, local.defaultCaster);
            }
        }
        const room = obj.settings.room;
        if (isGM && room && typeof room === "object") {
            if (typeof room.playersCanCastSpells === "boolean") {
                setGlobalSettingsValue(
                    GLOBAL_STORAGE_KEYS.PLAYERS_CAN_CAST_SPELLS,
                    room.playersCanCastSpells
                );
            }
            if (typeof room.summonedEntitiesRule === "string") {
                setGlobalSettingsValue(
                    GLOBAL_STORAGE_KEYS.SUMMONED_ENTITIES_RULE,
                    room.summonedEntitiesRule
                );
            }
        }
        OBR.broadcast.sendMessage(SETTINGS_CHANNEL, { restoredAt: Date.now() }, { destination: "LOCAL" }).catch(() => {});
        restoredParts.push("系統與房間設定");
    }

    if (restoredParts.length > 0) {
        window.dispatchEvent(new Event(FULL_BACKUP_RESTORED_EVENT));
    }

    return restoredParts;
}