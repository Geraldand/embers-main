// src/components/StoryManager/LootTab.tsx
import { useState, useEffect, useRef } from "react";
import OBR from "@owlbear-rodeo/sdk";
import {
    FaCirclePlus,
    FaPencil,
    FaEye,
    FaEyeSlash,
    FaTrash,
    FaUpload,
    FaDownload,
    FaCircleCheck,
    FaCircleExclamation,
    FaScroll,
    FaCoins,
    FaXmark,
    FaWeightHanging,
    FaCompass,
    FaImage,
    FaCloudArrowUp,
    FaWandMagicSparkles,
    FaMap,
    FaLocationDot
} from "react-icons/fa6";
import { LootSource } from "./types";
import { useStoryData } from "./store";
import {
    LOOT_SCENARIOS,
    LOOT_SCENARIO_LABELS,
    LEGACY_THEMES,
    getRandomScenarioText,
    resolveScenarioKey
} from "./constants";
import { compressImageFile } from "./ShopTab";
import { ImageCropper, CroppedImage, DEFAULT_IMAGE_CROP, openGlobalImageViewer } from "./ImageCropper";
import { StorySelect, ThemeSwatchPicker } from "./StoryDropdown";
import { downloadFileFromString } from "../../utils";

const META_ID = "com.yourname.character-sheet-extension/metadata";
const CURR_ID = "com.yourname.character-sheet-extension/currency";
const INV_ID = "com.yourname.character-sheet-extension/inventory";
export const ACTIVE_LOOT_STORAGE_KEY = "eu.armindo.embers/active-loot-id";
export const LOOT_SEEN_MAP_PREFIX = "eu.armindo.embers/loot-seen-reveal/";

function playClickSound() {
    try {
        const audio = new Audio("/click.mp3");
        audio.volume = 0.15;
        audio.play().catch(() => {});
    } catch (e) {}
}

function playLootOpenSound() {
    try {
        const audio = new Audio("/loot_open.mp3");
        audio.volume = 0.3;
        audio.play().catch(() => {});
    } catch (e) {}
}

const INVENTORY_CATEGORIES = [
    { id: "equipped", name: "裝備中", weight: 0 },
    { id: "backpack", name: "背包", weight: 5 },
    { id: "pouch", name: "囊袋", weight: 1 },
    { id: "sack", name: "麻袋", weight: 0.5 },
    { id: "quiver", name: "箭袋/弩矢匣", weight: 1 },
    { id: "component_pouch", name: "材料包", weight: 2 },
    { id: "magic", name: "魔法物品", weight: 0 },
    { id: "other", name: "備用格", weight: 0 }
];

function readValidTokenInventory(token: any): any[] {
    const meta = (token.metadata?.[META_ID] as any) || {};
    const fallbackData = (meta.inventory as any[]) || [];
    const currentData = (token.metadata?.[INV_ID] as any[]) || [];
    const mergedMap = new Map<string, any>();

    if (Array.isArray(fallbackData)) {
        fallbackData.forEach(x => {
            if (x && x.id) mergedMap.set(x.id, x);
        });
    }
    if (Array.isArray(currentData)) {
        currentData.forEach(x => {
            if (x && x.id) mergedMap.set(x.id, { ...(mergedMap.get(x.id) || {}), ...x });
        });
    }
    for (const key in token.metadata || {}) {
        if (key.startsWith(`${INV_ID}_`)) {
            const data = token.metadata[key] as any;
            if (data && data.id) {
                mergedMap.set(data.id, { ...(mergedMap.get(data.id) || {}), ...data });
            }
        }
    }
    return Array.from(mergedMap.values()).filter(
        item =>
            item &&
            typeof item.name === "string" &&
            item.name.trim().length > 0 &&
            (item.quantity === undefined || Number(item.quantity) > 0)
    );
}

export function getLootSeenTimestamp(sourceId: string): number {
    try {
        const raw = localStorage.getItem(`${LOOT_SEEN_MAP_PREFIX}${sourceId}`);
        return raw ? Number(raw) || 0 : 0;
    } catch {
        return 0;
    }
}

export function markLootRevealsSeen(sourceId: string): void {
    try {
        localStorage.setItem(`${LOOT_SEEN_MAP_PREFIX}${sourceId}`, String(Date.now()));
    } catch {
        // Ignore storage errors
    }
}

export function pickLootScenarioSentence(source?: LootSource | null): string {
    if (!source) return "正在搜尋周遭線索...";
    if (source.customScenarios && source.customScenarios.length > 0) {
        const valid = source.customScenarios.filter(s => s.trim() !== "");
        if (valid.length > 0) {
            return valid[Math.floor(Math.random() * valid.length)];
        }
    }
    return getRandomScenarioText("loot", source.scenarioKey || "corpse");
}

export default function LootTab() {
    const { loots, logs, isGM, saveLoots } = useStoryData();
    const [sourceEditorOpen, setSourceEditorOpen] = useState(false);
    const [editTab, setEditTab] = useState<"basic" | "background" | "map" | "scenarios">("basic");
    const [logModalOpen, setLogModalOpen] = useState(false);
    const [editingSource, setEditingSource] = useState<LootSource | null>(null);
    const [formSource, setFormSource] = useState<Partial<LootSource>>({});
    const [newScenarioInput, setNewScenarioInput] = useState("");
    const [activeTokenId, setActiveTokenId] = useState<string | null>(null);
    const [activeTokenGold, setActiveTokenGold] = useState<number | null>(null);
    const [activeTokenWeight, setActiveTokenWeight] = useState<{ current: number; max: number } | null>(null);
    const [toastMsg, setToastMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);
    const [confirmDeleteSource, setConfirmDeleteSource] = useState<string | null>(null);
    const [seenTick, setSeenTick] = useState<number>(0);

    const bgFileInputRef = useRef<HTMLInputElement | null>(null);
    const mapFileInputRef = useRef<HTMLInputElement | null>(null);

    const fetchTokenData = async (tokenId: string) => {
        const items = await OBR.scene.items.getItems([tokenId]);
        if (items.length > 0) {
            const token = items[0];
            const meta = (token.metadata[META_ID] as any) || {};
            const rawCurr = token.metadata[CURR_ID] || meta.currency;
            const currency = rawCurr || { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
            setActiveTokenGold(
                (currency.cp / 100) +
                (currency.sp / 10) +
                (currency.ep / 2) +
                (currency.gp || 0) +
                (currency.pp * 10)
            );

            const inventory = readValidTokenInventory(token);
            const itemsWeight = inventory.reduce((acc: number, i: any) => acc + ((Number(i.weight) || 0) * (Number(i.quantity) || 0)), 0);
            const activeContainersWeight = INVENTORY_CATEGORIES.reduce(
                (acc, cat) => (inventory.some((i: any) => i.category === cat.id) ? acc + cat.weight : acc),
                0
            );
            const coinWeight =
                ((currency.cp || 0) +
                    (currency.sp || 0) +
                    (currency.ep || 0) +
                    (currency.gp || 0) +
                    (currency.pp || 0)) / 50;
            const currentW = +(itemsWeight + activeContainersWeight + coinWeight).toFixed(1);

            const abilities = meta.abilities || { str: 10 };
            const maxW = (abilities.str || 10) * 15;

            setActiveTokenWeight({ current: currentW, max: maxW });
        }
    };

    useEffect(() => {
        const updateActiveToken = async (selection: string[] | undefined | null) => {
            const safeSelection = selection || [];
            if (safeSelection.length !== 1) {
                setActiveTokenId(null);
                setActiveTokenGold(null);
                setActiveTokenWeight(null);
                return;
            }
            const items = await OBR.scene.items.getItems([safeSelection[0]]);
            if (items.length > 0) {
                setActiveTokenId(items[0].id);
                fetchTokenData(items[0].id);
            }
        };
        OBR.player.getSelection().then(updateActiveToken);
        const unsub = OBR.player.onChange((player) => updateActiveToken(player.selection));
        return () => unsub();
    }, []);

    useEffect(() => {
        const handleGiftNotification = (e: any) => {
            const detail = e.detail;
            if (!detail || !detail.recipientTokenId) return;
            if (activeTokenId && detail.recipientTokenId === activeTokenId) {
                setToastMsg({
                    text: `收到來自 ${detail.senderName} 的贈與：${detail.summary}`,
                    type: "success"
                });
                setTimeout(() => setToastMsg(null), 3500);
            }
        };
        window.addEventListener("gift-received", handleGiftNotification);
        return () => window.removeEventListener("gift-received", handleGiftNotification);
    }, [activeTokenId]);

    const openCentralLootModal = async (source: LootSource) => {
        playLootOpenSound();
        localStorage.setItem(ACTIVE_LOOT_STORAGE_KEY, source.id);
        setSeenTick(t => t + 1);

        const [viewWidth, viewHeight] = await Promise.all([
            OBR.viewport.getWidth(),
            OBR.viewport.getHeight()
        ]);
        const modalWidth = Math.min(980, Math.max(600, Math.floor(viewWidth * 0.88)));
        const modalHeight = Math.min(690, Math.max(460, Math.floor(viewHeight * 0.86)));

        await OBR.modal.open({
            id: "eu.armindo.embers/loot-modal",
            url: `/?view=loot-modal&lootId=${encodeURIComponent(source.id)}`,
            width: modalWidth,
            height: modalHeight,
            fullScreen: false
        });
    };

    const handleSaveSource = () => {
        playClickSound();
        const newSource: LootSource = {
            id: editingSource?.id || Date.now().toString(36),
            name: formSource.name?.trim() || "未命名探索地區",
            description: formSource.description || "",
            scenarioKey: resolveScenarioKey("loot", formSource.scenarioKey),
            customScenarios: (formSource.customScenarios || []).filter(s => s.trim() !== ""),
            themeId: formSource.themeId || "panel",
            backgroundImageUrl: formSource.backgroundImageUrl || "",
            imageCrop: formSource.imageCrop || { ...DEFAULT_IMAGE_CROP },
            mapImageUrl: formSource.mapImageUrl || "",
            mapFogEnabled: formSource.mapFogEnabled ?? editingSource?.mapFogEnabled ?? false,
            mapPins: editingSource?.mapPins || formSource.mapPins || [],
            subCategories: editingSource?.subCategories || formSource.subCategories || [],
            hiddenSubCategories: editingSource?.hiddenSubCategories || formSource.hiddenSubCategories || [],
            items: editingSource?.items || formSource.items || [],
            isVisible: formSource.isVisible ?? false,
            createdAt: editingSource?.createdAt || Date.now()
        };
        saveLoots(editingSource ? loots.map(s => (s.id === editingSource.id ? newSource : s)) : [...loots, newSource]);
        setSourceEditorOpen(false);
    };

    const handlePickOBRBackground = async () => {
        try {
            const assets = await OBR.assets.downloadImages(false);
            if (assets && assets.length > 0 && assets[0].image?.url) {
                setFormSource(prev => ({
                    ...prev,
                    backgroundImageUrl: assets[0].image.url,
                    imageCrop: { ...DEFAULT_IMAGE_CROP }
                }));
            }
        } catch (e) {
            console.warn("Failed to pick OBR background image", e);
        }
    };

    const handleLocalBgUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const compressed = await compressImageFile(file, 800, 0.82);
            setFormSource(prev => ({
                ...prev,
                backgroundImageUrl: compressed,
                imageCrop: { ...DEFAULT_IMAGE_CROP }
            }));
        } catch (err) {
            console.error("Failed to compress loot background image", err);
        } finally {
            e.target.value = "";
        }
    };

    const handlePickOBRMapImage = async () => {
        try {
            const assets = await OBR.assets.downloadImages(false);
            if (assets && assets.length > 0 && assets[0].image?.url) {
                setFormSource(prev => ({
                    ...prev,
                    mapImageUrl: assets[0].image.url
                }));
            }
        } catch (e) {
            console.warn("Failed to pick OBR map image", e);
        }
    };

    const handleLocalMapUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const compressed = await compressImageFile(file, 1280, 0.82);
            setFormSource(prev => ({
                ...prev,
                mapImageUrl: compressed
            }));
        } catch (err) {
            console.error("Failed to compress exploration map image", err);
        } finally {
            e.target.value = "";
        }
    };

    const handleAddScenarioSentence = () => {
        if (!newScenarioInput.trim()) return;
        playClickSound();
        setFormSource(prev => ({
            ...prev,
            customScenarios: [...(prev.customScenarios || []), newScenarioInput.trim()]
        }));
        setNewScenarioInput("");
    };

    const handleImportPresetScenarios = () => {
        playClickSound();
        const key = resolveScenarioKey("loot", formSource.scenarioKey);
        const presets = LOOT_SCENARIOS[key] || [];
        const existing = new Set(formSource.customScenarios || []);
        const merged = [...(formSource.customScenarios || [])];
        presets.forEach(p => {
            if (!existing.has(p)) merged.push(p);
        });
        setFormSource(prev => ({ ...prev, customScenarios: merged }));
    };

    const handleExportAllLoots = () => {
        playClickSound();
        downloadFileFromString(JSON.stringify(loots, null, 2), "loots_backup.json");
    };

    const handleExportSingleLoot = (source: LootSource) => {
        playClickSound();
        const safeName = (source.name || "loot_region").replace(/[\\/:*?"<>|]/g, "_");
        downloadFileFromString(JSON.stringify(source, null, 2), `${safeName}_loot.json`);
        setToastMsg({ text: `已匯出探索地區「${source.name}」`, type: "success" });
        setTimeout(() => setToastMsg(null), 2600);
    };

    // Smart import supporting both a single LootSource object and an array, updating matching IDs in place
    const handleImportAllLoots = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const json = JSON.parse(event.target?.result as string);
                const incomingList: any[] = Array.isArray(json)
                    ? json
                    : json && typeof json === "object" && typeof json.name === "string"
                    ? [json]
                    : [];

                if (incomingList.length === 0) {
                    setToastMsg({ text: "找不到有效的探索地區資料", type: "error" });
                    setTimeout(() => setToastMsg(null), 3000);
                    return;
                }

                const merged = [...loots];
                let updatedCount = 0;
                let addedCount = 0;

                for (const raw of incomingList) {
                    if (!raw || typeof raw !== "object" || typeof raw.name !== "string") continue;
                    const normalized: LootSource = {
                        ...raw,
                        id: raw.id || Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
                        name: raw.name.trim() || "未命名探索地區",
                        description: raw.description || "",
                        mapPins: Array.isArray(raw.mapPins) ? raw.mapPins : [],
                        subCategories: Array.isArray(raw.subCategories) ? raw.subCategories : [],
                        hiddenSubCategories: Array.isArray(raw.hiddenSubCategories) ? raw.hiddenSubCategories : [],
                        items: Array.isArray(raw.items) ? raw.items : [],
                        isVisible: raw.isVisible ?? false,
                        createdAt: Number(raw.createdAt) || Date.now()
                    };

                    const idx = merged.findIndex(s => s.id === normalized.id);
                    if (idx !== -1) {
                        merged[idx] = normalized;
                        updatedCount++;
                    } else {
                        merged.push(normalized);
                        addedCount++;
                    }
                }

                saveLoots(merged);
                const summary =
                    updatedCount > 0 && addedCount > 0
                        ? `已更新 ${updatedCount} 個並新增 ${addedCount} 個探索地區`
                        : updatedCount > 0
                        ? `已覆蓋更新 ${updatedCount} 個探索地區`
                        : `成功匯入 ${addedCount} 個探索地區`;
                setToastMsg({ text: summary, type: "success" });
                setTimeout(() => setToastMsg(null), 3000);
            } catch {
                setToastMsg({ text: "JSON 解析失敗，請檢查格式", type: "error" });
                setTimeout(() => setToastMsg(null), 3000);
            }
        };
        reader.readAsText(file);
        e.target.value = "";
    };

    const openEditorForSource = (source?: LootSource) => {
        playClickSound();
        setEditTab("basic");
        setNewScenarioInput("");
        if (source) {
            setEditingSource(source);
            setFormSource({
                ...source,
                scenarioKey: resolveScenarioKey("loot", source.scenarioKey),
                customScenarios: source.customScenarios || []
            });
        } else {
            setEditingSource(null);
            setFormSource({
                isVisible: true,
                scenarioKey: "corpse",
                customScenarios: [],
                themeId: "panel",
                backgroundImageUrl: "",
                mapImageUrl: "",
                mapFogEnabled: true,
                mapPins: [],
                subCategories: [],
                hiddenSubCategories: [],
                items: []
            });
        }
        setSourceEditorOpen(true);
    };

    const visibleLoots = isGM ? loots : loots.filter(s => s.isVisible);
    const scenarioSelectOptions = Object.entries(LOOT_SCENARIO_LABELS).map(([k, v]) => ({
        value: k,
        label: `預設分類：${v}`
    }));

    let weightColor = "text-emerald-400 border-emerald-500/20 bg-emerald-500/10";
    if (activeTokenWeight) {
        if (activeTokenWeight.current > activeTokenWeight.max) {
            weightColor = "text-red-400 border-red-500/30 bg-red-500/15";
        } else if (activeTokenWeight.current > activeTokenWeight.max * 0.8) {
            weightColor = "text-orange-400 border-orange-500/30 bg-orange-500/15";
        }
    }

    // Consume seenTick so sidebar re-evaluates glow indicators after opening a region
    void seenTick;

    return (
        <div className="relative px-1 pb-4">
            <input
                ref={bgFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleLocalBgUpload}
            />
            <input
                ref={mapFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleLocalMapUpload}
            />

            {toastMsg && (
                <div
                    className={`fixed top-4 left-1/2 -translate-x-1/2 z-[200] flex items-center gap-2 px-4 py-2 rounded-full shadow-lg text-xs font-bold text-white animate-in slide-in-from-top-4 fade-in ${
                        toastMsg.type === "success"
                            ? "bg-emerald-600 border border-emerald-400"
                            : "bg-red-600 border border-red-400"
                    }`}
                >
                    {toastMsg.type === "success" ? <FaCircleCheck /> : <FaCircleExclamation />} {toastMsg.text}
                </div>
            )}


            {/* Top Action Bar */}
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pr-2">
                    {activeTokenGold !== null && (
                        <span className="flex items-center gap-1.5 text-[11px] font-bold text-amber-400 bg-amber-500/10 px-2.5 py-1.5 rounded-full border border-amber-500/20 shadow-sm shrink-0">
                            <FaCoins className="w-3.5 h-3.5" /> {activeTokenGold.toFixed(2)} GP
                        </span>
                    )}
                    {activeTokenWeight !== null && (
                        <span className={`flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-full border shadow-sm shrink-0 ${weightColor}`}>
                            <FaWeightHanging className="w-3.5 h-3.5" /> {activeTokenWeight.current} / {activeTokenWeight.max} lb
                        </span>
                    )}
                </div>

                <div className="flex items-center bg-panel-inactive rounded-full shadow-sm ml-auto shrink-0">
                    <button
                        onClick={() => setLogModalOpen(true)}
                        className="p-2 text-gray-400 hover:text-white transition-colors outline-none"
                        title="冒險日誌"
                    >
                        <FaScroll className="w-3.5 h-3.5" />
                    </button>
                    {isGM && (
                        <>
                            <div className="w-px h-3 bg-gray-600 mx-0.5"></div>
                            <label
                                className="p-2 text-gray-400 hover:text-panel-active cursor-pointer transition-colors outline-none"
                                title="匯入單一或整組探索地區 JSON"
                            >
                                <FaUpload className="w-3.5 h-3.5" />
                                <input type="file" accept=".json" className="hidden" onChange={handleImportAllLoots} />
                            </label>
                            <div className="w-px h-3 bg-gray-600 mx-0.5"></div>
                            <button
                                onClick={handleExportAllLoots}
                                className="p-2 text-gray-400 hover:text-panel-active transition-colors outline-none"
                                title="匯出所有探索地區"
                            >
                                <FaDownload className="w-3.5 h-3.5" />
                            </button>
                            <div className="w-px h-3 bg-gray-600 mx-0.5"></div>
                            <button
                                onClick={() => openEditorForSource()}
                                className="p-2 text-white hover:text-panel-active transition-colors outline-none"
                                title="新增探索地區"
                            >
                                <FaCirclePlus className="w-4 h-4" />
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Exploration Regions List */}
            <div className="flex flex-col gap-3.5 pb-10">
                {visibleLoots.length === 0 && (
                    <p className="text-xs font-bold text-gray-500 text-center py-10">
                        目前尚無開放的探索地區
                    </p>
                )}

                {visibleLoots.map(source => {
                    const themeObj = LEGACY_THEMES[source.themeId || "panel"] || LEGACY_THEMES.panel;
                    const pins = source.mapPins || [];
                    const revealedPins = pins.filter(p => p.isRevealed);
                    const revealedPinIds = new Set(revealedPins.map(p => p.id));
                    const lastSeen = getLootSeenTimestamp(source.id);
                    const hasNewMapReveal =
                        !isGM &&
                        revealedPins.some(p => (p.revealedAt || 0) > lastSeen);

                    const visibleItemCount = (source.items || []).filter(i => {
                        if (isGM) return true;
                        if (!i.isRevealed) return false;
                        if (i.pinId && !revealedPinIds.has(i.pinId)) return false;
                        return true;
                    }).length;

                    return (
                        <div
                            key={source.id}
                            style={{
                                backgroundColor: themeObj.bg,
                                color: themeObj.text,
                                borderColor: hasNewMapReveal
                                    ? "#fbbf24"
                                    : themeObj.border || "rgba(255, 255, 255, 0.12)"
                            }}
                            className={`relative flex flex-col rounded-2xl border shadow-md overflow-hidden transition-all ${
                                !source.isVisible ? "opacity-80" : ""
                            } ${
                                hasNewMapReveal
                                    ? "ring-2 ring-amber-400/70 shadow-[0_0_20px_rgba(251,191,36,0.38)]"
                                    : ""
                            }`}
                        >
                            {source.backgroundImageUrl && (
                                <div
                                    onClick={() => openGlobalImageViewer(source.backgroundImageUrl!, source.name)}
                                    title="點擊檢視完整背景圖"
                                    className="relative h-28 w-full overflow-hidden cursor-zoom-in group/banner"
                                >
                                    <CroppedImage
                                        src={source.backgroundImageUrl}
                                        alt={source.name}
                                        crop={source.imageCrop}
                                        containerClassName="w-full h-full"
                                        imgClassName="brightness-105 transition-transform duration-300 group-hover/banner:scale-105"
                                    />
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/20 to-transparent pointer-events-none" />
                                    <div className="absolute bottom-2.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <h4 className="font-black text-lg text-white drop-shadow truncate">
                                                {source.name}
                                            </h4>
                                            {isGM && !source.isVisible && (
                                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-500/80 text-white shadow-sm shrink-0">
                                                    未開放
                                                </span>
                                            )}
                                        </div>
                                        {hasNewMapReveal && (
                                            <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black shadow animate-pulse shrink-0">
                                                <FaLocationDot className="w-2.5 h-2.5" /> 發現新探索點
                                            </span>
                                        )}
                                    </div>
                                </div>
                            )}

                            <div className="p-3.5 flex flex-col gap-2.5">
                                {!source.backgroundImageUrl && (
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <h4 className="font-black text-lg truncate">{source.name}</h4>
                                            {isGM && !source.isVisible && (
                                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-black/30 text-gray-300 border border-white/10 shrink-0">
                                                    未開放
                                                </span>
                                            )}
                                        </div>
                                        {hasNewMapReveal && (
                                            <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black shadow animate-pulse shrink-0">
                                                <FaLocationDot className="w-2.5 h-2.5" /> 發現新探索點
                                            </span>
                                        )}
                                    </div>
                                )}

                                {source.description && (
                                    <p className="text-sm opacity-85 line-clamp-2 leading-relaxed">
                                        {source.description}
                                    </p>
                                )}

                                <div className="flex items-center justify-between gap-2 pt-2 border-t border-current/10 mt-0.5">
                                    <div className="flex flex-col gap-0.5 text-[11px] font-bold opacity-80 min-w-0">
                                        <span className="truncate">發現物 {visibleItemCount}</span>
                                        {source.mapImageUrl && (
                                            <span className="flex items-center gap-1 text-sky-300 truncate">
                                                <FaMap className="w-3 h-3 shrink-0" />
                                                <span>
                                                    地圖標記 {isGM ? `${revealedPins.length}/${pins.length}` : revealedPins.length}
                                                </span>
                                            </span>
                                        )}
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                        {isGM && (
                                            <div className="flex items-center gap-1 bg-black/25 text-white rounded-full px-2 py-1">
                                                <button
                                                    onClick={() =>
                                                        saveLoots(
                                                            loots.map(s =>
                                                                s.id === source.id ? { ...s, isVisible: !s.isVisible } : s
                                                            )
                                                        )
                                                    }
                                                    title={source.isVisible ? "對玩家開放中" : "對玩家隱藏中"}
                                                    className={`p-1 outline-none ${
                                                        source.isVisible ? "text-amber-300" : "text-gray-400 hover:text-white"
                                                    }`}
                                                >
                                                    {source.isVisible ? <FaEye className="w-3.5 h-3.5" /> : <FaEyeSlash className="w-3.5 h-3.5" />}
                                                </button>
                                                <button
                                                    onClick={() => openEditorForSource(source)}
                                                    title="編輯地區設定"
                                                    className="p-1 text-gray-300 hover:text-white outline-none"
                                                >
                                                    <FaPencil className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                    onClick={() => handleExportSingleLoot(source)}
                                                    title="單獨匯出此探索地區 JSON"
                                                    className="p-1 text-gray-300 hover:text-amber-300 outline-none"
                                                >
                                                    <FaDownload className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                    onClick={() =>
                                                        confirmDeleteSource === source.id
                                                            ? saveLoots(loots.filter(s => s.id !== source.id))
                                                            : setConfirmDeleteSource(source.id)
                                                    }
                                                    onMouseLeave={() => setConfirmDeleteSource(null)}
                                                    title="刪除探索地區"
                                                    className={`p-1 outline-none ${
                                                        confirmDeleteSource === source.id
                                                            ? "text-red-400"
                                                            : "text-gray-300 hover:text-red-400"
                                                    }`}
                                                >
                                                    {confirmDeleteSource === source.id ? (
                                                        <FaXmark className="w-3.5 h-3.5" />
                                                    ) : (
                                                        <FaTrash className="w-3.5 h-3.5" />
                                                    )}
                                                </button>
                                            </div>
                                        )}

                                        <button
                                            onClick={() => openCentralLootModal(source)}
                                            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-black shadow-md transition-all outline-none whitespace-nowrap shrink-0 ${
                                                hasNewMapReveal
                                                    ? "bg-amber-400 text-slate-950 hover:bg-amber-300 animate-pulse"
                                                    : "bg-panel-active text-white hover:brightness-110"
                                            }`}
                                        >
                                            <FaCompass className="w-3.5 h-3.5" />
                                            <span>{hasNewMapReveal ? "檢視新發現" : "進入探索"}</span>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Logs Modal */}
            {logModalOpen && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
                    <div className="w-full max-w-[400px] h-[80vh] flex flex-col shadow-2xl rounded-2xl bg-panel-content p-5 border border-panel-inactive">
                        <h3 className="font-bold text-white mb-4">冒險與交易日誌</h3>
                        <div className="flex-1 overflow-y-auto editor-scrollbar flex flex-col gap-2 pr-0.5">
                            {logs.length === 0 ? (
                                <p className="text-xs text-gray-500 text-center mt-10">尚無紀錄</p>
                            ) : (
                                logs.map(l => (
                                    <div
                                        key={l.id}
                                        className="bg-panel-base p-2.5 rounded-xl text-[13px] text-gray-300 shadow-sm border border-panel-inactive/50 flex flex-col gap-1"
                                    >
                                        <span className="text-[10px] text-amber-400">
                                            {new Date(l.time).toLocaleTimeString()}
                                        </span>
                                        {l.message}
                                    </div>
                                ))
                            )}
                        </div>
                        <button
                            onClick={() => setLogModalOpen(false)}
                            className="mt-4 w-full py-2 rounded-full text-xs font-bold bg-panel-inactive text-white hover:bg-panel-active outline-none"
                        >
                            關閉
                        </button>
                    </div>
                </div>
            )}

            {/* Full-Panel Sidebar Region Editor matching SplashScreen style */}
            {isGM && sourceEditorOpen && (
                <div className="fixed inset-0 z-[160] flex flex-col p-3.5 bg-panel-base text-white box-border overflow-hidden animate-in fade-in duration-150">
                    <div className="flex items-center justify-between mb-2.5 shrink-0">
                        <h3 className="text-base font-bold text-white">
                            {editingSource ? "編輯探索地區" : "新增探索地區"}
                        </h3>
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setSourceEditorOpen(false);
                            }}
                            className="p-1 text-gray-400 hover:text-white outline-none"
                        >
                            <FaXmark className="w-4 h-4" />
                        </button>
                    </div>

                    {/* Compact 4-Tab Switcher */}
                    <div className="grid grid-cols-4 gap-1 bg-panel-content p-1 rounded-2xl mb-3 shadow-inner shrink-0">
                        {(
                            [
                                { id: "basic", label: "基本" },
                                { id: "background", label: "橫幅" },
                                { id: "map", label: "探索地圖" },
                                { id: "scenarios", label: "情境" }
                            ] as const
                        ).map(t => (
                            <button
                                key={t.id}
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setEditTab(t.id);
                                }}
                                className={`py-1.5 text-xs font-bold rounded-xl transition-all outline-none border ${
                                    editTab === t.id
                                        ? "bg-panel-inactive text-[#bb99ff] shadow-sm border-white/10"
                                        : "text-gray-400 hover:text-gray-200 border-transparent"
                                }`}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>

                    <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar pr-0.5 flex flex-col gap-3 pb-2">
                        {editTab === "basic" && (
                            <>
                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-bold text-gray-400 ml-1">探索地區名稱</span>
                                    <input
                                        autoFocus
                                        type="text"
                                        value={formSource.name || ""}
                                        onChange={(e) => setFormSource({ ...formSource, name: e.target.value })}
                                        placeholder="例如：波浪回音洞窟"
                                        className="w-full bg-panel-content text-white text-sm font-bold rounded-xl px-3 py-2 outline-none border border-panel-inactive/60 focus:border-panel-active shadow-inner"
                                    />
                                </div>

                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-bold text-gray-400 ml-1">地區環境簡述</span>
                                    <textarea
                                        value={formSource.description || ""}
                                        onChange={(e) => setFormSource({ ...formSource, description: e.target.value })}
                                        placeholder="描述此處的氛圍與線索..."
                                        className="w-full h-24 bg-panel-content text-gray-200 text-xs rounded-xl p-3 outline-none resize-none editor-scrollbar border border-panel-inactive/60 focus:border-panel-active shadow-inner leading-relaxed"
                                    />
                                </div>

                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-bold text-gray-400 ml-1">介面主題風格</span>
                                    <ThemeSwatchPicker
                                        value={formSource.themeId || "panel"}
                                        defaultThemeId="panel"
                                        onChange={(themeId) => setFormSource({ ...formSource, themeId })}
                                    />
                                </div>

                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setFormSource({ ...formSource, isVisible: !formSource.isVisible });
                                    }}
                                    className={`w-full h-10 rounded-xl text-xs font-bold outline-none border flex items-center justify-center gap-1.5 transition-colors ${
                                        formSource.isVisible
                                            ? "bg-panel-active/20 border-panel-active text-[#d8b4fe]"
                                            : "bg-panel-content border-panel-inactive/60 text-gray-400 hover:text-white"
                                    }`}
                                >
                                    {formSource.isVisible ? (
                                        <>
                                            <FaEye className="w-3.5 h-3.5" /> 開放探索，對玩家公開
                                        </>
                                    ) : (
                                        <>
                                            <FaEyeSlash className="w-3.5 h-3.5" /> 尚未開放，對玩家隱藏
                                        </>
                                    )}
                                </button>
                            </>
                        )}

                        {editTab === "background" && (
                            <>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={handlePickOBRBackground}
                                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-panel-content hover:bg-panel-inactive text-xs font-bold text-gray-200 outline-none border border-panel-inactive transition-colors"
                                    >
                                        <FaCloudArrowUp className="w-4 h-4 text-panel-active" /> 圖庫選圖
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => bgFileInputRef.current?.click()}
                                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-panel-content hover:bg-panel-inactive text-xs font-bold text-gray-200 outline-none border border-panel-inactive transition-colors"
                                    >
                                        <FaImage className="w-4 h-4 text-amber-400" /> 本機上傳
                                    </button>
                                    {formSource.backgroundImageUrl && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setFormSource({
                                                    ...formSource,
                                                    backgroundImageUrl: "",
                                                    imageCrop: { ...DEFAULT_IMAGE_CROP }
                                                })
                                            }
                                            className="px-3 py-2.5 rounded-xl bg-panel-content text-xs font-bold text-red-400 hover:text-red-300 outline-none border border-panel-inactive"
                                        >
                                            移除
                                        </button>
                                    )}
                                </div>

                                {formSource.backgroundImageUrl ? (
                                    <ImageCropper
                                        src={formSource.backgroundImageUrl}
                                        crop={formSource.imageCrop}
                                        aspectClassName="h-44"
                                        onChange={(nextCrop) =>
                                            setFormSource({ ...formSource, imageCrop: nextCrop })
                                        }
                                    />
                                ) : (
                                    <div className="w-full h-44 rounded-xl bg-panel-content border border-dashed border-panel-inactive flex flex-col items-center justify-center text-gray-500 text-xs font-bold gap-2">
                                        <FaImage className="w-6 h-6 opacity-40" />
                                        <span>尚未設定頂部橫幅背景圖</span>
                                    </div>
                                )}
                            </>
                        )}

                        {editTab === "map" && (
                            <>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={handlePickOBRMapImage}
                                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-panel-content hover:bg-panel-inactive text-xs font-bold text-gray-200 outline-none border border-panel-inactive transition-colors"
                                    >
                                        <FaCloudArrowUp className="w-4 h-4 text-panel-active" /> 圖庫選地圖
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => mapFileInputRef.current?.click()}
                                        className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-panel-content hover:bg-panel-inactive text-xs font-bold text-gray-200 outline-none border border-panel-inactive transition-colors"
                                    >
                                        <FaMap className="w-4 h-4 text-sky-400" /> 本機上傳
                                    </button>
                                    {formSource.mapImageUrl && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setFormSource({
                                                    ...formSource,
                                                    mapImageUrl: ""
                                                })
                                            }
                                            className="px-3 py-2.5 rounded-xl bg-panel-content text-xs font-bold text-red-400 hover:text-red-300 outline-none border border-panel-inactive"
                                        >
                                            移除
                                        </button>
                                    )}
                                </div>

                                {formSource.mapImageUrl ? (
                                    <div className="flex flex-col gap-2">
                                        <div className="w-full h-48 rounded-xl bg-black/40 border border-panel-inactive overflow-hidden flex items-center justify-center">
                                            <img
                                                src={formSource.mapImageUrl}
                                                alt="探索地圖預覽"
                                                className="max-w-full max-h-full object-contain"
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                playClickSound();
                                                setFormSource({
                                                    ...formSource,
                                                    mapFogEnabled: !formSource.mapFogEnabled
                                                });
                                            }}
                                            className={`w-full h-9 rounded-xl text-xs font-bold outline-none border flex items-center justify-center gap-1.5 transition-colors ${
                                                formSource.mapFogEnabled
                                                    ? "bg-panel-active/20 border-panel-active text-[#d8b4fe]"
                                                    : "bg-panel-content border-panel-inactive/60 text-gray-400 hover:text-white"
                                            }`}
                                        >
                                            {formSource.mapFogEnabled ? (
                                                <>
                                                    <FaEyeSlash className="w-3.5 h-3.5" /> 迷霧模式：僅揭露已公開標記周圍視野
                                                </>
                                            ) : (
                                                <>
                                                    <FaEye className="w-3.5 h-3.5" /> 全圖模式：對玩家顯示完整地圖
                                                </>
                                            )}
                                        </button>
                                        <p className="text-[11px] font-bold text-gray-400 leading-relaxed px-1">
                                            儲存並點選「進入探索」後，即可直接在地圖上點擊放置標記點、調整視野範圍與逐步揭露戰利品。
                                        </p>
                                    </div>
                                ) : (
                                    <div className="w-full h-48 rounded-xl bg-panel-content border border-dashed border-panel-inactive flex flex-col items-center justify-center text-gray-400 text-xs font-bold gap-2 p-4 text-center">
                                        <FaMap className="w-6 h-6 opacity-45 text-sky-300" />
                                        <span>可上傳地下城平面圖或區域地圖作為互動探索小地圖</span>
                                        <span className="text-[11px] text-gray-500 font-medium">
                                            不設定地圖時仍可使用簡潔地點列表
                                        </span>
                                    </div>
                                )}
                            </>
                        )}

                        {editTab === "scenarios" && (
                            <>
                                <div className="flex items-center gap-2">
                                    <div className="flex-1 min-w-0">
                                        <StorySelect
                                            value={resolveScenarioKey("loot", formSource.scenarioKey)}
                                            options={scenarioSelectOptions}
                                            onChange={(val) =>
                                                setFormSource({ ...formSource, scenarioKey: val })
                                            }
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleImportPresetScenarios}
                                        className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-panel-content hover:bg-panel-active text-xs font-bold text-amber-400 hover:text-white border border-panel-inactive/60 outline-none transition-colors shrink-0"
                                    >
                                        <FaWandMagicSparkles className="w-3 h-3" /> 匯入範本
                                    </button>
                                </div>

                                <div className="flex items-center gap-1.5">
                                    <input
                                        type="text"
                                        value={newScenarioInput}
                                        onChange={(e) => setNewScenarioInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter") {
                                                e.preventDefault();
                                                handleAddScenarioSentence();
                                            }
                                        }}
                                        placeholder="新增專屬探索情境，如：正在檢查石壁暗門..."
                                        className="flex-1 min-w-0 bg-panel-content text-white text-xs rounded-xl px-3 py-2 outline-none border border-panel-inactive/60 focus:border-panel-active"
                                    />
                                    <button
                                        type="button"
                                        onClick={handleAddScenarioSentence}
                                        className="px-3.5 py-2 rounded-xl bg-panel-active text-white text-xs font-bold outline-none shrink-0"
                                    >
                                        新增
                                    </button>
                                </div>

                                {(formSource.customScenarios || []).length > 0 ? (
                                    <div className="flex flex-col gap-1.5">
                                        {(formSource.customScenarios || []).map((sentence, sIdx) => (
                                            <div
                                                key={sIdx}
                                                className="flex items-center gap-2 bg-panel-content px-3 py-2 rounded-xl border border-panel-inactive/60"
                                            >
                                                <input
                                                    type="text"
                                                    value={sentence}
                                                    onChange={(e) => {
                                                        const next = [...(formSource.customScenarios || [])];
                                                        next[sIdx] = e.target.value;
                                                        setFormSource({ ...formSource, customScenarios: next });
                                                    }}
                                                    className="flex-1 min-w-0 bg-transparent text-xs text-gray-200 outline-none"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const next = (formSource.customScenarios || []).filter(
                                                            (_, i) => i !== sIdx
                                                        );
                                                        setFormSource({ ...formSource, customScenarios: next });
                                                    }}
                                                    className="text-gray-500 hover:text-red-400 outline-none shrink-0"
                                                >
                                                    <FaTrash className="w-3 h-3" />
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <div className="py-8 rounded-xl bg-panel-content/50 border border-dashed border-panel-inactive flex items-center justify-center px-4 text-center text-xs text-gray-400 font-bold">
                                        目前無自訂句子，將自動使用預設分類探索句。
                                    </div>
                                )}
                            </>
                        )}
                    </div>

                    <div className="flex gap-2 pt-3 border-t border-panel-inactive/60 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setSourceEditorOpen(false);
                            }}
                            className="flex-1 py-2 rounded-xl text-sm font-bold border border-gray-500 text-gray-300 hover:text-white outline-none transition-colors"
                        >
                            取消
                        </button>
                        <button
                            type="button"
                            onClick={handleSaveSource}
                            disabled={!formSource.name?.trim()}
                            className="flex-1 py-2 rounded-xl text-sm font-bold bg-panel-active text-white outline-none hover:opacity-90 transition-opacity disabled:opacity-45"
                        >
                            儲存地區
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}