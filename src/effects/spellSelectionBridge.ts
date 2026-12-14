import OBR from "@owlbear-rodeo/sdk";
import { APP_KEY } from "../config";

export const EFFECT_TOOL_ID = `${APP_KEY}/effect-tool`;
export const TOOL_SELECTED_SPELL_KEY = `${APP_KEY}/selected-spell`;
export const PREWARM_BROADCAST_CHANNEL = `${APP_KEY}/asset-prewarm`;

// Lightweight UI-side helper: updates OBR metadata and delegates sound/canvas prewarm to background.html
export function selectSpellForCast(spellName: string) {
    OBR.player.setMetadata({ [TOOL_SELECTED_SPELL_KEY]: spellName }).catch(() => {});
    OBR.tool.setMetadata(EFFECT_TOOL_ID, { [TOOL_SELECTED_SPELL_KEY]: spellName }).catch(() => {});
    OBR.broadcast
        .sendMessage(
            PREWARM_BROADCAST_CHANNEL,
            { type: "PREWARM_SELECTED_SPELL", spellName },
            { destination: "LOCAL" }
        )
        .catch(() => {});
}
