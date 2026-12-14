// src/views/ShopModal.tsx
import { useState, useEffect, useRef } from "react";
import OBR from "@owlbear-rodeo/sdk";
import {
    FaCoins,
    FaWeightHanging,
    FaCirclePlus,
    FaPencil,
    FaTrash,
    FaEye,
    FaEyeSlash,
    FaXmark,
    FaImage,
    FaCloudArrowUp,
    FaArrowsRotate,
    FaStore,
    FaBagShopping,
    FaMagnifyingGlass,
    FaUpload,
    FaDownload,
    FaCrown,
    FaFaceSmile,
    FaFaceMeh,
    FaFaceAngry,
    FaSkull,
    FaUserCheck,
    FaCaretDown,
    FaCaretUp,
    FaSort,
    FaGem,
    FaScroll,
    FaStar,
    FaUser
} from "react-icons/fa6";
import { Shop, ShopItem, ShopkeeperDialogue, GrantedStatusConfig, ItemImageLayout } from "../components/StoryManager/types";
import { useStoryData } from "../components/StoryManager/store";
import { LEGACY_THEMES, DEFAULT_SHOPKEEPER_DIALOGUE } from "../components/StoryManager/constants";
import {
    compressImageUnderLimit,
    pickShopScenarioSentence,
    ACTIVE_SHOP_STORAGE_KEY
} from "../components/StoryManager/storyUtils";
import { ImageCropper, CroppedImage, AdaptiveItemDetailHeader, DEFAULT_IMAGE_CROP, LightboxOverlay } from "../components/StoryManager/ImageCropper";
import { StorySelect, StorySelectOption } from "../components/StoryManager/StoryDropdown";
import {
    ItemRichTextRenderer,
    ItemRichTextEditor,
    stripRichTextFormatting
} from "../components/StoryManager/ItemRichText";
import { downloadFileFromString, playClickSound, playUiSound } from "../utils";

const SHOP_EVENT_CHANNEL = "com.yourname.character-sheet-extension/shop-events";
const META_ID = "com.yourname.character-sheet-extension/metadata";
const CURR_ID = "com.yourname.character-sheet-extension/currency";
const INV_ID = "com.yourname.character-sheet-extension/inventory";

interface TradeNotice {
    id: string;
    text: string;
}

type SortMode = "default" | "rarity" | "value" | "weight";
type KeeperMood = keyof ShopkeeperDialogue;

const RARITY_WEIGHT: Record<string, number> = {
    none: 0,
    common: 1,
    uncommon: 2,
    rare: 3,
    very_rare: 4,
    legendary: 5,
    artifact: 6
};

const RARITY_COLORS: Record<string, string> = {
    none: "text-white",
    common: "text-slate-300",
    uncommon: "text-emerald-400",
    rare: "text-sky-400",
    very_rare: "text-purple-400",
    legendary: "text-amber-400",
    artifact: "text-rose-500"
};

const RARITY_LABELS: Record<string, string> = {
    none: "一般",
    common: "普通",
    uncommon: "非凡",
    rare: "稀有",
    very_rare: "極稀有",
    legendary: "傳說",
    artifact: "神器"
};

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

const BUYBACK_OPTIONS: StorySelectOption[] = [
    { value: "0", label: "不收購" },
    { value: "0.25", label: "收購 x0.25" },
    { value: "0.5", label: "收購 x0.5" },
    { value: "0.75", label: "收購 x0.75" },
    { value: "0.8", label: "收購 x0.8" },
    { value: "1", label: "收購 x1.0" }
];

const SHOP_EFFECT_KIND_OPTIONS: StorySelectOption[] = [
    { value: "all_d20", label: "全部檢定 (d20)" },
    { value: "all_attacks", label: "全部攻擊命中" },
    { value: "melee_attack", label: "近戰攻擊命中" },
    { value: "ranged_attack", label: "遠程攻擊命中" },
    { value: "spell_attack", label: "法術攻擊命中" },
    { value: "damage", label: "全部傷害" },
    { value: "melee_damage", label: "近戰傷害" },
    { value: "ranged_damage", label: "遠程傷害" },
    { value: "all_saves", label: "全部豁免" },
    { value: "specific_save", label: "指定屬性豁免" },
    { value: "specific_check", label: "指定屬性檢定" },
    { value: "all_skills", label: "全部技能檢定" },
    { value: "specific_skill", label: "指定技能檢定" },
    { value: "initiative", label: "先攻檢定" }
];

const SHOP_ABILITY_OPTIONS: StorySelectOption[] = [
    { value: "str", label: "力量" },
    { value: "dex", label: "敏捷" },
    { value: "con", label: "體質" },
    { value: "int", label: "智力" },
    { value: "wis", label: "感知" },
    { value: "cha", label: "魅力" }
];

const SHOP_SKILL_OPTIONS: StorySelectOption[] = [
    { value: "athletics", label: "運動" },
    { value: "acrobatics", label: "體操" },
    { value: "sleightOfHand", label: "巧手" },
    { value: "stealth", label: "隱匿" },
    { value: "arcana", label: "奧秘" },
    { value: "history", label: "歷史" },
    { value: "investigation", label: "調查" },
    { value: "nature", label: "自然" },
    { value: "religion", label: "宗教" },
    { value: "animalHandling", label: "馴獸" },
    { value: "insight", label: "洞悉" },
    { value: "medicine", label: "醫療" },
    { value: "perception", label: "察覺" },
    { value: "survival", label: "生存" },
    { value: "deception", label: "欺瞞" },
    { value: "intimidation", label: "威嚇" },
    { value: "performance", label: "表演" },
    { value: "persuasion", label: "說服" }
];

const SHOP_ABILITY_MAP: Record<string, string> = Object.fromEntries(
    SHOP_ABILITY_OPTIONS.map(o => [o.value, o.label])
);
const SHOP_SKILL_MAP: Record<string, string> = Object.fromEntries(
    SHOP_SKILL_OPTIONS.map(o => [o.value, o.label])
);
const SHOP_EFFECT_KIND_MAP: Record<string, string> = Object.fromEntries(
    SHOP_EFFECT_KIND_OPTIONS.map(o => [o.value, o.label])
);

function resolveShopTargetLabel(target: string): string {
    if (SHOP_EFFECT_KIND_MAP[target]) return SHOP_EFFECT_KIND_MAP[target];
    if (target.startsWith("skill_")) return `${SHOP_SKILL_MAP[target.slice(6)] || target.slice(6)}檢定`;
    if (target.startsWith("save_")) return `${SHOP_ABILITY_MAP[target.slice(5)] || target.slice(5)}豁免`;
    if (target.startsWith("check_")) return `${SHOP_ABILITY_MAP[target.slice(6)] || target.slice(6)}檢定`;
    return target;
}

function formatGrantedStatusSummary(gs?: GrantedStatusConfig): string {
    if (!gs || !gs.name?.trim()) return "";
    const parts: string[] = [];
    const eff = gs.effects;
    if (Array.isArray(eff?.rollEffects)) {
        for (const rollEff of eff.rollEffects) {
            if (!rollEff?.target) continue;
            const tgt = resolveShopTargetLabel(rollEff.target);
            const mods: string[] = [];
            if (rollEff.flatBonus) mods.push(`${rollEff.flatBonus > 0 ? "+" : ""}${rollEff.flatBonus}`);
            if (rollEff.bonusDice?.trim()) mods.push(rollEff.bonusDice.trim());
            if (rollEff.rollMode === "advantage") mods.push("優勢");
            if (rollEff.rollMode === "disadvantage") mods.push("劣勢");
            if (mods.length > 0) parts.push(`${tgt} ${mods.join(" ")}`);
        }
    }
    if (eff?.tempHp && eff.tempHp > 0) parts.push(`臨時HP +${eff.tempHp}`);
    if (eff?.acMod) parts.push(`AC ${eff.acMod > 0 ? "+" : ""}${eff.acMod}`);
    if (eff?.speedMod) parts.push(`速度 ${eff.speedMod > 0 ? "+" : ""}${eff.speedMod}呎`);
    const durStr =
        gs.duration > 0
            ? gs.unit === "round"
                ? `${gs.duration}輪`
                : gs.duration >= 60 && gs.duration % 60 === 0
                ? `${gs.duration / 60}時`
                : `${gs.duration}分`
            : "常駐";
    return parts.length > 0 ? `${gs.name}（${parts.join("・")}｜${durStr}）` : `${gs.name}（${durStr}）`;
}

function playItemInspectSound() {
    playUiSound("/quest_check.mp3", 0.3, 120);
}

function playTradeSound(isSell = false) {
    playUiSound(isSell ? "/coin drop.mp3" : "/trade_success.mp3", 0.35, 250);
}

// Pick a shopkeeper dialogue line for the requested mood, avoiding immediate repetition
function pickShopkeeperLine(shop: Shop | undefined, mood: KeeperMood, prevLine?: string): string {
    const customList = (shop?.shopkeeperDialogue?.[mood] || []).filter(s => s.trim() !== "");
    const pool = customList.length > 0 ? customList : DEFAULT_SHOPKEEPER_DIALOGUE[mood];
    if (!pool || pool.length === 0) return "";
    if (pool.length === 1) return pool[0];
    const filtered = prevLine ? pool.filter(l => l !== prevLine) : pool;
    const candidates = filtered.length > 0 ? filtered : pool;
    return candidates[Math.floor(Math.random() * candidates.length)];
}

// Minimal borderless inline stepper to reduce visual capsule clutter
function InlineNumberInput({
    value,
    onChange,
    min = 0,
    max = 99999,
    fallbackValue = 0,
    widthClass = "w-16"
}: {
    value: number;
    onChange: (nextVal: number) => void;
    min?: number;
    max?: number;
    fallbackValue?: number;
    widthClass?: string;
}) {
    const [localStr, setLocalStr] = useState(value.toString());
    const [isFocused, setIsFocused] = useState(false);

    useEffect(() => {
        if (!isFocused) {
            setLocalStr(value.toString());
        }
    }, [value, isFocused]);

    const commitValue = (raw: string) => {
        const trimmed = raw.trim();
        if (trimmed === "" || isNaN(Number(trimmed))) {
            const restored = value !== undefined ? value : fallbackValue;
            setLocalStr(restored.toString());
            onChange(restored);
            return;
        }
        const parsed = Math.round(Number(trimmed));
        const clamped = Math.max(min, Math.min(max, parsed));
        setLocalStr(clamped.toString());
        if (clamped !== value) {
            onChange(clamped);
        }
    };

    const stepBy = (delta: number) => {
        playClickSound();
        const current = isNaN(Number(localStr)) ? value : Number(localStr);
        const clamped = Math.max(min, Math.min(max, Math.round(current + delta)));
        setLocalStr(clamped.toString());
        onChange(clamped);
    };

    return (
        <div
            className={`flex items-center justify-between bg-black/20 rounded-lg px-0.5 h-7 border border-current/10 ${widthClass}`}
        >
            <button
                type="button"
                onClick={() => stepBy(-1)}
                className="w-5 h-5 flex items-center justify-center font-bold opacity-65 hover:opacity-100 outline-none shrink-0"
            >
                -
            </button>
            <input
                type="text"
                inputMode="numeric"
                value={localStr}
                onFocus={(e) => {
                    setIsFocused(true);
                    e.target.select();
                }}
                onChange={(e) => {
                    const v = e.target.value;
                    if (v === "" || /^\d*$/.test(v)) {
                        setLocalStr(v);
                    }
                }}
                onBlur={() => {
                    setIsFocused(false);
                    commitValue(localStr);
                }}
                onKeyDown={(e) => {
                    if (e.key === "Enter") {
                        e.currentTarget.blur();
                    }
                }}
                className="w-full min-w-0 bg-transparent text-center text-xs font-black outline-none"
            />
            <button
                type="button"
                onClick={() => stepBy(1)}
                className="w-5 h-5 flex items-center justify-center font-bold opacity-65 hover:opacity-100 outline-none shrink-0"
            >
                +
            </button>
        </div>
    );
}

// Form field with left/right minus and plus buttons and direct typing
function FormNumberField({
    label,
    value,
    onChange,
    min = 0,
    step = 1,
    isInteger = false,
    textColorClass = "text-white"
}: {
    label: string;
    value: number;
    onChange: (val: number) => void;
    min?: number;
    step?: number;
    isInteger?: boolean;
    textColorClass?: string;
}) {
    const [localStr, setLocalStr] = useState(value.toString());
    const [isFocused, setIsFocused] = useState(false);

    useEffect(() => {
        if (!isFocused) {
            setLocalStr(value.toString());
        }
    }, [value, isFocused]);

    const commitValue = (raw: string) => {
        const trimmed = raw.trim();
        if (trimmed === "" || isNaN(Number(trimmed))) {
            const restored = value !== undefined && !isNaN(value) ? value : 0;
            setLocalStr(restored.toString());
            onChange(restored);
            return;
        }
        const num = parseFloat(trimmed);
        const finalVal = Math.max(min, isInteger ? Math.round(num) : Number(num.toFixed(2)));
        setLocalStr(finalVal.toString());
        onChange(finalVal);
    };

    const handleStep = (delta: number) => {
        playClickSound();
        const current = isNaN(parseFloat(localStr)) ? (value || 0) : parseFloat(localStr);
        const next = Math.max(min, isInteger ? Math.round(current + delta) : Number((current + delta).toFixed(2)));
        setLocalStr(next.toString());
        onChange(next);
    };

    return (
        <div className="flex flex-col bg-panel-base p-2 rounded-xl border border-transparent focus-within:border-panel-active shadow-inner">
            <span className="text-[10px] text-gray-400 font-bold text-center mb-1">{label}</span>
            <div className="flex items-center justify-between bg-panel-inactive/50 rounded-lg px-1 h-7">
                <button
                    type="button"
                    onClick={() => handleStep(-step)}
                    className="w-5 h-5 flex items-center justify-center text-gray-400 hover:text-white font-bold outline-none shrink-0"
                >
                    -
                </button>
                <input
                    type="text"
                    inputMode="decimal"
                    value={localStr}
                    onFocus={(e) => {
                        setIsFocused(true);
                        e.target.select();
                    }}
                    onChange={(e) => {
                        const v = e.target.value;
                        if (v === "" || /^\d*\.?\d*$/.test(v)) {
                            setLocalStr(v);
                        }
                    }}
                    onBlur={() => {
                        setIsFocused(false);
                        commitValue(localStr);
                    }}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") {
                            e.currentTarget.blur();
                        }
                    }}
                    className={`w-full min-w-0 bg-transparent text-center text-xs font-black outline-none ${textColorClass}`}
                />
                <button
                    type="button"
                    onClick={() => handleStep(step)}
                    className="w-5 h-5 flex items-center justify-center text-gray-400 hover:text-white font-bold outline-none shrink-0"
                >
                    +
                </button>
            </div>
        </div>
    );
}

// Read merged inventory items and filter out empty stubs without a valid name
function readTokenInventory(token: any): any[] {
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

interface PlayerTokenOption {
    id: string;
    name: string;
    avatarUrl: string;
}

// Filter scene tokens to only editable player characters with fallback to editable sheet tokens
function filterPlayerCharacterOptions(allItems: any[]): PlayerTokenOption[] {
    const editableSheetTokens: Array<PlayerTokenOption & { isPlayerCat: boolean }> = [];

    for (const item of allItems) {
        const rawMeta = (item.metadata || {}) as Record<string, any>;
        if (Object.keys(rawMeta).some(k => k.startsWith("eu.armindo.embers"))) continue;

        const sheetMeta = rawMeta[META_ID] as Record<string, any> | undefined;
        if (!sheetMeta || typeof sheetMeta !== "object") continue;

        const perm = String(sheetMeta.sheetPermission || "edit");
        if (perm !== "edit") continue;

        const rawCat = String(sheetMeta.sheetCategory || "").trim().toLowerCase();
        const isPlayerCat =
            rawCat === "player" ||
            rawCat === "pc" ||
            rawCat === "party" ||
            rawCat.includes("玩家") ||
            rawCat.includes("主角") ||
            rawCat.includes("小隊");

        editableSheetTokens.push({
            id: item.id,
            name: item.text?.plainText || item.name || "未命名角色",
            avatarUrl: item.image?.url || "",
            isPlayerCat
        });
    }

    const prioritized = editableSheetTokens.some(t => t.isPlayerCat)
        ? editableSheetTokens.filter(t => t.isPlayerCat)
        : editableSheetTokens;

    return prioritized.map(({ id, name, avatarUrl }) => ({ id, name, avatarUrl }));
}

export default function ShopModal() {
    const { shops, logs, isGM, saveShops } = useStoryData();
    const params = new URLSearchParams(window.location.search);
    const initialShopId =
        params.get("shopId") || localStorage.getItem(ACTIVE_SHOP_STORAGE_KEY) || "";

    const [obrReady, setObrReady] = useState(false);
    const [selectedShopId, setSelectedShopId] = useState<string>(initialShopId);
    const [shopSection, setShopSection] = useState<"items" | "boughtItems">("items");
    const [shopCategoryFilter, setShopCategoryFilter] = useState<string>("all");
    const [shopSortMode, setShopSortMode] = useState<SortMode>("default");
    const [shopSearch, setShopSearch] = useState<string>("");
    const [invCategoryFilter, setInvCategoryFilter] = useState<string>("all");
    const [invSortMode, setInvSortMode] = useState<SortMode>("default");
    const [isWalletExpanded, setIsWalletExpanded] = useState<boolean>(false);
    const [logModalOpen, setLogModalOpen] = useState<boolean>(false);

    const [availableTokens, setAvailableTokens] = useState<PlayerTokenOption[]>([]);
    const [activeTokenId, setActiveTokenId] = useState<string | null>(null);
    const [activeTokenName, setActiveTokenName] = useState<string>("");
    const [activeTokenAvatar, setActiveTokenAvatar] = useState<string>("");
    const [tokenCurrency, setTokenCurrency] = useState<{ cp: number; sp: number; ep: number; gp: number; pp: number }>({
        cp: 0,
        sp: 0,
        ep: 0,
        gp: 0,
        pp: 0
    });
    const [tokenInventory, setTokenInventory] = useState<any[]>([]);
    const [tokenMaxWeight, setTokenMaxWeight] = useState<number>(150);

    const [buyQuantities, setBuyQuantities] = useState<Record<string, number>>({});
    const [sellQuantities, setSellQuantities] = useState<Record<string, number>>({});
    const [processingIds, setProcessingIds] = useState<Record<string, boolean>>({});
    const [tradeNotices, setTradeNotices] = useState<TradeNotice[]>([]);
    const [scenarioSentence, setScenarioSentence] = useState<string>("正在挑選商品...");

    // Interactive shopkeeper dialogue banner state
    const [keeperLine, setKeeperLine] = useState<string>("");
    const [keeperMood, setKeeperMood] = useState<KeeperMood>("idle");
    const [keeperAnimKey, setKeeperAnimKey] = useState<number>(0);

    // Item detail modal & DM item editor modal with tabs
    const [inspectingItem, setInspectingItem] = useState<{
        item: any;
        displayPrice: number;
        sourceLabel: string;
    } | null>(null);
    const [lightboxImage, setLightboxImage] = useState<{ src: string; title?: string } | null>(null);
    const [itemEditorOpen, setItemEditorOpen] = useState(false);
    const [itemEditTab, setItemEditTab] = useState<"basic" | "image">("basic");
    const [editingListType, setEditingListType] = useState<"items" | "boughtItems">("items");
    const [editingItem, setEditingItem] = useState<ShopItem | null>(null);
    const [formItem, setFormItem] = useState<Partial<ShopItem>>({});
    const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);
    const [pendingImportItems, setPendingImportItems] = useState<{
        items: ShopItem[];
        section: "items" | "boughtItems";
    } | null>(null);

    const itemImageInputRef = useRef<HTMLInputElement | null>(null);
    const importItemsInputRef = useRef<HTMLInputElement | null>(null);
    const activeTokenIdRef = useRef<string | null>(null);
    const shopRef = useRef<Shop | undefined>(undefined);
    const keeperLineRef = useRef<string>("");
    const keeperMoodRef = useRef<KeeperMood>("idle");
    const keeperRevertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const shop: Shop | undefined =
        shops.find(s => s.id === selectedShopId) || shops.find(s => isGM || s.isVisible);

    useEffect(() => {
        activeTokenIdRef.current = activeTokenId;
    }, [activeTokenId]);

    useEffect(() => {
        shopRef.current = shop;
    }, [shop]);

    useEffect(() => {
        keeperLineRef.current = keeperLine;
    }, [keeperLine]);

    useEffect(() => {
        keeperMoodRef.current = keeperMood;
    }, [keeperMood]);

    const pushTradeNotice = (text: string) => {
        const id = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
        setTradeNotices(prev => [{ id, text }, ...prev].slice(0, 4));
        window.setTimeout(() => {
            setTradeNotices(prev => prev.filter(n => n.id !== id));
        }, 2600);
    };

    const triggerKeeperReaction = (mood: KeeperMood) => {
        const currentShop = shopRef.current;
        if (!currentShop) return;
        const nextLine = pickShopkeeperLine(currentShop, mood, keeperLineRef.current);
        setKeeperMood(mood);
        setKeeperLine(nextLine);
        setKeeperAnimKey(k => k + 1);

        if (keeperRevertTimerRef.current) {
            clearTimeout(keeperRevertTimerRef.current);
            keeperRevertTimerRef.current = null;
        }
        if (mood !== "idle") {
            keeperRevertTimerRef.current = setTimeout(() => {
                setKeeperMood("idle");
                setKeeperLine(pickShopkeeperLine(shopRef.current, "idle", keeperLineRef.current));
                setKeeperAnimKey(k => k + 1);
            }, 4600);
        }
    };

    const hasShopkeeper = Boolean(
        shop &&
            (shop.shopkeeperName?.trim() ||
                shop.shopkeeperAvatarUrl ||
                (shop.shopkeeperDialogue &&
                    Object.values(shop.shopkeeperDialogue).some(arr => arr && arr.length > 0)))
    );

    useEffect(() => {
        if (shop && !selectedShopId) {
            setSelectedShopId(shop.id);
        }
        if (shop) {
            setScenarioSentence(pickShopScenarioSentence(shop));
            setKeeperMood("idle");
            setKeeperLine(pickShopkeeperLine(shop, "idle"));
            setKeeperAnimKey(k => k + 1);
        }
    }, [shop?.id]);

    // Periodically rotate idle shopkeeper dialogue while browsing
    useEffect(() => {
        if (!hasShopkeeper) return;
        const timer = window.setInterval(() => {
            if (keeperMoodRef.current !== "idle") return;
            const next = pickShopkeeperLine(shopRef.current, "idle", keeperLineRef.current);
            if (next) {
                setKeeperLine(next);
                setKeeperAnimKey(k => k + 1);
            }
        }, 12000);
        return () => window.clearInterval(timer);
    }, [hasShopkeeper, shop?.id]);

    useEffect(() => {
        return () => {
            if (keeperRevertTimerRef.current) clearTimeout(keeperRevertTimerRef.current);
        };
    }, []);

    const syncFromTokenItem = (token: any) => {
        setActiveTokenId(token.id);
        setActiveTokenName(token.text?.plainText || token.name || "未命名角色");
        setActiveTokenAvatar(token.image?.url || "");
        const meta = (token.metadata?.[META_ID] as any) || {};
        const rawCurr = token.metadata?.[CURR_ID] || meta.currency || { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
        setTokenCurrency({
            cp: Number(rawCurr.cp) || 0,
            sp: Number(rawCurr.sp) || 0,
            ep: Number(rawCurr.ep) || 0,
            gp: Number(rawCurr.gp) || 0,
            pp: Number(rawCurr.pp) || 0
        });
        setTokenInventory(readTokenInventory(token));
        const str = meta.abilities?.str || 10;
        setTokenMaxWeight(str * 15);
    };

    const loadTokensAndSelection = async (preserveCurrent = true) => {
        if (!OBR.isReady) return;
        const allItems = await OBR.scene.items.getItems(
            i => (i.layer === "CHARACTER" || i.layer === "MOUNT") && i.type === "IMAGE"
        );
        const playerList = filterPlayerCharacterOptions(allItems);
        setAvailableTokens(playerList);

        const selection = await OBR.player.getSelection();
        if (selection && selection.length === 1) {
            const matched = allItems.find(
                i => i.id === selection[0] && playerList.some(p => p.id === i.id)
            );
            if (matched) {
                syncFromTokenItem(matched);
                return;
            }
        }

        if (preserveCurrent && activeTokenIdRef.current) {
            const current = allItems.find(
                i => i.id === activeTokenIdRef.current && playerList.some(p => p.id === i.id)
            );
            if (current) {
                syncFromTokenItem(current);
                return;
            }
        }

        if (playerList.length === 1) {
            const onlyOne = allItems.find(i => i.id === playerList[0].id);
            if (onlyOne) {
                syncFromTokenItem(onlyOne);
                return;
            }
        }

        setActiveTokenId(null);
        setActiveTokenName("");
        setActiveTokenAvatar("");
        setTokenInventory([]);
    };

    useEffect(() => {
        let unsubPlayer: (() => void) | null = null;
        let unsubScene: (() => void) | null = null;
        let unsubShopEvents: (() => void) | null = null;

        const setupOBR = async () => {
            setObrReady(true);
            await loadTokensAndSelection(false);

            unsubPlayer = OBR.player.onChange(() => {
                loadTokensAndSelection(true);
            });

            unsubScene = OBR.scene.items.onChange((items) => {
                const currentId = activeTokenIdRef.current;
                if (!currentId) return;
                const found = items.find(i => i.id === currentId);
                if (found) syncFromTokenItem(found);
            });

            unsubShopEvents = OBR.broadcast.onMessage(SHOP_EVENT_CHANNEL, async (msg: any) => {
                const data = msg.data;
                if (!data) return;
                const myConn = await OBR.player.getConnectionId();
                if (data.targetConnectionId && data.targetConnectionId !== myConn) return;

                if (data.type === "PURCHASE_RESPONSE" || data.type === "SELL_RESPONSE") {
                    if (data.success) {
                        const isSell = data.type === "SELL_RESPONSE";
                        playTradeSound(isSell);
                        triggerKeeperReaction(isSell ? "sell" : "buy");
                        const itemName =
                            data.itemName ||
                            data.item?.name ||
                            data.serviceItem?.name ||
                            "商品";
                        const qty = data.quantity || 1;
                        if (isSell) {
                            const totalRev = ((data.revenue || 0) * qty).toFixed(2);
                            pushTradeNotice(`已出售 ${itemName} x${qty}，獲得 ${totalRev} GP`);
                        } else {
                            const totalPaid = ((data.cost || 0) * qty).toFixed(2);
                            pushTradeNotice(`已購買 ${itemName} x${qty}，花費 ${totalPaid} GP`);
                        }
                        loadTokensAndSelection(true);
                    } else {
                        pushTradeNotice(data.message || "交易失敗");
                    }
                }
            });
        };

        if (OBR.isReady) {
            setupOBR();
        } else {
            OBR.onReady(() => {
                setupOBR();
            });
        }

        return () => {
            if (unsubPlayer) unsubPlayer();
            if (unsubScene) unsubScene();
            if (unsubShopEvents) unsubShopEvents();
        };
    }, []);

    const totalGP =
        tokenCurrency.cp / 100 +
        tokenCurrency.sp / 10 +
        tokenCurrency.ep / 2 +
        tokenCurrency.gp +
        tokenCurrency.pp * 10;

    const coinWeight =
        (tokenCurrency.cp + tokenCurrency.sp + tokenCurrency.ep + tokenCurrency.gp + tokenCurrency.pp) / 50;
    const itemsWeight = tokenInventory.reduce(
        (acc, item) => acc + (Number(item.weight) || 0) * (Number(item.quantity) || 0),
        0
    );
    const containersWeight = INVENTORY_CATEGORIES.reduce(
        (acc, cat) => (tokenInventory.some(i => i.category === cat.id) ? acc + cat.weight : acc),
        0
    );
    const currentTotalWeight = +(coinWeight + itemsWeight + containersWeight).toFixed(1);

    const warningLimit = tokenMaxWeight * 0.8;
    let weightColor = "text-emerald-400";
    let barColor = "bg-emerald-500";
    let weightWarning = "";
    if (currentTotalWeight > tokenMaxWeight) {
        weightColor = "text-red-500";
        barColor = "bg-red-500";
        weightWarning = "已超重";
    } else if (currentTotalWeight > warningLimit) {
        weightColor = "text-orange-400";
        barColor = "bg-orange-500";
        weightWarning = "負重沉重";
    }

    const getShopMultiplierIcon = (mult: number) => {
        if (mult <= 0.5) return <FaCrown className="text-yellow-400 w-3.5 h-3.5" title="物價狀態" />;
        if (mult < 1.0) return <FaFaceSmile className="text-emerald-400 w-3.5 h-3.5" title="物價狀態" />;
        if (mult === 1.0) return <FaFaceMeh className="text-gray-200 w-3.5 h-3.5" title="物價狀態" />;
        if (mult <= 1.5) return <FaFaceAngry className="text-orange-400 w-3.5 h-3.5" title="物價狀態" />;
        return <FaSkull className="text-red-400 w-3.5 h-3.5" title="物價狀態" />;
    };

    const nextSortMode = (prev: SortMode): SortMode => {
        if (prev === "default") return "rarity";
        if (prev === "rarity") return "value";
        if (prev === "value") return "weight";
        return "default";
    };

    const getSortButtonTitle = (mode: SortMode) => {
        if (mode === "rarity") return "目前排序：依稀有度";
        if (mode === "value") return "目前排序：依價值";
        if (mode === "weight") return "目前排序：依重量";
        return "目前排序：預設順序";
    };

    const renderSortIcon = (mode: SortMode) => {
        if (mode === "rarity") return <FaGem className="w-3.5 h-3.5" />;
        if (mode === "value") return <FaCoins className="w-3.5 h-3.5" />;
        if (mode === "weight") return <FaWeightHanging className="w-3.5 h-3.5" />;
        return <FaSort className="w-3.5 h-3.5" />;
    };

    const handleConsolidateCurrency = async () => {
        if (!activeTokenId) return;
        playClickSound();
        const totalCP = Math.round(
            (tokenCurrency.cp || 0) +
                (tokenCurrency.sp || 0) * 10 +
                (tokenCurrency.ep || 0) * 50 +
                (tokenCurrency.gp || 0) * 100 +
                (tokenCurrency.pp || 0) * 1000
        );
        const newGP = Math.floor(totalCP / 100);
        const rem = totalCP % 100;
        const newSP = Math.floor(rem / 10);
        const newCP = rem % 10;
        const nextCurr = { cp: newCP, sp: newSP, ep: 0, gp: newGP, pp: 0 };

        setTokenCurrency(nextCurr);
        await OBR.scene.items.updateItems([activeTokenId], (items) => {
            if (items.length === 0) return;
            items[0].metadata[CURR_ID] = nextCurr;
        });
    };

    const handleUpdateItemStock = (itemId: string, nextStock: number) => {
        if (!shop) return;
        saveShops(
            shops.map(s =>
                s.id === shop.id
                    ? {
                          ...s,
                          [shopSection]: (s[shopSection] || []).map((i: ShopItem) =>
                              i.id === itemId ? { ...i, quantity: Math.max(0, nextStock) } : i
                          )
                      }
                    : s
            )
        );
    };

    const handleToggleFeaturedItem = (itemId: string) => {
        if (!shop) return;
        playClickSound();
        saveShops(
            shops.map(s =>
                s.id === shop.id
                    ? {
                          ...s,
                          [shopSection]: (s[shopSection] || []).map((i: ShopItem) =>
                              i.id === itemId ? { ...i, isFeatured: !i.isFeatured } : i
                          )
                      }
                    : s
            )
        );
    };

    const handleBuyItem = (item: ShopItem, isBoughtItem: boolean) => {
        if (!shop || processingIds[item.id]) return;
        playClickSound();
        const qty = buyQuantities[item.id] || 1;
        if (item.quantity < qty) {
            pushTradeNotice(`庫存不足：${item.name}`);
            return;
        }
        if (!activeTokenId) {
            pushTradeNotice("請先於右側選擇要購物的角色");
            return;
        }

        const unitCost = isBoughtItem
            ? Number(item.cost.toFixed(2))
            : Number((item.cost * (shop.priceMultiplier || 1)).toFixed(2));
        const totalNeed = unitCost * qty;

        if (totalGP + 0.0001 < totalNeed) {
            pushTradeNotice(`餘額不足，需要 ${totalNeed.toFixed(2)} GP`);
            if (hasShopkeeper) triggerKeeperReaction("broke");
            return;
        }

        if (item.isService) {
            OBR.scene.items.getItems([activeTokenId]).then(async (items) => {
                if (items.length === 0) return;
                const token = items[0];
                const meta = (token.metadata[META_ID] as any) || {};
                const rawCurr = token.metadata[CURR_ID] || meta.currency || { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
                const totalCostCp = Math.round(unitCost * qty * 100);
                const currentTotalCp = Math.round(
                    (rawCurr.pp || 0) * 1000 +
                    (rawCurr.gp || 0) * 100 +
                    (rawCurr.ep || 0) * 50 +
                    (rawCurr.sp || 0) * 10 +
                    (rawCurr.cp || 0)
                );
                let remainingCp = Math.max(0, currentTotalCp - totalCostCp);
                const newGp = Math.floor(remainingCp / 100);
                remainingCp %= 100;
                const newSp = Math.floor(remainingCp / 10);
                const newCp = remainingCp % 10;
                const newCurr = { pp: 0, gp: newGp, ep: 0, sp: newSp, cp: newCp };

                await OBR.scene.items.updateItems([activeTokenId], (draft) => {
                    if (draft[0].metadata[CURR_ID] !== undefined) {
                        draft[0].metadata[CURR_ID] = newCurr;
                    } else {
                        draft[0].metadata[META_ID] = { ...meta, currency: newCurr };
                    }
                });
            });
        }

        setProcessingIds(prev => ({ ...prev, [item.id]: true }));
        OBR.broadcast.sendMessage(
            SHOP_EVENT_CHANNEL,
            {
                type: "PURCHASE_REQUEST",
                transactionId: Math.random().toString(36).substring(2, 9),
                shopId: shop.id,
                item,
                quantity: qty,
                cost: unitCost,
                targetTokenId: activeTokenId,
                isBoughtItem
            },
            { destination: "ALL" }
        );
        setBuyQuantities(prev => ({ ...prev, [item.id]: 1 }));
        setTimeout(() => setProcessingIds(prev => ({ ...prev, [item.id]: false })), 800);
    };

    const handleSellInventoryItem = (invItem: any) => {
        if (!shop || !activeTokenId || processingIds[invItem.id]) return;
        if (!invItem || typeof invItem.name !== "string" || !invItem.name.trim()) {
            pushTradeNotice("無效的物品資料，無法出售");
            return;
        }
        playClickSound();
        const buybackMult = Math.min(1, Math.max(0, shop.buybackMultiplier ?? 1));
        if (buybackMult <= 0) {
            pushTradeNotice("本店目前不收購物品");
            return;
        }
        const qty = Math.min(sellQuantities[invItem.id] || 1, invItem.quantity || 1);
        if (qty <= 0) return;

        const baseCost = Math.max(0, Number(invItem.cost) || 0);
        const unitSellPrice = Number((baseCost * buybackMult).toFixed(2));

        setProcessingIds(prev => ({ ...prev, [invItem.id]: true }));
        OBR.broadcast.sendMessage(
            SHOP_EVENT_CHANNEL,
            {
                type: "SELL_REQUEST",
                transactionId: Math.random().toString(36).substring(2, 9),
                shopId: shop.id,
                item: invItem,
                quantity: qty,
                price: unitSellPrice,
                targetTokenId: activeTokenId
            },
            { destination: "ALL" }
        );
        setSellQuantities(prev => ({ ...prev, [invItem.id]: 1 }));
        setTimeout(() => setProcessingIds(prev => ({ ...prev, [invItem.id]: false })), 800);
    };

    const handleSaveShopItem = () => {
        if (!shop || !formItem.name?.trim()) return;
        playClickSound();
        const gs = formItem.grantedStatus;
        const cleanGrantedStatus: GrantedStatusConfig | undefined =
            gs && gs.name && gs.name.trim()
                ? {
                      name: gs.name.trim(),
                      duration: Math.max(0, Math.round(Number(gs.duration) || 0)),
                      unit: gs.unit === "round" ? "round" : "minute",
                      tone: gs.tone || "buff",
                      description: gs.description?.trim() || "",
                      effects: gs.effects
                  }
                : undefined;

        const newItem: ShopItem = {
            id: editingItem?.id || Date.now().toString(36),
            name: formItem.name.trim(),
            description: formItem.description || "",
            imageUrl: formItem.imageUrl || "",
            imageCrop: formItem.imageCrop || { ...DEFAULT_IMAGE_CROP },
            imageLayout: formItem.imageLayout || "auto",
            weight: Number(formItem.weight) || 0,
            cost: Number(formItem.cost) || 0,
            rarity: formItem.rarity || "none",
            category: formItem.category || "backpack",
            quantity: Math.max(0, Math.round(Number(formItem.quantity) ?? 1)),
            isVisible: formItem.isVisible ?? true,
            isAttuned: Boolean(formItem.isAttuned),
            isService: Boolean(formItem.isService),
            isFeatured: Boolean(formItem.isFeatured),
            grantedStatus: cleanGrantedStatus
        };

        saveShops(
            shops.map(s => {
                if (s.id !== shop.id) return s;
                const list = editingListType === "boughtItems" ? s.boughtItems || [] : s.items || [];
                const updated = editingItem
                    ? list.map(i => (i.id === editingItem.id ? newItem : i))
                    : [...list, newItem];
                return { ...s, [editingListType]: updated };
            })
        );
        setItemEditorOpen(false);
    };

    const handleExportShopItems = () => {
        if (!shop) return;
        playClickSound();
        const targetList = shopSection === "boughtItems" ? shop.boughtItems || [] : shop.items || [];
        downloadFileFromString(JSON.stringify(targetList, null, 2), `${shop.name}_items.json`);
    };

    const applyShopItemsImport = (
        imported: ShopItem[],
        section: "items" | "boughtItems",
        mode: "replace" | "append"
    ) => {
        if (!shop) return;
        playClickSound();
        saveShops(
            shops.map(s => {
                if (s.id !== shop.id) return s;
                const nextList =
                    mode === "replace"
                        ? imported
                        : [...(s[section] || []), ...imported];
                return { ...s, [section]: nextList };
            })
        );
        const sectionLabel = section === "boughtItems" ? "二手收購" : "店內商品";
        pushTradeNotice(
            mode === "replace"
                ? `已覆蓋「${sectionLabel}」，共 ${imported.length} 項商品`
                : `已附加 ${imported.length} 項商品至「${sectionLabel}」`
        );
        setPendingImportItems(null);
    };

    const handleImportShopItems = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || !shop) return;
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const json = JSON.parse(event.target?.result as string);
                const rawList: any[] | null = Array.isArray(json)
                    ? json
                    : json && typeof json === "object"
                    ? shopSection === "boughtItems" && Array.isArray(json.boughtItems)
                        ? json.boughtItems
                        : Array.isArray(json.items)
                        ? json.items
                        : null
                    : null;

                if (!rawList) {
                    pushTradeNotice("找不到有效的商品陣列格式");
                    return;
                }

                // Ensure every imported item has a unique ID
                const usedIds = new Set<string>();
                const imported: ShopItem[] = rawList
                    .filter((raw: any) => raw && typeof raw === "object")
                    .map((raw: any) => {
                        let nextId =
                            typeof raw.id === "string" && raw.id.trim() && !usedIds.has(raw.id)
                                ? raw.id.trim()
                                : Date.now().toString(36) + Math.random().toString(36).substring(2, 7);
                        while (usedIds.has(nextId)) {
                            nextId = Date.now().toString(36) + Math.random().toString(36).substring(2, 7);
                        }
                        usedIds.add(nextId);

                        return {
                            id: nextId,
                            name: raw.name || "未命名商品",
                            description: raw.description || "",
                            imageUrl: raw.imageUrl || "",
                            imageCrop: raw.imageCrop || { ...DEFAULT_IMAGE_CROP },
                            imageLayout: raw.imageLayout || "auto",
                            weight: Number(raw.weight) || 0,
                            cost: Number(raw.cost) || 0,
                            rarity: raw.rarity || "none",
                            category: raw.category || "backpack",
                            quantity: Number(raw.quantity) ?? 1,
                            isVisible: raw.isVisible ?? true,
                            isAttuned: Boolean(raw.isAttuned),
                            isService: Boolean(raw.isService),
                            isFeatured: Boolean(raw.isFeatured),
                            grantedStatus: raw.grantedStatus || undefined
                        };
                    });

                const existingCount = (shop[shopSection] || []).length;
                if (existingCount === 0) {
                    applyShopItemsImport(imported, shopSection, "replace");
                } else {
                    setPendingImportItems({ items: imported, section: shopSection });
                }
            } catch (err) {
                pushTradeNotice("商品 JSON 匯入失敗");
            }
        };
        reader.readAsText(file);
        e.target.value = "";
    };

    const handlePickItemOBRAsset = async () => {
        try {
            const assets = await OBR.assets.downloadImages(false);
            if (assets && assets.length > 0 && assets[0].image?.url) {
                setFormItem(prev => ({
                    ...prev,
                    imageUrl: assets[0].image.url,
                    imageCrop: { ...DEFAULT_IMAGE_CROP }
                }));
            }
        } catch (e) {
            console.warn("Failed to pick item asset", e);
        }
    };

    const handleItemLocalImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const compressed = await compressImageUnderLimit(file, 10000, 420);
            setFormItem(prev => ({
                ...prev,
                imageUrl: compressed,
                imageCrop: { ...DEFAULT_IMAGE_CROP }
            }));
        } catch (err) {
            console.error("Failed to compress item image", err);
        } finally {
            e.target.value = "";
        }
    };

    if (!obrReady) {
        return (
            <div className="fixed inset-0 w-screen h-screen flex items-center justify-center bg-panel-base text-white overflow-hidden">
                <span className="text-sm font-bold text-gray-400">正在載入商店...</span>
            </div>
        );
    }

    if (!shop) {
        return (
            <div className="fixed inset-0 w-screen h-screen flex flex-col items-center justify-center bg-panel-base text-white p-6 overflow-hidden">
                <p className="text-sm font-bold text-gray-400 mb-4">找不到指定的商店或商店尚未公開</p>
                <button
                    onClick={() => OBR.modal.close("eu.armindo.embers/shop-modal")}
                    className="px-5 py-2 rounded-full text-xs font-bold bg-panel-active text-white"
                >
                    關閉視窗
                </button>
            </div>
        );
    }

    const themeObj = LEGACY_THEMES[shop.themeId || "panel"] || LEGACY_THEMES.panel;
    const isSecondHandSection = shopSection === "boughtItems";

    const activeShopList = (isSecondHandSection ? shop.boughtItems || [] : shop.items || [])
        .filter(i => isGM || i.isVisible !== false)
        .filter(i => (shopCategoryFilter === "all" ? true : i.category === shopCategoryFilter))
        .filter(i =>
            shopSearch.trim() === ""
                ? true
                : i.name.toLowerCase().includes(shopSearch.trim().toLowerCase()) ||
                  (i.description || "").toLowerCase().includes(shopSearch.trim().toLowerCase())
        )
        .slice()
        .sort((a, b) => {
            if (shopSortMode === "default") {
                const featDiff = (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0);
                if (featDiff !== 0) return featDiff;
                return 0;
            }
            if (shopSortMode === "rarity") {
                const diff = (RARITY_WEIGHT[b.rarity || "none"] || 0) - (RARITY_WEIGHT[a.rarity || "none"] || 0);
                if (diff !== 0) return diff;
            } else if (shopSortMode === "value") {
                const priceA = isSecondHandSection ? a.cost : a.cost * (shop.priceMultiplier || 1);
                const priceB = isSecondHandSection ? b.cost : b.cost * (shop.priceMultiplier || 1);
                if (priceB !== priceA) return priceB - priceA;
            } else if (shopSortMode === "weight") {
                const wA = Number(a.weight) || 0;
                const wB = Number(b.weight) || 0;
                if (wB !== wA) return wB - wA;
            }
            return 0;
        });

    const filteredInventory = tokenInventory
        .filter(i => (invCategoryFilter === "all" ? true : i.category === invCategoryFilter))
        .slice()
        .sort((a, b) => {
            if (invSortMode === "rarity") {
                const diff = (RARITY_WEIGHT[b.rarity || "none"] || 0) - (RARITY_WEIGHT[a.rarity || "none"] || 0);
                if (diff !== 0) return diff;
            } else if (invSortMode === "value") {
                const diff = (Number(b.cost) || 0) - (Number(a.cost) || 0);
                if (diff !== 0) return diff;
            } else if (invSortMode === "weight") {
                const wA = (Number(a.weight) || 0) * (Number(a.quantity) || 1);
                const wB = (Number(b.weight) || 0) * (Number(b.quantity) || 1);
                if (wB !== wA) return wB - wA;
            }
            return 0;
        });

    const categoryFilterOptions: StorySelectOption[] = [
        { value: "all", label: "所有分類" },
        ...INVENTORY_CATEGORIES.map(c => ({ value: c.id, label: c.name }))
    ];

    const invLocationOptions: StorySelectOption[] = [
        { value: "all", label: "全部位置" },
        ...INVENTORY_CATEGORIES.map(c => ({ value: c.id, label: c.name }))
    ];

    const raritySelectOptions: StorySelectOption[] = Object.entries(RARITY_LABELS).map(([k, v]) => ({
        value: k,
        label: `稀有度：${v}`,
        colorClass: RARITY_COLORS[k]
    }));

    const itemCatSelectOptions: StorySelectOption[] = INVENTORY_CATEGORIES.map(c => ({
        value: c.id,
        label: `分類：${c.name}`
    }));

    const playerSelectOptions: StorySelectOption[] = availableTokens.map(t => ({
        value: t.id,
        label: t.name,
        avatarUrl: t.avatarUrl
    }));

    const keeperMoodBorder =
        keeperMood === "buy"
            ? "border-emerald-400/60"
            : keeperMood === "sell"
            ? "border-amber-400/60"
            : keeperMood === "broke"
            ? "border-rose-400/60"
            : "border-white/20";

    return (
        <div
            style={{ backgroundColor: themeObj.bg, color: themeObj.text }}
            className="fixed inset-0 w-screen h-screen flex flex-col overflow-hidden font-sans select-none"
        >
            <input
                ref={itemImageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleItemLocalImageUpload}
            />
            <input
                ref={importItemsInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={handleImportShopItems}
            />

            {/* Stacking Trade Notifications */}
            {tradeNotices.length > 0 && (
                <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[350] flex flex-col items-center gap-1.5 pointer-events-none">
                    {tradeNotices.map(notice => (
                        <div
                            key={notice.id}
                            className="px-4 py-1.5 rounded-full bg-slate-200/95 text-slate-900 border border-white/80 shadow-lg text-xs font-black tracking-wide animate-in fade-in slide-in-from-top-2 duration-200"
                        >
                            {notice.text}
                        </div>
                    ))}
                </div>
            )}

            {/* Locked Top Shop Banner with Fixed-Height Interactive Shopkeeper Dialogue */}
            <div className="relative shrink-0 h-[104px] sm:h-[118px] flex items-center border-b border-current/15 overflow-hidden z-20">
                {shop.backgroundImageUrl && (
                    <div className="absolute inset-0">
                        <CroppedImage
                            src={shop.backgroundImageUrl}
                            alt={shop.name}
                            crop={shop.imageCrop}
                            containerClassName="w-full h-full"
                            imgClassName="brightness-110 contrast-105"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-black/15 pointer-events-none" />
                    </div>
                )}

                <div
                    className={`relative z-10 w-full px-4 sm:px-6 flex items-center justify-between gap-3 ${
                        shop.backgroundImageUrl ? "text-white" : ""
                    }`}
                >
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                            <h2 className="text-xl sm:text-2xl font-black tracking-wide truncate drop-shadow-md">
                                {shop.name}
                            </h2>
                            <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/35 border border-white/15 shrink-0">
                                {getShopMultiplierIcon(shop.priceMultiplier)}
                                {isGM && (
                                    <span className="text-[11px] font-bold text-white">
                                        x{shop.priceMultiplier}
                                    </span>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setLogModalOpen(true);
                                }}
                                title="檢視交易日誌"
                                className="p-1.5 rounded-lg bg-black/35 hover:bg-black/60 text-amber-300 transition-colors outline-none shrink-0"
                            >
                                <FaScroll className="w-3.5 h-3.5" />
                            </button>
                            {isGM && !shop.isVisible && (
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-rose-500/85 text-white shrink-0">
                                    打烊中
                                </span>
                            )}
                        </div>
                        {shop.description && (
                            <p className="text-xs sm:text-[13px] opacity-90 mt-1 line-clamp-1 drop-shadow-md font-medium">
                                {shop.description}
                            </p>
                        )}
                    </div>

                    {/* Fixed-Height Shopkeeper Bubble preventing header layout shifts */}
                    {hasShopkeeper && keeperLine && (
                        <div
                            onClick={() => {
                                playClickSound();
                                triggerKeeperReaction("idle");
                            }}
                            title="點擊更換店主對話"
                            className="hidden sm:flex items-center gap-3 shrink-0 cursor-pointer group/keeper"
                        >
                            <div
                                key={keeperAnimKey}
                                className={`shopkeeper-bubble-pop relative w-[250px] md:w-[320px] h-[64px] px-3.5 py-2 rounded-2xl bg-black/65 backdrop-blur-md border text-white shadow-xl flex flex-col justify-center ${keeperMoodBorder}`}
                            >
                                {shop.shopkeeperName && (
                                    <span className="block text-[11px] font-black text-amber-300 leading-none mb-1 truncate">
                                        {shop.shopkeeperName}
                                    </span>
                                )}
                                <p className="text-[13px] sm:text-sm font-bold leading-snug line-clamp-2 text-gray-100">
                                    「{keeperLine}」
                                </p>
                            </div>
                            <div className="w-12 h-12 sm:w-[54px] sm:h-[54px] rounded-full bg-panel-content border-2 border-white/30 group-hover/keeper:border-panel-active overflow-hidden flex items-center justify-center shrink-0 shadow-lg transition-colors">
                                {shop.shopkeeperAvatarUrl ? (
                                    <img
                                        src={shop.shopkeeperAvatarUrl}
                                        alt={shop.shopkeeperName || "店主"}
                                        className="w-full h-full object-cover"
                                    />
                                ) : (
                                    <FaUser className="w-5 h-5 text-gray-300" />
                                )}
                            </div>
                        </div>
                    )}

                    <button
                        onClick={() => OBR.modal.close("eu.armindo.embers/shop-modal")}
                        className="p-2 rounded-lg bg-black/35 hover:bg-black/65 text-white transition-colors outline-none shrink-0"
                        title="離開商店"
                    >
                        <FaXmark className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {/* Dual-Column De-Capsulized Trading Body */}
            <div className="flex-1 min-h-0 grid grid-cols-[1.38fr_1fr] divide-x divide-current/15 overflow-hidden">
                {/* Left Column: Flat Ledger Shop Counter */}
                <div className="h-full min-h-0 flex flex-col px-4 pt-3 pb-2 overflow-hidden">
                    {/* Underline Section Tabs & Borderless Filter Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-current/15 shrink-0">
                        <div className="flex items-center gap-4">
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setShopSection("items");
                                }}
                                className={`flex items-center gap-1.5 pb-1 text-xs font-black border-b-2 transition-colors outline-none ${
                                    shopSection === "items"
                                        ? "border-panel-active text-current opacity-100"
                                        : "border-transparent opacity-55 hover:opacity-90"
                                }`}
                            >
                                <FaStore className="w-3 h-3 text-panel-active" />
                                <span>店內商品</span>
                                <span className="text-[11px] font-mono opacity-75">
                                    {(shop.items || []).filter(i => isGM || i.isVisible !== false).length}
                                </span>
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setShopSection("boughtItems");
                                }}
                                className={`flex items-center gap-1.5 pb-1 text-xs font-black border-b-2 transition-colors outline-none ${
                                    shopSection === "boughtItems"
                                        ? "border-amber-400 text-amber-300 opacity-100"
                                        : "border-transparent opacity-55 hover:opacity-90"
                                }`}
                            >
                                <span>二手收購</span>
                                <span className="text-[11px] font-mono opacity-75">
                                    {(shop.boughtItems || []).filter(i => isGM || i.isVisible !== false).length}
                                </span>
                            </button>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap">
                            <div className="flex items-center border-b border-current/25 focus-within:border-panel-active px-1 py-0.5 transition-colors">
                                <FaMagnifyingGlass className="w-3 h-3 opacity-55 mr-1.5 shrink-0" />
                                <input
                                    type="text"
                                    value={shopSearch}
                                    onChange={(e) => setShopSearch(e.target.value)}
                                    placeholder="搜尋商品..."
                                    className="w-20 sm:w-24 bg-transparent text-xs font-bold outline-none placeholder:opacity-45"
                                />
                            </div>

                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setShopSortMode(nextSortMode);
                                }}
                                title={getSortButtonTitle(shopSortMode)}
                                className={`p-1.5 rounded-lg transition-colors outline-none shrink-0 ${
                                    shopSortMode === "default"
                                        ? "opacity-65 hover:opacity-100 hover:bg-white/10"
                                        : "bg-panel-active/25 text-[#d8b4fe]"
                                }`}
                            >
                                {renderSortIcon(shopSortMode)}
                            </button>

                            <StorySelect
                                value={shopCategoryFilter}
                                options={categoryFilterOptions}
                                onChange={setShopCategoryFilter}
                                variant="ghost"
                                fullWidth={false}
                                minMenuWidth={135}
                                alignRight={true}
                            />

                            {isGM && (
                                <div className="flex items-center gap-0.5 pl-1 border-l border-current/15">
                                    <button
                                        onClick={() => importItemsInputRef.current?.click()}
                                        title="匯入商品 JSON"
                                        className="p-1.5 rounded-lg opacity-65 hover:opacity-100 hover:bg-white/10 outline-none"
                                    >
                                        <FaUpload className="w-3 h-3" />
                                    </button>
                                    <button
                                        onClick={handleExportShopItems}
                                        title="匯出商品 JSON"
                                        className="p-1.5 rounded-lg opacity-65 hover:opacity-100 hover:bg-white/10 outline-none"
                                    >
                                        <FaDownload className="w-3 h-3" />
                                    </button>
                                    <button
                                        onClick={() => {
                                            playClickSound();
                                            setEditingListType(shopSection);
                                            setEditingItem(null);
                                            setItemEditTab("basic");
                                            setFormItem({
                                                name: "",
                                                description: "",
                                                imageUrl: "",
                                                imageCrop: { ...DEFAULT_IMAGE_CROP },
                                                rarity: "none",
                                                category: "backpack",
                                                quantity: 1,
                                                weight: 1,
                                                cost: 10,
                                                isVisible: true,
                                                isService: false,
                                                isFeatured: false
                                            });
                                            setItemEditorOpen(true);
                                        }}
                                        className="flex items-center gap-1 ml-1 px-2.5 py-1 rounded-full text-xs font-bold bg-panel-active text-white shadow-sm outline-none hover:brightness-110"
                                    >
                                        <FaCirclePlus className="w-3 h-3" /> 新增
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Flat Ledger Shop Items List */}
                    <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar divide-y divide-current/10 pr-1">
                        {activeShopList.length === 0 ? (
                            <div className="text-center py-16 opacity-55 text-xs font-bold">
                                目前此分區沒有符合條件的商品
                            </div>
                        ) : (
                            activeShopList.map(item => {
                                const finalPrice = isSecondHandSection
                                    ? Number(item.cost.toFixed(2))
                                    : Number((item.cost * (shop.priceMultiplier || 1)).toFixed(2));
                                const isSoldOut = item.quantity <= 0;
                                const qty = buyQuantities[item.id] || 1;

                                return (
                                    <div
                                        key={item.id}
                                        onClick={() => {
                                            playItemInspectSound();
                                            setInspectingItem({
                                                item,
                                                displayPrice: finalPrice,
                                                sourceLabel: isSecondHandSection ? "商店二手商品" : "商店販售商品"
                                            });
                                        }}
                                        className={`group relative flex items-center justify-between gap-3 py-2.5 pl-3 pr-2 hover:bg-black/15 cursor-pointer transition-colors ${
                                            isSoldOut && !isGM ? "opacity-45" : ""
                                        } ${item.isFeatured ? "bg-amber-400/[0.04]" : ""}`}
                                    >
                                        {item.isFeatured && (
                                            <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-full bg-amber-400/90 pointer-events-none" />
                                        )}
                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                                            {item.imageUrl && (
                                                <CroppedImage
                                                    src={item.imageUrl}
                                                    alt={item.name}
                                                    crop={item.imageCrop}
                                                    objectFit="contain"
                                                    containerClassName="w-10 h-10 sm:w-11 sm:h-11 shrink-0"
                                                />
                                            )}

                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    {item.isFeatured && (
                                                        <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-amber-400 shrink-0">
                                                            <FaStar className="w-2.5 h-2.5" /> 主打
                                                        </span>
                                                    )}
                                                    {isGM && item.isVisible === false && (
                                                        <span className="text-[10px] font-bold text-purple-300 opacity-85 shrink-0">
                                                            [隱藏]
                                                        </span>
                                                    )}
                                                    {item.isService && (
                                                        <span className="text-[10px] font-bold text-amber-300/90 shrink-0">
                                                            [服務]
                                                        </span>
                                                    )}
                                                    {item.grantedStatus?.name && (
                                                        <span className="text-[10px] font-bold text-[#c4b5fd] shrink-0">
                                                            [狀態:{item.grantedStatus.name}]
                                                        </span>
                                                    )}
                                                    <span
                                                        className={`font-bold text-sm sm:text-[15px] truncate ${
                                                            RARITY_COLORS[item.rarity || "none"]
                                                        }`}
                                                    >
                                                        {item.name}
                                                    </span>
                                                    {isSoldOut && (
                                                        <span className="text-[10px] font-bold text-rose-400 shrink-0">
                                                            售罄
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="flex items-center gap-2 text-xs font-bold opacity-80 mt-0.5">
                                                    <span className="text-amber-400">{finalPrice.toFixed(2)} GP</span>
                                                    <span className="opacity-35">•</span>
                                                    <span>{item.weight} lb</span>
                                                    <span className="opacity-35">•</span>
                                                    <span>庫存 {item.quantity}</span>
                                                </div>
                                                {item.description && (
                                                    <p className="text-xs opacity-65 line-clamp-1 mt-0.5">
                                                        {stripRichTextFormatting(item.description)}
                                                    </p>
                                                )}
                                            </div>
                                        </div>

                                        {/* Right Side Clean Controls */}
                                        <div
                                            onClick={(e) => e.stopPropagation()}
                                            className="flex items-center gap-1.5 shrink-0"
                                        >
                                            {isGM ? (
                                                <div className="flex flex-col items-end gap-1 shrink-0">
                                                    <InlineNumberInput
                                                        value={item.quantity}
                                                        min={0}
                                                        max={99999}
                                                        fallbackValue={item.quantity}
                                                        widthClass="w-[82px]"
                                                        onChange={(nextStock) =>
                                                            handleUpdateItemStock(item.id, nextStock)
                                                        }
                                                    />
                                                    <div className="flex items-center gap-0.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => handleToggleFeaturedItem(item.id)}
                                                            className={`p-1 rounded outline-none transition-colors ${
                                                                item.isFeatured
                                                                    ? "text-amber-400"
                                                                    : "opacity-45 hover:opacity-100"
                                                            }`}
                                                            title={item.isFeatured ? "取消招牌主打" : "設為招牌主打"}
                                                        >
                                                            <FaStar className="w-3 h-3" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                saveShops(
                                                                    shops.map(s =>
                                                                        s.id === shop.id
                                                                            ? {
                                                                                  ...s,
                                                                                  [shopSection]: (
                                                                                      s[shopSection] || []
                                                                                  ).map((i: ShopItem) =>
                                                                                      i.id === item.id
                                                                                          ? {
                                                                                                ...i,
                                                                                                isVisible:
                                                                                                    i.isVisible ===
                                                                                                    false
                                                                                            }
                                                                                          : i
                                                                                  )
                                                                              }
                                                                            : s
                                                                    )
                                                                )
                                                            }
                                                            className={`p-1 rounded outline-none transition-colors ${
                                                                item.isVisible !== false
                                                                    ? "text-panel-active"
                                                                    : "opacity-45 hover:opacity-100"
                                                            }`}
                                                            title="切換商品顯示"
                                                        >
                                                            {item.isVisible !== false ? (
                                                                <FaEye className="w-3 h-3" />
                                                            ) : (
                                                                <FaEyeSlash className="w-3 h-3" />
                                                            )}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingListType(shopSection);
                                                                setEditingItem(item);
                                                                setItemEditTab("basic");
                                                                setFormItem(item);
                                                                setItemEditorOpen(true);
                                                                playClickSound();
                                                            }}
                                                            className="p-1 rounded opacity-65 hover:opacity-100 outline-none"
                                                            title="編輯商品"
                                                        >
                                                            <FaPencil className="w-3 h-3" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                confirmDeleteItemId === item.id
                                                                    ? saveShops(
                                                                          shops.map(s =>
                                                                              s.id === shop.id
                                                                                  ? {
                                                                                        ...s,
                                                                                        [shopSection]: (
                                                                                            s[shopSection] || []
                                                                                        ).filter(
                                                                                            (i: ShopItem) =>
                                                                                                i.id !== item.id
                                                                                        )
                                                                                    }
                                                                                  : s
                                                                          )
                                                                      )
                                                                    : setConfirmDeleteItemId(item.id)
                                                            }
                                                            onMouseLeave={() => setConfirmDeleteItemId(null)}
                                                            className={`p-1 rounded outline-none ${
                                                                confirmDeleteItemId === item.id
                                                                    ? "text-rose-400"
                                                                    : "opacity-65 hover:text-rose-400 hover:opacity-100"
                                                            }`}
                                                            title="刪除商品"
                                                        >
                                                            {confirmDeleteItemId === item.id ? (
                                                                <FaXmark className="w-3 h-3" />
                                                            ) : (
                                                                <FaTrash className="w-3 h-3" />
                                                            )}
                                                        </button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <>
                                                    {!isSoldOut && (
                                                        <InlineNumberInput
                                                            value={qty}
                                                            min={1}
                                                            max={item.quantity}
                                                            fallbackValue={1}
                                                            widthClass="w-16"
                                                            onChange={(nextQty) =>
                                                                setBuyQuantities(p => ({
                                                                    ...p,
                                                                    [item.id]: nextQty
                                                                }))
                                                            }
                                                        />
                                                    )}
                                                    <button
                                                        disabled={isSoldOut || processingIds[item.id]}
                                                        onClick={() => handleBuyItem(item, isSecondHandSection)}
                                                        className={`px-3.5 py-1.5 rounded-full text-xs font-black outline-none transition-all ${
                                                            isSoldOut
                                                                ? "bg-black/20 opacity-40 cursor-not-allowed"
                                                                : processingIds[item.id]
                                                                ? "bg-gray-600 text-gray-300 cursor-wait"
                                                                : "bg-panel-active text-white shadow-sm hover:brightness-110"
                                                        }`}
                                                    >
                                                        {processingIds[item.id]
                                                            ? "處理中"
                                                            : isSecondHandSection
                                                            ? "回購"
                                                            : "購買"}
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* Right Column: Clean Character Header & Flat Backpack Ledger */}
                <div className="h-full min-h-0 flex flex-col px-4 pt-3 pb-2 bg-black/15 overflow-hidden">
                    {/* Flat Trader Selector Header */}
                    <div className="pb-2.5 mb-2 border-b border-current/15 shrink-0 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                                {activeTokenId && activeTokenAvatar ? (
                                    <img
                                        src={activeTokenAvatar}
                                        alt={activeTokenName}
                                        className="w-7 h-7 rounded-full object-cover border border-panel-active/65 shrink-0"
                                    />
                                ) : (
                                    <FaBagShopping className="w-4 h-4 text-[#bb99ff] shrink-0" />
                                )}
                                <span className="text-base font-black text-[#bb99ff] truncate">
                                    {activeTokenId ? activeTokenName : "尚未選取購物角色"}
                                </span>
                            </div>

                            <StorySelect
                                value={activeTokenId || ""}
                                options={playerSelectOptions}
                                placeholder="切換角色"
                                emptyText="場上尚無玩家角色"
                                variant="subtle"
                                fullWidth={false}
                                minMenuWidth={180}
                                alignRight={true}
                                onChange={async (id) => {
                                    if (!id) {
                                        setActiveTokenId(null);
                                        setActiveTokenName("");
                                        setActiveTokenAvatar("");
                                        setTokenInventory([]);
                                        return;
                                    }
                                    const items = await OBR.scene.items.getItems([id]);
                                    if (items.length > 0) syncFromTokenItem(items[0]);
                                }}
                            />
                        </div>

                        {activeTokenId && (
                            <p className="text-[13px] font-bold opacity-90 leading-snug">
                                {scenarioSentence}
                            </p>
                        )}
                    </div>

                    {!activeTokenId ? (
                        <div className="flex-1 min-h-0 flex flex-col items-center justify-center text-center p-6">
                            <FaUserCheck className="w-8 h-8 opacity-35 mb-3" />
                            <p className="text-sm font-black mb-1">請先設定選購角色</p>
                            <p className="text-xs opacity-65 leading-relaxed max-w-[230px]">
                                請由右上方選單選擇玩家角色，或直接在地圖上點選你的角色棋子。
                            </p>
                        </div>
                    ) : (
                        <>
                            {/* Minimal Collapsible Currency & Weight Strip */}
                            <div className="pb-2 mb-2 border-b border-current/15 shrink-0">
                                <div
                                    onClick={() => {
                                        playClickSound();
                                        setIsWalletExpanded(prev => !prev);
                                    }}
                                    className="py-1 flex items-center justify-between gap-2 cursor-pointer hover:opacity-100 transition-opacity"
                                >
                                    <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                                        <span className="flex items-center gap-1.5 text-xs font-black text-amber-400">
                                            <FaCoins className="w-3.5 h-3.5 shrink-0" />
                                            {totalGP.toFixed(2)} GP
                                        </span>
                                        <span className="opacity-25">|</span>
                                        <span className={`flex items-center gap-1.5 text-xs font-black ${weightColor}`}>
                                            <FaWeightHanging className="w-3.5 h-3.5 shrink-0" />
                                            {currentTotalWeight.toFixed(1)} / {tokenMaxWeight} lb
                                            {weightWarning && (
                                                <span className="text-[11px] ml-0.5">{weightWarning}</span>
                                            )}
                                        </span>
                                    </div>

                                    <span className="opacity-65 shrink-0">
                                        {isWalletExpanded ? (
                                            <FaCaretUp className="w-3.5 h-3.5" />
                                        ) : (
                                            <FaCaretDown className="w-3.5 h-3.5" />
                                        )}
                                    </span>
                                </div>

                                {isWalletExpanded && (
                                    <div className="pt-2 flex flex-col gap-2 animate-in fade-in duration-150">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11px] font-bold opacity-70">持有貨幣明細</span>
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleConsolidateCurrency();
                                                }}
                                                title="將零散貨幣自動換算整合為金幣"
                                                className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-black/25 hover:bg-black/45 text-[11px] font-bold outline-none transition-colors"
                                            >
                                                <FaArrowsRotate className="w-3 h-3 text-amber-300" /> 整合貨幣
                                            </button>
                                        </div>

                                        <div className="grid grid-cols-5 gap-1.5 text-center text-[11px] font-bold">
                                            <div className="bg-black/20 rounded-lg py-1">
                                                <span className="text-sky-300 block">PP</span>
                                                {tokenCurrency.pp}
                                            </div>
                                            <div className="bg-black/20 rounded-lg py-1">
                                                <span className="text-amber-400 block">GP</span>
                                                {tokenCurrency.gp}
                                            </div>
                                            <div className="bg-black/20 rounded-lg py-1">
                                                <span className="text-indigo-300 block">EP</span>
                                                {tokenCurrency.ep}
                                            </div>
                                            <div className="bg-black/20 rounded-lg py-1">
                                                <span className="text-slate-300 block">SP</span>
                                                {tokenCurrency.sp}
                                            </div>
                                            <div className="bg-black/20 rounded-lg py-1">
                                                <span className="text-orange-400 block">CP</span>
                                                {tokenCurrency.cp}
                                            </div>
                                        </div>

                                        <div>
                                            <div className="w-full h-1.5 bg-black/35 rounded-full overflow-hidden">
                                                <div
                                                    className={`h-full transition-all duration-500 ${barColor}`}
                                                    style={{
                                                        width: `${Math.min(
                                                            100,
                                                            (currentTotalWeight / tokenMaxWeight) * 100
                                                        )}%`
                                                    }}
                                                />
                                            </div>
                                            <div className="text-[10px] font-bold opacity-60 text-right mt-1">
                                                硬幣 {coinWeight.toFixed(1)} lb | 物品 {itemsWeight.toFixed(1)} lb | 容器 {containersWeight} lb
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Flat Inventory Filter & Buyback Bar */}
                            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-current/10 shrink-0">
                                <div className="flex items-center gap-2 min-w-0">
                                    <span className="text-xs font-bold opacity-80 shrink-0">
                                        行囊 {filteredInventory.length}
                                    </span>
                                    {isGM ? (
                                        <StorySelect
                                            value={String(shop.buybackMultiplier ?? 1)}
                                            options={BUYBACK_OPTIONS}
                                            variant="ghost"
                                            fullWidth={false}
                                            minMenuWidth={118}
                                            className="!text-amber-300 !py-0.5 !px-1.5"
                                            onChange={(val) => {
                                                const nextVal = Math.min(1, Math.max(0, Number(val)));
                                                saveShops(
                                                    shops.map(s =>
                                                        s.id === shop.id ? { ...s, buybackMultiplier: nextVal } : s
                                                    )
                                                );
                                            }}
                                        />
                                    ) : (
                                        <span className="text-[11px] font-bold text-amber-300/90 shrink-0">
                                            {(shop.buybackMultiplier ?? 1) <= 0
                                                ? "本店不收購"
                                                : `收購 x${shop.buybackMultiplier ?? 1}`}
                                        </span>
                                    )}
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setInvSortMode(nextSortMode);
                                        }}
                                        title={getSortButtonTitle(invSortMode)}
                                        className={`p-1.5 rounded-lg transition-colors outline-none ${
                                            invSortMode === "default"
                                                ? "opacity-65 hover:opacity-100 hover:bg-white/10"
                                                : "bg-panel-active/25 text-[#d8b4fe]"
                                        }`}
                                    >
                                        {renderSortIcon(invSortMode)}
                                    </button>
                                    <StorySelect
                                        value={invCategoryFilter}
                                        options={invLocationOptions}
                                        onChange={setInvCategoryFilter}
                                        variant="ghost"
                                        fullWidth={false}
                                        minMenuWidth={128}
                                        alignRight={true}
                                    />
                                </div>
                            </div>

                            {/* Flat Ledger Inventory List */}
                            <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar divide-y divide-current/10 pr-1">
                                {filteredInventory.length === 0 ? (
                                    <div className="text-center py-12 opacity-55 text-xs font-bold">
                                        行囊內目前沒有物品
                                    </div>
                                ) : (
                                    filteredInventory.map(invItem => {
                                        const sellQty = Math.min(
                                            sellQuantities[invItem.id] || 1,
                                            invItem.quantity || 1
                                        );
                                        const buybackMult = Math.min(1, Math.max(0, shop.buybackMultiplier ?? 1));
                                        const isBuybackDisabled = buybackMult <= 0;
                                        const unitSellPrice = Number(
                                            (Math.max(0, Number(invItem.cost) || 0) * buybackMult).toFixed(2)
                                        );
                                        const catObj = INVENTORY_CATEGORIES.find(c => c.id === invItem.category);

                                        return (
                                            <div
                                                key={invItem.id}
                                                onClick={() => {
                                                    playItemInspectSound();
                                                    setInspectingItem({
                                                        item: invItem,
                                                        displayPrice: unitSellPrice,
                                                        sourceLabel: `背包物品 | ${catObj?.name || "背包"}`
                                                    });
                                                }}
                                                className="flex items-center justify-between gap-2 py-2.5 px-1.5 hover:bg-black/15 cursor-pointer transition-colors"
                                            >
                                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                                    {invItem.imageUrl && (
                                                        <CroppedImage
                                                            src={invItem.imageUrl}
                                                            alt={invItem.name}
                                                            crop={invItem.imageCrop}
                                                            objectFit="contain"
                                                            containerClassName="w-9 h-9 shrink-0"
                                                        />
                                                    )}
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-1.5">
                                                            <span
                                                                className={`font-bold text-sm truncate ${
                                                                    RARITY_COLORS[invItem.rarity || "none"]
                                                                }`}
                                                            >
                                                                {invItem.name}
                                                            </span>
                                                            <span className="text-[11px] font-mono font-bold opacity-70 shrink-0">
                                                                x{invItem.quantity}
                                                            </span>
                                                        </div>
                                                        <div className="flex items-center gap-2 text-[11px] font-bold opacity-75 mt-0.5">
                                                            <span className="text-amber-400">
                                                                {isBuybackDisabled
                                                                    ? "不收購"
                                                                    : `${unitSellPrice.toFixed(2)} GP`}
                                                            </span>
                                                            <span className="opacity-35">•</span>
                                                            <span>{invItem.weight || 0} lb</span>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="flex items-center gap-1.5 shrink-0"
                                                >
                                                    {!isBuybackDisabled && invItem.quantity > 1 && (
                                                        <InlineNumberInput
                                                            value={sellQty}
                                                            min={1}
                                                            max={invItem.quantity}
                                                            fallbackValue={1}
                                                            widthClass="w-16"
                                                            onChange={(nextQty) =>
                                                                setSellQuantities(p => ({
                                                                    ...p,
                                                                    [invItem.id]: nextQty
                                                                }))
                                                            }
                                                        />
                                                    )}

                                                    <button
                                                        disabled={isBuybackDisabled || processingIds[invItem.id]}
                                                        onClick={() => handleSellInventoryItem(invItem)}
                                                        className={`px-3 py-1.5 rounded-full text-xs font-black outline-none transition-all ${
                                                            isBuybackDisabled
                                                                ? "bg-black/20 opacity-40 cursor-not-allowed"
                                                                : processingIds[invItem.id]
                                                                ? "bg-gray-600 text-gray-300 cursor-wait"
                                                                : "bg-amber-600 hover:bg-amber-500 text-white shadow-sm"
                                                        }`}
                                                    >
                                                        {isBuybackDisabled
                                                            ? "不收"
                                                            : processingIds[invItem.id]
                                                            ? "處理中"
                                                            : "出售"}
                                                    </button>
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>

            {/* Transaction Logs Modal */}
            {logModalOpen && (
                <div
                    onClick={() => setLogModalOpen(false)}
                    className="fixed inset-0 z-[300] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-150"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-[420px] h-[75vh] flex flex-col shadow-2xl rounded-2xl bg-panel-content text-white p-5 border border-panel-inactive animate-in zoom-in-95 duration-150"
                    >
                        <div className="flex items-center justify-between mb-3 shrink-0">
                            <div className="flex items-center gap-2">
                                <FaScroll className="w-4 h-4 text-amber-400" />
                                <h3 className="font-bold text-base">交易日誌</h3>
                            </div>
                            <button
                                onClick={() => setLogModalOpen(false)}
                                className="p-1 text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar flex flex-col gap-2 pr-0.5">
                            {logs.length === 0 ? (
                                <p className="text-xs text-gray-500 text-center my-auto font-bold">
                                    尚無任何交易紀錄
                                </p>
                            ) : (
                                logs.map(l => (
                                    <div
                                        key={l.id}
                                        className="bg-panel-base p-3 rounded-xl text-[13px] text-gray-200 shadow-sm border border-panel-inactive/60 flex flex-col gap-1"
                                    >
                                        <span className="text-[10px] font-bold text-amber-400">
                                            {new Date(l.time).toLocaleTimeString()}
                                        </span>
                                        <span className="leading-relaxed">{l.message}</span>
                                    </div>
                                ))
                            )}
                        </div>

                        <button
                            onClick={() => setLogModalOpen(false)}
                            className="mt-4 w-full py-2 rounded-full text-xs font-bold bg-panel-inactive text-white hover:bg-panel-active transition-colors outline-none shrink-0"
                        >
                            關閉日誌
                        </button>
                    </div>
                </div>
            )}

            {/* Item Detail Inspection Popup */}
            {inspectingItem && (
                <div
                    onClick={() => setInspectingItem(null)}
                    className="fixed inset-0 z-[250] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-150"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            backgroundColor: themeObj.bg,
                            color: themeObj.text,
                            borderColor: themeObj.border || "rgba(255,255,255,0.2)"
                        }}
                        className="w-full max-w-[430px] max-h-[84vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
                    >
                        <AdaptiveItemDetailHeader
                            imageUrl={inspectingItem.item.imageUrl}
                            imageLayout={inspectingItem.item.imageLayout || "auto"}
                            title={inspectingItem.item.name}
                            titleClassName={RARITY_COLORS[inspectingItem.item.rarity || "none"]}
                            sourceLabel={inspectingItem.sourceLabel}
                            onInspectImage={() => {
                                playItemInspectSound();
                                setLightboxImage({
                                    src: inspectingItem.item.imageUrl!,
                                    title: inspectingItem.item.name
                                });
                            }}
                            onClose={() => setInspectingItem(null)}
                            badges={
                                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                                    <span className={`px-2 py-0.5 rounded-full bg-black/25 ${RARITY_COLORS[inspectingItem.item.rarity || "none"]}`}>
                                        {RARITY_LABELS[inspectingItem.item.rarity || "none"]}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-black/25 text-amber-400">
                                        {inspectingItem.displayPrice.toFixed(2)} GP
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-black/25 opacity-85">
                                        {inspectingItem.item.weight || 0} lb
                                    </span>
                                    {inspectingItem.item.isAttuned && (
                                        <span className="px-2 py-0.5 rounded-full bg-panel-active/20 text-[#d8b4fe]">
                                            需同調
                                        </span>
                                    )}
                                    {inspectingItem.item.isService && (
                                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                                            無形服務
                                        </span>
                                    )}
                                </div>
                            }
                        />
                        <div className="p-5 overflow-y-auto editor-scrollbar flex-1 flex flex-col gap-3">
                            {inspectingItem.item.grantedStatus?.name && (
                                <div className="px-3 py-2 rounded-xl bg-panel-active/15 border border-panel-active/40 text-xs font-bold text-[#e9d5ff]">
                                    購買附加狀態：{formatGrantedStatusSummary(inspectingItem.item.grantedStatus)}
                                </div>
                            )}
                            <div className="opacity-95">
                                <ItemRichTextRenderer
                                    content={inspectingItem.item.description}
                                    emptyText="此物品尚無詳細說明。"
                                />
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* DM Add / Edit Shop Item Modal with Unified StorySelect */}
            {isGM && itemEditorOpen && (
                <div className="fixed inset-0 z-[260] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in">
                    <div className="w-full max-w-[400px] max-h-[90vh] flex flex-col rounded-2xl bg-panel-content text-white p-5 border border-panel-inactive shadow-2xl overflow-hidden">
                        <div className="flex items-center justify-between mb-3 shrink-0">
                            <h3 className="font-bold text-base">
                                {editingItem ? "編輯商品資訊" : "新增商店商品"}
                            </h3>
                            <button
                                onClick={() => setItemEditorOpen(false)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="flex bg-panel-base/90 rounded-2xl p-1 mb-3.5 shadow-inner shrink-0">
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setItemEditTab("basic");
                                }}
                                className={`flex-1 py-1.5 text-xs font-bold rounded-xl transition-all outline-none border ${
                                    itemEditTab === "basic"
                                        ? "bg-panel-inactive text-[#bb99ff] shadow-sm border-white/10"
                                        : "text-gray-400 hover:text-gray-200 border-transparent"
                                }`}
                            >
                                基本設定
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setItemEditTab("image");
                                }}
                                className={`flex-1 py-1.5 text-xs font-bold rounded-xl transition-all outline-none border ${
                                    itemEditTab === "image"
                                        ? "bg-panel-inactive text-[#bb99ff] shadow-sm border-white/10"
                                        : "text-gray-400 hover:text-gray-200 border-transparent"
                                }`}
                            >
                                商品圖片
                            </button>
                        </div>

                        <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar pr-0.5">
                            {itemEditTab === "basic" && (
                                <div className="flex flex-col gap-3 animate-in fade-in">
                                    <input
                                        autoFocus
                                        type="text"
                                        value={formItem.name || ""}
                                        onChange={(e) => setFormItem({ ...formItem, name: e.target.value })}
                                        placeholder="商品名稱"
                                        className={`w-full bg-panel-base text-sm font-bold rounded-xl p-2.5 outline-none border border-transparent focus:border-panel-active ${
                                            RARITY_COLORS[formItem.rarity || "none"]
                                        }`}
                                    />

                                    <div className="grid grid-cols-2 gap-2">
                                        <StorySelect
                                            value={formItem.rarity || "none"}
                                            options={raritySelectOptions}
                                            variant="subtle"
                                            minMenuWidth={150}
                                            onChange={(val) => setFormItem({ ...formItem, rarity: val })}
                                        />
                                        <StorySelect
                                            value={formItem.category || "backpack"}
                                            options={itemCatSelectOptions}
                                            variant="subtle"
                                            minMenuWidth={150}
                                            alignRight={true}
                                            onChange={(val) => setFormItem({ ...formItem, category: val })}
                                        />
                                    </div>

                                    <div className="grid grid-cols-3 gap-2">
                                        <FormNumberField
                                            label="庫存數量"
                                            value={formItem.quantity ?? 1}
                                            min={0}
                                            step={1}
                                            isInteger={true}
                                            onChange={(v) => setFormItem({ ...formItem, quantity: v })}
                                        />
                                        <FormNumberField
                                            label="單件重量 lb"
                                            value={formItem.weight ?? 0}
                                            min={0}
                                            step={0.1}
                                            onChange={(v) => setFormItem({ ...formItem, weight: v })}
                                        />
                                        <FormNumberField
                                            label="基礎原價 GP"
                                            value={formItem.cost ?? 0}
                                            min={0}
                                            step={0.5}
                                            textColorClass="text-amber-400"
                                            onChange={(v) => setFormItem({ ...formItem, cost: v })}
                                        />
                                    </div>

                                    <ItemRichTextEditor
                                        value={formItem.description || ""}
                                        onChange={(val) => setFormItem({ ...formItem, description: val })}
                                        placeholder="輸入商品詳細背景描述與效果..."
                                    />

                                    <div className="grid grid-cols-3 gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setFormItem({ ...formItem, isVisible: !(formItem.isVisible ?? true) })
                                            }
                                            className={`h-9 rounded-xl text-xs font-bold border outline-none transition-colors ${
                                                formItem.isVisible !== false
                                                    ? "bg-panel-active/20 border-panel-active text-[#d8b4fe]"
                                                    : "bg-panel-base border-transparent text-gray-400"
                                            }`}
                                        >
                                            {formItem.isVisible !== false ? "公開" : "隱藏"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setFormItem({ ...formItem, isService: !formItem.isService })}
                                            className={`h-9 rounded-xl text-xs font-bold border outline-none transition-colors ${
                                                formItem.isService
                                                    ? "bg-amber-500/20 border-amber-500 text-amber-300"
                                                    : "bg-panel-base border-transparent text-gray-400"
                                            }`}
                                        >
                                            {formItem.isService ? "無形服務" : "實體物品"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setFormItem({ ...formItem, isFeatured: !formItem.isFeatured })
                                            }
                                            className={`h-9 rounded-xl text-xs font-bold border outline-none transition-colors flex items-center justify-center gap-1 ${
                                                formItem.isFeatured
                                                    ? "bg-amber-400/20 border-amber-400 text-amber-300"
                                                    : "bg-panel-base border-transparent text-gray-400"
                                            }`}
                                        >
                                            <FaStar className="w-3 h-3" /> 主打
                                        </button>
                                    </div>

                                    {/* Timed Status / Buff Link for Buyer */}
                                    <div className="rounded-xl bg-panel-base/80 border border-panel-inactive/70 p-2.5 flex flex-col gap-2">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-[#d8b4fe]">購買附帶限時狀態</span>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    playClickSound();
                                                    if (formItem.grantedStatus) {
                                                        setFormItem({ ...formItem, grantedStatus: undefined });
                                                    } else {
                                                        setFormItem({
                                                            ...formItem,
                                                            grantedStatus: {
                                                                name: formItem.name?.trim() || "商店加成",
                                                                duration: 60,
                                                                unit: "minute",
                                                                tone: "buff",
                                                                effects: {
                                                                    rollEffects: [{ target: "all_d20", flatBonus: 0, rollMode: "none" }],
                                                                    tempHp: 0,
                                                                    acMod: 0
                                                                }
                                                            }
                                                        });
                                                    }
                                                }}
                                                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border outline-none ${
                                                    formItem.grantedStatus
                                                        ? "bg-panel-active/25 border-panel-active text-white"
                                                        : "bg-panel-inactive/60 border-transparent text-gray-400 hover:text-white"
                                                }`}
                                            >
                                                {formItem.grantedStatus ? "已啟用" : "未啟用"}
                                            </button>
                                        </div>

                                        {formItem.grantedStatus && (() => {
                                            const gs = formItem.grantedStatus;
                                            const eff = gs.effects || {};
                                            const rollList = Array.isArray(eff.rollEffects) ? eff.rollEffects : [];
                                            const patchGs = (patch: Partial<GrantedStatusConfig>) =>
                                                setFormItem({ ...formItem, grantedStatus: { ...gs, ...patch } });
                                            const updateRollList = (nextList: typeof rollList) =>
                                                patchGs({ effects: { ...eff, rollEffects: nextList } });

                                            return (
                                                <div className="flex flex-col gap-2 pt-1.5 border-t border-white/10">
                                                    <div className="flex items-center gap-1.5">
                                                        <input
                                                            type="text"
                                                            value={gs.name}
                                                            onChange={(e) => patchGs({ name: e.target.value })}
                                                            placeholder="狀態名稱"
                                                            className="flex-1 min-w-0 bg-panel-content text-xs font-bold text-white rounded-full px-3 py-1.5 outline-none border border-white/10 focus:border-panel-active"
                                                        />
                                                        <div className="flex items-center bg-panel-content rounded-full border border-white/10 overflow-hidden shrink-0">
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                value={gs.duration}
                                                                onChange={(e) => patchGs({ duration: Math.max(0, Number(e.target.value) || 0) })}
                                                                title="0 為常駐"
                                                                className="w-11 bg-transparent text-xs font-bold text-center text-white outline-none py-1.5"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => patchGs({ unit: gs.unit === "round" ? "minute" : "round" })}
                                                                className="px-2 py-1.5 text-[10px] font-bold bg-panel-inactive text-[#d8b4fe] shrink-0"
                                                            >
                                                                {gs.duration === 0 ? "常駐" : gs.unit === "round" ? "輪" : "分"}
                                                            </button>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => patchGs({ tone: gs.tone === "debuff" ? "buff" : "debuff" })}
                                                            className={`px-2.5 py-1.5 rounded-full text-[10px] font-bold shrink-0 outline-none ${
                                                                gs.tone === "debuff"
                                                                    ? "bg-rose-500/25 text-rose-300"
                                                                    : "bg-emerald-500/20 text-emerald-300"
                                                            }`}
                                                        >
                                                            {gs.tone === "debuff" ? "減益" : "增益"}
                                                        </button>
                                                    </div>

                                                    {/* Multi-rule granular roll modifiers matching Character Sheet Action design */}
                                                    <div className="flex flex-col gap-1.5">
                                                        {rollList.map((re, idx) => {
                                                            const isSkill = re.target.startsWith("skill_");
                                                            const isSave = re.target.startsWith("save_");
                                                            const isCheck = re.target.startsWith("check_");
                                                            const kindVal = isSkill
                                                                ? "specific_skill"
                                                                : isSave
                                                                ? "specific_save"
                                                                : isCheck
                                                                ? "specific_check"
                                                                : re.target || "all_d20";
                                                            const subVal = isSkill
                                                                ? re.target.slice(6)
                                                                : isSave
                                                                ? re.target.slice(5)
                                                                : isCheck
                                                                ? re.target.slice(6)
                                                                : "";
                                                            const isDamage =
                                                                kindVal === "damage" ||
                                                                kindVal === "melee_damage" ||
                                                                kindVal === "ranged_damage";
                                                            const nextMode: "none" | "advantage" | "disadvantage" =
                                                                (re.rollMode || "none") === "none"
                                                                    ? "advantage"
                                                                    : re.rollMode === "advantage"
                                                                    ? "disadvantage"
                                                                    : "none";

                                                            return (
                                                                <div
                                                                    key={idx}
                                                                    className="p-2 rounded-2xl bg-panel-content/90 border border-white/10 flex flex-col gap-1.5"
                                                                >
                                                                    <div className="flex items-center gap-1.5">
                                                                        <div className="flex-1 min-w-0">
                                                                            <StorySelect
                                                                                value={kindVal}
                                                                                options={SHOP_EFFECT_KIND_OPTIONS}
                                                                                variant="subtle"
                                                                                minMenuWidth={155}
                                                                                onChange={(val) => {
                                                                                    const nextTarget =
                                                                                        val === "specific_skill"
                                                                                            ? "skill_perception"
                                                                                            : val === "specific_save"
                                                                                            ? "save_dex"
                                                                                            : val === "specific_check"
                                                                                            ? "check_str"
                                                                                            : val;
                                                                                    updateRollList(
                                                                                        rollList.map((x, i) =>
                                                                                            i === idx ? { ...x, target: nextTarget } : x
                                                                                        )
                                                                                    );
                                                                                }}
                                                                            />
                                                                        </div>
                                                                        <input
                                                                            type="number"
                                                                            placeholder="加值"
                                                                            value={re.flatBonus || ""}
                                                                            onChange={(e) =>
                                                                                updateRollList(
                                                                                    rollList.map((x, i) =>
                                                                                        i === idx
                                                                                            ? { ...x, flatBonus: Number(e.target.value) || 0 }
                                                                                            : x
                                                                                    )
                                                                                )
                                                                            }
                                                                            className="w-12 h-7 rounded-full bg-panel-base text-center text-xs font-bold text-white outline-none"
                                                                        />
                                                                        <input
                                                                            type="text"
                                                                            placeholder="1d4"
                                                                            value={re.bonusDice || ""}
                                                                            onChange={(e) =>
                                                                                updateRollList(
                                                                                    rollList.map((x, i) =>
                                                                                        i === idx ? { ...x, bonusDice: e.target.value } : x
                                                                                    )
                                                                                )
                                                                            }
                                                                            className="w-14 h-7 rounded-full bg-panel-base text-center text-[11px] font-bold text-[#d8b4fe] outline-none"
                                                                        />
                                                                        {!isDamage && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() =>
                                                                                    updateRollList(
                                                                                        rollList.map((x, i) =>
                                                                                            i === idx ? { ...x, rollMode: nextMode } : x
                                                                                        )
                                                                                    )
                                                                                }
                                                                                className={`w-7 h-7 rounded-full text-[11px] font-black shrink-0 outline-none ${
                                                                                    re.rollMode === "advantage"
                                                                                        ? "bg-emerald-500/25 text-emerald-300"
                                                                                        : re.rollMode === "disadvantage"
                                                                                        ? "bg-rose-500/25 text-rose-300"
                                                                                        : "bg-panel-base text-gray-300"
                                                                                }`}
                                                                            >
                                                                                {re.rollMode === "advantage"
                                                                                    ? "優"
                                                                                    : re.rollMode === "disadvantage"
                                                                                    ? "劣"
                                                                                    : "無"}
                                                                            </button>
                                                                        )}
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => updateRollList(rollList.filter((_, i) => i !== idx))}
                                                                            className="p-1 text-gray-400 hover:text-rose-400 outline-none shrink-0"
                                                                        >
                                                                            <FaTrash className="w-3 h-3" />
                                                                        </button>
                                                                    </div>

                                                                    {isSkill && (
                                                                        <StorySelect
                                                                            value={subVal || "perception"}
                                                                            options={SHOP_SKILL_OPTIONS}
                                                                            variant="subtle"
                                                                            minMenuWidth={140}
                                                                            onChange={(sk) =>
                                                                                updateRollList(
                                                                                    rollList.map((x, i) =>
                                                                                        i === idx ? { ...x, target: `skill_${sk}` } : x
                                                                                    )
                                                                                )
                                                                            }
                                                                        />
                                                                    )}

                                                                    {(isSave || isCheck) && (
                                                                        <StorySelect
                                                                            value={subVal || "dex"}
                                                                            options={SHOP_ABILITY_OPTIONS}
                                                                            variant="subtle"
                                                                            minMenuWidth={120}
                                                                            onChange={(ab) =>
                                                                                updateRollList(
                                                                                    rollList.map((x, i) =>
                                                                                        i === idx
                                                                                            ? {
                                                                                                  ...x,
                                                                                                  target: isSave ? `save_${ab}` : `check_${ab}`
                                                                                              }
                                                                                            : x
                                                                                    )
                                                                                )
                                                                            }
                                                                        />
                                                                    )}
                                                                </div>
                                                            );
                                                        })}

                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                playClickSound();
                                                                updateRollList([
                                                                    ...rollList,
                                                                    { target: "skill_perception", flatBonus: 1, bonusDice: "", rollMode: "none" }
                                                                ]);
                                                            }}
                                                            className="w-full py-1.5 rounded-full border border-dashed border-[#bb99ff]/45 text-[11px] font-bold text-[#d8b4fe] hover:bg-[#bb99ff]/15 outline-none transition-colors"
                                                        >
                                                            + 新增檢定／攻擊／技能加成
                                                        </button>
                                                    </div>

                                                    <div className="grid grid-cols-3 gap-1.5">
                                                        <label className="flex flex-col bg-panel-content rounded-xl px-2 py-1">
                                                            <span className="text-[9px] text-gray-400 font-bold">臨時HP</span>
                                                            <input
                                                                type="number"
                                                                min={0}
                                                                value={eff.tempHp ?? 0}
                                                                onChange={(e) =>
                                                                    patchGs({ effects: { ...eff, tempHp: Math.max(0, Number(e.target.value) || 0) } })
                                                                }
                                                                className="bg-transparent text-xs font-bold text-amber-300 outline-none"
                                                            />
                                                        </label>
                                                        <label className="flex flex-col bg-panel-content rounded-xl px-2 py-1">
                                                            <span className="text-[9px] text-gray-400 font-bold">AC調整</span>
                                                            <input
                                                                type="number"
                                                                value={eff.acMod ?? 0}
                                                                onChange={(e) =>
                                                                    patchGs({ effects: { ...eff, acMod: Number(e.target.value) || 0 } })
                                                                }
                                                                className="bg-transparent text-xs font-bold text-emerald-300 outline-none"
                                                            />
                                                        </label>
                                                        <label className="flex flex-col bg-panel-content rounded-xl px-2 py-1">
                                                            <span className="text-[9px] text-gray-400 font-bold">速度(呎)</span>
                                                            <input
                                                                type="number"
                                                                step={5}
                                                                value={eff.speedMod ?? 0}
                                                                onChange={(e) =>
                                                                    patchGs({ effects: { ...eff, speedMod: Number(e.target.value) || 0 } })
                                                                }
                                                                className="bg-transparent text-xs font-bold text-sky-300 outline-none"
                                                            />
                                                        </label>
                                                    </div>
                                                </div>
                                            );
                                        })()}
                                    </div>
                                </div>
                            )}

                            {itemEditTab === "image" && (
                                <div className="flex flex-col gap-3 animate-in fade-in">
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={handlePickItemOBRAsset}
                                            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-panel-base hover:bg-panel-inactive text-xs font-bold text-gray-200 outline-none border border-panel-inactive transition-colors"
                                        >
                                            <FaCloudArrowUp className="w-4 h-4 text-panel-active" /> 圖庫選圖
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => itemImageInputRef.current?.click()}
                                            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-panel-base hover:bg-panel-inactive text-xs font-bold text-gray-200 outline-none border border-panel-inactive transition-colors"
                                        >
                                            <FaImage className="w-4 h-4 text-amber-400" /> 本機上傳
                                        </button>
                                        {formItem.imageUrl && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setFormItem({
                                                        ...formItem,
                                                        imageUrl: "",
                                                        imageCrop: { ...DEFAULT_IMAGE_CROP }
                                                    })
                                                }
                                                className="px-3 py-2.5 rounded-xl bg-panel-base text-xs font-bold text-red-400 hover:text-red-300 outline-none border border-panel-inactive"
                                            >
                                                移除
                                            </button>
                                        )}
                                    </div>

                                    {formItem.imageUrl ? (
                                        <>
                                            <div className="grid grid-cols-3 gap-1 bg-panel-base p-1 rounded-xl">
                                                {(
                                                    [
                                                        { id: "auto", label: "自動判斷" },
                                                        { id: "icon", label: "左側圖示" },
                                                        { id: "banner", label: "完整預覽" }
                                                    ] as Array<{ id: ItemImageLayout; label: string }>
                                                ).map(opt => (
                                                    <button
                                                        key={opt.id}
                                                        type="button"
                                                        onClick={() =>
                                                            setFormItem({ ...formItem, imageLayout: opt.id })
                                                        }
                                                        className={`py-1 rounded-lg text-[11px] font-bold outline-none transition-colors ${
                                                            (formItem.imageLayout || "auto") === opt.id
                                                                ? "bg-panel-active text-white"
                                                                : "text-gray-400 hover:text-white"
                                                        }`}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                ))}
                                            </div>
                                            <ImageCropper
                                                src={formItem.imageUrl}
                                                crop={formItem.imageCrop}
                                                aspectClassName="h-44"
                                                onChange={(nextCrop) =>
                                                    setFormItem({ ...formItem, imageCrop: nextCrop })
                                                }
                                            />
                                        </>
                                    ) : (
                                        <div className="w-full h-48 rounded-xl bg-panel-base border border-dashed border-panel-inactive flex flex-col items-center justify-center text-gray-500 text-xs font-bold gap-2">
                                            <FaImage className="w-6 h-6 opacity-40" />
                                            <span>尚未設定商品展示圖片</span>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        <div className="flex justify-end gap-2 mt-4 pt-3 border-t border-panel-base shrink-0">
                            <button
                                onClick={() => setItemEditorOpen(false)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                onClick={handleSaveShopItem}
                                disabled={!formItem.name?.trim()}
                                className="px-5 py-1.5 rounded-full text-xs font-bold bg-panel-active text-white outline-none disabled:opacity-50"
                            >
                                儲存商品
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Import Mode Confirmation Modal */}
            {isGM && pendingImportItems && (
                <div
                    onClick={() => setPendingImportItems(null)}
                    className="fixed inset-0 z-[280] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-150"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-[360px] flex flex-col rounded-2xl bg-panel-content text-white p-5 border border-panel-inactive shadow-2xl gap-3 animate-in zoom-in-95 duration-150"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="font-bold text-base">選擇商品匯入方式</h3>
                            <button
                                type="button"
                                onClick={() => setPendingImportItems(null)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <p className="text-xs text-gray-300 leading-relaxed">
                            即將匯入 <span className="text-amber-300 font-black">{pendingImportItems.items.length}</span> 項商品至「
                            {pendingImportItems.section === "boughtItems" ? "二手收購" : "店內商品"}
                            」，目前此分區已有{" "}
                            <span className="text-white font-black">
                                {(shop[pendingImportItems.section] || []).length}
                            </span>{" "}
                            項商品。
                        </p>

                        <div className="flex flex-col gap-2 mt-1">
                            <button
                                type="button"
                                onClick={() =>
                                    applyShopItemsImport(
                                        pendingImportItems.items,
                                        pendingImportItems.section,
                                        "replace"
                                    )
                                }
                                className="w-full py-2.5 px-3 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-500 text-white transition-colors outline-none"
                            >
                                清空目前分區並全部覆蓋
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    applyShopItemsImport(
                                        pendingImportItems.items,
                                        pendingImportItems.section,
                                        "append"
                                    )
                                }
                                className="w-full py-2.5 px-3 rounded-xl text-xs font-black bg-panel-active hover:brightness-110 text-white transition-all outline-none"
                            >
                                保留原有項目並附加匯入
                            </button>
                            <button
                                type="button"
                                onClick={() => setPendingImportItems(null)}
                                className="w-full py-2 rounded-xl text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                        </div>
                    </div>
                </div>
            )}

            <LightboxOverlay
                src={lightboxImage?.src || null}
                title={lightboxImage?.title}
                onClose={() => setLightboxImage(null)}
            />
        </div>
    );
}