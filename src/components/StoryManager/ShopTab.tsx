// src/components/StoryManager/ShopTab.tsx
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
    FaFaceMeh,
    FaFaceSmile,
    FaFaceAngry,
    FaCrown,
    FaSkull,
    FaCoins,
    FaXmark,
    FaWeightHanging,
    FaDoorOpen,
    FaImage,
    FaCloudArrowUp,
    FaWandMagicSparkles,
    FaBagShopping,
    FaUser,
    FaComments
} from "react-icons/fa6";
import { Shop, ShopkeeperDialogue } from "./types";
import { useStoryData } from "./store";
import {
    SHOP_SCENARIOS,
    SHOP_SCENARIO_LABELS,
    LEGACY_THEMES,
    DEFAULT_SHOPKEEPER_DIALOGUE,
    getRandomScenarioText,
    resolveScenarioKey
} from "./constants";
import { downloadFileFromString } from "../../utils";
import { ImageCropper, CroppedImage, DEFAULT_IMAGE_CROP, openGlobalImageViewer } from "./ImageCropper";
import { StorySelect, ThemeSwatchPicker } from "./StoryDropdown";

const META_ID = "com.yourname.character-sheet-extension/metadata";
const CURR_ID = "com.yourname.character-sheet-extension/currency";
const INV_ID = "com.yourname.character-sheet-extension/inventory";
export const ACTIVE_SHOP_STORAGE_KEY = "eu.armindo.embers/active-shop-id";

type DialogueMoodKey = keyof ShopkeeperDialogue;

const DIALOGUE_MOOD_TABS: Array<{ key: DialogueMoodKey; label: string; placeholder: string }> = [
    { key: "idle", label: "閒置招呼", placeholder: "例如：隨便看看，剛進了一批好貨。" },
    { key: "buy", label: "購買成交", placeholder: "例如：好眼光，這件交給你準沒錯！" },
    { key: "sell", label: "收購物品", placeholder: "例如：成色不錯，這價錢我收下了。" },
    { key: "broke", label: "金幣不足", placeholder: "例如：手頭有點緊啊，湊齊金幣再來吧。" }
];

const PRICE_MULTIPLIER_OPTIONS = [
    { value: "0.5", label: "半價 x0.5" },
    { value: "0.8", label: "折扣 x0.8" },
    { value: "1", label: "原價 x1.0" },
    { value: "1.5", label: "漲價 x1.5" },
    { value: "2", label: "黑店 x2.0" }
];

const PRICE_MULTIPLIER_SHORT_OPTIONS = [
    { value: "0.5", label: "x0.5" },
    { value: "0.8", label: "x0.8" },
    { value: "1", label: "x1.0" },
    { value: "1.5", label: "x1.5" },
    { value: "2", label: "x2.0" }
];

const BUYBACK_MULTIPLIER_OPTIONS = [
    { value: "0", label: "不收購" },
    { value: "0.25", label: "低價 x0.25" },
    { value: "0.5", label: "半價 x0.5" },
    { value: "0.75", label: "七五折 x0.75" },
    { value: "0.8", label: "八折 x0.8" },
    { value: "1", label: "原價 x1.0" }
];

function playClickSound() {
    try {
        const audio = new Audio("/click.mp3");
        audio.volume = 0.15;
        audio.play().catch(() => {});
    } catch (e) {}
}

function playShopEnterSound() {
    try {
        const audio = new Audio("/shop_enter.mp3");
        audio.volume = 0.3;
        audio.play().catch(() => {});
    } catch (e) {}
}

// Compress uploaded image into lightweight WebP data URL
export function compressImageFile(file: File, maxDimension = 720, quality = 0.8): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                let { width, height } = img;
                if (width > maxDimension || height > maxDimension) {
                    if (width > height) {
                        height = Math.round((height * maxDimension) / width);
                        width = maxDimension;
                    } else {
                        width = Math.round((width * maxDimension) / height);
                        height = maxDimension;
                    }
                }
                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    reject(new Error("Canvas context unavailable"));
                    return;
                }
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL("image/webp", quality));
            };
            img.onerror = reject;
            img.src = e.target?.result as string;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}
// Compress uploaded item image strictly under byte limit so token metadata stays under 16KB
export function compressImageUnderLimit(
    file: File,
    maxBytes = 10000,
    startDimension = 420
): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                let dim = startDimension;
                let quality = 0.78;
                const canvas = document.createElement("canvas");
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    reject(new Error("Canvas context unavailable"));
                    return;
                }

                let bestResult = "";
                for (let attempt = 0; attempt < 10; attempt++) {
                    let { width, height } = img;
                    if (width > dim || height > dim) {
                        if (width > height) {
                            height = Math.max(1, Math.round((height * dim) / width));
                            width = dim;
                        } else {
                            width = Math.max(1, Math.round((width * dim) / height));
                            height = dim;
                        }
                    }
                    canvas.width = width;
                    canvas.height = height;
                    ctx.clearRect(0, 0, width, height);
                    ctx.drawImage(img, 0, 0, width, height);
                    const dataUrl = canvas.toDataURL("image/webp", quality);
                    bestResult = dataUrl;

                    if (new TextEncoder().encode(dataUrl).length <= maxBytes) {
                        resolve(dataUrl);
                        return;
                    }
                    if (quality > 0.35) {
                        quality = Number((quality - 0.14).toFixed(2));
                    } else {
                        dim = Math.max(96, Math.round(dim * 0.75));
                    }
                }
                resolve(bestResult);
            };
            img.onerror = reject;
            img.src = e.target?.result as string;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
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

// Export numeric input component for backward compatibility
export const NumberInputBlock = ({ label, value, onChange, min = 0, step = 1, isInteger = false, disabled = false }: any) => {
    const [localVal, setLocalVal] = useState(value.toString());
    useEffect(() => { setLocalVal(value.toString()); }, [value]);

    const handleBlur = () => {
        let val = parseFloat(localVal);
        if (isNaN(val)) val = min;
        const finalVal = Math.max(min, isInteger ? Math.round(val) : val);
        setLocalVal(finalVal.toString());
        onChange(finalVal);
    };

    const handleChange = (e: any) => {
        const val = e.target.value;
        if (val === "" || /^-?\d*\.?\d*$/.test(val)) setLocalVal(val);
    };

    const handleBtn = (diff: number) => {
        let val = parseFloat(localVal);
        if (isNaN(val)) val = min;
        const finalVal = Math.max(min, Number((val + diff).toFixed(2)));
        setLocalVal(finalVal.toString());
        onChange(finalVal);
    };

    return (
        <div className={`flex-1 flex flex-col bg-panel-base shadow-inner rounded-xl border border-transparent focus-within:border-panel-active p-1.5 ${disabled ? "opacity-50" : ""}`}>
            <span className="text-[9px] text-gray-500 font-bold text-center mb-0.5">{label}</span>
            <div className="flex items-center justify-between bg-panel-inactive/40 rounded-lg">
                <button disabled={disabled} onClick={() => handleBtn(-step)} className="w-5 h-5 flex items-center justify-center text-gray-400 hover:text-white font-bold outline-none">-</button>
                <input disabled={disabled} type="text" value={localVal} onChange={handleChange} onBlur={handleBlur} className="w-8 text-[11px] text-white font-bold bg-transparent text-center outline-none no-scrollbar" />
                <button disabled={disabled} onClick={() => handleBtn(step)} className="w-5 h-5 flex items-center justify-center text-gray-400 hover:text-white font-bold outline-none">+</button>
            </div>
        </div>
    );
};

export function pickShopScenarioSentence(shop?: Shop | null): string {
    if (!shop) return "正在四處張望...";
    if (shop.customScenarios && shop.customScenarios.length > 0) {
        const valid = shop.customScenarios.filter(s => s.trim() !== "");
        if (valid.length > 0) {
            return valid[Math.floor(Math.random() * valid.length)];
        }
    }
    return getRandomScenarioText("shop", shop.scenarioKey || "tavern");
}

export default function ShopTab() {
    const { shops, logs, isGM, saveShops } = useStoryData();
    const [shopEditorOpen, setShopEditorOpen] = useState(false);
    const [editTab, setEditTab] = useState<"basic" | "background" | "keeper" | "scenarios">("basic");
    const [keeperMoodTab, setKeeperMoodTab] = useState<DialogueMoodKey>("idle");
    const [newDialogueLine, setNewDialogueLine] = useState("");
    const [logModalOpen, setLogModalOpen] = useState(false);
    const [editingShop, setEditingShop] = useState<Shop | null>(null);
    const [formShop, setFormShop] = useState<Partial<Shop>>({});
    const [newScenarioInput, setNewScenarioInput] = useState("");
    const [activeTokenId, setActiveTokenId] = useState<string | null>(null);
    const [activeTokenGold, setActiveTokenGold] = useState<number | null>(null);
    const [activeTokenWeight, setActiveTokenWeight] = useState<{ current: number; max: number } | null>(null);
    const [toastMsg, setToastMsg] = useState<{ text: string; type: "success" | "error" } | null>(null);
    const [confirmDeleteShop, setConfirmDeleteShop] = useState<string | null>(null);

    const bgFileInputRef = useRef<HTMLInputElement | null>(null);
    const keeperAvatarInputRef = useRef<HTMLInputElement | null>(null);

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
        if (!activeTokenId) return;
        const unsubItems = OBR.scene.items.onChange((items) => {
            const updatedToken = items.find(i => i.id === activeTokenId);
            if (updatedToken) {
                fetchTokenData(activeTokenId);
            }
        });
        return () => unsubItems();
    }, [activeTokenId]);

    const openCentralShopModal = async (shop: Shop) => {
        playShopEnterSound();
        localStorage.setItem(ACTIVE_SHOP_STORAGE_KEY, shop.id);

        const [viewWidth, viewHeight] = await Promise.all([
            OBR.viewport.getWidth(),
            OBR.viewport.getHeight()
        ]);
        const modalWidth = Math.min(960, Math.max(600, Math.floor(viewWidth * 0.88)));
        const modalHeight = Math.min(680, Math.max(440, Math.floor(viewHeight * 0.86)));

        await OBR.modal.open({
            id: "eu.armindo.embers/shop-modal",
            url: `/?view=shop-modal&shopId=${encodeURIComponent(shop.id)}`,
            width: modalWidth,
            height: modalHeight,
            fullScreen: false
        });
    };

    const sanitizeDialogue = (raw?: ShopkeeperDialogue): ShopkeeperDialogue | undefined => {
        if (!raw) return undefined;
        const clean = (arr?: string[]) => (arr || []).map(s => s.trim()).filter(Boolean);
        const idle = clean(raw.idle);
        const buy = clean(raw.buy);
        const sell = clean(raw.sell);
        const broke = clean(raw.broke);
        if (idle.length === 0 && buy.length === 0 && sell.length === 0 && broke.length === 0) {
            return undefined;
        }
        return { idle, buy, sell, broke };
    };

    const handleSaveShop = () => {
        playClickSound();
        const newShop: Shop = {
            id: editingShop?.id || Date.now().toString(36),
            name: formShop.name?.trim() || "未命名商店",
            description: formShop.description || "",
            scenarioKey: resolveScenarioKey("shop", formShop.scenarioKey),
            customScenarios: (formShop.customScenarios || []).filter(s => s.trim() !== ""),
            shopkeeperName: formShop.shopkeeperName?.trim() || "",
            shopkeeperAvatarUrl: formShop.shopkeeperAvatarUrl || "",
            shopkeeperDialogue: sanitizeDialogue(formShop.shopkeeperDialogue),
            themeId: formShop.themeId || "panel",
            backgroundImageUrl: formShop.backgroundImageUrl || "",
            imageCrop: formShop.imageCrop || { ...DEFAULT_IMAGE_CROP },
            items: editingShop?.items || formShop.items || [],
            boughtItems: editingShop?.boughtItems || [],
            isVisible: formShop.isVisible ?? false,
            priceMultiplier: formShop.priceMultiplier || 1,
            buybackMultiplier: Math.min(1, Math.max(0, formShop.buybackMultiplier ?? 1)),
            createdAt: editingShop?.createdAt || Date.now()
        };
        saveShops(editingShop ? shops.map(s => (s.id === editingShop.id ? newShop : s)) : [...shops, newShop]);
        setShopEditorOpen(false);
    };

    const handlePickOBRBackground = async () => {
        try {
            const assets = await OBR.assets.downloadImages(false);
            if (assets && assets.length > 0 && assets[0].image?.url) {
                setFormShop(prev => ({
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
            setFormShop(prev => ({
                ...prev,
                backgroundImageUrl: compressed,
                imageCrop: { ...DEFAULT_IMAGE_CROP }
            }));
        } catch (err) {
            console.error("Failed to compress shop background image", err);
        } finally {
            e.target.value = "";
        }
    };

    const handlePickOBRKeeperAvatar = async () => {
        try {
            const assets = await OBR.assets.downloadImages(false);
            if (assets && assets.length > 0 && assets[0].image?.url) {
                setFormShop(prev => ({
                    ...prev,
                    shopkeeperAvatarUrl: assets[0].image.url
                }));
            }
        } catch (e) {
            console.warn("Failed to pick shopkeeper avatar", e);
        }
    };

    const handleLocalKeeperAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const compressed = await compressImageFile(file, 260, 0.82);
            setFormShop(prev => ({
                ...prev,
                shopkeeperAvatarUrl: compressed
            }));
        } catch (err) {
            console.error("Failed to compress shopkeeper avatar", err);
        } finally {
            e.target.value = "";
        }
    };

    const handleAddKeeperDialogueLine = () => {
        if (!newDialogueLine.trim()) return;
        playClickSound();
        setFormShop(prev => {
            const currentDialog = prev.shopkeeperDialogue || {};
            const currentList = currentDialog[keeperMoodTab] || [];
            return {
                ...prev,
                shopkeeperDialogue: {
                    ...currentDialog,
                    [keeperMoodTab]: [...currentList, newDialogueLine.trim()]
                }
            };
        });
        setNewDialogueLine("");
    };

    const handleImportDefaultKeeperDialogue = () => {
        playClickSound();
        const presets = DEFAULT_SHOPKEEPER_DIALOGUE[keeperMoodTab] || [];
        setFormShop(prev => {
            const currentDialog = prev.shopkeeperDialogue || {};
            const currentList = currentDialog[keeperMoodTab] || [];
            const existing = new Set(currentList);
            const merged = [...currentList];
            presets.forEach(line => {
                if (!existing.has(line)) merged.push(line);
            });
            return {
                ...prev,
                shopkeeperDialogue: {
                    ...currentDialog,
                    [keeperMoodTab]: merged
                }
            };
        });
    };

    const handleAddScenarioSentence = () => {
        if (!newScenarioInput.trim()) return;
        playClickSound();
        setFormShop(prev => ({
            ...prev,
            customScenarios: [...(prev.customScenarios || []), newScenarioInput.trim()]
        }));
        setNewScenarioInput("");
    };

    const handleImportPresetScenarios = () => {
        playClickSound();
        const key = resolveScenarioKey("shop", formShop.scenarioKey);
        const presets = SHOP_SCENARIOS[key] || [];
        const existing = new Set(formShop.customScenarios || []);
        const merged = [...(formShop.customScenarios || [])];
        presets.forEach(p => {
            if (!existing.has(p)) merged.push(p);
        });
        setFormShop(prev => ({ ...prev, customScenarios: merged }));
    };

    const getMultiplierBadge = (mult: number) => {
        if (mult <= 0.5) {
            return (
                <span className="text-yellow-400 flex items-center gap-1.5 text-sm font-bold bg-black/35 px-2.5 py-1 rounded-full shrink-0">
                    <FaCrown className="w-3.5 h-3.5" />
                    {isGM && <span className="text-xs">半價 x0.5</span>}
                </span>
            );
        }
        if (mult < 1.0) {
            return (
                <span className="text-emerald-400 flex items-center gap-1.5 text-sm font-bold bg-black/35 px-2.5 py-1 rounded-full shrink-0">
                    <FaFaceSmile className="w-3.5 h-3.5" />
                    {isGM && <span className="text-xs">折扣 x{mult}</span>}
                </span>
            );
        }
        if (mult === 1.0) {
            return (
                <span className="text-gray-200 flex items-center gap-1.5 text-sm font-bold bg-black/35 px-2.5 py-1 rounded-full shrink-0">
                    <FaFaceMeh className="w-3.5 h-3.5" />
                    {isGM && <span className="text-xs">原價 x1.0</span>}
                </span>
            );
        }
        if (mult <= 1.5) {
            return (
                <span className="text-orange-400 flex items-center gap-1.5 text-sm font-bold bg-black/35 px-2.5 py-1 rounded-full shrink-0">
                    <FaFaceAngry className="w-3.5 h-3.5" />
                    {isGM && <span className="text-xs">漲價 x{mult}</span>}
                </span>
            );
        }
        return (
            <span className="text-red-400 flex items-center gap-1.5 text-sm font-bold bg-black/35 px-2.5 py-1 rounded-full shrink-0">
                <FaSkull className="w-3.5 h-3.5" />
                {isGM && <span className="text-xs">黑店 x{mult}</span>}
            </span>
        );
    };

    const handleExportAllShops = () => {
        playClickSound();
        downloadFileFromString(JSON.stringify(shops, null, 2), "shops_backup.json");
    };

    const handleExportSingleShop = (shop: Shop) => {
        playClickSound();
        const safeName = (shop.name || "shop").replace(/[\\/:*?"<>|]/g, "_");
        downloadFileFromString(JSON.stringify(shop, null, 2), `${safeName}_shop.json`);
        setToastMsg({ text: `已匯出商店「${shop.name}」`, type: "success" });
        setTimeout(() => setToastMsg(null), 2600);
    };

    // Smart import supporting both a single Shop object and an array, updating matching IDs in place
    const handleImportAllShops = (e: React.ChangeEvent<HTMLInputElement>) => {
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
                    setToastMsg({ text: "找不到有效的商店資料", type: "error" });
                    setTimeout(() => setToastMsg(null), 3000);
                    return;
                }

                const merged = [...shops];
                let updatedCount = 0;
                let addedCount = 0;

                for (const raw of incomingList) {
                    if (!raw || typeof raw !== "object" || typeof raw.name !== "string") continue;
                    const normalized: Shop = {
                        ...raw,
                        id: raw.id || Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
                        name: raw.name.trim() || "未命名商店",
                        description: raw.description || "",
                        items: Array.isArray(raw.items) ? raw.items : [],
                        boughtItems: Array.isArray(raw.boughtItems) ? raw.boughtItems : [],
                        isVisible: raw.isVisible ?? true,
                        priceMultiplier: Number(raw.priceMultiplier) || 1,
                        buybackMultiplier: Math.min(1, Math.max(0, raw.buybackMultiplier ?? 1)),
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

                saveShops(merged);
                const summary =
                    updatedCount > 0 && addedCount > 0
                        ? `已更新 ${updatedCount} 家並新增 ${addedCount} 家商店`
                        : updatedCount > 0
                        ? `已覆蓋更新 ${updatedCount} 家商店`
                        : `成功匯入 ${addedCount} 家商店`;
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

    const openEditorForShop = (shop?: Shop) => {
        playClickSound();
        setEditTab("basic");
        setKeeperMoodTab("idle");
        setNewDialogueLine("");
        setNewScenarioInput("");
        if (shop) {
            setEditingShop(shop);
            setFormShop({
                ...shop,
                scenarioKey: resolveScenarioKey("shop", shop.scenarioKey),
                customScenarios: shop.customScenarios || [],
                shopkeeperDialogue: shop.shopkeeperDialogue || {}
            });
        } else {
            setEditingShop(null);
            setFormShop({
                isVisible: true,
                priceMultiplier: 1,
                buybackMultiplier: 1,
                scenarioKey: "tavern",
                customScenarios: [],
                shopkeeperName: "",
                shopkeeperAvatarUrl: "",
                shopkeeperDialogue: {},
                themeId: "panel",
                backgroundImageUrl: "",
                items: []
            });
        }
        setShopEditorOpen(true);
    };

    const visibleShops = isGM ? shops : shops.filter(s => s.isVisible);

    const scenarioSelectOptions = Object.entries(SHOP_SCENARIO_LABELS).map(([k, v]) => ({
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

    const activeMoodConfig =
        DIALOGUE_MOOD_TABS.find(t => t.key === keeperMoodTab) || DIALOGUE_MOOD_TABS[0];
    const currentMoodLines = formShop.shopkeeperDialogue?.[keeperMoodTab] || [];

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
                ref={keeperAvatarInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleLocalKeeperAvatarUpload}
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
                        title="交易日誌"
                    >
                        <FaScroll className="w-3.5 h-3.5" />
                    </button>
                    {isGM && (
                        <>
                            <div className="w-px h-3 bg-gray-600 mx-0.5"></div>
                            <label
                                className="p-2 text-gray-400 hover:text-panel-active cursor-pointer transition-colors outline-none"
                                title="匯入單家或整組商店 JSON"
                            >
                                <FaUpload className="w-3.5 h-3.5" />
                                <input type="file" accept=".json" className="hidden" onChange={handleImportAllShops} />
                            </label>
                            <div className="w-px h-3 bg-gray-600 mx-0.5"></div>
                            <button
                                onClick={handleExportAllShops}
                                className="p-2 text-gray-400 hover:text-panel-active transition-colors outline-none"
                                title="匯出所有商店"
                            >
                                <FaDownload className="w-3.5 h-3.5" />
                            </button>
                            <div className="w-px h-3 bg-gray-600 mx-0.5"></div>
                            <button
                                onClick={() => openEditorForShop()}
                                className="p-2 text-white hover:text-panel-active transition-colors outline-none"
                                title="新增商店"
                            >
                                <FaCirclePlus className="w-4 h-4" />
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Shop Cards List */}
            <div className="flex flex-col gap-3.5">
                {visibleShops.length === 0 && (
                    <p className="text-xs font-bold text-gray-500 text-center py-10">目前尚無開放的商店</p>
                )}
                {visibleShops.map(shop => {
                    const themeObj = LEGACY_THEMES[shop.themeId || "panel"] || LEGACY_THEMES.panel;
                    const visibleItemCount = (shop.items || []).filter(i => isGM || i.isVisible !== false).length;

                    return (
                        <div
                            key={shop.id}
                            style={{
                                backgroundColor: themeObj.bg,
                                color: themeObj.text,
                                borderColor: themeObj.border || "rgba(255, 255, 255, 0.12)"
                            }}
                            className={`relative flex flex-col rounded-2xl border shadow-md overflow-hidden transition-all ${
                                !shop.isVisible ? "opacity-80" : ""
                            }`}
                        >
                            {shop.backgroundImageUrl && (
                                <div
                                    onClick={() => openGlobalImageViewer(shop.backgroundImageUrl!, shop.name)}
                                    title="點擊檢視完整背景圖"
                                    className="relative h-28 w-full overflow-hidden cursor-zoom-in group/banner"
                                >
                                    <CroppedImage
                                        src={shop.backgroundImageUrl}
                                        alt={shop.name}
                                        crop={shop.imageCrop}
                                        containerClassName="w-full h-full"
                                        imgClassName="brightness-105 transition-transform duration-300 group-hover/banner:scale-105"
                                    />
                                    <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/20 to-transparent pointer-events-none" />
                                    <div className="absolute bottom-2.5 left-3.5 right-3.5 flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <h4 className="font-black text-lg text-white drop-shadow truncate">
                                                {shop.name}
                                            </h4>
                                            {isGM && !shop.isVisible && (
                                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-500/80 text-white shadow-sm shrink-0">
                                                    打烊中
                                                </span>
                                            )}
                                        </div>
                                        {getMultiplierBadge(shop.priceMultiplier)}
                                    </div>
                                </div>
                            )}

                            <div className="p-3.5 flex flex-col gap-2.5">
                                {!shop.backgroundImageUrl && (
                                    <div className="flex items-center justify-between gap-2">
                                        <div className="flex items-center gap-2 min-w-0">
                                            <h4 className="font-black text-lg truncate">{shop.name}</h4>
                                            {isGM && !shop.isVisible && (
                                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-black/30 text-gray-300 border border-white/10 shrink-0">
                                                    打烊中
                                                </span>
                                            )}
                                        </div>
                                        {getMultiplierBadge(shop.priceMultiplier)}
                                    </div>
                                )}

                                {shop.description && (
                                    <p className="text-sm opacity-85 line-clamp-2 leading-relaxed">
                                        {shop.description}
                                    </p>
                                )}

                                <div className="flex items-center justify-between gap-2 pt-2 border-t border-current/10 mt-0.5">
                                    <div className="flex flex-col gap-0.5 text-[11px] font-bold opacity-85 shrink-0">
                                        <span
                                            title={`商品數量：${visibleItemCount}`}
                                            className="flex items-center gap-1.5 whitespace-nowrap"
                                        >
                                            <FaBagShopping className="w-3 h-3 opacity-75 shrink-0" />
                                            <span>{visibleItemCount}</span>
                                        </span>
                                        <span
                                            title={
                                                (shop.buybackMultiplier ?? 1) <= 0
                                                    ? "本店不收購物品"
                                                    : `收購物品倍率：x${shop.buybackMultiplier ?? 1}`
                                            }
                                            className="flex items-center gap-1.5 text-amber-400 whitespace-nowrap"
                                        >
                                            <FaCoins className="w-3 h-3 shrink-0" />
                                            <span>
                                                {(shop.buybackMultiplier ?? 1) <= 0
                                                    ? "不收"
                                                    : `x${shop.buybackMultiplier ?? 1}`}
                                            </span>
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                        {isGM && (
                                            <div className="flex items-center gap-0.5 bg-black/25 text-white rounded-full px-1.5 py-0.5 shrink-0">
                                                <StorySelect
                                                    value={String(shop.priceMultiplier || 1)}
                                                    options={PRICE_MULTIPLIER_SHORT_OPTIONS}
                                                    onChange={(val) =>
                                                        saveShops(
                                                            shops.map(s =>
                                                                s.id === shop.id
                                                                    ? { ...s, priceMultiplier: Number(val) }
                                                                    : s
                                                            )
                                                        )
                                                    }
                                                    variant="ghost"
                                                    fullWidth={false}
                                                    minMenuWidth={92}
                                                    alignRight={true}
                                                    className="!px-1.5 !py-0.5 !text-[11px] !text-white"
                                                />
                                                <button
                                                    onClick={() =>
                                                        saveShops(
                                                            shops.map(s =>
                                                                s.id === shop.id ? { ...s, isVisible: !s.isVisible } : s
                                                            )
                                                        )
                                                    }
                                                    title={shop.isVisible ? "營業中" : "打烊中"}
                                                    className={`p-1 outline-none ${
                                                        shop.isVisible ? "text-amber-300" : "text-gray-400 hover:text-white"
                                                    }`}
                                                >
                                                    {shop.isVisible ? <FaEye className="w-3.5 h-3.5" /> : <FaEyeSlash className="w-3.5 h-3.5" />}
                                                </button>
                                                <button
                                                    onClick={() => openEditorForShop(shop)}
                                                    title="編輯商店設定"
                                                    className="p-1 text-gray-300 hover:text-white outline-none"
                                                >
                                                    <FaPencil className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                    onClick={() => handleExportSingleShop(shop)}
                                                    title="單獨匯出此商店 JSON"
                                                    className="p-1 text-gray-300 hover:text-amber-300 outline-none"
                                                >
                                                    <FaDownload className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                    onClick={() =>
                                                        confirmDeleteShop === shop.id
                                                            ? saveShops(shops.filter(s => s.id !== shop.id))
                                                            : setConfirmDeleteShop(shop.id)
                                                    }
                                                    onMouseLeave={() => setConfirmDeleteShop(null)}
                                                    title="刪除商店"
                                                    className={`p-1 outline-none ${
                                                        confirmDeleteShop === shop.id
                                                            ? "text-red-400"
                                                            : "text-gray-300 hover:text-red-400"
                                                    }`}
                                                >
                                                    {confirmDeleteShop === shop.id ? (
                                                        <FaXmark className="w-3.5 h-3.5" />
                                                    ) : (
                                                        <FaTrash className="w-3.5 h-3.5" />
                                                    )}
                                                </button>
                                            </div>
                                        )}

                                        <button
                                            onClick={() => openCentralShopModal(shop)}
                                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-panel-active text-white shadow-md hover:brightness-110 transition-all outline-none whitespace-nowrap shrink-0"
                                        >
                                            <FaDoorOpen className="w-3.5 h-3.5 shrink-0" />
                                            <span>進入商店</span>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Transaction Logs Modal */}
            {logModalOpen && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in">
                    <div className="w-full max-w-[400px] h-[80vh] flex flex-col shadow-2xl rounded-2xl bg-panel-content p-5 border border-panel-inactive">
                        <h3 className="font-bold text-white mb-4">交易日誌</h3>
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

            {/* Full-Panel Sidebar Shop Editor matching SplashScreen style */}
            {isGM && shopEditorOpen && (
                <div className="fixed inset-0 z-[160] flex flex-col p-3.5 bg-panel-base text-white box-border overflow-hidden animate-in fade-in duration-150">
                    <div className="flex items-center justify-between mb-2.5 shrink-0">
                        <h3 className="text-base font-bold text-white">
                            {editingShop ? "編輯商店設定" : "新增商店"}
                        </h3>
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setShopEditorOpen(false);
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
                                { id: "background", label: "背景" },
                                { id: "keeper", label: "店主" },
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

                    {/* Scrollable Tab Body */}
                    <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar pr-0.5 flex flex-col gap-3 pb-2">
                        {editTab === "basic" && (
                            <>
                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-bold text-gray-400 ml-1">商店名稱</span>
                                    <input
                                        autoFocus
                                        type="text"
                                        value={formShop.name || ""}
                                        onChange={(e) => setFormShop({ ...formShop, name: e.target.value })}
                                        placeholder="例如：石山客棧"
                                        className="w-full bg-panel-content text-white text-sm font-bold rounded-xl px-3 py-2 outline-none border border-panel-inactive/60 focus:border-panel-active shadow-inner"
                                    />
                                </div>

                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-bold text-gray-400 ml-1">商店簡述</span>
                                    <textarea
                                        value={formShop.description || ""}
                                        onChange={(e) => setFormShop({ ...formShop, description: e.target.value })}
                                        placeholder="輸入店鋪氛圍與環境簡介..."
                                        className="w-full h-24 bg-panel-content text-gray-200 text-xs rounded-xl p-3 outline-none resize-none editor-scrollbar border border-panel-inactive/60 focus:border-panel-active shadow-inner leading-relaxed"
                                    />
                                </div>

                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-bold text-gray-400 ml-1">介面主題風格</span>
                                    <ThemeSwatchPicker
                                        value={formShop.themeId || "panel"}
                                        defaultThemeId="panel"
                                        onChange={(themeId) => setFormShop({ ...formShop, themeId })}
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-2.5">
                                    <div className="flex flex-col gap-1">
                                        <span className="text-[11px] font-bold text-gray-400 ml-1">販售物價倍率</span>
                                        <StorySelect
                                            value={String(formShop.priceMultiplier || 1)}
                                            options={PRICE_MULTIPLIER_OPTIONS}
                                            onChange={(val) =>
                                                setFormShop({ ...formShop, priceMultiplier: Number(val) })
                                            }
                                            minMenuWidth={130}
                                        />
                                    </div>

                                    <div className="flex flex-col gap-1">
                                        <span className="text-[11px] font-bold text-amber-400 ml-1">收購物品倍率</span>
                                        <StorySelect
                                            value={String(formShop.buybackMultiplier ?? 1)}
                                            options={BUYBACK_MULTIPLIER_OPTIONS}
                                            onChange={(val) =>
                                                setFormShop({
                                                    ...formShop,
                                                    buybackMultiplier: Math.min(1, Math.max(0, Number(val)))
                                                })
                                            }
                                            minMenuWidth={130}
                                            alignRight={true}
                                        />
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setFormShop({ ...formShop, isVisible: !formShop.isVisible });
                                    }}
                                    className={`w-full h-10 rounded-xl text-xs font-bold outline-none border flex items-center justify-center gap-1.5 transition-colors ${
                                        formShop.isVisible
                                            ? "bg-panel-active/20 border-panel-active text-[#d8b4fe]"
                                            : "bg-panel-content border-panel-inactive/60 text-gray-400 hover:text-white"
                                    }`}
                                >
                                    {formShop.isVisible ? (
                                        <>
                                            <FaEye className="w-3.5 h-3.5" /> 營業中，對玩家公開
                                        </>
                                    ) : (
                                        <>
                                            <FaEyeSlash className="w-3.5 h-3.5" /> 打烊中，對玩家隱藏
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
                                    {formShop.backgroundImageUrl && (
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setFormShop({
                                                    ...formShop,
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

                                {formShop.backgroundImageUrl ? (
                                    <ImageCropper
                                        src={formShop.backgroundImageUrl}
                                        crop={formShop.imageCrop}
                                        aspectClassName="h-48"
                                        onChange={(nextCrop) =>
                                            setFormShop({ ...formShop, imageCrop: nextCrop })
                                        }
                                    />
                                ) : (
                                    <div className="w-full h-48 rounded-xl bg-panel-content border border-dashed border-panel-inactive flex flex-col items-center justify-center text-gray-500 text-xs font-bold gap-2">
                                        <FaImage className="w-6 h-6 opacity-40" />
                                        <span>尚未設定商店背景圖</span>
                                    </div>
                                )}
                            </>
                        )}

                        {editTab === "keeper" && (
                            <>
                                {/* Shopkeeper identity card */}
                                <div className="flex items-center gap-3 p-3 rounded-xl bg-panel-content border border-panel-inactive/60">
                                    <div className="w-12 h-12 rounded-full bg-panel-base border border-panel-inactive flex items-center justify-center overflow-hidden shrink-0">
                                        {formShop.shopkeeperAvatarUrl ? (
                                            <img
                                                src={formShop.shopkeeperAvatarUrl}
                                                alt="店主頭像"
                                                className="w-full h-full object-cover"
                                            />
                                        ) : (
                                            <FaUser className="w-5 h-5 text-gray-500" />
                                        )}
                                    </div>
                                    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                                        <input
                                            type="text"
                                            value={formShop.shopkeeperName || ""}
                                            onChange={(e) =>
                                                setFormShop({ ...formShop, shopkeeperName: e.target.value })
                                            }
                                            placeholder="店主名稱，留空則不顯示對話窗"
                                            className="w-full bg-panel-base text-white text-xs font-bold rounded-lg px-2.5 py-1.5 outline-none border border-transparent focus:border-panel-active"
                                        />
                                        <div className="flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                onClick={handlePickOBRKeeperAvatar}
                                                className="px-2.5 py-1 rounded-lg bg-panel-base hover:bg-panel-inactive text-[11px] font-bold text-gray-200 outline-none"
                                            >
                                                圖庫頭像
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => keeperAvatarInputRef.current?.click()}
                                                className="px-2.5 py-1 rounded-lg bg-panel-base hover:bg-panel-inactive text-[11px] font-bold text-amber-300 outline-none"
                                            >
                                                本機上傳
                                            </button>
                                            {formShop.shopkeeperAvatarUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setFormShop({ ...formShop, shopkeeperAvatarUrl: "" })
                                                    }
                                                    className="px-2 py-1 rounded-lg text-[11px] font-bold text-rose-400 hover:text-rose-300 outline-none"
                                                >
                                                    移除
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* 4 reaction mood tabs */}
                                <div className="flex flex-col gap-2">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold text-gray-400 flex items-center gap-1.5 ml-1">
                                            <FaComments className="w-3 h-3 text-panel-active" /> 店主對話與反應台詞
                                        </span>
                                        <button
                                            type="button"
                                            onClick={handleImportDefaultKeeperDialogue}
                                            className="flex items-center gap-1 px-2 py-1 rounded-lg bg-panel-content hover:bg-panel-active text-[11px] font-bold text-amber-400 hover:text-white outline-none transition-colors"
                                        >
                                            <FaWandMagicSparkles className="w-3 h-3" /> 匯入預設
                                        </button>
                                    </div>

                                    <div className="grid grid-cols-4 gap-1 bg-panel-content p-1 rounded-xl">
                                        {DIALOGUE_MOOD_TABS.map(m => (
                                            <button
                                                key={m.key}
                                                type="button"
                                                onClick={() => {
                                                    playClickSound();
                                                    setKeeperMoodTab(m.key);
                                                }}
                                                className={`py-1 text-[11px] font-bold rounded-lg transition-colors outline-none ${
                                                    keeperMoodTab === m.key
                                                        ? "bg-panel-active text-white"
                                                        : "text-gray-400 hover:text-gray-200"
                                                }`}
                                            >
                                                {m.label}
                                            </button>
                                        ))}
                                    </div>

                                    <div className="flex items-center gap-1.5">
                                        <input
                                            type="text"
                                            value={newDialogueLine}
                                            onChange={(e) => setNewDialogueLine(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") {
                                                    e.preventDefault();
                                                    handleAddKeeperDialogueLine();
                                                }
                                            }}
                                            placeholder={activeMoodConfig.placeholder}
                                            className="flex-1 min-w-0 bg-panel-content text-white text-xs rounded-xl px-3 py-2 outline-none border border-panel-inactive/60 focus:border-panel-active"
                                        />
                                        <button
                                            type="button"
                                            onClick={handleAddKeeperDialogueLine}
                                            className="px-3 py-2 rounded-xl bg-panel-active text-white text-xs font-bold outline-none shrink-0"
                                        >
                                            新增
                                        </button>
                                    </div>

                                    {currentMoodLines.length > 0 ? (
                                        <div className="flex flex-col gap-1.5">
                                            {currentMoodLines.map((line, idx) => (
                                                <div
                                                    key={idx}
                                                    className="flex items-center gap-2 bg-panel-content px-3 py-2 rounded-xl border border-panel-inactive/60"
                                                >
                                                    <input
                                                        type="text"
                                                        value={line}
                                                        onChange={(e) => {
                                                            const nextList = [...currentMoodLines];
                                                            nextList[idx] = e.target.value;
                                                            setFormShop(prev => ({
                                                                ...prev,
                                                                shopkeeperDialogue: {
                                                                    ...(prev.shopkeeperDialogue || {}),
                                                                    [keeperMoodTab]: nextList
                                                                }
                                                            }));
                                                        }}
                                                        className="flex-1 min-w-0 bg-transparent text-xs text-gray-200 outline-none"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            const nextList = currentMoodLines.filter((_, i) => i !== idx);
                                                            setFormShop(prev => ({
                                                                ...prev,
                                                                shopkeeperDialogue: {
                                                                    ...(prev.shopkeeperDialogue || {}),
                                                                    [keeperMoodTab]: nextList
                                                                }
                                                            }));
                                                        }}
                                                        className="text-gray-500 hover:text-red-400 outline-none shrink-0"
                                                    >
                                                        <FaTrash className="w-3 h-3" />
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="py-6 px-3 rounded-xl bg-panel-content/50 border border-dashed border-panel-inactive text-center text-xs text-gray-400 font-bold">
                                            未填寫時將自動使用「{activeMoodConfig.label}」通用台詞。
                                        </div>
                                    )}
                                </div>
                            </>
                        )}

                        {editTab === "scenarios" && (
                            <>
                                <div className="flex items-center gap-2">
                                    <div className="flex-1 min-w-0">
                                        <StorySelect
                                            value={resolveScenarioKey("shop", formShop.scenarioKey)}
                                            options={scenarioSelectOptions}
                                            onChange={(val) =>
                                                setFormShop({ ...formShop, scenarioKey: val })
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
                                        placeholder="新增專屬情境，如：正在櫃檯前擦拭酒杯..."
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

                                {(formShop.customScenarios || []).length > 0 ? (
                                    <div className="flex flex-col gap-1.5">
                                        {(formShop.customScenarios || []).map((sentence, sIdx) => (
                                            <div
                                                key={sIdx}
                                                className="flex items-center gap-2 bg-panel-content px-3 py-2 rounded-xl border border-panel-inactive/60"
                                            >
                                                <input
                                                    type="text"
                                                    value={sentence}
                                                    onChange={(e) => {
                                                        const next = [...(formShop.customScenarios || [])];
                                                        next[sIdx] = e.target.value;
                                                        setFormShop({ ...formShop, customScenarios: next });
                                                    }}
                                                    className="flex-1 min-w-0 bg-transparent text-xs text-gray-200 outline-none"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const next = (formShop.customScenarios || []).filter(
                                                            (_, i) => i !== sIdx
                                                        );
                                                        setFormShop({ ...formShop, customScenarios: next });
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
                                        目前無自訂句子，將自動使用預設分類情境句。
                                    </div>
                                )}
                            </>
                        )}
                    </div>

                    {/* Pinned Bottom Footer */}
                    <div className="flex gap-2 pt-3 border-t border-panel-inactive/60 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setShopEditorOpen(false);
                            }}
                            className="flex-1 py-2 rounded-xl text-sm font-bold border border-gray-500 text-gray-300 hover:text-white outline-none transition-colors"
                        >
                            取消
                        </button>
                        <button
                            type="button"
                            onClick={handleSaveShop}
                            disabled={!formShop.name?.trim()}
                            className="flex-1 py-2 rounded-xl text-sm font-bold bg-panel-active text-white outline-none hover:opacity-90 transition-opacity disabled:opacity-45"
                        >
                            儲存商店
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}