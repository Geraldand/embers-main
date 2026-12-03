// src/effects/workshopEngine.ts
import { Layer, Vector2 } from "@owlbear-rodeo/sdk";
import { APP_KEY, ASSET_LOCATION } from "../config";
import {
    AnchorPointMode,
    CustomEffectAsset,
    EffectColorConfig,
    EffectMotionConfig,
    EffectPatternConfig,
    EffectType,
    RotationMode,
    SoundTrackItem,
    TokenActionType,
    TriggerAnchor
} from "../types/effects";
import {
    AOEEffectBlueprint,
    ConeBlueprint,
    EffectBlueprint,
    ProjectileBlueprint
} from "../types/blueprint";
import { ReplicationType, Spell } from "../types/spells";
import { effectNames, getEffect, getEffectURL, getVariantName } from "./effects";
import {
    evaluateColorOpacity,
    hasActiveColorFilter,
    hasActiveMotion
} from "./advancedRuntime";
import { clearAudioPreloadCache, safeJsonParse } from "../utils";

const EXTERNAL_ASSETS_KEY = `${APP_KEY}/workshop-external-assets`;
const EXTERNAL_SOUNDS_KEY = `${APP_KEY}/workshop-external-sounds`;
const MANIFEST_URLS_KEY = `${APP_KEY}/workshop-manifest-urls`;
const SNIPPETS_STORAGE_KEY = `${APP_KEY}/workshop-snippets`;
const WORKSHOP_META_KEY = `${APP_KEY}/workshop-meta`;

export interface ExternalAssetEntry {
    id: string;
    name: string;
    category: string;
    asset: CustomEffectAsset;
    needsProbe?: boolean;
    origin?: "manifest" | "manual" | "obr";
    colorGroup?: string;
    colorTag?: string;
    colorLabel?: string;
    colorHex?: string;
}

export interface ExternalSoundEntry {
    id: string;
    name: string;
    url: string;
    origin?: "manifest" | "manual";
}

export interface WorkshopGroup {
    id: string;
    name: string;
    color: string;
    enabled: boolean;
    collapsed: boolean;
    delayOffset: number;
}

export interface WorkshopSnippet {
    id: string;
    name: string;
    createdAt: number;
    group?: Omit<WorkshopGroup, "id">;
    layers: WorkshopLayer[];
}

export interface WorkshopLayer {
    uid: string;
    groupId?: string;
    label: string;
    sourceKind: "builtin" | "custom";
    effectId: string;
    customAsset?: CustomEffectAsset;
    effectType: EffectType;
    anchorMode: AnchorPointMode;
    pathRatio: number;
    rotationMode: RotationMode;
    attachToToken: boolean;
    triggerMode: "delay" | "after_prev" | "parent";
    triggerParentUid?: string;
    triggerAnchor: TriggerAnchor;
    delay: number;
    timingMode: "auto" | "duration" | "loops" | "persistent";
    duration: number;
    loops: number;
    forceVariant?: number;
    size: number;
    copies: number;
    offsetX: number;
    offsetY: number;
    axialOffsetX: number;
    axialOffsetY: number;
    rotationOffset: number;
    flipX: boolean;
    flipY: boolean;
    scaleX: number;
    scaleY: number;
    color: EffectColorConfig;
    motion: EffectMotionConfig;
    pattern: EffectPatternConfig;
    tokenActionType: TokenActionType;
    tokenActionDistance: number;
    layer: Layer;
    zIndex: number;
    sound: string;
    soundDelay: number;
    soundPerInstance: boolean;
    volume: number;
    sounds: SoundTrackItem[];
    enabled: boolean;
}

export interface PreviewLayerGeometry {
    url: string;
    isVideo: boolean;
    widthSquares: number;
    heightSquares: number;
    anchorPxXRatio: number;
    anchorPxYRatio: number;
    originX: number;
    originY: number;
    pathSourceX: number;
    pathSourceY: number;
    pathDestX: number;
    pathDestY: number;
    rotationDeg: number;
    effectiveDurationMs: number;
    isPersistent: boolean;
}

export interface PreviewExpandedInstance {
    key: string;
    extraDelayMs: number;
    originX: number;
    originY: number;
    pathSourceX: number;
    pathSourceY: number;
    pathDestX: number;
    pathDestY: number;
    rotationDeg: number;
    widthSquares: number;
    heightSquares: number;
    instanceScale: number;
}

export interface ColorPreset {
    id: string;
    label: string;
    swatch: string;
    color: EffectColorConfig;
}

export interface EffectColorSwatch {
    key: string;
    label: string;
    hex: string;
    effectId?: string;
    assetEntry?: ExternalAssetEntry;
    thumbnailUrl?: string;
}

export interface BuiltinEffectFamily {
    familyKey: string;
    displayName: string;
    defaultEffectId: string;
    type: EffectType;
    hint: string;
    elementTags: string[];
    thumbnailUrl: string;
    swatches: EffectColorSwatch[];
}

export const ELEMENT_FILTER_TAGS: { id: string; label: string }[] = [
    { id: "all", label: "全部" },
    { id: "fire", label: "火焰" },
    { id: "ice", label: "寒冰" },
    { id: "lightning", label: "雷電" },
    { id: "holy", label: "神聖" },
    { id: "dark", label: "暗影" },
    { id: "poison", label: "毒酸" },
    { id: "shield", label: "護盾" },
    { id: "weapon", label: "武器" },
    { id: "arcane", label: "奧術" },
    { id: "nature", label: "自然" }
];

const KNOWN_COLOR_MAP: Record<string, { label: string; hex: string }> = {
    original: { label: "原色", hex: "#94a3b8" },
    blue: { label: "藍色", hex: "#38bdf8" },
    light_blue: { label: "淺藍", hex: "#7dd3fc" },
    dark_blue: { label: "深藍", hex: "#1d4ed8" },
    ice: { label: "寒冰", hex: "#38bdf8" },
    cold: { label: "冰霜", hex: "#67e8f9" },
    cyan: { label: "青色", hex: "#22d3ee" },
    teal: { label: "藍綠", hex: "#14b8a6" },
    green: { label: "綠色", hex: "#4ade80" },
    light_green: { label: "淺綠", hex: "#86efac" },
    dark_green: { label: "深綠", hex: "#15803d" },
    acid: { label: "毒酸", hex: "#84cc16" },
    lime: { label: "萊姆", hex: "#a3e635" },
    yellow: { label: "黃色", hex: "#facc15" },
    gold: { label: "金色", hex: "#eab308" },
    holy: { label: "聖光", hex: "#fde047" },
    orange: { label: "橘色", hex: "#fb923c" },
    dark_orange: { label: "暗橘", hex: "#ea580c" },
    fire: { label: "烈焰", hex: "#f97316" },
    red: { label: "紅色", hex: "#f87171" },
    dark_red: { label: "暗紅", hex: "#b91c1c" },
    crimson: { label: "緋紅", hex: "#dc2626" },
    blood: { label: "血紅", hex: "#ef4444" },
    pink: { label: "粉紅", hex: "#f472b6" },
    magenta: { label: "洋紅", hex: "#e879f9" },
    purple: { label: "紫色", hex: "#c084fc" },
    dark_purple: { label: "深紫", hex: "#7e22ce" },
    violet: { label: "紫羅蘭", hex: "#a78bfa" },
    void: { label: "暗影", hex: "#9333ea" },
    white: { label: "白色", hex: "#f8fafc" },
    dark_white: { label: "灰白", hex: "#cbd5e1" },
    silver: { label: "銀白", hex: "#e2e8f0" },
    grey: { label: "灰色", hex: "#9ca3af" },
    gray: { label: "灰色", hex: "#9ca3af" },
    black: { label: "黑色", hex: "#334155" },
    brown: { label: "棕色", hex: "#a16207" },
    rainbow: { label: "彩虹", hex: "#ec4899" },
    spectral: { label: "幽靈", hex: "#5eead4" },
    astral: { label: "星界", hex: "#818cf8" }
};

export const GROUP_COLOR_SWATCHES = [
    "#bb99ff",
    "#38bdf8",
    "#f97316",
    "#4ade80",
    "#f43f5e",
    "#facc15"
];

export const DEFAULT_COLOR_CONFIG: EffectColorConfig = {
    hue: 0,
    saturation: 1,
    brightness: 1,
    contrast: 1,
    tintColor: "",
    tintStrength: 0,
    opacity: 1,
    invert: false,
    fadeInMs: 0,
    fadeOutMs: 0
};

export const DEFAULT_MOTION_CONFIG: EffectMotionConfig = {
    mode: "none",
    arcHeight: 1.5,
    orbitRadius: 1.2,
    orbitTurns: 1.5,
    spinSpeed: 0,
    scaleMode: "none",
    startScale: 0.4,
    endScale: 1.2,
    shakeIntensity: 0,
    orientToPath: true,
    reverse: false,
    easing: "EASE_OUT"
};

export const DEFAULT_PATTERN_CONFIG: EffectPatternConfig = {
    mode: "single",
    count: 6,
    radius: 2,
    staggerMs: 80,
    scatterRadius: 0,
    startAngleDeg: 0,
    spreadAngleDeg: 360,
    clockwise: true,
    waves: 1,
    waveDelayMs: 350,
    minScale: 1,
    maxScale: 1
};

export const COLOR_PRESETS: ColorPreset[] = [
    { id: "origin", label: "原色", swatch: "#94a3b8", color: { ...DEFAULT_COLOR_CONFIG } },
    { id: "fire", label: "烈焰", swatch: "#f97316", color: { ...DEFAULT_COLOR_CONFIG, tintColor: "#ff5500", tintStrength: 0.45, saturation: 1.3, brightness: 1.1 } },
    { id: "ice", label: "寒冰", swatch: "#38bdf8", color: { ...DEFAULT_COLOR_CONFIG, hue: 185, tintColor: "#38bdf8", tintStrength: 0.35, brightness: 1.15 } },
    { id: "acid", label: "毒酸", swatch: "#4ade80", color: { ...DEFAULT_COLOR_CONFIG, hue: 95, tintColor: "#22c55e", tintStrength: 0.4, saturation: 1.35 } },
    { id: "void", label: "暗影", swatch: "#a855f7", color: { ...DEFAULT_COLOR_CONFIG, hue: 265, tintColor: "#7e22ce", tintStrength: 0.45, brightness: 0.9 } },
    { id: "holy", label: "聖光", swatch: "#facc15", color: { ...DEFAULT_COLOR_CONFIG, tintColor: "#fde047", tintStrength: 0.48, brightness: 1.25 } },
    { id: "blood", label: "血紅", swatch: "#ef4444", color: { ...DEFAULT_COLOR_CONFIG, tintColor: "#dc2626", tintStrength: 0.55, saturation: 1.4 } },
    { id: "invert", label: "幽靈", swatch: "#e2e8f0", color: { ...DEFAULT_COLOR_CONFIG, invert: true, opacity: 0.88 } }
];

export const GITHUB_MANIFEST_EXAMPLE = JSON.stringify(
    {
        baseUrl: "https://你的帳號.github.io/你的倉庫名稱/",
        assets: [
            {
                name: "火焰星爆",
                url: "effects/fire_nova.webm",
                category: "火焰",
                effectType: "CIRCLE",
                duration: 1800,
                width: 400,
                height: 400,
                anchorX: 0.5,
                anchorY: 0.5,
                paddingRatio: 0.85
            }
        ],
        sounds: [
            {
                name: "火焰爆裂音效",
                url: "sounds/fire_boom.mp3"
            }
        ]
    },
    null,
    2
);

export function createUid(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

// Deterministic pseudo-random number from string seed so preview frames stay stable
function seededUnit(seed: string): number {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
        h ^= seed.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 10000) / 10000;
}

export function getEffectTypeLabel(type: EffectType): string {
    switch (type) {
        case "TARGET":
            return "投射物";
        case "WALL":
            return "光束/牆";
        case "CONE":
            return "扇形";
        case "CIRCLE":
        default:
            return "範圍/光環";
    }
}

export function getBuiltinElementTags(effectId: string): string[] {
    const lower = effectId.toLowerCase();
    const tags: string[] = [];
    if (lower.includes("fire") || lower.includes("flame") || lower.includes("burn") || lower.includes("scorch")) tags.push("fire");
    if (lower.includes("ice") || lower.includes("frost") || lower.includes("cold") || lower.includes("snow")) tags.push("ice");
    if (lower.includes("lightning") || lower.includes("thunder") || lower.includes("shock") || lower.includes("electric")) tags.push("lightning");
    if (lower.includes("heal") || lower.includes("cure") || lower.includes("holy") || lower.includes("radiant") || lower.includes("light")) tags.push("holy");
    if (lower.includes("dark") || lower.includes("necrotic") || lower.includes("shadow") || lower.includes("death") || lower.includes("curse") || lower.includes("hadar")) tags.push("dark");
    if (lower.includes("poison") || lower.includes("acid") || lower.includes("venom")) tags.push("poison");
    if (lower.includes("shield") || lower.includes("barrier") || lower.includes("aura") || lower.includes("ward") || lower.includes("shell")) tags.push("shield");
    if (lower.includes("sword") || lower.includes("slash") || lower.includes("arrow") || lower.includes("bow") || lower.includes("weapon") || lower.includes("strike") || lower.includes("dagger") || lower.includes("axe") || lower.includes("spear")) tags.push("weapon");
    if (lower.includes("arcane") || lower.includes("magic") || lower.includes("missile") || lower.includes("force") || lower.includes("energy") || lower.includes("eldritch")) tags.push("arcane");
    if (lower.includes("water") || lower.includes("wind") || lower.includes("earth") || lower.includes("stone") || lower.includes("vine") || lower.includes("nature") || lower.includes("entangle")) tags.push("nature");
    return tags;
}

export function getBuiltinEffectHint(effectId: string): string {
    const tagLabels: Record<string, string> = {
        fire: "火焰",
        ice: "寒冰",
        lightning: "雷電",
        holy: "神聖治療",
        dark: "暗影死靈",
        poison: "毒酸",
        shield: "護盾光環",
        weapon: "武器攻擊",
        arcane: "奧術力場",
        nature: "自然元素"
    };
    return getBuiltinElementTags(effectId)
        .map(tag => tagLabels[tag])
        .filter(Boolean)
        .join("・");
}

export function getBuiltinShortName(effectId: string): string {
    const parts = effectId.split(".");
    if (parts.length <= 2) return effectId;
    return parts.slice(-2).join(" / ");
}

function parseColorSegment(segment: string): { label: string; hex: string } | null {
    const lower = segment.toLowerCase();
    if (KNOWN_COLOR_MAP[lower]) {
        return KNOWN_COLOR_MAP[lower];
    }
    const tokens = lower.split("_").filter(Boolean);
    if (tokens.length >= 2) {
        const matched = tokens
            .map(tok => KNOWN_COLOR_MAP[tok])
            .filter((item): item is { label: string; hex: string } => Boolean(item));
        if (matched.length === tokens.length) {
            return {
                label: matched.map(m => m.label.replace("色", "")).join(""),
                hex: matched[0].hex
            };
        }
        if (
            (tokens[0] === "dark" || tokens[0] === "light" || tokens[0] === "bright") &&
            KNOWN_COLOR_MAP[tokens.slice(1).join("_")]
        ) {
            const base = KNOWN_COLOR_MAP[tokens.slice(1).join("_")];
            const prefix = tokens[0] === "dark" ? "暗" : "亮";
            return { label: `${prefix}${base.label.replace("色", "")}`, hex: base.hex };
        }
    }
    return null;
}

// Extract family key and color token from a dot-separated built-in effect ID
function splitBuiltinColorFamily(effectId: string): {
    familyKey: string;
    displayName: string;
    colorInfo: { key: string; label: string; hex: string } | null;
} {
    const parts = effectId.split(".");
    for (let i = parts.length - 1; i >= 1; i--) {
        const parsed = parseColorSegment(parts[i]);
        if (parsed) {
            const keyParts = [...parts];
            keyParts[i] = "*";
            const visibleParts = parts.filter((_, idx) => idx !== i);
            const displayName =
                visibleParts.length <= 2 ? visibleParts.join(" / ") : visibleParts.slice(-2).join(" / ");
            return {
                familyKey: keyParts.join("."),
                displayName,
                colorInfo: { key: parts[i], label: parsed.label, hex: parsed.hex }
            };
        }
    }
    return {
        familyKey: effectId,
        displayName: getBuiltinShortName(effectId),
        colorInfo: null
    };
}

let cachedBuiltinFamilies: BuiltinEffectFamily[] | null = null;
let cachedFamilyByEffectId: Map<string, BuiltinEffectFamily> | null = null;

function ensureBuiltinFamilyIndex() {
    if (cachedBuiltinFamilies && cachedFamilyByEffectId) return;

    const buckets = new Map<
        string,
        {
            familyKey: string;
            displayName: string;
            type: EffectType;
            items: Array<{
                id: string;
                thumbnailUrl: string;
                colorInfo: { key: string; label: string; hex: string } | null;
            }>;
        }
    >();

    for (const id of effectNames) {
        const eff = getEffect(id);
        if (!eff) continue;
        const { familyKey, displayName, colorInfo } = splitBuiltinColorFamily(id);
        const bucketKey = `${eff.type}::${familyKey}`;
        const thumb = eff.thumbnail ? `${ASSET_LOCATION}/${eff.thumbnail}` : "";
        let bucket = buckets.get(bucketKey);
        if (!bucket) {
            bucket = { familyKey, displayName, type: eff.type, items: [] };
            buckets.set(bucketKey, bucket);
        }
        bucket.items.push({ id, thumbnailUrl: thumb, colorInfo });
    }

    const families: BuiltinEffectFamily[] = [];
    const byId = new Map<string, BuiltinEffectFamily>();

    for (const bucket of buckets.values()) {
        const sortedItems = bucket.items.sort((a, b) => a.id.localeCompare(b.id));
        const swatches: EffectColorSwatch[] =
            sortedItems.length > 1
                ? sortedItems.map(item => ({
                      key: item.colorInfo?.key || item.id,
                      label: item.colorInfo?.label || "預設",
                      hex: item.colorInfo?.hex || "#94a3b8",
                      effectId: item.id,
                      thumbnailUrl: item.thumbnailUrl
                  }))
                : [];

        const first = sortedItems[0];
        const family: BuiltinEffectFamily = {
            familyKey: bucket.familyKey,
            displayName: sortedItems.length > 1 ? bucket.displayName : getBuiltinShortName(first.id),
            defaultEffectId: first.id,
            type: bucket.type,
            hint: getBuiltinEffectHint(first.id),
            elementTags: getBuiltinElementTags(first.id),
            thumbnailUrl: first.thumbnailUrl,
            swatches
        };

        families.push(family);
        for (const item of sortedItems) {
            byId.set(item.id, family);
        }
    }

    families.sort((a, b) => a.displayName.localeCompare(b.displayName));
    cachedBuiltinFamilies = families;
    cachedFamilyByEffectId = byId;
}

export function listBuiltinEffectFamilies(): BuiltinEffectFamily[] {
    ensureBuiltinFamilyIndex();
    return cachedBuiltinFamilies!;
}

export function getBuiltinColorSwatches(effectId: string): EffectColorSwatch[] {
    ensureBuiltinFamilyIndex();
    return cachedFamilyByEffectId!.get(effectId)?.swatches ?? [];
}

export function getExternalColorSwatches(
    assetUrl: string,
    externalList?: ExternalAssetEntry[]
): EffectColorSwatch[] {
    const list = externalList ?? loadExternalAssets();
    const current = list.find(item => item.asset.url === assetUrl);
    if (!current?.colorGroup) return [];

    const siblings = list.filter(item => item.colorGroup === current.colorGroup);
    if (siblings.length <= 1) return [];

    return siblings.map(item => {
        const tag = (item.colorTag || "original").toLowerCase();
        const preset = KNOWN_COLOR_MAP[tag];
        return {
            key: tag,
            label: item.colorLabel || preset?.label || item.name,
            hex: item.colorHex || preset?.hex || "#94a3b8",
            assetEntry: item
        };
    });
}

export function getBuiltinVariantCount(effectId: string): number {
    const eff = getEffect(effectId);
    if (!eff) return 1;
    const firstKey = Object.keys(eff.variants)[0];
    if (!firstKey || !eff.variants[firstKey]) return 1;
    return Math.max(1, eff.variants[firstKey].name.length);
}

export function getBuiltinPreviewInfo(effectId: string, sizeSquares = 3, variantIndex = 0): {
    url: string;
    thumbnailUrl: string;
    durationMs: number;
    effectType: EffectType;
} | null {
    const eff = getEffect(effectId);
    if (!eff) return null;
    const variantName = getVariantName(effectId, Math.max(1, sizeSquares) * eff.dpi);
    const fallbackKey = Object.keys(eff.variants)[0];
    const resolvedKey = variantName || fallbackKey;
    if (!resolvedKey || !eff.variants[resolvedKey]) return null;
    const names = eff.variants[resolvedKey].name;
    const safeIdx = names.length > 0 ? Math.abs(variantIndex) % names.length : 0;
    const url = getEffectURL(effectId, resolvedKey, safeIdx) || "";
    const rawDur = eff.variants[resolvedKey].duration?.[safeIdx] ?? eff.variants[resolvedKey].duration?.[0] ?? 1500;
    return {
        url,
        thumbnailUrl: eff.thumbnail ? `${ASSET_LOCATION}/${eff.thumbnail}` : "",
        durationMs: rawDur > 0 ? rawDur : 2000,
        effectType: eff.type
    };
}

export function listBuiltinEffects() {
    return effectNames
        .map(id => {
            const eff = getEffect(id);
            if (!eff) return null;
            return {
                id,
                shortName: getBuiltinShortName(id),
                hint: getBuiltinEffectHint(id),
                type: eff.type,
                thumbnailUrl: eff.thumbnail ? `${ASSET_LOCATION}/${eff.thumbnail}` : ""
            };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
        .sort((a, b) => a.id.localeCompare(b.id));
}

export function loadExternalAssets(): ExternalAssetEntry[] {
    return safeJsonParse<ExternalAssetEntry[]>(localStorage.getItem(EXTERNAL_ASSETS_KEY), []);
}

export function saveExternalAssets(list: ExternalAssetEntry[]): void {
    localStorage.setItem(EXTERNAL_ASSETS_KEY, JSON.stringify(list));
}

export function loadExternalSounds(): ExternalSoundEntry[] {
    return safeJsonParse<ExternalSoundEntry[]>(localStorage.getItem(EXTERNAL_SOUNDS_KEY), []);
}

export function saveExternalSounds(list: ExternalSoundEntry[]): void {
    localStorage.setItem(EXTERNAL_SOUNDS_KEY, JSON.stringify(list));
}

export function addManualExternalSound(name: string, url: string): ExternalSoundEntry[] {
    const trimmedUrl = url.trim();
    const existing = loadExternalSounds();
    if (!trimmedUrl) return existing;
    const filtered = existing.filter(item => item.url !== trimmedUrl);
    const entry: ExternalSoundEntry = {
        id: createUid(),
        name: name.trim() || decodeURIComponent(trimmedUrl.split("/").pop() || "自訂音效"),
        url: trimmedUrl,
        origin: "manual"
    };
    const next = [entry, ...filtered];
    saveExternalSounds(next);
    clearAudioPreloadCache(trimmedUrl);
    return next;
}

export function resolveSpellThumbnailUrl(
    thumbnail?: string,
    blueprints?: EffectBlueprint[]
): string | null {
    if (thumbnail) {
        if (/^https?:\/\//i.test(thumbnail) || thumbnail.startsWith("data:")) {
            return thumbnail;
        }
        return `${ASSET_LOCATION}/${thumbnail}`;
    }
    if (Array.isArray(blueprints)) {
        const customImg = blueprints.find(
            bp => bp.customAsset?.url && bp.customAsset.mime !== "video/webm"
        );
        if (customImg?.customAsset?.url) return customImg.customAsset.url;
    }
    return null;
}

export interface ThumbnailOption {
    value: string;
    previewUrl: string;
    label: string;
    category: string;
}

export function listThumbnailOptions(): ThumbnailOption[] {
    const seen = new Set<string>();
    const options: ThumbnailOption[] = [];

    for (const ext of loadExternalAssets()) {
        if (ext.asset.mime !== "video/webm" && ext.asset.url && !seen.has(ext.asset.url)) {
            seen.add(ext.asset.url);
            options.push({
                value: ext.asset.url,
                previewUrl: ext.asset.url,
                label: ext.name,
                category: ext.category || "外部圖片"
            });
        }
    }

    for (const id of effectNames) {
        const eff = getEffect(id);
        if (!eff?.thumbnail || seen.has(eff.thumbnail)) continue;
        seen.add(eff.thumbnail);
        options.push({
            value: eff.thumbnail,
            previewUrl: `${ASSET_LOCATION}/${eff.thumbnail}`,
            label: getBuiltinShortName(id),
            category: getBuiltinEffectHint(id) || getEffectTypeLabel(eff.type)
        });
    }

    return options.sort((a, b) => a.label.localeCompare(b.label, "zh-Hant"));
}

export function loadManifestUrls(): string[] {
    return safeJsonParse<string[]>(localStorage.getItem(MANIFEST_URLS_KEY), []);
}

export function saveManifestUrls(urls: string[]): void {
    localStorage.setItem(MANIFEST_URLS_KEY, JSON.stringify(urls));
}

export function loadWorkshopSnippets(): WorkshopSnippet[] {
    return safeJsonParse<WorkshopSnippet[]>(localStorage.getItem(SNIPPETS_STORAGE_KEY), []);
}

export function saveWorkshopSnippets(snippets: WorkshopSnippet[]): void {
    localStorage.setItem(SNIPPETS_STORAGE_KEY, JSON.stringify(snippets));
}

export function guessMimeFromUrl(url: string): CustomEffectAsset["mime"] {
    const lower = url.toLowerCase().split("?")[0];
    if (lower.endsWith(".webm")) return "video/webm";
    if (lower.endsWith(".gif")) return "image/gif";
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    return "image/webp";
}

export function probeExternalMedia(url: string): Promise<{
    width: number;
    height: number;
    duration: number;
    mime: CustomEffectAsset["mime"];
}> {
    const mime = guessMimeFromUrl(url);
    if (mime === "video/webm") {
        return new Promise((resolve) => {
            const video = document.createElement("video");
            video.crossOrigin = "anonymous";
            video.preload = "metadata";
            video.muted = true;

            const done = (w: number, h: number, dur: number) => {
                video.removeAttribute("src");
                video.load();
                resolve({
                    width: w > 0 ? w : 400,
                    height: h > 0 ? h : 400,
                    duration: dur > 0 ? Math.round(dur * 1000) : 1800,
                    mime
                });
            };

            const timer = window.setTimeout(() => done(400, 400, 1.8), 3500);
            video.onloadedmetadata = () => {
                window.clearTimeout(timer);
                done(video.videoWidth, video.videoHeight, Number.isFinite(video.duration) ? video.duration : 1.8);
            };
            video.onerror = () => {
                window.clearTimeout(timer);
                done(400, 400, 1.8);
            };
            video.src = url;
        });
    }

    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        const timer = window.setTimeout(() => resolve({ width: 400, height: 400, duration: 2000, mime }), 3000);
        img.onload = () => {
            window.clearTimeout(timer);
            resolve({
                width: img.naturalWidth || 400,
                height: img.naturalHeight || 400,
                duration: 2000,
                mime
            });
        };
        img.onerror = () => {
            window.clearTimeout(timer);
            resolve({ width: 400, height: 400, duration: 2000, mime });
        };
        img.src = url;
    });
}

function resolveRelativeUrl(base: string, rawPath: string): string {
    if (/^https?:\/\//i.test(rawPath) || rawPath.startsWith("data:")) return rawPath;
    try {
        return new URL(rawPath, base).toString();
    } catch {
        const cleanBase = base.endsWith("/") ? base : `${base}/`;
        return `${cleanBase}${rawPath.replace(/^\/+/, "")}`;
    }
}

export async function importGitHubManifest(manifestUrl: string): Promise<{
    assetsAdded: number;
    soundsAdded: number;
    assets: ExternalAssetEntry[];
    sounds: ExternalSoundEntry[];
}> {
    const bustUrl = manifestUrl.includes("?")
        ? `${manifestUrl}&t=${Date.now()}`
        : `${manifestUrl}?t=${Date.now()}`;
    const response = await fetch(bustUrl, { mode: "cors", cache: "no-store" });
    if (!response.ok) {
        throw new Error(`無法讀取清單 (${response.status})`);
    }
    const json = await response.json();
    const baseUrl =
        typeof json.baseUrl === "string" && json.baseUrl.trim()
            ? json.baseUrl.trim()
            : manifestUrl.split("?")[0];

    const existingAssets = loadExternalAssets();
    const existingAssetByUrl = new Map(existingAssets.map(a => [a.asset.url, a]));
    const manualAssets = existingAssets.filter(a => a.origin === "manual" || a.origin === "obr");
    const syncedAssets: ExternalAssetEntry[] = [];
    let assetsAdded = 0;

    if (Array.isArray(json.assets)) {
        for (const raw of json.assets) {
            if (!raw || typeof raw.url !== "string" || !raw.url.trim()) continue;
            const resolvedUrl = resolveRelativeUrl(baseUrl, raw.url.trim());
            const existing = existingAssetByUrl.get(resolvedUrl);
            const hasExplicitSize = Number(raw.width) > 0 && Number(raw.height) > 0;
            const hasExplicitDur = Number(raw.duration) > 0;
            const keepTunedSettings = Boolean(existing && !existing.needsProbe);

            const effectType: EffectType =
                raw.effectType === "TARGET" ||
                raw.effectType === "WALL" ||
                raw.effectType === "CONE" ||
                raw.effectType === "CIRCLE"
                    ? raw.effectType
                    : keepTunedSettings
                    ? existing!.asset.effectType
                    : "CIRCLE";

            const fallbackName =
                resolvedUrl.split("/").pop()?.replace(/\.[^.]+$/, "") || "未命名特效";

            const entry: ExternalAssetEntry = {
                id: existing?.id || createUid(),
                name: keepTunedSettings
                    ? existing!.name
                    : String(raw.name || decodeURIComponent(fallbackName)),
                category: String(raw.category || existing?.category || "外部特效"),
                needsProbe: keepTunedSettings ? false : !(hasExplicitSize && hasExplicitDur),
                origin: "manifest",
                colorGroup: typeof raw.colorGroup === "string" ? raw.colorGroup : existing?.colorGroup,
                colorTag: typeof raw.colorTag === "string" ? raw.colorTag : existing?.colorTag,
                colorLabel: typeof raw.colorLabel === "string" ? raw.colorLabel : existing?.colorLabel,
                colorHex: typeof raw.colorHex === "string" ? raw.colorHex : existing?.colorHex,
                asset: keepTunedSettings
                    ? { ...existing!.asset, url: resolvedUrl }
                    : {
                          url: resolvedUrl,
                          mime: guessMimeFromUrl(resolvedUrl),
                          effectType,
                          width: Number(raw.width) || 400,
                          height: Number(raw.height) || 400,
                          duration: Number(raw.duration) || 1800,
                          anchorX: typeof raw.anchorX === "number" ? raw.anchorX : undefined,
                          anchorY: typeof raw.anchorY === "number" ? raw.anchorY : undefined,
                          paddingRatio: typeof raw.paddingRatio === "number" ? raw.paddingRatio : undefined
                      }
            };
            if (!existing) assetsAdded++;
            syncedAssets.push(entry);
        }
    }

    const finalAssetMap = new Map<string, ExternalAssetEntry>();
    for (const item of manualAssets) finalAssetMap.set(item.asset.url, item);
    for (const item of syncedAssets) finalAssetMap.set(item.asset.url, item);

    const existingSounds = loadExternalSounds();
    const existingSoundByUrl = new Map(existingSounds.map(s => [s.url, s]));
    const manualSounds = existingSounds.filter(s => s.origin === "manual");
    const syncedSounds: ExternalSoundEntry[] = [];
    let soundsAdded = 0;

    if (Array.isArray(json.sounds)) {
        for (const raw of json.sounds) {
            if (!raw || typeof raw.url !== "string" || !raw.url.trim()) continue;
            const resolvedUrl = resolveRelativeUrl(baseUrl, raw.url.trim());
            const existing = existingSoundByUrl.get(resolvedUrl);
            const fallbackName =
                resolvedUrl.split("/").pop()?.replace(/\.[^.]+$/, "") || "未命名音效";
            const entry: ExternalSoundEntry = {
                id: existing?.id || createUid(),
                name: String(raw.name || decodeURIComponent(fallbackName)),
                url: resolvedUrl,
                origin: "manifest"
            };
            if (!existing) soundsAdded++;
            syncedSounds.push(entry);
            clearAudioPreloadCache(resolvedUrl);
        }
    }

    const finalSoundMap = new Map<string, ExternalSoundEntry>();
    for (const item of manualSounds) finalSoundMap.set(item.url, item);
    for (const item of syncedSounds) finalSoundMap.set(item.url, item);

    const nextAssets = Array.from(finalAssetMap.values());
    const nextSounds = Array.from(finalSoundMap.values());
    saveExternalAssets(nextAssets);
    saveExternalSounds(nextSounds);

    const savedUrls = loadManifestUrls();
    const cleanManifestUrl = manifestUrl.split("?")[0];
    if (!savedUrls.includes(cleanManifestUrl)) {
        saveManifestUrls([cleanManifestUrl, ...savedUrls].slice(0, 10));
    }

    return { assetsAdded, soundsAdded, assets: nextAssets, sounds: nextSounds };
}

export function createWorkshopGroup(name: string, index = 0): WorkshopGroup {
    return {
        id: createUid(),
        name: name.trim() || `群組 ${index + 1}`,
        color: GROUP_COLOR_SWATCHES[index % GROUP_COLOR_SWATCHES.length],
        enabled: true,
        collapsed: false,
        delayOffset: 0
    };
}

export function createLayerFromBuiltin(effectId: string, existingCount: number, groupId?: string): WorkshopLayer {
    const info = getBuiltinPreviewInfo(effectId, 3);
    const type = info?.effectType || "CIRCLE";
    return {
        uid: createUid(),
        groupId,
        label: getBuiltinShortName(effectId),
        sourceKind: "builtin",
        effectId,
        effectType: type,
        anchorMode: type === "CIRCLE" ? "target" : "caster_to_target",
        pathRatio: 0.5,
        rotationMode: "caster_to_target",
        attachToToken: false,
        triggerMode: "delay",
        triggerAnchor: "end",
        delay: 0,
        timingMode: "auto",
        duration: info?.durationMs || 1500,
        loops: 1,
        forceVariant: undefined,
        size: type === "CONE" ? 3 : 2,
        copies: 1,
        offsetX: 0,
        offsetY: 0,
        axialOffsetX: 0,
        axialOffsetY: 0,
        rotationOffset: 0,
        flipX: false,
        flipY: false,
        scaleX: 1,
        scaleY: 1,
        color: { ...DEFAULT_COLOR_CONFIG },
        motion: { ...DEFAULT_MOTION_CONFIG },
        pattern: { ...DEFAULT_PATTERN_CONFIG },
        tokenActionType: "none",
        tokenActionDistance: 1,
        layer: "ATTACHMENT",
        zIndex: 100 + existingCount * 10,
        sound: "",
        soundDelay: 0,
        soundPerInstance: false,
        volume: 0.45,
        sounds: [],
        enabled: true
    };
}

export function createLayerFromExternal(entry: ExternalAssetEntry, existingCount: number, groupId?: string): WorkshopLayer {
    const type = entry.asset.effectType;
    return {
        uid: createUid(),
        groupId,
        label: entry.name,
        sourceKind: "custom",
        effectId: `custom:${entry.id}`,
        customAsset: { ...entry.asset },
        effectType: type,
        anchorMode: type === "CIRCLE" ? "target" : "caster_to_target",
        pathRatio: 0.5,
        rotationMode: "caster_to_target",
        attachToToken: false,
        triggerMode: "delay",
        triggerAnchor: "end",
        delay: 0,
        timingMode: "auto",
        duration: entry.asset.duration || 1800,
        loops: 1,
        forceVariant: undefined,
        size: type === "CONE" ? 3 : 2,
        copies: 1,
        offsetX: 0,
        offsetY: 0,
        axialOffsetX: 0,
        axialOffsetY: 0,
        rotationOffset: 0,
        flipX: false,
        flipY: false,
        scaleX: 1,
        scaleY: 1,
        color: { ...DEFAULT_COLOR_CONFIG },
        motion: { ...DEFAULT_MOTION_CONFIG },
        pattern: { ...DEFAULT_PATTERN_CONFIG },
        tokenActionType: "none",
        tokenActionDistance: 1,
        layer: "ATTACHMENT",
        zIndex: 100 + existingCount * 10,
        sound: "",
        soundDelay: 0,
        soundPerInstance: false,
        volume: 0.45,
        sounds: [],
        enabled: true
    };
}

function findBuiltinByHint(preferredType: EffectType, keywords: string[]): string | null {
    const all = listBuiltinEffects();
    const byType = all.filter(item => item.type === preferredType);
    const pool = byType.length > 0 ? byType : all;
    for (const kw of keywords) {
        const found = pool.find(item => item.id.toLowerCase().includes(kw));
        if (found) return found.id;
    }
    return pool[0]?.id || null;
}

export function buildWorkshopPreset(presetId: string): {
    name: string;
    id: string;
    groups: WorkshopGroup[];
    layers: WorkshopLayer[];
} | null {
    const lightningId = findBuiltinByHint("TARGET", ["lightning", "electric", "thunder", "beam", "bolt"]);
    const projId = findBuiltinByHint("TARGET", ["fire", "bolt", "missile", "beam", "arrow"]);
    const blastId = findBuiltinByHint("CIRCLE", ["explosion", "fire", "nova", "burst", "impact"]);
    const auraId = findBuiltinByHint("CIRCLE", ["aura", "shield", "ward", "magic", "circle"]);

    if (presetId === "chain_lightning" && lightningId && blastId) {
        const g1 = createWorkshopGroup("連鎖電弧", 1);
        const l1 = createLayerFromBuiltin(lightningId, 0, g1.id);
        l1.label = "電弧彈跳連鎖";
        l1.pattern = { ...DEFAULT_PATTERN_CONFIG, mode: "chain_bounce", staggerMs: 180 };

        const l2 = createLayerFromBuiltin(blastId, 1, g1.id);
        l2.label = "各目標感電爆花";
        l2.anchorMode = "all_targets";
        l2.delay = 140;
        l2.size = 1.4;
        l2.pattern = { ...DEFAULT_PATTERN_CONFIG, mode: "single", staggerMs: 180 };
        return { name: "連鎖閃電", id: "preset_chain_lightning", groups: [g1], layers: [l1, l2] };
    }

    if (presetId === "target_fork_nova" && projId && blastId) {
        const g1 = createWorkshopGroup("主彈命中", 2);
        const g2 = createWorkshopGroup("分岔擴散", 0);

        const l1 = createLayerFromBuiltin(projId, 0, g1.id);
        l1.label = "主彈命中目標一";

        const l2 = createLayerFromBuiltin(blastId, 1, g2.id);
        l2.label = "主目標爆裂核心";
        l2.triggerMode = "parent";
        l2.triggerParentUid = l1.uid;
        l2.triggerAnchor = "end";
        l2.anchorMode = "target";
        l2.size = 2.0;

        const l3 = createLayerFromBuiltin(projId, 2, g2.id);
        l3.label = "主目標分岔至其餘目標";
        l3.triggerMode = "parent";
        l3.triggerParentUid = l1.uid;
        l3.triggerAnchor = "end";
        l3.pattern = { ...DEFAULT_PATTERN_CONFIG, mode: "target_fork", staggerMs: 70 };
        return { name: "裂變分岔彈", id: "preset_target_fork", groups: [g1, g2], layers: [l1, l2, l3] };
    }

    if (presetId === "missile_burst" && projId && blastId) {
        const g1 = createWorkshopGroup("投射與爆散", 2);
        const l1 = createLayerFromBuiltin(projId, 0, g1.id);
        l1.label = "追蹤投射";
        const l2 = createLayerFromBuiltin(blastId, 1, g1.id);
        l2.label = "命中放射擴散";
        l2.triggerMode = "parent";
        l2.triggerParentUid = l1.uid;
        l2.triggerAnchor = "end";
        l2.anchorMode = "target";
        l2.size = 1.8;
        l2.pattern = { ...DEFAULT_PATTERN_CONFIG, mode: "radial_burst", count: 6, radius: 1.8, staggerMs: 45 };
        l2.motion = { ...DEFAULT_MOTION_CONFIG, mode: "linear", scaleMode: "pop_in" };
        return { name: "星火擴散彈", id: "preset_missile_burst", groups: [g1], layers: [l1, l2] };
    }

    if (presetId === "meteor_rain" && blastId) {
        const l1 = createLayerFromBuiltin(blastId, 0);
        l1.label = "範圍流星雨落";
        l1.anchorMode = "target";
        l1.rotationMode = "random";
        l1.size = 1.6;
        l1.pattern = {
            ...DEFAULT_PATTERN_CONFIG,
            mode: "rain_zone",
            count: 8,
            radius: 2.5,
            staggerMs: 140,
            minScale: 0.75,
            maxScale: 1.25
        };
        l1.motion = { ...DEFAULT_MOTION_CONFIG, mode: "linear", scaleMode: "pop_in" };
        return { name: "隕石轟炸雨", id: "preset_meteor_rain", groups: [], layers: [l1] };
    }

    if (presetId === "spinning_aura" && auraId) {
        const l1 = createLayerFromBuiltin(auraId, 0);
        l1.label = "自轉護體法陣";
        l1.anchorMode = "caster";
        l1.rotationMode = "fixed";
        l1.attachToToken = true;
        l1.size = 2.5;
        l1.timingMode = "duration";
        l1.duration = 4000;
        l1.motion = { ...DEFAULT_MOTION_CONFIG, spinSpeed: 90, scaleMode: "pulse" };
        return { name: "星環護體法陣", id: "preset_spinning_aura", groups: [], layers: [l1] };
    }

    if (presetId === "line_knockback" && blastId) {
        const g1 = createWorkshopGroup("蓄力衝擊", 4);
        const l1 = createLayerFromBuiltin(blastId, 0, g1.id);
        l1.label = "起手聚能蓄力";
        l1.anchorMode = "caster";
        l1.size = 1.6;
        l1.timingMode = "duration";
        l1.duration = 650;
        l1.motion = { ...DEFAULT_MOTION_CONFIG, scaleMode: "shrink_out", spinSpeed: -180 };

        const l2 = createLayerFromBuiltin(blastId, 1, g1.id);
        l2.label = "沿線推進衝擊波";
        l2.triggerMode = "parent";
        l2.triggerParentUid = l1.uid;
        l2.triggerAnchor = "end";
        l2.anchorMode = "caster_to_target";
        l2.size = 1.5;
        l2.pattern = { ...DEFAULT_PATTERN_CONFIG, mode: "line_march", count: 5, radius: 1, staggerMs: 90 };
        l2.motion = { ...DEFAULT_MOTION_CONFIG, scaleMode: "pop_in" };
        return { name: "裂地衝擊波", id: "preset_line_knockback", groups: [g1], layers: [l1, l2] };
    }

    return null;
}

export function isLayerEffectivelyEnabled(layer: WorkshopLayer, groups: WorkshopGroup[] = []): boolean {
    if (!layer.enabled) return false;
    if (!layer.groupId) return true;
    const grp = groups.find(g => g.id === layer.groupId);
    return grp ? grp.enabled : true;
}

export function spellUsesMultiTargetGlobal(layers: WorkshopLayer[], groups: WorkshopGroup[] = []): boolean {
    return layers.some(
        l =>
            isLayerEffectivelyEnabled(l, groups) &&
            (l.pattern.mode === "chain_bounce" ||
                l.pattern.mode === "target_fork" ||
                l.anchorMode === "all_targets")
    );
}

export function spellNeedsTwoTargets(layers: WorkshopLayer[], groups: WorkshopGroup[] = []): boolean {
    const active = layers.filter(l => isLayerEffectivelyEnabled(l, groups));
    return active.some(
        l =>
            l.effectType === "TARGET" ||
            l.effectType === "WALL" ||
            l.effectType === "CONE" ||
            l.anchorMode === "target" ||
            l.anchorMode === "all_targets" ||
            l.anchorMode === "midpoint" ||
            l.anchorMode === "path_ratio" ||
            l.anchorMode === "caster_to_target" ||
            l.anchorMode === "target_to_caster" ||
            l.rotationMode === "caster_to_target" ||
            l.rotationMode === "target_to_caster" ||
            l.motion.mode === "linear" ||
            l.motion.mode === "arc" ||
            l.motion.mode === "boomerang" ||
            l.pattern.mode === "line_march" ||
            l.pattern.mode === "chain_bounce" ||
            l.pattern.mode === "target_fork"
    );
}

// Compute effective start timestamps honoring group offsets, parent anchors, waves, and stagger
export function computeLayerTimings(
    layers: WorkshopLayer[],
    geometries: Map<string, PreviewLayerGeometry | null>,
    groups: WorkshopGroup[] = [],
    targetCount = 2
): Map<string, { startMs: number; singleDurationMs: number; totalSpanMs: number }> {
    const groupMap = new Map(groups.map(g => [g.id, g]));
    const layerMap = new Map(layers.map(l => [l.uid, l]));
    const resolved = new Map<string, { startMs: number; singleDurationMs: number; totalSpanMs: number }>();
    const visiting = new Set<string>();

    const computeOne = (layer: WorkshopLayer, index: number): { startMs: number; singleDurationMs: number; totalSpanMs: number } => {
        const cached = resolved.get(layer.uid);
        if (cached) return cached;

        const geo = geometries.get(layer.uid);
        const singleDurationMs = geo?.effectiveDurationMs ?? layer.duration ?? 1500;
        const mode = layer.pattern?.mode ?? "single";
        const waves = Math.max(1, Math.min(8, Math.round(layer.pattern?.waves ?? 1)));
        const waveDelayMs = Math.max(0, layer.pattern?.waveDelayMs ?? 350);
        const staggerMs = Math.max(0, layer.pattern?.staggerMs ?? 0);

        let perWaveInstances = 1;
        if (mode === "chain_bounce") {
            perWaveInstances = Math.max(1, targetCount - 1);
        } else if (mode === "target_fork") {
            perWaveInstances = Math.max(1, targetCount - 2);
        } else if (mode === "single" && layer.anchorMode === "all_targets") {
            perWaveInstances = Math.max(1, targetCount - 1);
        } else if (mode !== "single") {
            perWaveInstances = Math.max(1, layer.pattern?.count ?? 1);
        }

        const waveSpan = singleDurationMs + staggerMs * Math.max(0, perWaveInstances - 1);
        const totalSpanMs = waveSpan + waveDelayMs * Math.max(0, waves - 1);
        const groupOffset = layer.groupId ? groupMap.get(layer.groupId)?.delayOffset ?? 0 : 0;

        let startMs = Math.max(0, layer.delay + groupOffset);

        if (!visiting.has(layer.uid)) {
            visiting.add(layer.uid);
            let parentLayer: WorkshopLayer | undefined;
            if (layer.triggerMode === "parent" && layer.triggerParentUid) {
                parentLayer = layerMap.get(layer.triggerParentUid);
            } else if (layer.triggerMode === "after_prev" && index > 0) {
                parentLayer = layers[index - 1];
            }

            if (parentLayer && parentLayer.uid !== layer.uid) {
                const parentIdx = layers.findIndex(l => l.uid === parentLayer!.uid);
                const parentTiming = computeOne(parentLayer, parentIdx);
                const anchor = layer.triggerMode === "after_prev" ? "end" : layer.triggerAnchor || "end";
                let anchorBase = parentTiming.startMs;
                if (anchor === "mid") {
                    anchorBase = parentTiming.startMs + Math.round(parentTiming.singleDurationMs * 0.5);
                } else if (anchor === "end") {
                    anchorBase = parentTiming.startMs + parentTiming.totalSpanMs;
                }
                startMs = Math.max(0, anchorBase + layer.delay + groupOffset);
            }
            visiting.delete(layer.uid);
        }

        const result = { startMs, singleDurationMs, totalSpanMs };
        resolved.set(layer.uid, result);
        return result;
    };

    layers.forEach((layer, idx) => computeOne(layer, idx));
    return resolved;
}

function compileSingleLayer(
    layer: WorkshopLayer,
    needsTwo: boolean,
    computedDelayMs: number,
    groups: WorkshopGroup[]
): EffectBlueprint {
    const grp = layer.groupId ? groups.find(g => g.id === layer.groupId) : undefined;
    const bp: EffectBlueprint = {
        type: "effect",
        id: layer.sourceKind === "custom" ? layer.effectId || "custom_effect" : layer.effectId,
        layer: layer.layer,
        zIndex: layer.zIndex,
        metadata: {
            [WORKSHOP_META_KEY]: {
                uid: layer.uid,
                label: layer.label,
                groupId: layer.groupId,
                groupName: grp?.name,
                groupColor: grp?.color,
                groupDelayOffset: grp?.delayOffset ?? 0,
                anchorMode: layer.anchorMode,
                pathRatio: layer.pathRatio,
                triggerMode: layer.triggerMode,
                triggerParentUid: layer.triggerParentUid,
                triggerAnchor: layer.triggerAnchor,
                rawDelay: layer.delay
            }
        }
    };

    if (layer.sourceKind === "custom" && layer.customAsset) {
        bp.customAsset = { ...layer.customAsset };
    }
    if (computedDelayMs > 0) {
        bp.delay = Math.round(computedDelayMs);
    }
    if (layer.timingMode === "duration") {
        bp.duration = Math.max(100, Math.round(layer.duration));
    } else if (layer.timingMode === "loops") {
        bp.loops = Math.max(1, Math.round(layer.loops));
    } else if (layer.timingMode === "persistent") {
        bp.duration = -1;
    }
    if (layer.forceVariant != undefined) {
        bp.forceVariant = Math.max(0, Math.round(layer.forceVariant));
    }

    if (layer.offsetX !== 0) bp.offsetX = Number(layer.offsetX.toFixed(2));
    if (layer.offsetY !== 0) bp.offsetY = Number(layer.offsetY.toFixed(2));
    if (layer.axialOffsetX !== 0) bp.axialOffsetX = Number(layer.axialOffsetX.toFixed(2));
    if (layer.axialOffsetY !== 0) bp.axialOffsetY = Number(layer.axialOffsetY.toFixed(2));
    if (layer.rotationOffset !== 0) bp.rotationOffset = Math.round(layer.rotationOffset);
    if (layer.flipX) bp.flipX = true;
    if (layer.flipY) bp.flipY = true;
    if (Math.abs(layer.scaleX - 1) > 0.01) bp.scaleX = Number(layer.scaleX.toFixed(2));
    if (Math.abs(layer.scaleY - 1) > 0.01) bp.scaleY = Number(layer.scaleY.toFixed(2));

    if (hasActiveColorFilter(layer.color)) {
        bp.color = { ...layer.color };
    }
    if (hasActiveMotion(layer.motion)) {
        bp.motion = { ...layer.motion };
    }
    const usesPattern =
        layer.pattern.mode !== "single" ||
        (layer.pattern.scatterRadius ?? 0) > 0 ||
        (layer.pattern.waves ?? 1) > 1 ||
        Math.abs((layer.pattern.minScale ?? 1) - 1) > 0.01 ||
        Math.abs((layer.pattern.maxScale ?? 1) - 1) > 0.01;
    if (usesPattern) {
        bp.pattern = { ...layer.pattern };
    }

    if (
        layer.pattern.mode === "chain_bounce" ||
        layer.pattern.mode === "target_fork" ||
        layer.anchorMode === "all_targets"
    ) {
        bp.chainTargets = "$globalTargets";
    }
    if (layer.anchorMode === "all_targets") {
        bp.spawnOnAllTargets = true;
    }

    if (needsTwo) {
        const revPath = layer.anchorMode === "target_to_caster";
        bp.pathSource = revPath ? "$targets[1].position" : "$targets[0].position";
        bp.pathDestination = revPath ? "$targets[0].position" : "$targets[1].position";
    } else {
        bp.pathSource = "$targets[0].position";
        bp.pathDestination = "$targets[0].position";
    }

    if (layer.anchorMode === "midpoint") {
        bp.pathRatio = 0.5;
    } else if (layer.anchorMode === "path_ratio") {
        bp.pathRatio = Number((layer.pathRatio ?? 0.5).toFixed(2));
    }

    const normalizedSounds: SoundTrackItem[] =
        Array.isArray(layer.sounds) && layer.sounds.length > 0
            ? layer.sounds
                  .filter(t => t && typeof t.url === "string" && t.url.trim() !== "")
                  .map(t => ({
                      id: t.id || createUid(),
                      url: t.url.trim(),
                      delay: Math.max(0, Math.round(t.delay ?? 0)),
                      volume: Number(Math.max(0, Math.min(1, t.volume ?? 0.45)).toFixed(2)),
                      perInstance: t.perInstance === true
                  }))
            : layer.sound.trim()
            ? [
                  {
                      id: createUid(),
                      url: layer.sound.trim(),
                      delay: Math.max(0, Math.round(layer.soundDelay || 0)),
                      volume: Number(Math.max(0, Math.min(1, layer.volume)).toFixed(2)),
                      perInstance: layer.soundPerInstance === true
                  }
              ]
            : [];

    if (normalizedSounds.length > 0) {
        bp.sounds = normalizedSounds;
        bp.sound = normalizedSounds[0].url;
        bp.volume = normalizedSounds[0].volume;
        if ((normalizedSounds[0].delay ?? 0) > 0) {
            bp.soundDelay = normalizedSounds[0].delay;
        }
        if (normalizedSounds[0].perInstance) {
            bp.soundPerInstance = true;
        }
    }

    if (layer.effectType === "TARGET" || layer.effectType === "WALL") {
        const reverse = layer.anchorMode === "target_to_caster";
        const srcIdx = reverse && needsTwo ? 1 : 0;
        const dstIdx = reverse && needsTwo ? 0 : needsTwo ? 1 : 0;
        const props: ProjectileBlueprint = {
            copies: Math.max(1, Math.round(layer.copies)),
            source: `$targets[${srcIdx}].position`,
            destination: `$targets[${dstIdx}].position`,
            sourceId: `$targets[${srcIdx}].id`,
            destinationId: `$targets[${dstIdx}].id`
        };
        bp.effectProperties = props;
    } else if (layer.effectType === "CONE") {
        const props: ConeBlueprint = {
            source: layer.anchorMode === "target" && needsTwo ? "$targets[1].position" : "$targets[0].position",
            size: Math.max(0.5, Number(layer.size) || 3)
        };
        if (layer.rotationMode === "random") {
            props.randomRotation = true;
        } else if (layer.rotationMode === "fixed" || !needsTwo) {
            props.rotation = 0;
        } else {
            props.destination = layer.anchorMode === "target" ? "$targets[0].position" : "$targets[1].position";
        }
        bp.effectProperties = props;
    } else {
        const useTargetSlot = needsTwo && (layer.anchorMode === "target" || layer.anchorMode === "all_targets");
        const slotIdx = useTargetSlot ? 1 : 0;
        const props: AOEEffectBlueprint = {
            source: `$targets[${slotIdx}].position`,
            size: Math.max(0.5, Number(layer.size) || 2)
        };
        if (layer.rotationMode === "random") {
            props.randomRotation = true;
        } else if (layer.rotationMode === "caster_to_target" && needsTwo) {
            props.aimFrom = "$targets[0].position";
            props.aimTo = "$targets[1].position";
        } else if (layer.rotationMode === "target_to_caster" && needsTwo) {
            props.aimFrom = "$targets[1].position";
            props.aimTo = "$targets[0].position";
        } else {
            props.rotation = 0;
        }
        bp.effectProperties = props;
        if (layer.attachToToken && layer.anchorMode !== "midpoint" && layer.anchorMode !== "path_ratio") {
            bp.attachedTo = `$targets[${slotIdx}].id`;
        }
    }

    return bp;
}

export function compileWorkshopToSpell(config: {
    name: string;
    thumbnail?: string;
    targetMode: "auto" | "single" | "dual";
    replicate: ReplicationType;
    copyDelay: number;
    layers: WorkshopLayer[];
    groups?: WorkshopGroup[];
    soloLayerUids?: string[];
}): Spell {
    const groups = config.groups ?? [];
    const soloSet = config.soloLayerUids && config.soloLayerUids.length > 0 ? new Set(config.soloLayerUids) : null;
    const activeLayers = config.layers.filter(l =>
        soloSet ? soloSet.has(l.uid) : isLayerEffectivelyEnabled(l, groups)
    );
    const needsTwo =
        config.targetMode === "dual"
            ? true
            : config.targetMode === "single"
            ? false
            : spellNeedsTwoTargets(activeLayers, groups);
    const usesGlobalMulti = spellUsesMultiTargetGlobal(activeLayers, groups);

    const dummyCaster = { x: 0, y: 0 };
    const dummyTargets = [{ x: 5, y: 0 }];
    const geoMap = new Map<string, PreviewLayerGeometry | null>();
    for (const l of activeLayers) {
        geoMap.set(l.uid, computePreviewLayerGeometry(l, dummyCaster, dummyTargets));
    }
    const timings = computeLayerTimings(activeLayers, geoMap, groups, 2);

    const bpByUid = new Map<string, EffectBlueprint>();
    const rootBlueprints: EffectBlueprint[] = [];

    for (let idx = 0; idx < activeLayers.length; idx++) {
        const layer = activeLayers[idx];
        const grpOffset = layer.groupId ? groups.find(g => g.id === layer.groupId)?.delayOffset ?? 0 : 0;
        const canNestUnderParent =
            (layer.triggerMode === "after_prev" && idx > 0) ||
            (layer.triggerMode === "parent" &&
                layer.triggerAnchor === "end" &&
                Boolean(layer.triggerParentUid) &&
                bpByUid.has(layer.triggerParentUid!));

        const parentUid =
            layer.triggerMode === "after_prev"
                ? activeLayers[idx - 1]?.uid
                : layer.triggerParentUid;
        const parentBp = canNestUnderParent && parentUid ? bpByUid.get(parentUid) : undefined;

        if (parentBp) {
            const compiled = compileSingleLayer(layer, needsTwo, Math.max(0, layer.delay + grpOffset), groups);
            if (!Array.isArray(parentBp.blueprints)) {
                parentBp.blueprints = [];
            }
            parentBp.blueprints.push(compiled);
            bpByUid.set(layer.uid, compiled);
        } else {
            const startMs = soloSet
                ? Math.max(0, layer.delay)
                : timings.get(layer.uid)?.startMs ?? Math.max(0, layer.delay + grpOffset);
            const compiled = compileSingleLayer(layer, needsTwo, startMs, groups);
            rootBlueprints.push(compiled);
            bpByUid.set(layer.uid, compiled);
        }
    }

    const resolvedThumb =
        config.thumbnail ||
        (activeLayers[0]?.sourceKind === "builtin"
            ? getEffect(activeLayers[0].effectId)?.thumbnail
            : undefined);

    const effectiveReplicate: ReplicationType = usesGlobalMulti ? "no" : config.replicate;

    return {
        name: config.name.trim() || "未命名自訂法術",
        minTargets: needsTwo ? 2 : 1,
        maxTargets:
            usesGlobalMulti || effectiveReplicate !== "no"
                ? undefined
                : needsTwo
                ? 2
                : 1,
        replicate: effectiveReplicate,
        copy: Math.max(0, Math.round(config.copyDelay)),
        thumbnail: resolvedThumb,
        blueprints: rootBlueprints,
        parameters: []
    };
}

export function extractWorkshopDataFromSpell(spell: Spell): {
    layers: WorkshopLayer[];
    groups: WorkshopGroup[];
} {
    const collected: WorkshopLayer[] = [];
    const groupMap = new Map<string, WorkshopGroup>();

    const visit = (bps: EffectBlueprint[] | undefined, parentUid: string | undefined) => {
        if (!Array.isArray(bps)) return;
        for (const bp of bps) {
            if (!bp || bp.type !== "effect") continue;
            const meta = (bp.metadata as Record<string, any> | undefined)?.[WORKSHOP_META_KEY] as
                | Record<string, any>
                | undefined;

            const uid = typeof meta?.uid === "string" ? meta.uid : createUid();
            const groupId: string | undefined = typeof meta?.groupId === "string" ? meta.groupId : undefined;
            if (groupId && !groupMap.has(groupId)) {
                groupMap.set(groupId, {
                    id: groupId,
                    name: typeof meta?.groupName === "string" ? meta.groupName : `群組 ${groupMap.size + 1}`,
                    color:
                        typeof meta?.groupColor === "string"
                            ? meta.groupColor
                            : GROUP_COLOR_SWATCHES[groupMap.size % GROUP_COLOR_SWATCHES.length],
                    enabled: true,
                    collapsed: false,
                    delayOffset: typeof meta?.groupDelayOffset === "number" ? meta.groupDelayOffset : 0
                });
            }

            let sourceKind: "builtin" | "custom" = "builtin";
            const effectId = typeof bp.id === "string" ? bp.id : "";
            let effectType: EffectType = "CIRCLE";
            let naturalDuration = 1500;

            if (bp.customAsset) {
                sourceKind = "custom";
                effectType = bp.customAsset.effectType;
                naturalDuration = bp.customAsset.duration || 1800;
            } else if (effectId) {
                const eff = getEffect(effectId);
                if (eff) {
                    effectType = eff.type;
                    const preview = getBuiltinPreviewInfo(effectId, 3);
                    if (preview) naturalDuration = preview.durationMs;
                }
            }

            if (sourceKind === "builtin" && !getEffect(effectId)) {
                if (Array.isArray(bp.blueprints)) {
                    visit(bp.blueprints, parentUid);
                }
                continue;
            }

            let anchorMode: AnchorPointMode =
                typeof meta?.anchorMode === "string"
                    ? (meta.anchorMode as AnchorPointMode)
                    : effectType === "CIRCLE"
                    ? "caster"
                    : "caster_to_target";
            let rotationMode: RotationMode = effectType === "CIRCLE" ? "fixed" : "caster_to_target";
            let size = effectType === "CONE" ? 3 : 2;
            let copies = 1;

            const props = bp.effectProperties as any;
            if (props) {
                if (typeof props.size === "number" && props.size > 0) size = props.size;
                if (typeof props.copies === "number" && props.copies > 0) copies = props.copies;
                if (!meta?.anchorMode && typeof props.source === "string") {
                    if (bp.spawnOnAllTargets) {
                        anchorMode = "all_targets";
                    } else if (typeof bp.pathRatio === "number") {
                        anchorMode = bp.pathRatio === 0.5 ? "midpoint" : "path_ratio";
                    } else if (effectType === "CIRCLE") {
                        anchorMode = props.source.includes("[1]") ? "target" : "caster";
                    } else if (effectType === "TARGET" || effectType === "WALL") {
                        anchorMode = props.source.includes("[1]") ? "target_to_caster" : "caster_to_target";
                    }
                }
                if (props.randomRotation === true) {
                    rotationMode = "random";
                } else if (typeof props.aimFrom === "string" && typeof props.aimTo === "string") {
                    rotationMode = props.aimFrom.includes("[1]") ? "target_to_caster" : "caster_to_target";
                }
            }

            let timingMode: WorkshopLayer["timingMode"] = "auto";
            let duration = naturalDuration;
            let loops = 1;
            if (typeof bp.duration === "number") {
                if (bp.duration <= 0) timingMode = "persistent";
                else {
                    timingMode = "duration";
                    duration = bp.duration;
                }
            } else if (typeof bp.loops === "number") {
                if (bp.loops <= 0) timingMode = "persistent";
                else {
                    timingMode = "loops";
                    loops = bp.loops;
                }
            }

            const triggerMode: WorkshopLayer["triggerMode"] =
                meta?.triggerMode === "parent" || meta?.triggerMode === "delay" || meta?.triggerMode === "after_prev"
                    ? meta.triggerMode
                    : parentUid
                    ? "parent"
                    : "delay";
            const triggerParentUid =
                typeof meta?.triggerParentUid === "string" ? meta.triggerParentUid : parentUid;
            const triggerAnchor: TriggerAnchor =
                meta?.triggerAnchor === "start" || meta?.triggerAnchor === "mid" || meta?.triggerAnchor === "end"
                    ? meta.triggerAnchor
                    : "end";
            const rawDelay =
                typeof meta?.rawDelay === "number"
                    ? meta.rawDelay
                    : typeof bp.delay === "number"
                    ? bp.delay
                    : 0;
            const extractedSounds: SoundTrackItem[] =
                Array.isArray(bp.sounds) && bp.sounds.length > 0
                    ? bp.sounds
                          .filter(s => s && typeof s.url === "string" && s.url.trim() !== "")
                          .map(s => ({
                              id: s.id || createUid(),
                              url: s.url.trim(),
                              delay: typeof s.delay === "number" ? Math.max(0, s.delay) : 0,
                              volume: typeof s.volume === "number" ? s.volume : 0.45,
                              perInstance: s.perInstance === true
                          }))
                    : typeof bp.sound === "string" && bp.sound.trim()
                    ? [
                          {
                              id: createUid(),
                              url: bp.sound.trim(),
                              delay: typeof bp.soundDelay === "number" ? Math.max(0, bp.soundDelay) : 0,
                              volume: typeof bp.volume === "number" ? bp.volume : 0.45,
                              perInstance: bp.soundPerInstance === true
                          }
                      ]
                    : [];

            collected.push({
                uid,
                groupId,
                label:
                    typeof meta?.label === "string"
                        ? meta.label
                        : sourceKind === "custom"
                        ? bp.customAsset?.url.split("/").pop()?.replace(/\.[^.]+$/, "") || "外部特效"
                        : getBuiltinShortName(effectId),
                sourceKind,
                effectId,
                customAsset: bp.customAsset ? { ...bp.customAsset } : undefined,
                effectType,
                anchorMode,
                pathRatio:
                    typeof bp.pathRatio === "number"
                        ? bp.pathRatio
                        : typeof meta?.pathRatio === "number"
                        ? meta.pathRatio
                        : 0.5,
                rotationMode,
                attachToToken: Boolean(bp.attachedTo),
                triggerMode,
                triggerParentUid,
                triggerAnchor,
                delay: Math.max(0, rawDelay),
                timingMode,
                duration,
                loops,
                forceVariant: typeof bp.forceVariant === "number" ? bp.forceVariant : undefined,
                size,
                copies,
                offsetX: typeof bp.offsetX === "number" ? bp.offsetX : 0,
                offsetY: typeof bp.offsetY === "number" ? bp.offsetY : 0,
                axialOffsetX: typeof bp.axialOffsetX === "number" ? bp.axialOffsetX : 0,
                axialOffsetY: typeof bp.axialOffsetY === "number" ? bp.axialOffsetY : 0,
                rotationOffset: typeof bp.rotationOffset === "number" ? bp.rotationOffset : 0,
                flipX: bp.flipX === true,
                flipY: bp.flipY === true,
                scaleX: typeof bp.scaleX === "number" ? bp.scaleX : 1,
                scaleY: typeof bp.scaleY === "number" ? bp.scaleY : 1,
                color: { ...DEFAULT_COLOR_CONFIG, ...(bp.color || {}) },
                motion: { ...DEFAULT_MOTION_CONFIG, ...(bp.motion || {}) },
                pattern: { ...DEFAULT_PATTERN_CONFIG, ...(bp.pattern || {}) },
                tokenActionType: "none",
                tokenActionDistance: 1,
                layer: typeof bp.layer === "string" ? (bp.layer as Layer) : "ATTACHMENT",
                zIndex: typeof bp.zIndex === "number" ? bp.zIndex : 100 + collected.length * 10,
                sound: extractedSounds[0]?.url || "",
                soundDelay: extractedSounds[0]?.delay ?? 0,
                soundPerInstance: extractedSounds[0]?.perInstance === true,
                volume: extractedSounds[0]?.volume ?? 0.45,
                sounds: extractedSounds,
                enabled: bp.disabled !== true
            });

            if (Array.isArray(bp.blueprints) && bp.blueprints.length > 0) {
                visit(bp.blueprints, uid);
            }
        }
    };

    visit(spell.blueprints, undefined);
    return { layers: collected, groups: Array.from(groupMap.values()) };
}

export function extractLayersFromSpell(spell: Spell): WorkshopLayer[] {
    return extractWorkshopDataFromSpell(spell).layers;
}

export function computePreviewLayerGeometry(
    layer: WorkshopLayer,
    casterGrid: Vector2,
    targetsInput: Vector2 | Vector2[]
): PreviewLayerGeometry | null {
    const primaryTarget: Vector2 = Array.isArray(targetsInput)
        ? targetsInput[0] ?? { x: casterGrid.x + 4, y: casterGrid.y }
        : targetsInput;

    const castAngleRad = Math.atan2(primaryTarget.y - casterGrid.y, primaryTarget.x - casterGrid.x);
    const axialDx =
        Math.cos(castAngleRad) * (layer.axialOffsetX || 0) -
        Math.sin(castAngleRad) * (layer.axialOffsetY || 0);
    const axialDy =
        Math.sin(castAngleRad) * (layer.axialOffsetX || 0) +
        Math.cos(castAngleRad) * (layer.axialOffsetY || 0);

    const dx = (layer.offsetX || 0) + axialDx;
    const dy = (layer.offsetY || 0) + axialDy;
    const rotExtra = layer.rotationOffset || 0;

    const pathSourceX = (layer.anchorMode === "target_to_caster" ? primaryTarget.x : casterGrid.x) + dx;
    const pathSourceY = (layer.anchorMode === "target_to_caster" ? primaryTarget.y : casterGrid.y) + dy;
    const pathDestX = (layer.anchorMode === "target_to_caster" ? casterGrid.x : primaryTarget.x) + dx;
    const pathDestY = (layer.anchorMode === "target_to_caster" ? casterGrid.y : primaryTarget.y) + dy;

    let originX = casterGrid.x + dx;
    let originY = casterGrid.y + dy;
    let destX = primaryTarget.x + dx;
    let destY = primaryTarget.y + dy;

    if (layer.anchorMode === "midpoint") {
        originX = (casterGrid.x + primaryTarget.x) * 0.5 + dx;
        originY = (casterGrid.y + primaryTarget.y) * 0.5 + dy;
    } else if (layer.anchorMode === "path_ratio") {
        const r = layer.pathRatio ?? 0.5;
        originX = casterGrid.x + (primaryTarget.x - casterGrid.x) * r + dx;
        originY = casterGrid.y + (primaryTarget.y - casterGrid.y) * r + dy;
    } else if (layer.effectType === "CIRCLE" || layer.effectType === "CONE") {
        if (layer.anchorMode === "target" || layer.anchorMode === "all_targets") {
            originX = primaryTarget.x + dx;
            originY = primaryTarget.y + dy;
        }
    } else if (layer.anchorMode === "target_to_caster") {
        originX = primaryTarget.x + dx;
        originY = primaryTarget.y + dy;
        destX = casterGrid.x + dx;
        destY = casterGrid.y + dy;
    }

    const distSquares = Math.max(0.4, Math.hypot(destX - originX, destY - originY));
    const casterToTargetDeg = (castAngleRad * 180) / Math.PI;
    const targetToCasterDeg = casterToTargetDeg + 180;
    const aimAngleDeg = Math.atan2(destY - originY, destX - originX) * (180 / Math.PI);

    const resolveBaseRotation = (effType: EffectType): number => {
        if (effType === "TARGET" || effType === "WALL") {
            return aimAngleDeg + rotExtra;
        }
        if (layer.rotationMode === "random") {
            return Math.round(seededUnit(`${layer.uid}-rot`) * 360) + rotExtra;
        }
        if (layer.rotationMode === "caster_to_target") {
            return casterToTargetDeg + rotExtra;
        }
        if (layer.rotationMode === "target_to_caster") {
            return targetToCasterDeg + rotExtra;
        }
        return rotExtra;
    };

    if (layer.sourceKind === "custom" && layer.customAsset) {
        const asset = layer.customAsset;
        const safeW = Math.max(16, asset.width || 400);
        const safeH = Math.max(16, asset.height || 400);
        const paddingRatio = asset.paddingRatio && asset.paddingRatio > 0 ? asset.paddingRatio : 1;
        const desiredSquares =
            layer.effectType === "TARGET" || layer.effectType === "WALL"
                ? distSquares
                : Math.max(0.5, layer.size || 2);
        const widthSquares = desiredSquares / paddingRatio;
        const heightSquares = widthSquares * (safeH / safeW);

        const defaultAnchorX =
            asset.effectType === "CIRCLE"
                ? 0.5
                : asset.effectType === "TARGET"
                ? 0.12
                : 0;
        const anchorX = typeof asset.anchorX === "number" ? asset.anchorX : defaultAnchorX;
        const anchorY = typeof asset.anchorY === "number" ? asset.anchorY : 0.5;

        const baseDur = asset.duration > 0 ? asset.duration : 1800;
        const isPersistent = layer.timingMode === "persistent";
        const effectiveDurationMs = isPersistent
            ? 4500
            : layer.timingMode === "duration"
            ? Math.max(100, layer.duration)
            : layer.timingMode === "loops"
            ? baseDur * Math.max(1, layer.loops)
            : baseDur;

        return {
            url: asset.url,
            isVideo: asset.mime === "video/webm" || asset.url.toLowerCase().includes(".webm"),
            widthSquares,
            heightSquares,
            anchorPxXRatio: anchorX,
            anchorPxYRatio: anchorY,
            originX,
            originY,
            pathSourceX,
            pathSourceY,
            pathDestX,
            pathDestY,
            rotationDeg: resolveBaseRotation(layer.effectType),
            effectiveDurationMs,
            isPersistent
        };
    }

    const effect = getEffect(layer.effectId);
    if (!effect) return null;

    const requestedSquares =
        layer.effectType === "TARGET" || layer.effectType === "WALL"
            ? distSquares
            : Math.max(0.5, layer.size || 2);

    const variantName = getVariantName(layer.effectId, requestedSquares * effect.dpi);
    if (!variantName || !effect.variants[variantName]) return null;
    const variant = effect.variants[variantName];
    const variantIdx =
        layer.forceVariant != undefined && variant.name.length > 0
            ? Math.abs(Math.round(layer.forceVariant)) % variant.name.length
            : 0;
    const url = getEffectURL(layer.effectId, variantName, variantIdx);
    if (!url) return null;

    const variantDistance = parseInt(variantName);
    const scale = requestedSquares / (variantDistance / effect.dpi);
    const widthSquares = (variant.size[0] / effect.dpi) * scale;
    const heightSquares = (variant.size[1] / effect.dpi) * scale;

    let offsetFactor = { x: 0.5, y: 0.5 };
    if (effect.type === "WALL") {
        offsetFactor = { x: 0, y: 0.5 };
    } else if (effect.type === "CONE") {
        offsetFactor =
            effect.basename && effect.basename.includes("BMid")
                ? { x: 0.5, y: 1.0 }
                : { x: 0, y: 0.5 };
    }

    const offsetPxX = variant.size[1] * offsetFactor.x;
    const offsetPxY = variant.size[1] * offsetFactor.y;
    const anchorPxXRatio = variant.size[0] > 0 ? offsetPxX / variant.size[0] : 0.5;
    const anchorPxYRatio = variant.size[1] > 0 ? offsetPxY / variant.size[1] : 0.5;

    const baseDur = variant.duration?.[variantIdx] ?? variant.duration?.[0] ?? 1500;
    const isPersistent = layer.timingMode === "persistent" || baseDur <= 0;
    const effectiveDurationMs = isPersistent
        ? 4500
        : layer.timingMode === "duration"
        ? Math.max(100, layer.duration)
        : layer.timingMode === "loops"
        ? baseDur * Math.max(1, layer.loops)
        : baseDur;

    return {
        url,
        isVideo: true,
        widthSquares,
        heightSquares,
        anchorPxXRatio,
        anchorPxYRatio,
        originX,
        originY,
        pathSourceX,
        pathSourceY,
        pathDestX,
        pathDestY,
        rotationDeg: resolveBaseRotation(effect.type),
        effectiveDurationMs,
        isPersistent
    };
}

export function expandPreviewInstances(
    layer: WorkshopLayer,
    geo: PreviewLayerGeometry,
    casterGrid?: Vector2,
    targetPoints?: Vector2[]
): PreviewExpandedInstance[] {
    const mode = layer.pattern?.mode ?? "single";
    const scatter = Math.max(0, layer.pattern?.scatterRadius ?? 0);
    const waves = Math.max(1, Math.min(8, Math.round(layer.pattern?.waves ?? 1)));
    const waveDelayMs = Math.max(0, layer.pattern?.waveDelayMs ?? 350);
    const minS = Math.max(0.1, layer.pattern?.minScale ?? 1);
    const maxS = Math.max(minS, layer.pattern?.maxScale ?? minS);
    const aspect = geo.widthSquares > 0 ? geo.heightSquares / geo.widthSquares : 1;

    const pickScale = (idx: number) => {
        if (Math.abs(maxS - minS) < 0.01) return minS;
        return minS + seededUnit(`${layer.uid}-sc-${idx}`) * (maxS - minS);
    };

    const jitter = (x: number, y: number, idx: number) => {
        if (scatter <= 0) return { x, y };
        const a = seededUnit(`${layer.uid}-ja-${idx}`) * Math.PI * 2;
        const r = Math.sqrt(seededUnit(`${layer.uid}-jr-${idx}`)) * scatter;
        return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
    };

    const chainPts: Vector2[] = [];
    if (casterGrid) chainPts.push(casterGrid);
    if (targetPoints && targetPoints.length > 0) {
        chainPts.push(...targetPoints);
    } else {
        chainPts.push({ x: geo.pathDestX, y: geo.pathDestY });
    }

    const buildWave = (waveIdx: number): PreviewExpandedInstance[] => {
        const waveOffset = waveIdx * waveDelayMs;
        const isProj = layer.effectType === "TARGET" || layer.effectType === "WALL";
        const flies =
            layer.motion.mode === "linear" ||
            layer.motion.mode === "arc" ||
            layer.motion.mode === "boomerang";

        if (mode === "chain_bounce") {
            const stagger = Math.max(0, layer.pattern?.staggerMs ?? 180);
            const list: PreviewExpandedInstance[] = [];
            for (let i = 0; i < chainPts.length - 1; i++) {
                const s = chainPts[i];
                const e = jitter(chainPts[i + 1].x, chainPts[i + 1].y, waveIdx * 31 + i);
                const dist = Math.max(0.4, Math.hypot(e.x - s.x, e.y - s.y));
                const deg = Math.atan2(e.y - s.y, e.x - s.x) * (180 / Math.PI) + (layer.rotationOffset || 0);
                const w = isProj ? dist : geo.widthSquares;
                const h = isProj ? w * aspect : geo.heightSquares;
                list.push({
                    key: `${layer.uid}-w${waveIdx}-cb-${i}`,
                    extraDelayMs: waveOffset + stagger * i,
                    originX: isProj || flies ? s.x : e.x,
                    originY: isProj || flies ? s.y : e.y,
                    pathSourceX: s.x,
                    pathSourceY: s.y,
                    pathDestX: e.x,
                    pathDestY: e.y,
                    rotationDeg: deg,
                    widthSquares: w,
                    heightSquares: h,
                    instanceScale: pickScale(waveIdx * 31 + i)
                });
            }
            return list;
        }

        if (mode === "target_fork") {
            const stagger = Math.max(0, layer.pattern?.staggerMs ?? 60);
            const list: PreviewExpandedInstance[] = [];
            if (chainPts.length >= 3) {
                const hub = chainPts[1];
                const branches = chainPts.slice(2);
                for (let i = 0; i < branches.length; i++) {
                    const e = jitter(branches[i].x, branches[i].y, waveIdx * 31 + i);
                    const dist = Math.max(0.4, Math.hypot(e.x - hub.x, e.y - hub.y));
                    const deg = Math.atan2(e.y - hub.y, e.x - hub.x) * (180 / Math.PI) + (layer.rotationOffset || 0);
                    const w = isProj ? dist : geo.widthSquares;
                    const h = isProj ? w * aspect : geo.heightSquares;
                    list.push({
                        key: `${layer.uid}-w${waveIdx}-tf-${i}`,
                        extraDelayMs: waveOffset + stagger * i,
                        originX: isProj || flies ? hub.x : e.x,
                        originY: isProj || flies ? hub.y : e.y,
                        pathSourceX: hub.x,
                        pathSourceY: hub.y,
                        pathDestX: e.x,
                        pathDestY: e.y,
                        rotationDeg: deg,
                        widthSquares: w,
                        heightSquares: h,
                        instanceScale: pickScale(waveIdx * 31 + i)
                    });
                }
                return list;
            }
        }

        if (mode === "single" && layer.anchorMode === "all_targets" && targetPoints && targetPoints.length > 0) {
            const stagger = Math.max(0, layer.pattern?.staggerMs ?? 0);
            const c = casterGrid ?? { x: geo.pathSourceX, y: geo.pathSourceY };
            return targetPoints.map((pt, i) => {
                const e = jitter(pt.x, pt.y, waveIdx * 31 + i);
                const dist = Math.max(0.4, Math.hypot(e.x - c.x, e.y - c.y));
                const deg = Math.atan2(e.y - c.y, e.x - c.x) * (180 / Math.PI) + (layer.rotationOffset || 0);
                const w = isProj ? dist : geo.widthSquares;
                const h = isProj ? w * aspect : geo.heightSquares;
                return {
                    key: `${layer.uid}-w${waveIdx}-at-${i}`,
                    extraDelayMs: waveOffset + stagger * i,
                    originX: isProj || flies ? c.x : e.x,
                    originY: isProj || flies ? c.y : e.y,
                    pathSourceX: c.x,
                    pathSourceY: c.y,
                    pathDestX: e.x,
                    pathDestY: e.y,
                    rotationDeg: isProj ? deg : geo.rotationDeg,
                    widthSquares: w,
                    heightSquares: h,
                    instanceScale: pickScale(waveIdx * 31 + i)
                };
            });
        }

        if (mode === "single") {
            const pt = jitter(geo.originX, geo.originY, waveIdx);
            return [
                {
                    key: `${layer.uid}-w${waveIdx}-0`,
                    extraDelayMs: waveOffset,
                    originX: pt.x,
                    originY: pt.y,
                    pathSourceX: geo.pathSourceX,
                    pathSourceY: geo.pathSourceY,
                    pathDestX: geo.pathDestX,
                    pathDestY: geo.pathDestY,
                    rotationDeg: geo.rotationDeg,
                    widthSquares: geo.widthSquares,
                    heightSquares: geo.heightSquares,
                    instanceScale: pickScale(waveIdx)
                }
            ];
        }

        if (mode === "radial_burst") {
            const count = Math.max(1, Math.min(24, Math.round(layer.pattern?.count ?? 6)));
            const radius = Math.max(0.25, layer.pattern?.radius ?? 2);
            const stagger = Math.max(0, layer.pattern?.staggerMs ?? 0);
            const startAngleDeg = layer.pattern?.startAngleDeg ?? 0;
            const spreadAngleDeg = Math.max(15, Math.min(360, layer.pattern?.spreadAngleDeg ?? 360));
            const dirSign = layer.pattern?.clockwise === false ? -1 : 1;
            const list: PreviewExpandedInstance[] = [];

            for (let i = 0; i < count; i++) {
                const frac =
                    spreadAngleDeg >= 359
                        ? i / count
                        : count > 1
                        ? i / (count - 1) - 0.5
                        : 0;
                const deg = startAngleDeg + dirSign * frac * spreadAngleDeg + (layer.rotationOffset || 0);
                const rad = (deg * Math.PI) / 180;
                const ringPt = jitter(
                    geo.originX + Math.cos(rad) * radius,
                    geo.originY + Math.sin(rad) * radius,
                    waveIdx * 31 + i
                );
                const w = isProj ? Math.max(0.5, radius) : geo.widthSquares;
                const h = isProj ? w * aspect : geo.heightSquares;

                list.push({
                    key: `${layer.uid}-w${waveIdx}-rb-${i}`,
                    extraDelayMs: waveOffset + stagger * i,
                    originX: isProj || flies ? geo.originX : ringPt.x,
                    originY: isProj || flies ? geo.originY : ringPt.y,
                    pathSourceX: geo.originX,
                    pathSourceY: geo.originY,
                    pathDestX: ringPt.x,
                    pathDestY: ringPt.y,
                    rotationDeg: deg,
                    widthSquares: w,
                    heightSquares: h,
                    instanceScale: pickScale(waveIdx * 31 + i)
                });
            }
            return list;
        }

        if (mode === "rain_zone") {
            const count = Math.max(1, Math.min(24, Math.round(layer.pattern?.count ?? 6)));
            const radius = Math.max(0.5, layer.pattern?.radius ?? 2.5);
            const stagger = Math.max(0, layer.pattern?.staggerMs ?? 140);
            const cx = isProj ? geo.pathDestX : geo.originX;
            const cy = isProj ? geo.pathDestY : geo.originY;
            const fallsFromSky = layer.motion.mode === "linear" || layer.motion.mode === "arc";
            const list: PreviewExpandedInstance[] = [];

            for (let i = 0; i < count; i++) {
                const seedIdx = waveIdx * 31 + i;
                const a = seededUnit(`${layer.uid}-ra-${seedIdx}`) * Math.PI * 2;
                const r = Math.sqrt(seededUnit(`${layer.uid}-rr-${seedIdx}`)) * radius;
                const dropX = cx + Math.cos(a) * r;
                const dropY = cy + Math.sin(a) * r;
                const skyX = dropX - 1.1;
                const skyY = dropY - 2.2;
                const dropDist = Math.hypot(dropX - skyX, dropY - skyY);
                const w = isProj ? dropDist : geo.widthSquares;
                const h = isProj ? w * aspect : geo.heightSquares;
                const rot = isProj
                    ? Math.atan2(dropY - skyY, dropX - skyX) * (180 / Math.PI) + (layer.rotationOffset || 0)
                    : layer.rotationMode === "random"
                    ? seededUnit(`${layer.uid}-rrot-${seedIdx}`) * 360
                    : geo.rotationDeg;

                list.push({
                    key: `${layer.uid}-w${waveIdx}-rz-${i}`,
                    extraDelayMs: waveOffset + stagger * i,
                    originX: isProj || fallsFromSky ? skyX : dropX,
                    originY: isProj || fallsFromSky ? skyY : dropY,
                    pathSourceX: skyX,
                    pathSourceY: skyY,
                    pathDestX: dropX,
                    pathDestY: dropY,
                    rotationDeg: rot,
                    widthSquares: w,
                    heightSquares: h,
                    instanceScale: pickScale(seedIdx)
                });
            }
            return list;
        }

        if (mode === "line_march") {
            const count = Math.max(1, Math.min(18, Math.round(layer.pattern?.count ?? 5)));
            const stagger = Math.max(0, layer.pattern?.staggerMs ?? 120);
            const lineDeg =
                Math.atan2(geo.pathDestY - geo.pathSourceY, geo.pathDestX - geo.pathSourceX) * (180 / Math.PI) +
                (layer.rotationOffset || 0);
            const list: PreviewExpandedInstance[] = [];

            for (let i = 0; i < count; i++) {
                const t = count > 1 ? i / (count - 1) : 0.5;
                const pt = jitter(
                    geo.pathSourceX + (geo.pathDestX - geo.pathSourceX) * t,
                    geo.pathSourceY + (geo.pathDestY - geo.pathSourceY) * t,
                    waveIdx * 31 + i
                );
                list.push({
                    key: `${layer.uid}-w${waveIdx}-lm-${i}`,
                    extraDelayMs: waveOffset + stagger * i,
                    originX: pt.x,
                    originY: pt.y,
                    pathSourceX: geo.pathSourceX,
                    pathSourceY: geo.pathSourceY,
                    pathDestX: geo.pathDestX,
                    pathDestY: geo.pathDestY,
                    rotationDeg: lineDeg,
                    widthSquares: geo.widthSquares,
                    heightSquares: geo.heightSquares,
                    instanceScale: pickScale(waveIdx * 31 + i)
                });
            }
            return list;
        }

        return [];
    };

    const all: PreviewExpandedInstance[] = [];
    for (let w = 0; w < waves; w++) {
        all.push(...buildWave(w));
    }
    return all;
}

export function buildPreviewCssFilter(
    color?: EffectColorConfig,
    elapsedMs?: number,
    totalDurationMs?: number
): { filter: string; opacity: number } {
    if (!color) return { filter: "none", opacity: 1 };
    const parts: string[] = [];
    if (color.hue && Math.abs(color.hue) > 0.5) {
        parts.push(`hue-rotate(${Math.round(color.hue)}deg)`);
    }
    if (color.saturation !== undefined && Math.abs(color.saturation - 1) > 0.02) {
        parts.push(`saturate(${color.saturation.toFixed(2)})`);
    }
    if (color.contrast !== undefined && Math.abs(color.contrast - 1) > 0.02) {
        parts.push(`contrast(${color.contrast.toFixed(2)})`);
    }
    if (color.brightness !== undefined && Math.abs(color.brightness - 1) > 0.02) {
        parts.push(`brightness(${color.brightness.toFixed(2)})`);
    }
    if (color.invert) {
        parts.push("invert(1)");
    }
    if (color.tintColor && (color.tintStrength ?? 0) > 0.05) {
        parts.push(`drop-shadow(0 0 ${Math.round((color.tintStrength ?? 0) * 10)}px ${color.tintColor})`);
    }
    const opacity =
        elapsedMs !== undefined && totalDurationMs !== undefined
            ? evaluateColorOpacity(color, elapsedMs, totalDurationMs)
            : Math.max(0.05, Math.min(1, color.opacity ?? 1));
    return {
        filter: parts.length > 0 ? parts.join(" ") : "none",
        opacity
    };
}