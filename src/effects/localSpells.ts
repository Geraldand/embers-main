import { log_info, log_warn } from "../logging";

import { APP_KEY } from "../config";
import OBR from "@owlbear-rodeo/sdk";
import { Spell } from "../types/spells";
import { getSpell } from "./spellCatalog";
import objectHash from "object-hash";
import { constants } from "../constants";
import { safeJsonParse } from "../utils";
import { createChunkedReceiver, sendCompressedBroadcast } from "../components/StoryManager/storySyncCodec";

export const SETUP_MESSAGE_CHANNEL = `${APP_KEY}/setup`;
export interface ClientSetupMessageData {
    type: "GET_LOCAL_SPELLS" | "LIST_LOCAL_SPELLS";
    payload?: string[];
    source?: string;
}
export interface ServerSetupMessageData {
    type: "LOCAL_SPELLS" | "LOCAL_SPELLS_LIST";
    destination: string;
    localSpells: Record<string, Spell>;
    localSpellsList: [string, string][];
}

function getLocalSpellsDifference(roomId: string, spellList: [string, string][]) {
    const currentSpellListJSON = localStorage.getItem(`${constants.SPELL_LIST_METADATA_KEY}/${roomId}`);
    const currentSpellList = safeJsonParse<[string, string][]>(currentSpellListJSON, []);

    const currentSpellMap = new Map(currentSpellList);
    const spellMap = new Map(spellList);

    const newSpells: [string, string][] = [];
    const deletedSpells: [string, string][] = [];

    for (const [key, value] of spellList) {
        if (!currentSpellMap.has(key) || currentSpellMap.get(key) !== value) {
            newSpells.push([key, value]);
        }
    }

    for (const [key, value] of currentSpellList) {
        if (!spellMap.has(key) || spellMap.get(key) !== value) {
            deletedSpells.push([key, value]);
        }
    }
    return [newSpells, deletedSpells];
}

function deleteLocalSpells(roomId: string, spellList: [string, string][]) {
    const currentSpellListJSON = localStorage.getItem(`${constants.SPELL_LIST_METADATA_KEY}/${roomId}`);
    const currentSpellList = safeJsonParse<[string, string][]>(currentSpellListJSON, []);
    const toDelete = new Set(spellList.map(spell => spell[0]));
    const newSpellList = currentSpellList.filter(spell => !toDelete.has(spell[0]));
    try {
        localStorage.setItem(`${constants.SPELL_LIST_METADATA_KEY}/${roomId}`, JSON.stringify(newSpellList));
        for (const spell of spellList) {
            localStorage.removeItem(`${APP_KEY}/spells/${roomId}/${spell[0]}`);
        }
    } catch (e) {
        log_warn("Failed to delete local spells from storage:", e);
    }
}

function addLocalSpells(roomId: string, spells: Record<string, Spell>) {
    const validEntries = Object.entries(spells).filter(([, spell]) => spell != null && typeof spell === "object");
    if (validEntries.length === 0) return;

    const spellList = validEntries.map(
        ([spellID, spell]) => [spellID, objectHash.sha1(spell)] as [string, string]
    );
    const currentSpellListJSON = localStorage.getItem(`${constants.SPELL_LIST_METADATA_KEY}/${roomId}`);
    const currentSpellList = safeJsonParse<[string, string][]>(currentSpellListJSON, []);
    const currentSpellMap = new Map(currentSpellList);
    for (const [id, hash] of spellList) {
        currentSpellMap.set(id, hash);
    }
    const newSpellList = Array.from(currentSpellMap.entries());
    try {
        for (const [spellID, spell] of validEntries) {
            localStorage.setItem(`${APP_KEY}/spells/${roomId}/${spellID}`, JSON.stringify(spell));
        }
        localStorage.setItem(`${constants.SPELL_LIST_METADATA_KEY}/${roomId}`, JSON.stringify(newSpellList));
    } catch (e) {
        log_warn("Failed to save synced custom spells to localStorage:", e);
    }
}

export function setupPlayerLocalSpells() {
    const decodeSetup = createChunkedReceiver();
    const unsubscribe = OBR.broadcast.onMessage(SETUP_MESSAGE_CHANNEL, async message => {
        const data = decodeSetup<ServerSetupMessageData>(message.data);
        if (!data || typeof data.type !== "string") return;

        const playerID = await OBR.player.getId();
        if (data.destination !== "all" && data.destination !== playerID) {
            return;
        }
        if (data.type === "LOCAL_SPELLS_LIST") {
            if (!Array.isArray(data.localSpellsList)) return;
            const [newSpells, deletedSpells] = getLocalSpellsDifference(OBR.room.id, data.localSpellsList);
            if (newSpells.length > 0) {
                OBR.broadcast
                    .sendMessage(
                        SETUP_MESSAGE_CHANNEL,
                        {
                            type: "GET_LOCAL_SPELLS",
                            payload: newSpells.map(spell => spell[0])
                        },
                        { destination: "REMOTE" }
                    )
                    .catch(() => {});
            }
            if (deletedSpells.length > 0) {
                deleteLocalSpells(OBR.room.id, deletedSpells);
                log_info(`Deleted ${deletedSpells.length} spell(s) (expecting ${newSpells.length} to be added)`);
            }
        } else if (data.type === "LOCAL_SPELLS") {
            if (data.localSpells && typeof data.localSpells === "object") {
                const nSpells = Object.keys(data.localSpells).length;
                if (nSpells > 0) {
                    addLocalSpells(OBR.room.id, data.localSpells);
                    log_info(`Added ${nSpells} new spell(s)`);
                }
            }
        } else if (data.type !== ("LIST_LOCAL_SPELLS" as any) && data.type !== ("GET_LOCAL_SPELLS" as any)) {
            log_warn(`Invalid message type "${data.type}"`);
        }
    });

    OBR.broadcast
        .sendMessage(
            SETUP_MESSAGE_CHANNEL,
            {
                type: "LIST_LOCAL_SPELLS"
            },
            { destination: "REMOTE" }
        )
        .catch(() => {});

    return unsubscribe;
}

export function sendSpellsUpdate(destination: string) {
    if (!destination) return;
    const localSpellsListJSON = localStorage.getItem(constants.SPELL_LIST_METADATA_KEY);
    const localSpellsListWithoutHash = safeJsonParse<string[]>(localSpellsListJSON, []);
    const localSpellsList = localSpellsListWithoutHash
        .map((spellID: string) => [spellID, getSpell(`$.${spellID}`, true)] as [string, Spell | undefined])
        .filter((o): o is [string, Spell] => o[1] != undefined)
        .map(([spellID, spell]) => [spellID, objectHash.sha1(spell)] as [string, string]);

    sendCompressedBroadcast(
        SETUP_MESSAGE_CHANNEL,
        {
            type: "LOCAL_SPELLS_LIST",
            destination,
            localSpells: {},
            localSpellsList
        },
        { destination: "REMOTE" }
    ).catch(() => {});
}

export function setupGMLocalSpells() {
    const decodeSetup = createChunkedReceiver();
    const unsubscribe = OBR.broadcast.onMessage(SETUP_MESSAGE_CHANNEL, async message => {
        const data = decodeSetup<ClientSetupMessageData>(message.data);
        if (!data || typeof data.type !== "string") return;

        // Ignore server-bound messages echoed from other GM tabs
        if (data.type === ("LOCAL_SPELLS_LIST" as any) || data.type === ("LOCAL_SPELLS" as any)) {
            return;
        }

        const players = await OBR.party.getPlayers();
        const sender = players.find(player => player.connectionId === message.connectionId);
        const destination = sender?.id || "all";

        if (data.type === "LIST_LOCAL_SPELLS") {
            log_info(`Client[${destination}] asked for a list of spells`);
            sendSpellsUpdate(destination);
        } else if (data.type === "GET_LOCAL_SPELLS" && Array.isArray(data.payload)) {
            log_info(`Client[${destination}] asked to get`, data.payload);
            for (const spellID of data.payload) {
                const spell = getSpell(`$.${spellID}`, true);
                if (!spell) continue;
                await sendCompressedBroadcast(
                    SETUP_MESSAGE_CHANNEL,
                    {
                        type: "LOCAL_SPELLS",
                        destination,
                        localSpells: { [spellID]: spell },
                        localSpellsList: []
                    },
                    { destination: "REMOTE" }
                ).catch(() => {});
            }
        } else {
            log_warn(`Invalid message type "${data.type}"`, data);
        }
    });

    return unsubscribe;
}
