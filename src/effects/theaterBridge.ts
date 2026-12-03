// src/effects/theaterBridge.ts
import OBR from "@owlbear-rodeo/sdk";
import { APP_KEY, ASSET_LOCATION } from "../config";
import { constants } from "../constants";
import { safeJsonParse } from "../utils";
import { SpellInstance } from "../types/spells";
import { EffectBlueprint } from "../types/blueprint";
import { doSpellWithTargets, getSpell, spellIDs, Target, destroySpell } from "./spells";

export const THEATER_BRIDGE_CHANNEL = `${APP_KEY}/theater-bridge`;
const BRIDGE_CHUNK_SIZE = 3400;

interface BridgeSpellEntry {
    instanceId: string;
    baseSpellId: string;
    name: string;
    thumbnailUrl: string;
    parameters: Record<string, unknown>;
    minTargets: number;
    maxTargets?: number;
    replicate: string;
    isCustom: boolean;
}

interface BridgeSpellGroup {
    name: string;
    spells: BridgeSpellEntry[];
}

function buildThumbnailUrl(thumbnail?: string, blueprints?: EffectBlueprint[]): string {
    if (thumbnail) {
        if (/^https?:\/\//i.test(thumbnail) || thumbnail.startsWith("data:")) {
            return thumbnail;
        }
        return `${ASSET_LOCATION}/${thumbnail.replace(/^\/+/, "")}`;
    }
    if (Array.isArray(blueprints)) {
        const customImg = blueprints.find(
            bp => bp?.customAsset?.url && bp.customAsset.mime !== "video/webm"
        );
        if (customImg?.customAsset?.url) {
            return customImg.customAsset.url;
        }
    }
    return "";
}

function readLocalCustomSpellIds(isGM: boolean): string[] {
    const key = isGM
        ? constants.SPELL_LIST_METADATA_KEY
        : `${constants.SPELL_LIST_METADATA_KEY}/${OBR.room.id}`;
    const raw = localStorage.getItem(key);
    const parsed = safeJsonParse<unknown[]>(raw, []);
    const ids: string[] = [];
    for (const entry of parsed) {
        if (typeof entry === "string" && entry.trim()) {
            ids.push(`$.${entry}`);
        } else if (Array.isArray(entry) && typeof entry[0] === "string" && entry[0].trim()) {
            ids.push(`$.${entry[0]}`);
        }
    }
    return ids;
}

function readSpellbookGroups(isGM: boolean): BridgeSpellGroup[] {
    const raw = localStorage.getItem(`${APP_KEY}/spellbook/${OBR.room.id}`);
    const parsed = safeJsonParse<Record<string, unknown[]>>(raw, {});
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return [];
    }

    const groups: BridgeSpellGroup[] = [];
    for (const [groupName, items] of Object.entries(parsed)) {
        if (!Array.isArray(items)) continue;
        const resolvedSpells: BridgeSpellEntry[] = [];

        for (let i = 0; i < items.length; i++) {
            const rawItem = items[i] as string | SpellInstance;
            let baseSpellId = "";
            let instanceId = "";
            let customName: string | undefined;
            let parameters: Record<string, unknown> = {};

            if (typeof rawItem === "string") {
                baseSpellId = rawItem;
                instanceId = `${rawItem}-${i}`;
                const savedParams = localStorage.getItem(`${APP_KEY}/spell-parameters/${rawItem}`);
                parameters = safeJsonParse<Record<string, unknown>>(savedParams, {});
            } else if (rawItem && typeof rawItem === "object" && typeof rawItem.baseSpellId === "string") {
                baseSpellId = rawItem.baseSpellId;
                instanceId = rawItem.instanceId || `${baseSpellId}-${i}`;
                customName = rawItem.customName;
                parameters = (rawItem.parameters as Record<string, unknown>) || {};
            }

            if (!baseSpellId) continue;
            const spellDef = getSpell(baseSpellId, isGM);
            if (!spellDef) continue;

            resolvedSpells.push({
                instanceId,
                baseSpellId,
                name: customName || spellDef.name || baseSpellId,
                thumbnailUrl: buildThumbnailUrl(spellDef.thumbnail, spellDef.blueprints),
                parameters,
                minTargets: spellDef.minTargets ?? 1,
                maxTargets: spellDef.maxTargets,
                replicate: spellDef.replicate ?? "no",
                isCustom: baseSpellId.startsWith("$.")
            });
        }

        groups.push({ name: groupName, spells: resolvedSpells });
    }
    return groups;
}

function readAllAvailableSpells(isGM: boolean): BridgeSpellEntry[] {
    const customIds = readLocalCustomSpellIds(isGM);
    const mergedIds = Array.from(new Set([...spellIDs, ...customIds]));
    const list: BridgeSpellEntry[] = [];

    for (const id of mergedIds) {
        const spellDef = getSpell(id, isGM);
        if (!spellDef) continue;
        list.push({
            instanceId: id,
            baseSpellId: id,
            name: spellDef.name || id,
            thumbnailUrl: buildThumbnailUrl(spellDef.thumbnail, spellDef.blueprints),
            parameters: {},
            minTargets: spellDef.minTargets ?? 1,
            maxTargets: spellDef.maxTargets,
            replicate: spellDef.replicate ?? "no",
            isCustom: id.startsWith("$.")
        });
    }

    return list.sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
}

async function sendChunkedLocalResponse(requestId: string, payload: Record<string, unknown>) {
    const serialized = JSON.stringify(payload);
    if (serialized.length <= BRIDGE_CHUNK_SIZE) {
        await OBR.broadcast.sendMessage(
            THEATER_BRIDGE_CHANNEL,
            { type: "CATALOG_RESPONSE", requestId, __single: true, data: serialized },
            { destination: "LOCAL" }
        );
        return;
    }

    const messageId = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const total = Math.ceil(serialized.length / BRIDGE_CHUNK_SIZE);
    for (let index = 0; index < total; index++) {
        const chunk = serialized.slice(index * BRIDGE_CHUNK_SIZE, (index + 1) * BRIDGE_CHUNK_SIZE);
        await OBR.broadcast.sendMessage(
            THEATER_BRIDGE_CHANNEL,
            {
                type: "CATALOG_RESPONSE",
                requestId,
                __isChunk: true,
                messageId,
                index,
                total,
                chunk
            },
            { destination: "LOCAL" }
        );
    }
}

export function setupTheaterBridge() {
    const unsub = OBR.broadcast.onMessage(THEATER_BRIDGE_CHANNEL, async message => {
        const data = message.data as Record<string, any> | undefined;
        if (!data || typeof data.type !== "string") return;

        if (data.type === "PING") {
            await OBR.broadcast.sendMessage(
                THEATER_BRIDGE_CHANNEL,
                { type: "PONG", assetLocation: ASSET_LOCATION },
                { destination: "LOCAL" }
            );
            return;
        }

        if (data.type === "GET_CATALOG") {
            const role = await OBR.player.getRole();
            const isGM = role === "GM";
            const groups = readSpellbookGroups(isGM);
            const allSpells = readAllAvailableSpells(isGM);

            await sendChunkedLocalResponse(String(data.requestId || ""), {
                groups,
                allSpells,
                assetLocation: ASSET_LOCATION
            });
            return;
        }

        if (data.type === "CAST_SPELL" && typeof data.spellId === "string") {
            const [playerId, role] = await Promise.all([
                OBR.player.getId(),
                OBR.player.getRole()
            ]);
            const isGM = role === "GM";
            const targets = Array.isArray(data.targets) ? (data.targets as Target[]) : [];
            const params =
                data.parameters && typeof data.parameters === "object"
                    ? (data.parameters as Record<string, unknown>)
                    : undefined;

            const result = await doSpellWithTargets(data.spellId, playerId, isGM, targets, params);
            await OBR.broadcast.sendMessage(
                THEATER_BRIDGE_CHANNEL,
                {
                    type: "CAST_RESULT",
                    requestId: data.requestId,
                    ok: result.ok,
                    error: result.error
                },
                { destination: "LOCAL" }
            );
            return;
        }

        if (data.type === "CLEAR_RUNNING_SPELLS") {
            const [playerId, role, sceneItems] = await Promise.all([
                OBR.player.getId(),
                OBR.player.getRole(),
                OBR.scene.items.getItems()
            ]);
            const isGM = role === "GM";
            const effectKey = `${APP_KEY}/effect-id`;
            const spellKey = `${APP_KEY}/spell-id`;
            const runningItems = sceneItems.filter(
                item =>
                    item.metadata &&
                    (item.metadata[effectKey] !== undefined || item.metadata[spellKey] !== undefined)
            );

            if (runningItems.length > 0) {
                const bySpell = new Map<string, typeof runningItems>();
                for (const item of runningItems) {
                    const meta = item.metadata[spellKey] as { name?: string } | undefined;
                    if (meta?.name) {
                        const arr = bySpell.get(meta.name) || [];
                        arr.push(item);
                        bySpell.set(meta.name, arr);
                    }
                }
                for (const [spellName, groupItems] of bySpell.entries()) {
                    const def = getSpell(spellName, isGM);
                    if (def?.onDestroyBlueprints && def.onDestroyBlueprints.length > 0) {
                        destroySpell(spellName, playerId, groupItems, isGM);
                    }
                }
                await OBR.scene.items.deleteItems(runningItems.map(i => i.id));
            }
        }
    });

    return unsub;
}