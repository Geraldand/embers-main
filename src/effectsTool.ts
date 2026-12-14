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
import { APP_KEY } from "./config";
import { constants } from "./constants";
import { destroySpell, doSpell, getSpell } from "./effects/spells";
import {
    broadcastPrewarmAssets,
    effectMetadataKey,
    getDistance,
    getEffect,
    getEffectURL,
    getVariantName,
    prewarmCanvasVideos,
    spellMetadataKey
} from "./effects/effects";
import { resolveSimpleValue } from "./effects/blueprint";
import { Variables } from "./types/blueprint";
import { MessageType } from "./types/messageListener";
import { getItemSize, preloadSound, safeJsonParse } from "./utils";
import { log_error } from "./logging";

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

const workshopModalID = constants.NEW_SPELL_MODAL_ID;
const spellPopoverId = constants.SPELL_POPOVER_ID;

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
let currentSelectedSpellName: string | undefined;
let cachedDpi = 150;
let cachedTargets: Image[] | null = null;

function isLightweightTargetEnabled(): boolean {
    return Boolean(getSettingsValue(LOCAL_STORAGE_KEYS.LIGHTWEIGHT_TARGET_MARKER));
}

function getTargetAssetConfig(isFirst: boolean) {
    if (isLightweightTargetEnabled()) {
        return {
            url: `${window.location.origin}/${isFirst ? "first-" : ""}target.svg`,
            width: 360,
            height: 360,
            dpi: 360,
            offset: 180,
            mime: "image/svg+xml"
        };
    }
    return {
        url: `${window.location.origin}/${isFirst ? "first-" : ""}target.webm`,
        width: 1000,
        height: 1000,
        dpi: 1000,
        offset: 500,
        mime: "video/webm"
    };
}

function deactivateTool() {
    OBR.scene.local.getItems().then(items => {
        const targets = items.filter(item => item.metadata[targetHighlightMetadataKey] != undefined);
        if (targets.length > 0) {
            OBR.scene.local.deleteItems(targets.map(item => item.id)).catch(() => {});
        }
        cachedTargets = [];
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
    const asset = getTargetAssetConfig(isFirst);
    const target = buildImage(
        {
            url: asset.url,
            width: asset.width,
            height: asset.height,
            mime: asset.mime
        },
        {
            dpi: asset.dpi,
            offset: { x: asset.offset, y: asset.offset }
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
        const firstAsset = getTargetAssetConfig(true);
        await OBR.scene.local
            .updateItems<Image>([targets[1].id], items => {
                if (items[0]) {
                    items[0].image.url = firstAsset.url;
                    items[0].image.mime = firstAsset.mime;
                }
            })
            .catch(() => {});
    }
    await OBR.scene.local.deleteItems([target.id]).catch(() => {});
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

// Collect ONLY exact minimal assets to prewarm without flooding all 5-20 distance variants
function collectExactSpellAssets(
    blueprints: any[] | undefined,
    vars: Variables,
    videoUrls: Set<string>,
    soundUrls: Set<string>,
    aimDistanceSquares?: number
) {
    if (!Array.isArray(blueprints)) return;
    for (const bp of blueprints) {
        if (!bp) continue;
        if (bp.disabled !== undefined) {
            const disabledStr = JSON.stringify(bp.disabled);
            if (!disabledStr.includes("target")) {
                const disabledRes = resolveSimpleValue<boolean>(bp.disabled, "disabled", "boolean", vars);
                if (!disabledRes.error && disabledRes.value === true) {
                    continue;
                }
            }
        }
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
        } else if (bp.id !== undefined && videoUrls.size < 3) {
            const idRes = resolveSimpleValue<string>(bp.id, "ID", "string", vars);
            if (!idRes.error && idRes.value && idRes.value !== "none") {
                const effect = getEffect(idRes.value);
                if (effect) {
                    if (effect.type === "TARGET" || effect.type === "WALL") {
                        // Only warm projectile/beam once we know the actual target distance
                        if (aimDistanceSquares !== undefined && aimDistanceSquares > 0) {
                            const variantName = getVariantName(idRes.value, aimDistanceSquares * effect.dpi);
                            if (variantName) {
                                const url = getEffectURL(idRes.value, variantName, 0);
                                if (url) videoUrls.add(url);
                            }
                        }
                    } else {
                        // CIRCLE / CONE: resolve exact configured size or pick the closest single default variant
                        const rawSize =
                            (typeof bp.effectProperties?.size === "number" ? bp.effectProperties.size : undefined) ??
                            Number(vars.size ?? vars.radius ?? vars.length ?? 3);
                        const approxSquares = Number.isFinite(rawSize) && rawSize > 0 ? rawSize : 3;
                        const variantName = getVariantName(idRes.value, approxSquares * effect.dpi);
                        if (variantName) {
                            const url = getEffectURL(idRes.value, variantName, 0);
                            if (url) videoUrls.add(url);
                        }
                    }
                }
            }
        }

        if (Array.isArray(bp.blueprints)) {
            collectExactSpellAssets(bp.blueprints, vars, videoUrls, soundUrls, aimDistanceSquares);
        }
    }
}

// Gently warm the exact projectile/beam variant once the GM picks target #2 (1 file, zero storm)
function prewarmAimedDistanceVariant(sourcePos: Vector2, destPos: Vector2) {
    const spellName = currentSelectedSpellName;
    if (!spellName) return;
    const distSquares = Math.max(0.5, getDistance(sourcePos, destPos) / (cachedDpi || 150));

    OBR.player
        .getRole()
        .then(role => {
            const isGM = role === "GM";
            const spell = getSpell(spellName, isGM);
            if (!spell) return;

            const vars = buildSpellPrefetchVars(spell, spellName);
            const videoUrls = new Set<string>();
            const soundUrls = new Set<string>();
            collectExactSpellAssets(spell.blueprints, vars, videoUrls, soundUrls, distSquares);

            const videoList = Array.from(videoUrls).slice(0, 2);
            if (videoList.length > 0) {
                prewarmCanvasVideos(videoList, "high").catch(() => {});
                if (isGM) {
                    broadcastPrewarmAssets(videoList, [], "high", false).catch(() => {});
                }
            }
        })
        .catch(() => {});
}

export function prewarmSelectedSpellInBackground(spellName: string) {
    currentSelectedSpellName = spellName;
    OBR.player.getRole().then(role => {
        const isGM = role === "GM";
        const spell = getSpell(spellName, isGM);
        if (!spell) return;

        const vars = buildSpellPrefetchVars(spell, spellName);
        const videoUrls = new Set<string>();
        const soundUrls = new Set<string>();
        collectExactSpellAssets(spell.blueprints, vars, videoUrls, soundUrls);
        collectExactSpellAssets(spell.onDestroyBlueprints, vars, videoUrls, soundUrls);

        const videoList = Array.from(videoUrls).slice(0, 2);
        const soundList = Array.from(soundUrls);

        // Preload sounds directly inside background.html where Web Audio actually executes casts
        for (const s of soundList) {
            preloadSound(s, false).catch(() => {});
        }
        // Gently warm at most 1-2 known non-distance-dependent videos inside background.html
        if (videoList.length > 0) {
            prewarmCanvasVideos(videoList, "high").catch(() => {});
        }
        if (isGM && (videoList.length > 0 || soundList.length > 0)) {
            broadcastPrewarmAssets(videoList, soundList, "high", false).catch(() => {});
        }
    });
}

export function setSelectedSpell(spellName: string) {
    currentSelectedSpellName = spellName;
    OBR.player.setMetadata({ [toolMetadataSelectedSpell]: spellName }).catch(() => {});
    OBR.tool.setMetadata(toolID, { [toolMetadataSelectedSpell]: spellName }).catch(() => {});
    prewarmSelectedSpellInBackground(spellName);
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

function extractSortedTargets(items: Item[]): Image[] {
    return items
        .filter(item => isImage(item) && getTargetHighlightMetadata(item) != undefined)
        .sort((a, b) => (getTargetID(a) ?? 0) - (getTargetID(b) ?? 0)) as Image[];
}

export async function getSortedTargets() {
    const items = await OBR.scene.local.getItems();
    const sorted = extractSortedTargets(items);
    cachedTargets = sorted;
    return sorted;
}

async function getFastSortedTargets(): Promise<Image[]> {
    if (cachedTargets !== null) {
        return cachedTargets;
    }
    return getSortedTargets();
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
    cachedTargets = null;

    OBR.scene.grid.getDpi().then(dpi => {
        if (!cancelled && dpi > 0) cachedDpi = dpi;
    });
    OBR.player.getMetadata().then(meta => {
        if (!cancelled && typeof meta?.[toolMetadataSelectedSpell] === "string") {
            currentSelectedSpellName = meta[toolMetadataSelectedSpell] as string;
        }
    });

    const unsubGrid = OBR.scene.grid.onChange(grid => {
        if (grid.dpi > 0) cachedDpi = grid.dpi;
    });

    const unsubLocal = OBR.scene.local.onChange(items => {
        cachedTargets = extractSortedTargets(items);
    });

    const unsubPlayerMeta = OBR.player.onChange(player => {
        if (typeof player.metadata?.[toolMetadataSelectedSpell] === "string") {
            currentSelectedSpellName = player.metadata[toolMetadataSelectedSpell] as string;
        }
    });

    // Gently prewarm the 2 target reticle WebM files ONCE on scene load so the first token click is instant
    const targetWarmTimer = window.setTimeout(() => {
        if (cancelled || isLightweightTargetEnabled()) return;
        prewarmCanvasVideos(
            [`${window.location.origin}/first-target.webm`, `${window.location.origin}/target.webm`],
            "background",
            900
        ).catch(() => {});
    }, 450);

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

        if (!isLightweightTargetEnabled()) {
            prewarmCanvasVideos(
                [`${window.location.origin}/first-target.webm`, `${window.location.origin}/target.webm`],
                "high",
                700
            ).catch(() => {});
        }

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
        window.clearTimeout(targetWarmTimer);
        cachedTargets = null;
        unsubGrid();
        unsubLocal();
        unsubPlayerMeta();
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
                cachedTargets = [];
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
                getFastSortedTargets().then(targets => {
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
                        cachedTargets = [...targets, targetHighlight];
                        OBR.scene.local.addItems([targetHighlight]).catch(() => {});
                        if (targets.length >= 1) {
                            prewarmAimedDistanceVariant(targets[0].position, event.target!.position);
                        }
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
                    getFastSortedTargets(),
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
                    cachedTargets = [...targets, targetHighlight];
                    OBR.scene.local.addItems([targetHighlight]).catch(() => {});
                    if (targets.length >= 1) {
                        prewarmAimedDistanceVariant(targets[0].position, position);
                    }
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
                getFastSortedTargets().then(targets => {
                    const selected: Image | undefined = targets.find(
                        image => image.attachedTo === event.target!.id
                    );
                    if (selected != undefined) {
                        removeTarget(selected, targets);
                    }
                });
            } else if (event.target && getTargetHighlightMetadata(event.target) != undefined) {
                getFastSortedTargets().then(targets => {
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
            // Strip bloated third-party metadata before saving into localStorage
            const minimal = items
                .filter(item => isImage(item))
                .map(item => ({
                    name: item.name,
                    image: item.image,
                    grid: item.grid,
                    scale: item.scale,
                    rotation: item.rotation,
                    visible: item.visible,
                    locked: item.locked,
                    text: item.text,
                    textItemType: item.textItemType,
                    description: item.description,
                    type: "CHARACTER"
                }));
            setSettingsValue(LOCAL_STORAGE_KEYS.DEFAULT_CASTER, minimal);
            OBR.broadcast.sendMessage(SETTINGS_CHANNEL, {}, { destination: "LOCAL" });
        }
    });
}
