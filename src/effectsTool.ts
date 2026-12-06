// src/effectsTool.ts
import {
    GLOBAL_STORAGE_KEYS,
    LOCAL_STORAGE_KEYS,
    SETTINGS_CHANNEL,
    getGlobalSettingsValue,
    getSettingsValue,
    setSettingsValue
} from "./components/Settings/settings";
import OBR, { Image, Item, Vector2, buildImage, isImage } from "@owlbear-rodeo/sdk";
import { APP_KEY, ASSET_LOCATION } from "./config";
import { destroySpell, doSpell, getSpell } from "./effects/spells";
import {
    broadcastPrewarmAssets,
    effectMetadataKey,
    getEffect,
    prefetchAssets,
    spellMetadataKey
} from "./effects/effects";
import { resolveSimpleValue } from "./effects/blueprint";
import { Variables } from "./types/blueprint";
import { MessageType } from "./types/messageListener";
import { getItemSize, preloadSound, safeJsonParse } from "./utils";
import { log_error } from "./logging";
import { spellPopoverId } from "./views/SpellSelectionPopover";

export const toolID = `${APP_KEY}/effect-tool`;
export const toolMetadataSelectedSpell = `${APP_KEY}/selected-spell`;
export const effectsToolModeID = `${APP_KEY}/effects-tool-mode`;
export const removeTargetToolModeID = `${APP_KEY}/remove-effects-tool-mode`;
export const effectsToolActionID = `${APP_KEY}/effects-tool-action`;
export const settingsToolActionID = `${APP_KEY}/settings-tool-action`;
export const selectSpellToolActionID = `${APP_KEY}/select-spell-tool-action`;
export const clearTargetSelectionToolActionID = `${APP_KEY}/clear-target-selection-tool-action`;
export const clearActiveSpellsToolActionID = `${APP_KEY}/clear-active-spells-tool-action`;
export const openWorkshopToolActionID = `${APP_KEY}/open-workshop-tool-action`;
export const targetHighlightMetadataKey = `${APP_KEY}/target-highlight`;
export const previousToolMetadataKey = `${APP_KEY}/previous-tool`;
export const playerSelectedTargetsMetadataKey = `${APP_KEY}/selected-targets`;
export const defaultCasterMenuId = `${APP_KEY}/default-caster-menu`;

const workshopModalID = `${APP_KEY}/new-spell`;

// Inline monochrome SVG icons matching Owlbear Rodeo native toolbar style
const CLEAR_ACTIVE_SPELLS_ICON =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`
    );

const OPEN_WORKSHOP_ICON =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4V2"/><path d="M15 16v-2"/><path d="M8 9h2"/><path d="M20 9h2"/><path d="M17.8 11.8 19 13"/><path d="M15 9h.01"/><path d="M17.8 6.2 19 5"/><path d="m3 21 9-9"/><path d="M12.2 6.2 11 5"/></svg>`
    );

export interface TargetHighlightMetadata {
    id: number;
    count: number;
}

let isCastingLocked = false;

function deactivateTool() {
    OBR.scene.local.getItems().then(items => {
        const targets = items.filter(item => item.metadata[targetHighlightMetadataKey] != undefined);
        if (targets.length > 0) {
            OBR.scene.local.deleteItems(targets.map(item => item.id));
        }
        const keepTargets = getSettingsValue(LOCAL_STORAGE_KEYS.KEEP_SELECTED_TARGETS);
        if (keepTargets && targets.length > 0) {
            // Store only minimal coordinates to keep player metadata lightweight
            OBR.player
                .setMetadata({
                    [playerSelectedTargetsMetadataKey]: targets.map(target => ({
                        item: {
                            scale: target.scale,
                            position: target.position,
                            attachedTo: target.attachedTo
                        },
                        count: getTargetCount(target) ?? 1,
                        id: getTargetID(target) ?? 0
                    }))
                })
                .catch(() => {});
        } else {
            OBR.player
                .setMetadata({
                    [playerSelectedTargetsMetadataKey]: undefined
                })
                .catch(() => {});
        }
    });
}

function buildTarget(
    id: number,
    scale: number,
    position: Vector2,
    isFirst: boolean,
    attachedTo?: string,
    count?: number
) {
    const target = buildImage(
        {
            url: `${window.location.origin}/${isFirst ? "first-" : ""}target.webm`,
            width: 1000,
            height: 1000,
            mime: "video/webm"
        },
        {
            dpi: 1000,
            offset: { x: 500, y: 500 }
        }
    )
        .scale({ x: scale, y: scale })
        .position(position)
        .locked(true)
        .disableHit(attachedTo != undefined)
        .metadata({
            [targetHighlightMetadataKey]: {
                id,
                count: count ?? 1
            }
        });

    if (attachedTo != undefined) {
        target.attachedTo(attachedTo);
    }
    if (count != undefined && count != 1) {
        target.plainText(count.toString());
    }
    return target.build();
}

async function incrementTargetCount(target: Image) {
    await OBR.scene.local.updateItems<Image>([target.id], items => {
        for (const item of items) {
            const newCount = (getTargetCount(item) ?? 0) + 1;
            item.metadata[targetHighlightMetadataKey] = {
                count: newCount,
                id: getTargetID(item) ?? 0
            };
            if (newCount > 1) {
                item.text.plainText = newCount.toString();
            }
        }
    });
}

async function removeTarget(target: Image, targets: Image[]) {
    if (targets.length >= 2 && getTargetID(target) === getTargetID(targets[0])) {
        OBR.scene.local.updateItems<Image>([targets[1].id], items => {
            if (items[0]) {
                items[0].image.url = `${window.location.origin}/first-target.webm`;
            }
        });
    }
    OBR.scene.local.deleteItems([target.id]);
}

function buildSpellPrefetchVars(spell: any, spellName: string): Variables {
    const vars: Variables = {};
    if (Array.isArray(spell.parameters)) {
        for (const p of spell.parameters) {
            if (p && p.id && p.defaultValue !== undefined) {
                vars[p.id] = p.defaultValue;
            }
        }
    }
    const saved = safeJsonParse<Record<string, unknown>>(
        localStorage.getItem(`${APP_KEY}/spell-parameters/${spellName}`),
        {}
    );
    return { ...vars, ...saved };
}

function collectSpellPrefetchAssets(
    blueprints: any[] | undefined,
    vars: Variables,
    videoUrls: Set<string>,
    soundUrls: Set<string>
) {
    if (!Array.isArray(blueprints)) return;
    for (const bp of blueprints) {
        if (!bp) continue;
        if (bp.sound !== undefined) {
            const soundRes = resolveSimpleValue<string>(bp.sound, "sound", "string", vars);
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
            const idRes = resolveSimpleValue<string>(bp.id, "ID", "string", vars);
            if (!idRes.error && idRes.value && idRes.value !== "none") {
                const effect = getEffect(idRes.value);
                if (effect) {
                    for (const variant of Object.values(effect.variants)) {
                        for (const name of variant.name) {
                            videoUrls.add(`${ASSET_LOCATION}/${effect.basename}_${name}.webm`);
                        }
                    }
                }
            }
        }
        if (Array.isArray(bp.blueprints)) {
            collectSpellPrefetchAssets(bp.blueprints, vars, videoUrls, soundUrls);
        }
    }
}

export function setSelectedSpell(spellName: string) {
    OBR.player.setMetadata({ [toolMetadataSelectedSpell]: spellName }).catch(() => {});
    OBR.tool.setMetadata(toolID, { [toolMetadataSelectedSpell]: spellName }).catch(() => {});

    OBR.player.getRole().then(role => {
        const isGM = role === "GM";
        const spell = getSpell(spellName, isGM);
        if (!spell) return;

        const vars = buildSpellPrefetchVars(spell, spellName);
        const videoUrls = new Set<string>();
        const soundUrls = new Set<string>();
        collectSpellPrefetchAssets(spell.blueprints, vars, videoUrls, soundUrls);
        collectSpellPrefetchAssets(spell.onDestroyBlueprints, vars, videoUrls, soundUrls);

        const videoList = Array.from(videoUrls);
        const soundList = Array.from(soundUrls);

        if (videoList.length > 0) {
            prefetchAssets(videoList, false).catch(e => log_error("Prefetch spell assets failed", e));
        }
        for (const s of soundList) {
            preloadSound(s, false).catch(() => {});
        }
        // Immediately notify remote players to prewarm while GM aims targets
        if (isGM && (videoList.length > 0 || soundList.length > 0)) {
            broadcastPrewarmAssets(videoList, soundList, "high", true).catch(() => {});
        }
    });
}

export function getTargetHighlightMetadata(item: Item): TargetHighlightMetadata | undefined {
    const highlightMetadata = item.metadata[targetHighlightMetadataKey];
    if (highlightMetadata == undefined) {
        return undefined;
    }
    const thmHighlightMetadata = highlightMetadata as TargetHighlightMetadata;
    if (typeof thmHighlightMetadata.id !== "number" || typeof thmHighlightMetadata.count !== "number") {
        return undefined;
    }
    return thmHighlightMetadata;
}

export function getTargetID(item: Item) {
    return getTargetHighlightMetadata(item)?.id;
}

export function getTargetCount(item: Item) {
    return getTargetHighlightMetadata(item)?.count;
}

export async function getSortedTargets() {
    const items = await OBR.scene.local.getItems();
    return items
        .filter(item => isImage(item) && getTargetHighlightMetadata(item) != undefined)
        .sort((a, b) => (getTargetID(a) ?? 0) - (getTargetID(b) ?? 0)) as Image[];
}

async function getPointerPosition(position: Vector2, snapToGrid: boolean) {
    if (snapToGrid) {
        return OBR.scene.grid.snapPosition(position);
    }
    return position;
}

// Clear all persistent spell items currently on the scene and trigger destroy blueprints if any
async function clearAllPersistentSpellsOnScene(playerID: string, isGM: boolean) {
    const sceneItems = await OBR.scene.items.getItems();
    const activeItems = sceneItems.filter(
        item =>
            item.metadata[effectMetadataKey] != undefined ||
            item.metadata[spellMetadataKey] != undefined
    );

    if (activeItems.length === 0) {
        OBR.notification.show("場上目前沒有運行中的常駐法術", "INFO");
        return;
    }

    const groupedBySpell = new Map<string, Item[]>();
    for (const item of activeItems) {
        const meta = item.metadata[spellMetadataKey] as MessageType["spellData"] | undefined;
        if (meta?.name) {
            const list = groupedBySpell.get(meta.name) ?? [];
            list.push(item);
            groupedBySpell.set(meta.name, list);
        }
    }

    for (const [spellName, items] of groupedBySpell.entries()) {
        const spellDef = getSpell(spellName, isGM);
        if (spellDef?.onDestroyBlueprints && spellDef.onDestroyBlueprints.length > 0) {
            destroySpell(spellName, playerID, items, isGM);
        }
    }

    await OBR.scene.items.deleteItems(activeItems.map(item => item.id));
    OBR.notification.show(`已清除場上 ${activeItems.length} 項常駐法術`, "SUCCESS");
}

async function openWorkshopFromToolbar() {
    const [viewWidth, viewHeight] = await Promise.all([
        OBR.viewport.getWidth(),
        OBR.viewport.getHeight()
    ]);
    const width = Math.min(1220, Math.max(820, Math.floor(viewWidth * 0.92)));
    const height = Math.min(760, Math.max(520, Math.floor(viewHeight * 0.88)));
    await OBR.modal.open({
        id: workshopModalID,
        url: "/new-spell-modal",
        width,
        height,
        fullScreen: false
    });
}

export function setupEffectsTool(playerRole: "GM" | "PLAYER", playerID: string) {
    if (playerRole !== "GM") {
        return undefined;
    }

    let cancelled = false;

    getGlobalSettingsValue(GLOBAL_STORAGE_KEYS.PLAYERS_CAN_CAST_SPELLS).then(() => {
        if (cancelled) return;
        OBR.tool.create({
            id: toolID,
            defaultMode: effectsToolModeID,
            defaultMetadata: {
                [toolMetadataSelectedSpell]: undefined
            },
            icons: [
                {
                    icon: `${window.location.origin}/embers.svg`,
                    label: "施放法術"
                }
            ],
            shortcut: "Shift+C",
            onClick(context) {
                if (context.activeTool === toolID) {
                    OBR.player.getMetadata().then(metadata => {
                        const previousTool = metadata?.[previousToolMetadataKey] as string | undefined;
                        if (previousTool != undefined) {
                            OBR.tool.activateTool(previousTool);
                        }
                    });
                    return false;
                }
                OBR.player.setMetadata({ [previousToolMetadataKey]: context.activeTool });
                return true;
            }
        });
        setupToolActions(playerRole, playerID);
        setupTargetToolModes();
    });

    const unsubTool = OBR.tool.onToolChange(async tool => {
        if (tool !== toolID) return;

        prefetchAssets([
            `${window.location.origin}/target.webm`,
            `${window.location.origin}/first-target.webm`
        ]).catch(e => log_error("Prefetch targets failed", e));

        if (getSettingsValue(LOCAL_STORAGE_KEYS.KEEP_SELECTED_TARGETS)) {
            const [metadata, existingItems] = await Promise.all([
                OBR.player.getMetadata(),
                OBR.scene.local.getItems()
            ]);

            const existingHighlights = existingItems.filter(
                item => item.metadata[targetHighlightMetadataKey] != undefined
            );
            if (existingHighlights.length > 0) {
                await OBR.scene.local.deleteItems(existingHighlights.map(item => item.id));
            }

            const oldTargets = metadata[playerSelectedTargetsMetadataKey] as
                | { item: Item; count: number; id: number }[]
                | undefined;
            if (!Array.isArray(oldTargets) || oldTargets.length === 0) {
                return;
            }
            const minTargetId = Math.min(...oldTargets.map(target => target.id));
            const restored = oldTargets.map(target =>
                buildTarget(
                    target.id,
                    target.item.scale.x,
                    target.item.position,
                    target.id === minTargetId,
                    target.item.attachedTo,
                    target.count
                )
            );
            await OBR.scene.local.addItems(restored);
        }
    });

    return () => {
        cancelled = true;
        unsubTool();
    };
}

async function setupToolActions(playerRole: "GM" | "PLAYER", playerID: string) {
    await OBR.tool.createAction({
        id: effectsToolActionID,
        icons: [
            {
                icon: `${window.location.origin}/cast.svg`,
                label: "施放已選法術",
                filter: {
                    activeTools: [toolID]
                }
            }
        ],
        disabled: {
            metadata: [
                {
                    key: toolMetadataSelectedSpell,
                    value: undefined
                }
            ]
        },
        shortcut: "Space",
        onClick() {
            if (isCastingLocked) return;
            isCastingLocked = true;
            window.setTimeout(() => {
                isCastingLocked = false;
            }, 350);

            Promise.all([
                OBR.player.getMetadata(),
                getGlobalSettingsValue(GLOBAL_STORAGE_KEYS.PLAYERS_CAN_CAST_SPELLS)
            ]).then(([metadata, canCastSpells]) => {
                if (!canCastSpells && playerRole !== "GM") {
                    OBR.notification.show("Embers: 你沒有權限施放法術", "ERROR");
                    return;
                }
                if (typeof metadata[toolMetadataSelectedSpell] !== "string") {
                    log_error(`Invalid spell selected ("${metadata?.[toolMetadataSelectedSpell]}")`);
                    OBR.notification.show("請先選擇要施放的法術", "ERROR");
                    return;
                }
                doSpell(metadata[toolMetadataSelectedSpell], playerID, playerRole === "GM");
            });
        }
    });

    await OBR.tool.createAction({
        id: selectSpellToolActionID,
        icons: [
            {
                icon: `${window.location.origin}/pick-spell.svg`,
                label: "快選法術",
                filter: {
                    activeTools: [toolID]
                }
            }
        ],
        shortcut: ".",
        onClick() {
            OBR.popover.open({
                id: spellPopoverId,
                width: 340,
                height: 430,
                url: `${window.location.origin}/spell-selection-popover`,
                hidePaper: true
            });
        }
    });

    await OBR.tool.createAction({
        id: clearTargetSelectionToolActionID,
        icons: [
            {
                icon: `${window.location.origin}/remove-selection.svg`,
                label: "清除目標標記",
                filter: {
                    activeTools: [toolID]
                }
            }
        ],
        shortcut: "x",
        onClick() {
            OBR.scene.local.getItems().then(items => {
                const targets = items.filter(
                    item => item.metadata[targetHighlightMetadataKey] != undefined
                );
                if (targets.length > 0) {
                    OBR.scene.local.deleteItems(targets.map(item => item.id));
                }
            });
        }
    });

    await OBR.tool.createAction({
        id: clearActiveSpellsToolActionID,
        icons: [
            {
                icon: CLEAR_ACTIVE_SPELLS_ICON,
                label: "清除場上常駐法術",
                filter: {
                    activeTools: [toolID]
                }
            }
        ],
        onClick() {
            clearAllPersistentSpellsOnScene(playerID, playerRole === "GM");
        }
    });

    await OBR.tool.createAction({
        id: openWorkshopToolActionID,
        icons: [
            {
                icon: OPEN_WORKSHOP_ICON,
                label: "開啟法術工坊",
                filter: {
                    activeTools: [toolID]
                }
            }
        ],
        onClick() {
            openWorkshopFromToolbar();
        }
    });
}

async function setupTargetToolModes() {
    await OBR.tool.createMode({
        id: effectsToolModeID,
        icons: [
            {
                icon: `${window.location.origin}/target.svg`,
                label: "新增目標",
                filter: {
                    activeTools: [toolID]
                }
            }
        ],
        cursors: [
            {
                cursor: "pointer",
                filter: {
                    target: [
                        { key: "layer", value: "CHARACTER", coordinator: "||" },
                        { key: "layer", value: "DRAWING", coordinator: "||" },
                        { key: "layer", value: "MOUNT", coordinator: "||" },
                        { key: "layer", value: "PROP" }
                    ]
                }
            }
        ],
        shortcut: "Shift+Q",
        onToolClick(_context, event) {
            if (
                !event.shiftKey &&
                event.target &&
                (event.target.layer === "CHARACTER" || event.target.layer === "DRAWING")
            ) {
                getSortedTargets().then(targets => {
                    const selected: Image | undefined = targets.find(
                        image => image.attachedTo === event.target!.id
                    );

                    if (!selected) {
                        const nextId =
                            ((targets.length > 0 ? getTargetID(targets[targets.length - 1]) : undefined) ?? 0) + 1;
                        const targetHighlight = buildTarget(
                            nextId,
                            getItemSize(event.target!) * 1.31,
                            event.target!.position,
                            targets.length === 0,
                            event.target!.id
                        );
                        OBR.scene.local.addItems([targetHighlight]);
                    } else {
                        incrementTargetCount(selected);
                    }
                });
            } else if (
                !event.shiftKey &&
                event.target &&
                getTargetHighlightMetadata(event.target) != undefined
            ) {
                incrementTargetCount(event.target as Image);
            } else {
                Promise.all([
                    getSortedTargets(),
                    getPointerPosition(event.pointerPosition, !event.shiftKey)
                ]).then(([targets, position]) => {
                    const nextId =
                        ((targets.length > 0 ? getTargetID(targets[targets.length - 1]) : undefined) ?? 0) + 1;
                    const targetHighlight = buildTarget(
                        nextId,
                        2 / 3,
                        position,
                        targets.length === 0
                    );
                    OBR.scene.local.addItems([targetHighlight]);
                });
            }
        },
        onDeactivate(context) {
            if (context.activeTool !== toolID || context.activeMode !== removeTargetToolModeID) {
                deactivateTool();
            }
        }
    });

    await OBR.tool.createMode({
        id: removeTargetToolModeID,
        icons: [
            {
                icon: `${window.location.origin}/remove-target.svg`,
                label: "移除目標",
                filter: {
                    activeTools: [toolID]
                }
            }
        ],
        cursors: [
            {
                cursor: "pointer",
                filter: {
                    target: [
                        { key: "layer", value: "CHARACTER", coordinator: "||" },
                        { key: "layer", value: "DRAWING", coordinator: "||" },
                        { key: "layer", value: "MOUNT", coordinator: "||" },
                        { key: "layer", value: "PROP" }
                    ]
                }
            }
        ],
        shortcut: "R",
        onToolClick(_context, event) {
            if (
                event.target &&
                (event.target.layer === "CHARACTER" || event.target.layer === "DRAWING")
            ) {
                getSortedTargets().then(targets => {
                    const selected: Image | undefined = targets.find(
                        image => image.attachedTo === event.target!.id
                    );
                    if (selected != undefined) {
                        removeTarget(selected, targets);
                    }
                });
            } else if (event.target && getTargetHighlightMetadata(event.target) != undefined) {
                getSortedTargets().then(targets => {
                    removeTarget(event.target as Image, targets);
                });
            }
        },
        onDeactivate(context) {
            if (context.activeTool !== toolID || context.activeMode !== effectsToolModeID) {
                deactivateTool();
            }
        }
    });
}

export async function setupDefaultCasterMenuOption() {
    const role = await OBR.player.getRole();
    if (role !== "GM") return;
    await OBR.contextMenu.remove(defaultCasterMenuId);
    await OBR.contextMenu.create({
        id: defaultCasterMenuId,
        icons: [
            {
                icon: `${window.location.origin}/embers.svg`,
                label: "設為預設施法者"
            }
        ],
        onClick: async () => {
            const selection = await OBR.player.getSelection();
            if (selection == undefined) return;

            const items = await OBR.scene.items.getItems(selection);
            setSettingsValue(LOCAL_STORAGE_KEYS.DEFAULT_CASTER, items);
            OBR.broadcast.sendMessage(SETTINGS_CHANNEL, {}, { destination: "LOCAL" });
        }
    });
}