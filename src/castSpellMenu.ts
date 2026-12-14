import { GLOBAL_STORAGE_KEYS, getGlobalSettingsValue } from "./components/Settings/settings";
import OBR, { Image } from "@owlbear-rodeo/sdk";

import { APP_KEY } from "./config";
import { MESSAGE_CHANNEL } from "./effects/messageListener";

export function setupContextMenu(playerRole: "GM" | "PLAYER") {
    // Prevent players from seeing the context menu option
    if (playerRole !== "GM") {
        return;
    }

    const id = `${APP_KEY}/context-menu`;

    getGlobalSettingsValue(GLOBAL_STORAGE_KEYS.PLAYERS_CAN_CAST_SPELLS).then(() => {
        OBR.contextMenu.create({
            id,
            icons: [
                {
                    icon: `${window.location.origin}/cast.svg`,
                    label: "從此處施放法術",
                    filter: {
                        min: 1,
                        max: 2,
                        every: [{ key: "layer", value: "CHARACTER" }, { key: "type", value: "IMAGE" }],
                    },
                },
            ],
            onClick(context) {
                const selectedItems = context.items as Image[];
                const key = `${APP_KEY}/selected-spell`;

                OBR.player.getMetadata().then(metadata => {
                    const spellId = metadata?.[key];
                    if (typeof spellId !== "string" || !spellId) return;
                    const castId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

                    if (selectedItems.length == 1) {
                        OBR.broadcast.sendMessage(
                            MESSAGE_CHANNEL,
                            {
                                castId,
                                instructions: [{
                                    type: "effect",
                                    id: spellId,
                                    effectProperties: {
                                        source: selectedItems[0].position,
                                        size: 3
                                    }
                                }]
                            },
                            { destination: "ALL" }
                        );
                    }
                    else {
                        const [sourceItem, destinationItem] = selectedItems;

                        OBR.broadcast.sendMessage(
                            MESSAGE_CHANNEL,
                            {
                                castId,
                                instructions: [
                                    {
                                        type: "effect",
                                        id: spellId,
                                        effectProperties: {
                                            copies: 1,
                                            source: sourceItem.position,
                                            destination: destinationItem.position
                                        },
                                    }
                                ]
                            },
                            { destination: "ALL" }
                        );
                    }
                });
            },
        });
    });
}