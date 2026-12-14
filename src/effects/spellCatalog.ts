import OBR from "@owlbear-rodeo/sdk";
import { APP_KEY } from "../config";
import { constants } from "../constants";
import { Spell, Spells } from "../types/spells";
import { safeJsonParse } from "../utils";
import spellsJSON from "../assets/spells_record.json";

export const spells = spellsJSON as Spells;
export const spellIDs = Object.keys(spells);

export function getSpell(spellID: string, isGM: boolean = false): Spell | undefined {
    if (spellID.startsWith("$.")) {
        const localSpellID = spellID.substring(2);
        const spellJSON = localStorage.getItem(
            isGM ? `${APP_KEY}/spells/${localSpellID}` : `${APP_KEY}/spells/${OBR.room.id}/${localSpellID}`
        );
        if (spellJSON == undefined) {
            return undefined;
        }
        return safeJsonParse<Spell | undefined>(spellJSON, undefined);
    }
    return spells[spellID];
}

export async function getAllSpellNames(): Promise<string[]> {
    const metadata = await OBR.scene.getMetadata();
    const spellList = (metadata[constants.SPELL_LIST_METADATA_KEY] ?? []) as string[];
    return [...spellIDs, ...spellList.map(spell => `$.${spell}`)];
}
