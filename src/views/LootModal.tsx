// src/views/LootModal.tsx
import { useState, useEffect, useRef } from "react";
import OBR from "@owlbear-rodeo/sdk";
import LZString from "lz-string";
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
    FaCompass,
    FaBagShopping,
    FaMagnifyingGlass,
    FaUpload,
    FaDownload,
    FaUserCheck,
    FaCaretDown,
    FaCaretUp,
    FaSort,
    FaGem,
    FaScroll,
    FaDiceD20,
    FaUnlock,
    FaLock,
    FaRightLeft,
    FaHandHoldingHeart,
    FaStore,
    FaMap,
    FaLocationDot
} from "react-icons/fa6";
import { LootSource, LootItem, LootMapPin } from "../components/StoryManager/types";
import { useStoryData } from "../components/StoryManager/store";
import {
    LEGACY_THEMES,
    LOOT_PIN_ICONS,
    LOOT_PIN_COLORS,
    LOOT_PIN_REVEAL_RADII
} from "../components/StoryManager/constants";
import { compressImageFile, compressImageUnderLimit } from "../components/StoryManager/ShopTab";
import {
    pickLootScenarioSentence,
    ACTIVE_LOOT_STORAGE_KEY,
    getLootSeenTimestamp,
    markLootRevealsSeen
} from "../components/StoryManager/LootTab";
import {
    ImageCropper,
    CroppedImage,
    DEFAULT_IMAGE_CROP,
    LightboxOverlay
} from "../components/StoryManager/ImageCropper";
import { StorySelect, StorySelectOption } from "../components/StoryManager/StoryDropdown";
import LootMapCanvas, { LootPinIcon } from "../components/StoryManager/LootMapCanvas";
import {
    ItemRichTextRenderer,
    ItemRichTextEditor,
    stripRichTextFormatting
} from "../components/StoryManager/ItemRichText";
import { downloadFileFromString } from "../utils";

const SHOP_EVENT_CHANNEL = "com.yourname.character-sheet-extension/shop-events";
const SYNC_CHANNEL = "eu.armindo.embers/story-sync";
const META_ID = "com.yourname.character-sheet-extension/metadata";
const CURR_ID = "com.yourname.character-sheet-extension/currency";
const INV_ID = "com.yourname.character-sheet-extension/inventory";

interface TradeNotice {
    id: string;
    text: string;
}

type SortMode = "default" | "rarity" | "value" | "weight";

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

const processedLootTxIds = new Set<string>();

function playClickSound() {
    try {
        const audio = new Audio("/click.mp3");
        audio.volume = 0.15;
        audio.play().catch(() => {});
    } catch (e) {}
}

function playItemInspectSound() {
    try {
        const audio = new Audio("/quest_check.mp3");
        audio.volume = 0.3;
        audio.play().catch(() => {});
    } catch (e) {}
}

let lastLootTakeSoundTime = 0;
function playLootTakeSound() {
    const now = Date.now();
    if (now - lastLootTakeSoundTime < 220) return;
    lastLootTakeSoundTime = now;
    try {
        const audio = new Audio("/loot_take.mp3");
        audio.volume = 0.32;
        audio.play().catch(() => {});
    } catch (e) {}
}

let lastCoinSoundTime = 0;
function playCoinDropSound() {
    const now = Date.now();
    if (now - lastCoinSoundTime < 220) return;
    lastCoinSoundTime = now;
    try {
        const audio = new Audio("/coin drop.mp3");
        audio.volume = 0.35;
        audio.play().catch(() => {});
    } catch (e) {}
}

// Minimal inline numeric stepper without heavy capsule chrome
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

// Form field with minus/plus buttons and direct input
function FormNumberField({
    label,
    value,
    onChange,
    min = 0,
    step = 1,
    isInteger = false,
    disabled = false,
    textColorClass = "text-white"
}: {
    label: string;
    value: number;
    onChange: (val: number) => void;
    min?: number;
    step?: number;
    isInteger?: boolean;
    disabled?: boolean;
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
        if (disabled) return;
        playClickSound();
        const current = isNaN(parseFloat(localStr)) ? (value || 0) : parseFloat(localStr);
        const next = Math.max(min, isInteger ? Math.round(current + delta) : Number((current + delta).toFixed(2)));
        setLocalStr(next.toString());
        onChange(next);
    };

    return (
        <div
            className={`flex flex-col bg-panel-base p-2 rounded-xl border border-transparent focus-within:border-panel-active shadow-inner ${
                disabled ? "opacity-45 pointer-events-none" : ""
            }`}
        >
            <span className="text-[10px] text-gray-400 font-bold text-center mb-1">{label}</span>
            <div className="flex items-center justify-between bg-panel-inactive/50 rounded-lg px-1 h-7">
                <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleStep(-step)}
                    className="w-5 h-5 flex items-center justify-center text-gray-400 hover:text-white font-bold outline-none shrink-0"
                >
                    -
                </button>
                <input
                    type="text"
                    inputMode="decimal"
                    disabled={disabled}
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
                    disabled={disabled}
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

export default function LootModal() {
    const { loots, shops, logs, isGM, saveLoots } = useStoryData();
    const params = new URLSearchParams(window.location.search);
    const initialLootId =
        params.get("lootId") || localStorage.getItem(ACTIVE_LOOT_STORAGE_KEY) || "";

    const [obrReady, setObrReady] = useState(false);
    const [selectedSourceId, setSelectedSourceId] = useState<string>(initialLootId);
    const [lootSearch, setLootSearch] = useState<string>("");
    const [lootSortMode, setLootSortMode] = useState<SortMode>("default");
    const [invCategoryFilter, setInvCategoryFilter] = useState<string>("all");
    const [invSortMode, setInvSortMode] = useState<SortMode>("default");
    const [isWalletExpanded, setIsWalletExpanded] = useState<boolean>(false);
    const [logModalOpen, setLogModalOpen] = useState<boolean>(false);
    const [nowTimestamp, setNowTimestamp] = useState<number>(() => Date.now());

    // Exploration map & pin selection state
    const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
    const [isMapCollapsed, setIsMapCollapsed] = useState<boolean>(false);
    const [newlyRevealedPinIds, setNewlyRevealedPinIds] = useState<Set<string>>(new Set());
    const [pinEditorOpen, setPinEditorOpen] = useState<boolean>(false);
    const [editingPin, setEditingPin] = useState<LootMapPin | null>(null);
    const [formPin, setFormPin] = useState<Partial<LootMapPin>>({});
    const [confirmDeletePinId, setConfirmDeletePinId] = useState<string | null>(null);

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

    const [takeQuantities, setTakeQuantities] = useState<Record<string, number>>({});
    const [processingIds, setProcessingIds] = useState<Record<string, boolean>>({});
    const [tradeNotices, setTradeNotices] = useState<TradeNotice[]>([]);
    const [scenarioSentence, setScenarioSentence] = useState<string>("正在搜尋線索...");

    // Player Gift Modals
    const [giftItemTarget, setGiftItemTarget] = useState<any | null>(null);
    const [giftRecipientId, setGiftRecipientId] = useState<string>("");
    const [giftQty, setGiftQty] = useState<number>(1);
    const [goldGiftOpen, setGoldGiftOpen] = useState<boolean>(false);
    const [goldGiftTargetId, setGoldGiftTargetId] = useState<string>("");
    const [goldGiftAmount, setGoldGiftAmount] = useState<string>("1");

    // Quick Move & Shop Import Modals
    const [movingItem, setMovingItem] = useState<LootItem | null>(null);
    const [moveTargetRegionId, setMoveTargetRegionId] = useState<string>("");
    const [moveTargetPinId, setMoveTargetPinId] = useState<string>("");
    const [shopImportOpen, setShopImportOpen] = useState<boolean>(false);
    const [importShopId, setImportShopId] = useState<string>("");
    const [importTargetPinId, setImportTargetPinId] = useState<string>("");
    const [selectedImportItemIds, setSelectedImportItemIds] = useState<Set<string>>(new Set());

    // Item Detail & DM Item Editor Modals
    const [inspectingItem, setInspectingItem] = useState<{
        item: any;
        sourceLabel: string;
    } | null>(null);
    const [lightboxImage, setLightboxImage] = useState<{ src: string; title?: string } | null>(null);
    const [itemEditorOpen, setItemEditorOpen] = useState(false);
    const [itemEditTab, setItemEditTab] = useState<"basic" | "image">("basic");
    const [editingItem, setEditingItem] = useState<LootItem | null>(null);
    const [formItem, setFormItem] = useState<Partial<LootItem>>({});
    const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);
    const [pendingImportItems, setPendingImportItems] = useState<LootItem[] | null>(null);

    const itemImageInputRef = useRef<HTMLInputElement | null>(null);
    const importItemsInputRef = useRef<HTMLInputElement | null>(null);
    const quickMapUploadInputRef = useRef<HTMLInputElement | null>(null);
    const activeTokenIdRef = useRef<string | null>(null);
    const knownRevealedPinsRef = useRef<Set<string> | null>(null);
    const pinStripRef = useRef<HTMLDivElement | null>(null);
    const pinButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
    const lootListRef = useRef<HTMLDivElement | null>(null);

    // Smoothly scroll the selected location pill into view and reset loot list scroll
    useEffect(() => {
        if (selectedPinId) {
            const targetBtn = pinButtonRefs.current[selectedPinId];
            if (targetBtn) {
                targetBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
            }
        }
        if (lootListRef.current) {
            lootListRef.current.scrollTop = 0;
        }
    }, [selectedPinId]);
    const source: LootSource | undefined =
        loots.find(s => s.id === selectedSourceId) || loots.find(s => isGM || s.isVisible);

    useEffect(() => {
        activeTokenIdRef.current = activeTokenId;
    }, [activeTokenId]);

    useEffect(() => {
        const timer = window.setInterval(() => {
            setNowTimestamp(Date.now());
        }, 10000);
        return () => window.clearInterval(timer);
    }, []);

    const pushTradeNotice = (text: string) => {
        const id = `${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
        setTradeNotices(prev => [{ id, text }, ...prev].slice(0, 4));
        window.setTimeout(() => {
            setTradeNotices(prev => prev.filter(n => n.id !== id));
        }, 3000);
    };

    useEffect(() => {
        if (source && !selectedSourceId) {
            setSelectedSourceId(source.id);
        }
        if (source) {
            setScenarioSentence(pickLootScenarioSentence(source));
            knownRevealedPinsRef.current = null;

            // Highlight any pins revealed since the player last viewed this region
            if (!isGM) {
                const lastSeen = getLootSeenTimestamp(source.id);
                const freshIds = new Set(
                    (source.mapPins || [])
                        .filter(p => p.isRevealed && (p.revealedAt || 0) > lastSeen)
                        .map(p => p.id)
                );
                setNewlyRevealedPinIds(freshIds);
                if (freshIds.size > 0) {
                    setIsMapCollapsed(false);
                }
                markLootRevealsSeen(source.id);
            }
        }
    }, [source?.id, isGM]);

    // Detect live DM pin reveals while player has LootModal open and draw attention
    useEffect(() => {
        if (!source) return;
        const revealedPins = (source.mapPins || []).filter(p => p.isRevealed);
        const currentIds = new Set(revealedPins.map(p => p.id));

        if (knownRevealedPinsRef.current === null) {
            knownRevealedPinsRef.current = currentIds;
            return;
        }

        const prevIds = knownRevealedPinsRef.current;
        const justRevealed = revealedPins.filter(p => !prevIds.has(p.id));
        knownRevealedPinsRef.current = currentIds;

        if (!isGM && justRevealed.length > 0) {
            setNewlyRevealedPinIds(prev => {
                const next = new Set(prev);
                justRevealed.forEach(p => next.add(p.id));
                return next;
            });
            setIsMapCollapsed(false);
            playItemInspectSound();
            const names = justRevealed.map(p => p.name).join("、");
            pushTradeNotice(`地圖發現新探索點：${names}`);
            markLootRevealsSeen(source.id);
        }
    }, [source?.mapPins, isGM]);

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
        setNowTimestamp(Date.now());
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
        let unsubLootEvents: (() => void) | null = null;

        const handleGiftReceived = async (e: any) => {
            const detail = e.detail;
            if (!detail || !detail.recipientTokenId) return;
            const currentId = activeTokenIdRef.current;
            const selection = OBR.isReady ? await OBR.player.getSelection() : [];
            const isRecipient =
                currentId === detail.recipientTokenId ||
                (Array.isArray(selection) && selection.includes(detail.recipientTokenId));

            if (isRecipient) {
                if (detail.isGold) playCoinDropSound();
                else playLootTakeSound();
                pushTradeNotice(`收到來自 ${detail.senderName} 的贈與：${detail.summary}`);
                loadTokensAndSelection(true);
            }
        };

        window.addEventListener("gift-received", handleGiftReceived);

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

            unsubLootEvents = OBR.broadcast.onMessage(SHOP_EVENT_CHANNEL, async (msg: any) => {
                const data = msg.data;
                if (!data || data.type !== "LOOT_RESPONSE") return;
                const myConn = await OBR.player.getConnectionId();
                if (data.targetConnectionId && data.targetConnectionId !== "ALL" && data.targetConnectionId !== myConn) {
                    return;
                }

                if (data.transactionId && processedLootTxIds.has(data.transactionId)) {
                    return;
                }
                if (data.transactionId) {
                    processedLootTxIds.add(data.transactionId);
                }

                if (data.success) {
                    const receivedItem = data.currencyItem || data.item;
                    if (receivedItem?.isCurrency) {
                        playCoinDropSound();
                        const targetId = data.targetTokenId || activeTokenIdRef.current;
                        if (targetId) {
                            const items = await OBR.scene.items.getItems([targetId]);
                            if (items.length > 0) {
                                const token = items[0];
                                const meta = (token.metadata[META_ID] as any) || {};
                                const rawCurr = token.metadata[CURR_ID] || meta.currency || { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
                                const totalAddedCp = Math.round((Number(receivedItem.cost) || 0) * (data.quantity || 1) * 100);
                                const currentTotalCp = Math.round(
                                    (rawCurr.pp || 0) * 1000 +
                                    (rawCurr.gp || 0) * 100 +
                                    (rawCurr.ep || 0) * 50 +
                                    (rawCurr.sp || 0) * 10 +
                                    (rawCurr.cp || 0)
                                );
                                let nextTotalCp = currentTotalCp + totalAddedCp;
                                const newGp = Math.floor(nextTotalCp / 100);
                                nextTotalCp %= 100;
                                const newSp = Math.floor(nextTotalCp / 10);
                                const newCp = nextTotalCp % 10;
                                const newCurr = { pp: 0, gp: newGp, ep: 0, sp: newSp, cp: newCp };

                                await OBR.scene.items.updateItems([targetId], (draft) => {
                                    if (draft[0].metadata[CURR_ID] !== undefined) {
                                        draft[0].metadata[CURR_ID] = newCurr;
                                    } else {
                                        draft[0].metadata[META_ID] = { ...meta, currency: newCurr };
                                    }
                                });
                            }
                        }
                    } else {
                        playLootTakeSound();
                    }

                    pushTradeNotice(data.message || "拾取成功！");
                    loadTokensAndSelection(true);
                } else {
                    pushTradeNotice(data.message || "無法拾取該物品");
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
            window.removeEventListener("gift-received", handleGiftReceived);
            if (unsubPlayer) unsubPlayer();
            if (unsubScene) unsubScene();
            if (unsubLootEvents) unsubLootEvents();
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

    const nextSortMode = (prev: SortMode): SortMode => {
        if (prev === "default") return "rarity";
        if (prev === "rarity") return "value";
        if (prev === "value") return "weight";
        return "default";
    };

    const getSortButtonTitle = (mode: SortMode) => {
        if (mode === "rarity") return "排序：依稀有度";
        if (mode === "value") return "排序：依價值";
        if (mode === "weight") return "排序：依重量";
        return "排序：預設順序";
    };

    const renderSortIcon = (mode: SortMode) => {
        if (mode === "rarity") return <FaGem className="w-3.5 h-3.5" />;
        if (mode === "value") return <FaCoins className="w-3.5 h-3.5" />;
        if (mode === "weight") return <FaWeightHanging className="w-3.5 h-3.5" />;
        return <FaSort className="w-3.5 h-3.5" />;
    };

    const sortItemsList = <T extends Record<string, any>>(list: T[], mode: SortMode, byTotalWeight = false): T[] => {
        if (mode === "default") return list;
        return list.slice().sort((a, b) => {
            if (mode === "rarity") {
                return (RARITY_WEIGHT[b.rarity || "none"] || 0) - (RARITY_WEIGHT[a.rarity || "none"] || 0);
            }
            if (mode === "value") {
                return (Number(b.cost) || 0) - (Number(a.cost) || 0);
            }
            if (mode === "weight") {
                const wA = byTotalWeight ? (Number(a.weight) || 0) * (Number(a.quantity) || 1) : Number(a.weight) || 0;
                const wB = byTotalWeight ? (Number(b.weight) || 0) * (Number(b.quantity) || 1) : Number(b.weight) || 0;
                return wB - wA;
            }
            return 0;
        });
    };

    const broadcastGiftNotification = async (
        recipientTokenId: string,
        recipientName: string,
        summary: string,
        isGold: boolean
    ) => {
        const senderName = activeTokenName || (isGM ? "DM" : "冒險者");
        const payload = {
            type: "GIFT_RECEIVED",
            senderName,
            recipientTokenId,
            recipientName,
            summary,
            isGold,
            logMessage: `${senderName} 贈與了 ${summary} 給 ${recipientName}`
        };
        const compressed = LZString.compressToUTF16(JSON.stringify(payload));
        await OBR.broadcast.sendMessage(SYNC_CHANNEL, compressed, { destination: "ALL" });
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

    const handleTakeLoot = (item: LootItem) => {
        if (!source || processingIds[item.id]) return;
        playClickSound();
        const qty = item.isInfinite ? 1 : Math.min(takeQuantities[item.id] || 1, item.quantity);
        if (!item.isInfinite && item.quantity < qty) {
            pushTradeNotice(`剩餘數量不足：${item.name}`);
            return;
        }
        if (!activeTokenId) {
            pushTradeNotice("請先於右側選擇角色");
            return;
        }

        setProcessingIds(prev => ({ ...prev, [item.id]: true }));
        OBR.broadcast.sendMessage(
            SHOP_EVENT_CHANNEL,
            {
                type: "LOOT_REQUEST",
                transactionId: Math.random().toString(36).substring(2, 9),
                sourceId: source.id,
                item,
                cost: 0,
                quantity: qty,
                targetTokenId: activeTokenId
            },
            { destination: "ALL" }
        );
        setTakeQuantities(prev => ({ ...prev, [item.id]: 1 }));
        setTimeout(() => setProcessingIds(prev => ({ ...prev, [item.id]: false })), 700);
    };

    const handleExecuteItemGift = async () => {
        if (!activeTokenId || !giftItemTarget) return;
        const qty = Math.min(Math.max(1, giftQty), giftItemTarget.quantity || 1);

        if (!giftRecipientId || giftRecipientId === activeTokenId) {
            pushTradeNotice("請選擇接收角色");
            return;
        }

        const sceneItems = await OBR.scene.items.getItems([activeTokenId, giftRecipientId]);
        const recipientToken = sceneItems.find(i => i.id === giftRecipientId);
        if (!recipientToken) {
            pushTradeNotice("找不到目標角色");
            return;
        }

        const recipientMeta = (recipientToken.metadata?.[META_ID] as any) || {};
        const recipientCurr = recipientToken.metadata?.[CURR_ID] || recipientMeta.currency || { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
        const recipientInv = readTokenInventory(recipientToken);
        const recCoinW =
            ((recipientCurr.cp || 0) +
                (recipientCurr.sp || 0) * 10 +
                (recipientCurr.ep || 0) * 50 +
                (recipientCurr.gp || 0) * 100 +
                (recipientCurr.pp || 0) * 1000) / 50;
        const recItemsW = recipientInv.reduce(
            (acc: number, i: any) => acc + (Number(i.weight) || 0) * (Number(i.quantity) || 0),
            0
        );
        const recContW = INVENTORY_CATEGORIES.reduce(
            (acc, cat) => (recipientInv.some((i: any) => i.category === cat.id) ? acc + cat.weight : acc),
            0
        );
        const addedW = (Number(giftItemTarget.weight) || 0) * qty;
        const recMaxW = (recipientMeta.abilities?.str || 10) * 15;

        if (recCoinW + recItemsW + recContW + addedW > recMaxW) {
            pushTradeNotice(`對方負重上限為 ${recMaxW} lb`);
            return;
        }

        playLootTakeSound();
        const recipientName = (recipientToken as any).text?.plainText || recipientToken.name || "隊友";
        const giftedTimestamp = Date.now();

        await OBR.scene.items.updateItems([activeTokenId, giftRecipientId], (items) => {
            const sender = items.find(i => i.id === activeTokenId);
            const receiver = items.find(i => i.id === giftRecipientId);
            if (!sender || !receiver) return;

            // Write full objects only to individual sharded keys and lightweight id stubs to INV_ID
            const writeCompactInventory = (tok: any, list: any[]) => {
                const validIds = new Set(list.map(entry => entry.id));
                for (const key of Object.keys(tok.metadata)) {
                    if (key.startsWith(`${INV_ID}_`)) {
                        const idPart = key.slice(INV_ID.length + 1);
                        if (!validIds.has(idPart)) {
                            delete tok.metadata[key];
                        }
                    }
                }
                for (const entry of list) {
                    tok.metadata[`${INV_ID}_${entry.id}`] = entry;
                }
                tok.metadata[INV_ID] = list.map(entry => ({ id: entry.id }));
                const legacyMeta = tok.metadata[META_ID] as Record<string, any> | undefined;
                if (legacyMeta && legacyMeta.inventory) {
                    const nextLegacy = { ...legacyMeta };
                    delete nextLegacy.inventory;
                    tok.metadata[META_ID] = nextLegacy;
                }
            };

            const sInv = readTokenInventory(sender);
            const nextSInv: any[] = [];
            for (const entry of sInv) {
                if (entry.id === giftItemTarget.id) {
                    const rem = entry.quantity - qty;
                    if (rem > 0) {
                        nextSInv.push({ ...entry, quantity: rem });
                    }
                } else {
                    nextSInv.push(entry);
                }
            }
            writeCompactInventory(sender, nextSInv);

            const rInv = readTokenInventory(receiver);
            const existingIdx = rInv.findIndex(
                (i: any) =>
                    i.name === giftItemTarget.name &&
                    Number(i.cost || 0) === Number(giftItemTarget.cost || 0)
            );
            if (existingIdx !== -1) {
                rInv[existingIdx] = {
                    ...rInv[existingIdx],
                    quantity: rInv[existingIdx].quantity + qty,
                    addedAt: giftedTimestamp
                };
            } else {
                rInv.push({
                    ...giftItemTarget,
                    id: Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
                    quantity: qty,
                    addedAt: giftedTimestamp
                });
            }
            writeCompactInventory(receiver, rInv);
        });

        const summary = `${giftItemTarget.name} x${qty}`;
        pushTradeNotice(`已贈與 ${summary} 給 ${recipientName}`);
        await broadcastGiftNotification(giftRecipientId, recipientName, summary, false);
        setGiftItemTarget(null);
    };

    const handleExecuteGoldGift = async () => {
        if (!activeTokenId || !goldGiftTargetId || goldGiftTargetId === activeTokenId) {
            pushTradeNotice("請選擇接收角色");
            return;
        }
        const amount = Number(parseFloat(goldGiftAmount).toFixed(2));
        if (isNaN(amount) || amount <= 0) return;
        if (totalGP + 0.0001 < amount) {
            pushTradeNotice(`持有金幣不足 ${amount.toFixed(2)} GP`);
            return;
        }

        playCoinDropSound();
        const deltaCp = Math.round(amount * 100);
        const targetObj = availableTokens.find(t => t.id === goldGiftTargetId);
        const recipientName = targetObj?.name || "隊友";

        await OBR.scene.items.updateItems([activeTokenId, goldGiftTargetId], (items) => {
            const sender = items.find(i => i.id === activeTokenId);
            const receiver = items.find(i => i.id === goldGiftTargetId);
            if (!sender || !receiver) return;

            const adjustCurr = (tok: any, diffCp: number) => {
                const meta = (tok.metadata?.[META_ID] as any) || {};
                const raw = tok.metadata?.[CURR_ID] || meta.currency || { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
                const curCp = Math.round(
                    (raw.pp || 0) * 1000 +
                    (raw.gp || 0) * 100 +
                    (raw.ep || 0) * 50 +
                    (raw.sp || 0) * 10 +
                    (raw.cp || 0)
                );
                let nextCp = Math.max(0, curCp + diffCp);
                const gp = Math.floor(nextCp / 100);
                nextCp %= 100;
                const sp = Math.floor(nextCp / 10);
                const cp = nextCp % 10;
                const nextObj = { pp: 0, gp, ep: 0, sp, cp };
                if (tok.metadata[CURR_ID] !== undefined) {
                    tok.metadata[CURR_ID] = nextObj;
                } else {
                    tok.metadata[META_ID] = { ...meta, currency: nextObj };
                }
            };

            adjustCurr(sender, -deltaCp);
            adjustCurr(receiver, deltaCp);
        });

        const summary = `${amount.toFixed(2)} GP`;
        pushTradeNotice(`已轉交 ${summary} 給 ${recipientName}`);
        await broadcastGiftNotification(goldGiftTargetId, recipientName, summary, true);
        setGoldGiftOpen(false);
    };

    // Map Pin Management Handlers
    const handleOpenNewPinModal = (x = 50, y = 50) => {
        playClickSound();
        setEditingPin(null);
        setFormPin({
            name: "",
            x,
            y,
            iconKey: "chest",
            color: "#fbbf24",
            note: "",
            revealRadius: 14,
            isRevealed: false
        });
        setPinEditorOpen(true);
    };

    const handleOpenEditPinModal = (pin: LootMapPin) => {
        playClickSound();
        setEditingPin(pin);
        setFormPin({ ...pin });
        setPinEditorOpen(true);
    };

    const handleSavePin = () => {
        if (!source || !formPin.name?.trim()) return;
        playClickSound();
        const now = Date.now();
        const wasRevealed = Boolean(editingPin?.isRevealed);
        const nextRevealed = Boolean(formPin.isRevealed);

        const nextPin: LootMapPin = {
            id: editingPin?.id || `pin-${now.toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            name: formPin.name.trim(),
            x: typeof formPin.x === "number" ? formPin.x : 50,
            y: typeof formPin.y === "number" ? formPin.y : 50,
            iconKey: formPin.iconKey || "chest",
            color: formPin.color || "#fbbf24",
            note: formPin.note?.trim() || "",
            revealRadius: typeof formPin.revealRadius === "number" ? formPin.revealRadius : 14,
            isRevealed: nextRevealed,
            revealedAt:
                nextRevealed && !wasRevealed
                    ? now
                    : nextRevealed
                    ? editingPin?.revealedAt || now
                    : undefined
        };

        const currentPins = source.mapPins || [];
        const updatedPins = editingPin
            ? currentPins.map(p => (p.id === editingPin.id ? nextPin : p))
            : [...currentPins, nextPin];

        saveLoots(
            loots.map(s => (s.id === source.id ? { ...s, mapPins: updatedPins } : s))
        );
        setSelectedPinId(nextPin.id);
        setPinEditorOpen(false);
        pushTradeNotice(editingPin ? `已更新探索點：${nextPin.name}` : `已新增探索點：${nextPin.name}`);
    };

    const handleMovePin = (pinId: string, x: number, y: number) => {
        if (!source) return;
        const updatedPins = (source.mapPins || []).map(p =>
            p.id === pinId ? { ...p, x, y } : p
        );
        saveLoots(
            loots.map(s => (s.id === source.id ? { ...s, mapPins: updatedPins } : s))
        );
    };

    const handleToggleRevealPin = (pinId: string) => {
        if (!source) return;
        playClickSound();
        const now = Date.now();
        let targetName = "";
        let nowRevealed = false;

        const updatedPins = (source.mapPins || []).map(p => {
            if (p.id !== pinId) return p;
            targetName = p.name;
            nowRevealed = !p.isRevealed;
            return {
                ...p,
                isRevealed: nowRevealed,
                revealedAt: nowRevealed ? now : undefined
            };
        });

        saveLoots(
            loots.map(s => (s.id === source.id ? { ...s, mapPins: updatedPins } : s))
        );
        pushTradeNotice(nowRevealed ? `已對玩家揭露探索點：${targetName}` : `已隱藏探索點：${targetName}`);
    };

    const handleDeletePin = (pinId: string) => {
        if (!source) return;
        playClickSound();
        const updatedPins = (source.mapPins || []).filter(p => p.id !== pinId);
        const updatedItems = source.items.map(item =>
            item.pinId === pinId ? { ...item, pinId: undefined } : item
        );
        saveLoots(
            loots.map(s =>
                s.id === source.id ? { ...s, mapPins: updatedPins, items: updatedItems } : s
            )
        );
        if (selectedPinId === pinId) setSelectedPinId(null);
        setConfirmDeletePinId(null);
        pushTradeNotice("已刪除探索點，原物品已移回一般發現物");
    };
    const handleToggleMapFog = () => {
        if (!source) return;
        const nextFog = !source.mapFogEnabled;
        saveLoots(
            loots.map(s => (s.id === source.id ? { ...s, mapFogEnabled: nextFog } : s))
        );
        pushTradeNotice(
            nextFog
                ? "已開啟地圖迷霧，僅顯示已揭露標記周圍區域"
                : "已關閉地圖迷霧，顯示完整探索地圖"
        );
    };
    const handleQuickMapUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || !source) return;
        try {
            const compressed = await compressImageFile(file, 1280, 0.82);
            saveLoots(
                loots.map(s => (s.id === source.id ? { ...s, mapImageUrl: compressed } : s))
            );
            setIsMapCollapsed(false);
            pushTradeNotice("已上傳探索地圖，點擊「新增標記」即可放置探索點");
        } catch (err) {
            pushTradeNotice("地圖上傳失敗");
        } finally {
            e.target.value = "";
        }
    };

    const handleSelectPinWithAck = (pinId: string | null) => {
        setSelectedPinId(pinId);
        if (pinId && newlyRevealedPinIds.has(pinId)) {
            setNewlyRevealedPinIds(prev => {
                const next = new Set(prev);
                next.delete(pinId);
                return next;
            });
            if (source) markLootRevealsSeen(source.id);
        }
    };

    // Random reveal or batch reveal scoped to current selected pin or entire region
    const handleRandomReveal = () => {
        if (!source) return;
        playClickSound();
        const pool = source.items.filter(i => {
            if (i.isRevealed) return false;
            if (!i.isInfinite && i.quantity <= 0) return false;
            if (selectedPinId === "__UNASSIGNED__") return !i.pinId;
            if (selectedPinId) return i.pinId === selectedPinId;
            return true;
        });

        if (pool.length === 0) {
            pushTradeNotice("此範圍目前無未揭露物品");
            return;
        }

        const picked = pool[Math.floor(Math.random() * pool.length)];
        let nextItems: LootItem[];

        if (picked.isInfinite) {
            const clone: LootItem = {
                ...picked,
                id: Date.now().toString(36),
                isInfinite: false,
                isRevealed: true,
                quantity: 1
            };
            nextItems = [...source.items, clone];
        } else if (picked.quantity > 1) {
            const clone: LootItem = {
                ...picked,
                id: Date.now().toString(36),
                isRevealed: true,
                quantity: 1
            };
            nextItems = source.items.map(i =>
                i.id === picked.id ? { ...i, quantity: i.quantity - 1 } : i
            );
            nextItems.push(clone);
        } else {
            nextItems = source.items.map(i =>
                i.id === picked.id ? { ...i, isRevealed: true } : i
            );
        }

        saveLoots(loots.map(s => (s.id === source.id ? { ...s, items: nextItems } : s)));
        pushTradeNotice(`揭露：${picked.name}`);
    };

    const handleBatchRevealScoped = (reveal: boolean) => {
        if (!source) return;
        playClickSound();
        const nextItems = source.items.map(i => {
            if (selectedPinId === "__UNASSIGNED__" && i.pinId) return i;
            if (selectedPinId && selectedPinId !== "__UNASSIGNED__" && i.pinId !== selectedPinId) {
                return i;
            }
            return { ...i, isRevealed: reveal };
        });
        saveLoots(loots.map(s => (s.id === source.id ? { ...s, items: nextItems } : s)));
        pushTradeNotice(reveal ? "已揭露目前範圍所有物品" : "已隱藏目前範圍所有物品");
    };

    const handleConfirmMoveItem = () => {
        if (!source || !movingItem) return;
        playClickSound();
        const targetRegId = moveTargetRegionId || source.id;
        const nextPinId = moveTargetPinId || undefined;
        const updatedItem: LootItem = { ...movingItem, pinId: nextPinId };

        if (targetRegId === source.id) {
            saveLoots(
                loots.map(s =>
                    s.id === source.id
                        ? {
                              ...s,
                              items: s.items.map(i => (i.id === movingItem.id ? updatedItem : i))
                          }
                        : s
                )
            );
        } else {
            saveLoots(
                loots.map(s => {
                    if (s.id === source.id) {
                        return { ...s, items: s.items.filter(i => i.id !== movingItem.id) };
                    }
                    if (s.id === targetRegId) {
                        return {
                            ...s,
                            items: [...s.items, updatedItem]
                        };
                    }
                    return s;
                })
            );
        }
        setMovingItem(null);
        pushTradeNotice(`已移動「${movingItem.name}」`);
    };

    const handleConfirmImportFromShop = () => {
        if (!source || !importShopId || selectedImportItemIds.size === 0) return;
        playClickSound();
        const targetShop = shops.find(s => s.id === importShopId);
        if (!targetShop) return;

        const targetPin = importTargetPinId || undefined;
        const pool = [...(targetShop.items || []), ...(targetShop.boughtItems || [])];
        const clonedItems: LootItem[] = pool
            .filter(i => selectedImportItemIds.has(i.id))
            .map(i => ({
                ...i,
                id: Date.now().toString(36) + Math.random().toString(36).substring(2, 6),
                pinId: targetPin,
                quantity: 1,
                isRevealed: false,
                isInfinite: false,
                isCurrency: false
            }));

        saveLoots(
            loots.map(s =>
                s.id === source.id
                    ? { ...s, items: [...s.items, ...clonedItems] }
                    : s
            )
        );
        setShopImportOpen(false);
        setSelectedImportItemIds(new Set());
        pushTradeNotice(`已匯入 ${clonedItems.length} 件物品`);
    };

    const handleSaveLootItem = () => {
        if (!source || !formItem.name?.trim()) return;
        playClickSound();
        const newItem: LootItem = {
            id: editingItem?.id || Date.now().toString(36),
            name: formItem.name.trim(),
            description: formItem.description || "",
            imageUrl: formItem.imageUrl || "",
            imageCrop: formItem.imageCrop || { ...DEFAULT_IMAGE_CROP },
            pinId: formItem.pinId || undefined,
            subCategory: formItem.subCategory || "",
            weight: Number(formItem.weight) || 0,
            cost: Number(formItem.cost) || 0,
            rarity: formItem.rarity || "none",
            category: formItem.category || "backpack",
            quantity: Math.max(0, Math.round(Number(formItem.quantity) ?? 1)),
            isInfinite: Boolean(formItem.isInfinite),
            isRevealed: Boolean(formItem.isRevealed),
            isCurrency: Boolean(formItem.isCurrency)
        };

        saveLoots(
            loots.map(s => {
                if (s.id !== source.id) return s;
                const updated = editingItem
                    ? s.items.map(i => (i.id === editingItem.id ? newItem : i))
                    : [...s.items, newItem];
                return { ...s, items: updated };
            })
        );
        setItemEditorOpen(false);
    };

    const handleExportRegionItems = () => {
        if (!source) return;
        playClickSound();
        downloadFileFromString(JSON.stringify(source.items || [], null, 2), `${source.name}_戰利品.json`);
    };

    const applyLootItemsImport = (
        imported: LootItem[],
        mode: "replace_all" | "replace_scope" | "append"
    ) => {
        if (!source) return;
        playClickSound();

        const targetPin =
            selectedPinId && selectedPinId !== "__UNASSIGNED__"
                ? selectedPinId
                : undefined;

        let nextItems: LootItem[];
        let noticeText = "";

        if (mode === "replace_all") {
            nextItems = imported;
            noticeText = `已覆蓋全區戰利品，共 ${imported.length} 件`;
        } else if (mode === "replace_scope" && selectedPinId) {
            if (selectedPinId === "__UNASSIGNED__") {
                const preserved = source.items.filter(i => Boolean(i.pinId));
                const scopedIncoming = imported.map(i => ({ ...i, pinId: undefined }));
                nextItems = [...preserved, ...scopedIncoming];
                noticeText = `已覆蓋「一般發現物」，共 ${scopedIncoming.length} 件`;
            } else {
                const preserved = source.items.filter(i => i.pinId !== selectedPinId);
                const scopedIncoming = imported.map(i => ({ ...i, pinId: selectedPinId }));
                const pinName = (source.mapPins || []).find(p => p.id === selectedPinId)?.name || "目前探索點";
                nextItems = [...preserved, ...scopedIncoming];
                noticeText = `已覆蓋「${pinName}」，共 ${scopedIncoming.length} 件`;
            }
        } else {
            const existingIds = new Set(source.items.map(i => i.id));
            const appended = imported.map(i => {
                let nextId = i.id;
                while (existingIds.has(nextId)) {
                    nextId = Date.now().toString(36) + Math.random().toString(36).substring(2, 7);
                }
                existingIds.add(nextId);
                return {
                    ...i,
                    id: nextId,
                    pinId: i.pinId || targetPin
                };
            });
            nextItems = [...source.items, ...appended];
            noticeText = `已附加 ${appended.length} 件戰利品`;
        }

        saveLoots(
            loots.map(s => (s.id === source.id ? { ...s, items: nextItems } : s))
        );
        pushTradeNotice(noticeText);
        setPendingImportItems(null);
    };

    const handleImportRegionItems = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file || !source) return;
        const reader = new FileReader();
        reader.onload = (event) => {
            try {
                const json = JSON.parse(event.target?.result as string);
                const rawList: any[] | null = Array.isArray(json)
                    ? json
                    : json && typeof json === "object" && Array.isArray(json.items)
                    ? json.items
                    : null;

                if (!rawList) {
                    pushTradeNotice("找不到有效的戰利品陣列格式");
                    return;
                }

                // Ensure every imported item has a unique ID
                const usedIds = new Set<string>();
                const imported: LootItem[] = rawList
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
                            name: raw.name || "未命名戰利品",
                            description: raw.description || "",
                            imageUrl: raw.imageUrl || "",
                            imageCrop: raw.imageCrop || { ...DEFAULT_IMAGE_CROP },
                            pinId: raw.pinId || undefined,
                            subCategory: raw.subCategory || "",
                            weight: Number(raw.weight) || 0,
                            cost: Number(raw.cost) || 0,
                            rarity: raw.rarity || "none",
                            category: raw.category || "backpack",
                            quantity: Number(raw.quantity) ?? 1,
                            isInfinite: Boolean(raw.isInfinite),
                            isRevealed: Boolean(raw.isRevealed),
                            isCurrency: Boolean(raw.isCurrency)
                        };
                    });

                if (source.items.length === 0) {
                    applyLootItemsImport(imported, selectedPinId ? "append" : "replace_all");
                } else {
                    setPendingImportItems(imported);
                }
            } catch (err) {
                pushTradeNotice("匯入失敗");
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
                <span className="text-sm font-bold text-gray-400">載入中...</span>
            </div>
        );
    }

    if (!source) {
        return (
            <div className="fixed inset-0 w-screen h-screen flex flex-col items-center justify-center bg-panel-base text-white p-6 overflow-hidden">
                <p className="text-sm font-bold text-gray-400 mb-4">找不到指定的探索地區</p>
                <button
                    onClick={() => OBR.modal.close("eu.armindo.embers/loot-modal")}
                    className="px-5 py-2 rounded-full text-xs font-bold bg-panel-active text-white"
                >
                    關閉
                </button>
            </div>
        );
    }

    const themeObj = LEGACY_THEMES[source.themeId || "panel"] || LEGACY_THEMES.panel;
    const allPins = source.mapPins || [];
    const visiblePins = isGM ? allPins : allPins.filter(p => p.isRevealed);
    const revealedPinIdSet = new Set(allPins.filter(p => p.isRevealed).map(p => p.id));
    const pinLookup = new Map<string, LootMapPin>(allPins.map(p => [p.id, p]));
    const activePinObj =
        selectedPinId && selectedPinId !== "__UNASSIGNED__"
            ? pinLookup.get(selectedPinId) || null
            : null;

    // Filter items by visibility, pin scope, and search keyword
    const visibleAllItems = (source.items || []).filter(item => {
        if (isGM) return true;
        if (!item.isRevealed) return false;
        if (item.pinId && !revealedPinIdSet.has(item.pinId)) return false;
        return true;
    });

    const scopedLootItems = sortItemsList(
        visibleAllItems
            .filter(item => {
                if (selectedPinId === "__UNASSIGNED__") return !item.pinId;
                if (selectedPinId) return item.pinId === selectedPinId;
                return true;
            })
            .filter(item =>
                lootSearch.trim() === ""
                    ? true
                    : item.name.toLowerCase().includes(lootSearch.trim().toLowerCase()) ||
                      (item.description || "").toLowerCase().includes(lootSearch.trim().toLowerCase())
            ),
        lootSortMode,
        false
    );

    const unassignedCount = visibleAllItems.filter(i => !i.pinId).length;
    const allScopedRevealed =
        scopedLootItems.length > 0 && scopedLootItems.every(i => i.isRevealed);

    const filteredInventory = sortItemsList(
        tokenInventory.filter(i => (invCategoryFilter === "all" ? true : i.category === invCategoryFilter)),
        invSortMode,
        true
    );

    // Unified StorySelect option lists
    const playerSelectOptions: StorySelectOption[] = availableTokens.map(t => ({
        value: t.id,
        label: t.name,
        avatarUrl: t.avatarUrl
    }));

    const otherPlayerOptions: StorySelectOption[] = availableTokens
        .filter(t => t.id !== activeTokenId)
        .map(t => ({
            value: t.id,
            label: t.name,
            avatarUrl: t.avatarUrl
        }));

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
        label: `背包位置：${c.name}`
    }));

    const currentRegionPinOptions: StorySelectOption[] = [
        { value: "", label: "所屬探索點：一般發現物" },
        ...allPins.map(p => ({
            value: p.id,
            label: `探索點：${p.name}`,
            dotColor: p.color || "#bb99ff"
        }))
    ];

    const moveRegionOptions: StorySelectOption[] = loots.map(reg => ({
        value: reg.id,
        label: `地區：${reg.name}`
    }));

    const moveTargetRegionObj = loots.find(r => r.id === (moveTargetRegionId || source.id));
    const moveTargetPinOptions: StorySelectOption[] = [
        { value: "", label: "放入一般發現物" },
        ...(moveTargetRegionObj?.mapPins || []).map(p => ({
            value: p.id,
            label: `探索點：${p.name}`,
            dotColor: p.color || "#bb99ff"
        }))
    ];

    const shopImportSelectOptions: StorySelectOption[] = shops.map(s => ({
        value: s.id,
        label: s.name
    }));

    const importPinSelectOptions: StorySelectOption[] = [
        { value: "", label: "放入一般發現物" },
        ...allPins.map(p => ({
            value: p.id,
            label: `探索點：${p.name}`,
            dotColor: p.color || "#bb99ff"
        }))
    ];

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
                onChange={handleImportRegionItems}
            />
            <input
                ref={quickMapUploadInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleQuickMapUpload}
            />

            {/* Stacking Notifications */}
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

            {/* Locked Top Region Banner */}
            <div className="relative shrink-0 h-[88px] sm:h-[106px] flex items-end border-b border-current/15 overflow-hidden z-20">
                {source.backgroundImageUrl && (
                    <div className="absolute inset-0">
                        <CroppedImage
                            src={source.backgroundImageUrl}
                            alt={source.name}
                            crop={source.imageCrop}
                            containerClassName="w-full h-full"
                            imgClassName="brightness-110 contrast-105"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-black/10 pointer-events-none" />
                    </div>
                )}

                <div
                    className={`relative z-10 w-full px-4 sm:px-6 py-3 flex items-center justify-between gap-3 ${
                        source.backgroundImageUrl ? "text-white" : ""
                    }`}
                >
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                            <h2 className="text-xl sm:text-2xl font-black tracking-wide truncate drop-shadow-md">
                                {source.name}
                            </h2>
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setLogModalOpen(true);
                                }}
                                title="檢視日誌"
                                className="p-1.5 rounded-lg bg-black/35 hover:bg-black/60 text-amber-300 transition-colors outline-none shrink-0"
                            >
                                <FaScroll className="w-3.5 h-3.5" />
                            </button>
                            {isGM && !source.isVisible && (
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-rose-500/85 text-white shrink-0">
                                    未開放
                                </span>
                            )}
                        </div>
                        {source.description && (
                            <p className="text-xs sm:text-[13px] opacity-90 mt-1 line-clamp-1 drop-shadow-md font-medium">
                                {source.description}
                            </p>
                        )}
                    </div>

                    <button
                        onClick={() => OBR.modal.close("eu.armindo.embers/loot-modal")}
                        className="p-2 rounded-lg bg-black/35 hover:bg-black/65 text-white transition-colors outline-none shrink-0"
                        title="關閉視窗"
                    >
                        <FaXmark className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {/* Dual-Column Exploration & Backpack Body */}
            <div className="flex-1 min-h-0 grid grid-cols-[1.38fr_1fr] divide-x divide-current/15 overflow-hidden">
                {/* Left Column: Embedded Interactive Map + Pin Filter + Flat Loot Ledger */}
                <div className="h-full min-h-0 flex flex-col px-4 pt-3 pb-2 overflow-hidden">
                    {/* Embedded Exploration Map (only shown when map image is configured) */}
                    {source.mapImageUrl && (
                        <LootMapCanvas
                            regionName={source.name}
                            mapImageUrl={source.mapImageUrl}
                            pins={allPins}
                            items={source.items || []}
                            selectedPinId={selectedPinId && selectedPinId !== "__UNASSIGNED__" ? selectedPinId : null}
                            isGM={isGM}
                            fogEnabled={Boolean(source.mapFogEnabled)}
                            newlyRevealedPinIds={newlyRevealedPinIds}
                            isCollapsed={isMapCollapsed}
                            onToggleCollapse={() => setIsMapCollapsed(prev => !prev)}
                            onToggleFog={isGM ? handleToggleMapFog : undefined}
                            onSelectPin={handleSelectPinWithAck}
                            onAddPin={isGM ? handleOpenNewPinModal : undefined}
                            onMovePin={isGM ? handleMovePin : undefined}
                            onToggleRevealPin={isGM ? handleToggleRevealPin : undefined}
                            onEditPin={isGM ? handleOpenEditPinModal : undefined}
                            onDeletePin={isGM ? handleDeletePin : undefined}
                        />
                    )}

                    {/* Scrollable Horizontal Location / Pin Strip with Wheel Support */}
                    {(visiblePins.length > 0 || isGM) && (
                        <div
                            ref={pinStripRef}
                            onWheel={(e) => {
                                if (!pinStripRef.current || Math.abs(e.deltaY) === 0) return;
                                pinStripRef.current.scrollLeft += e.deltaY;
                            }}
                            className="flex items-center gap-1.5 overflow-x-auto thin-x-scrollbar pb-1.5 mb-1.5 border-b border-current/10 shrink-0"
                        >
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    handleSelectPinWithAck(null);
                                }}
                                className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-colors outline-none shrink-0 ${
                                    selectedPinId === null
                                        ? "bg-panel-active text-white"
                                        : "opacity-70 hover:opacity-100 hover:bg-white/10"
                                }`}
                            >
                                全部 {visibleAllItems.length}
                            </button>

                            {unassignedCount > 0 && visiblePins.length > 0 && (
                                <button
                                    ref={(el) => {
                                        pinButtonRefs.current["__UNASSIGNED__"] = el;
                                    }}
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        handleSelectPinWithAck("__UNASSIGNED__");
                                    }}
                                    className={`px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-colors outline-none shrink-0 ${
                                        selectedPinId === "__UNASSIGNED__"
                                            ? "bg-panel-active text-white"
                                            : "opacity-70 hover:opacity-100 hover:bg-white/10"
                                    }`}
                                >
                                    一般發現物 {unassignedCount}
                                </button>
                            )}

                            {visiblePins.map(pin => {
                                const isActive = selectedPinId === pin.id;
                                const isFresh = newlyRevealedPinIds.has(pin.id);
                                const count = visibleAllItems.filter(i => i.pinId === pin.id).length;
                                const accent = pin.color || "#bb99ff";

                                return (
                                    <button
                                        key={pin.id}
                                        ref={(el) => {
                                            pinButtonRefs.current[pin.id] = el;
                                        }}
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            handleSelectPinWithAck(isActive ? null : pin.id);
                                        }}
                                        style={
                                            isActive
                                                ? { backgroundColor: accent, color: "#0f172a" }
                                                : isFresh
                                                ? { borderColor: accent, color: accent }
                                                : undefined
                                        }
                                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all outline-none shrink-0 border ${
                                            isActive
                                                ? "border-transparent font-black shadow-sm"
                                                : isFresh
                                                ? "bg-amber-400/15 animate-pulse"
                                                : "border-transparent opacity-80 hover:opacity-100 hover:bg-white/10"
                                        } ${!pin.isRevealed ? "opacity-55 border-dashed border-current/25" : ""}`}
                                    >
                                        <span style={{ color: isActive ? "#0f172a" : accent }}>
                                            <LootPinIcon iconKey={pin.iconKey} className="w-3 h-3" />
                                        </span>
                                        <span>{pin.name}</span>
                                        <span className="text-[10px] font-mono opacity-80">{count}</span>
                                    </button>
                                );
                            })}

                            {isGM && !source.mapImageUrl && (
                                <button
                                    type="button"
                                    onClick={() => handleOpenNewPinModal(50, 50)}
                                    className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold text-amber-300 opacity-80 hover:opacity-100 hover:bg-white/10 whitespace-nowrap outline-none shrink-0"
                                    title="新增探索地點"
                                >
                                    <FaLocationDot className="w-3 h-3" /> 新增地點
                                </button>
                            )}
                        </div>
                    )}

                    {/* Combined Scope Title, Inline Pin Controls & Search Toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 pb-2 border-b border-current/15 shrink-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                            {activePinObj ? (
                                <span
                                    style={{ color: activePinObj.color || "#bb99ff" }}
                                    className="shrink-0"
                                >
                                    <LootPinIcon iconKey={activePinObj.iconKey} className="w-3.5 h-3.5" />
                                </span>
                            ) : (
                                <FaCompass className="w-3.5 h-3.5 text-panel-active shrink-0" />
                            )}
                            <span
                                title={activePinObj?.note || undefined}
                                className="text-xs font-black truncate max-w-[140px] sm:max-w-[190px]"
                            >
                                {activePinObj
                                    ? activePinObj.name
                                    : selectedPinId === "__UNASSIGNED__"
                                    ? "一般發現物"
                                    : "全部發現物"}
                            </span>
                            <span className="font-mono text-[11px] opacity-65 shrink-0">
                                {scopedLootItems.length}
                            </span>

                            {isGM && activePinObj && (
                                <div className="flex items-center gap-0.5 pl-1 border-l border-current/15 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => handleToggleRevealPin(activePinObj.id)}
                                        className={`p-1 rounded outline-none transition-colors ${
                                            activePinObj.isRevealed
                                                ? "text-emerald-400"
                                                : "text-rose-400 hover:text-white"
                                        }`}
                                        title={activePinObj.isRevealed ? "此探索點已對玩家揭露" : "點擊對玩家揭露此探索點"}
                                    >
                                        {activePinObj.isRevealed ? (
                                            <FaEye className="w-3 h-3" />
                                        ) : (
                                            <FaEyeSlash className="w-3 h-3" />
                                        )}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleOpenEditPinModal(activePinObj)}
                                        className="p-1 rounded opacity-65 hover:opacity-100 outline-none"
                                        title="編輯探索點設定"
                                    >
                                        <FaPencil className="w-2.5 h-2.5" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            confirmDeletePinId === activePinObj.id
                                                ? handleDeletePin(activePinObj.id)
                                                : setConfirmDeletePinId(activePinObj.id)
                                        }
                                        onMouseLeave={() => setConfirmDeletePinId(null)}
                                        className={`p-1 rounded outline-none ${
                                            confirmDeletePinId === activePinObj.id
                                                ? "text-rose-400"
                                                : "opacity-65 hover:text-rose-400 hover:opacity-100"
                                        }`}
                                        title={confirmDeletePinId === activePinObj.id ? "再次點擊確認刪除探索點" : "刪除此探索點"}
                                    >
                                        {confirmDeletePinId === activePinObj.id ? (
                                            <FaXmark className="w-3 h-3" />
                                        ) : (
                                            <FaTrash className="w-2.5 h-2.5" />
                                        )}
                                    </button>
                                </div>
                            )}
                        </div>

                        <div className="flex items-center gap-1 flex-wrap">
                            <div className="flex items-center border-b border-current/25 focus-within:border-panel-active px-1 py-0.5 transition-colors">
                                <FaMagnifyingGlass className="w-3 h-3 opacity-55 mr-1.5 shrink-0" />
                                <input
                                    type="text"
                                    value={lootSearch}
                                    onChange={(e) => setLootSearch(e.target.value)}
                                    placeholder="搜尋..."
                                    className="w-16 sm:w-20 bg-transparent text-xs font-bold outline-none placeholder:opacity-45"
                                />
                            </div>

                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setLootSortMode(nextSortMode);
                                }}
                                title={getSortButtonTitle(lootSortMode)}
                                className={`p-1.5 rounded-lg transition-colors outline-none shrink-0 ${
                                    lootSortMode === "default"
                                        ? "opacity-65 hover:opacity-100 hover:bg-white/10"
                                        : "bg-panel-active/25 text-[#d8b4fe]"
                                }`}
                            >
                                {renderSortIcon(lootSortMode)}
                            </button>

                            {isGM && (
                                <div className="flex items-center gap-0.5 pl-1 border-l border-current/15">
                                    {!source.mapImageUrl && (
                                        <button
                                            type="button"
                                            onClick={() => quickMapUploadInputRef.current?.click()}
                                            title="上傳探索地圖"
                                            className="p-1.5 rounded-lg text-sky-400 hover:bg-white/10 outline-none"
                                        >
                                            <FaMap className="w-3 h-3" />
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={handleRandomReveal}
                                        title="隨機揭露一件物品"
                                        className="p-1.5 rounded-lg text-rose-400 hover:bg-white/10 outline-none"
                                    >
                                        <FaDiceD20 className="w-3 h-3" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleBatchRevealScoped(!allScopedRevealed)}
                                        title={allScopedRevealed ? "隱藏目前範圍物品" : "揭露目前範圍物品"}
                                        className={`p-1.5 rounded-lg hover:bg-white/10 outline-none ${
                                            allScopedRevealed ? "text-amber-300" : "text-emerald-300"
                                        }`}
                                    >
                                        {allScopedRevealed ? (
                                            <FaLock className="w-3 h-3" />
                                        ) : (
                                            <FaUnlock className="w-3 h-3" />
                                        )}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setImportShopId(shops[0]?.id || "");
                                            setImportTargetPinId(
                                                selectedPinId && selectedPinId !== "__UNASSIGNED__"
                                                    ? selectedPinId
                                                    : ""
                                            );
                                            setSelectedImportItemIds(new Set());
                                            setShopImportOpen(true);
                                        }}
                                        title="從商店匯入"
                                        className="p-1.5 rounded-lg text-emerald-300 hover:bg-white/10 outline-none"
                                    >
                                        <FaStore className="w-3 h-3" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => importItemsInputRef.current?.click()}
                                        title="匯入戰利品 JSON"
                                        className="p-1.5 rounded-lg opacity-65 hover:opacity-100 hover:bg-white/10 outline-none"
                                    >
                                        <FaUpload className="w-3 h-3" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleExportRegionItems}
                                        title="匯出全區戰利品 JSON"
                                        className="p-1.5 rounded-lg opacity-65 hover:opacity-100 hover:bg-white/10 outline-none"
                                    >
                                        <FaDownload className="w-3 h-3" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setEditingItem(null);
                                            setItemEditTab("basic");
                                            setFormItem({
                                                name: "",
                                                description: "",
                                                imageUrl: "",
                                                imageCrop: { ...DEFAULT_IMAGE_CROP },
                                                pinId:
                                                    selectedPinId && selectedPinId !== "__UNASSIGNED__"
                                                        ? selectedPinId
                                                        : "",
                                                rarity: "none",
                                                category: "backpack",
                                                quantity: 1,
                                                weight: 0,
                                                cost: 0,
                                                isInfinite: false,
                                                isRevealed: false,
                                                isCurrency: false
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

                    {/* Flat Ledger Loot Items List */}
                    <div
                        ref={lootListRef}
                        className="flex-1 min-h-0 overflow-y-auto editor-scrollbar divide-y divide-current/10 pr-1"
                    >
                        {scopedLootItems.length === 0 ? (
                            <div className="text-center py-14 opacity-55 text-xs font-bold">
                                {activePinObj ? `「${activePinObj.name}」目前尚無公開戰利品` : "尚無公開戰利品"}
                            </div>
                        ) : (
                            scopedLootItems.map(item => {
                                const isDepleted = !item.isInfinite && item.quantity <= 0;
                                const qty = takeQuantities[item.id] || 1;
                                const itemPin = item.pinId ? pinLookup.get(item.pinId) : null;

                                return (
                                    <div
                                        key={item.id}
                                        onClick={() => {
                                            playItemInspectSound();
                                            setInspectingItem({
                                                item,
                                                sourceLabel: itemPin
                                                    ? `${source.name} | ${itemPin.name}`
                                                    : item.subCategory
                                                    ? `${source.name} | ${item.subCategory}`
                                                    : source.name
                                            });
                                        }}
                                        className={`group flex items-center justify-between gap-3 py-2.5 px-2 hover:bg-black/15 cursor-pointer transition-colors ${
                                            isDepleted && !isGM ? "opacity-45" : ""
                                        } ${!item.isRevealed ? "opacity-70" : ""}`}
                                    >
                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                                            {item.imageUrl && (
                                                <CroppedImage
                                                    src={item.imageUrl}
                                                    alt={item.name}
                                                    crop={item.imageCrop}
                                                    containerClassName="w-10 h-10 sm:w-11 sm:h-11 rounded-lg shrink-0 border border-white/15 bg-black/25"
                                                />
                                            )}

                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    {isGM && !item.isRevealed && (
                                                        <span className="text-[10px] font-bold text-purple-300 shrink-0">
                                                            [未揭露]
                                                        </span>
                                                    )}
                                                    {item.isCurrency && (
                                                        <span className="text-[10px] font-bold text-amber-300 shrink-0">
                                                            [貨幣]
                                                        </span>
                                                    )}
                                                    {item.isInfinite && (
                                                        <span className="text-[10px] font-bold text-sky-300 shrink-0">
                                                            [無限]
                                                        </span>
                                                    )}
                                                    <span
                                                        className={`font-bold text-sm sm:text-[15px] truncate ${
                                                            RARITY_COLORS[item.rarity || "none"]
                                                        }`}
                                                    >
                                                        {item.name}
                                                    </span>
                                                    {!selectedPinId && itemPin && (
                                                        <span
                                                            style={{ color: itemPin.color || "#bb99ff" }}
                                                            className="inline-flex items-center gap-1 text-[10px] font-bold opacity-85 shrink-0"
                                                        >
                                                            <LootPinIcon iconKey={itemPin.iconKey} className="w-2.5 h-2.5" />
                                                            {itemPin.name}
                                                        </span>
                                                    )}
                                                    {!selectedPinId && !itemPin && item.subCategory && (
                                                        <span className="text-[10px] font-bold opacity-55 shrink-0">
                                                            {item.subCategory}
                                                        </span>
                                                    )}
                                                    {isDepleted && (
                                                        <span className="text-[10px] font-bold text-rose-400 shrink-0">
                                                            已取完
                                                        </span>
                                                    )}
                                                </div>

                                                <div className="flex items-center gap-2 text-xs font-bold opacity-80 mt-0.5">
                                                    <span className="text-amber-400">
                                                        {Number(item.cost || 0).toFixed(2)} GP
                                                    </span>
                                                    <span className="opacity-35">•</span>
                                                    <span>{item.weight || 0} lb</span>
                                                    <span className="opacity-35">•</span>
                                                    <span>{item.isInfinite ? "無限" : `剩餘 ${item.quantity}`}</span>
                                                </div>
                                                {item.description && (
                                                    <p className="text-xs opacity-65 line-clamp-1 mt-0.5">
                                                        {stripRichTextFormatting(item.description)}
                                                    </p>
                                                )}
                                            </div>
                                        </div>

                                        {/* Right Item Controls */}
                                        <div
                                            onClick={(e) => e.stopPropagation()}
                                            className="flex items-center gap-1.5 shrink-0"
                                        >
                                            {isGM ? (
                                                <div className="flex flex-col items-end gap-1 shrink-0">
                                                    {!item.isInfinite && (
                                                        <InlineNumberInput
                                                            value={item.quantity}
                                                            min={0}
                                                            max={99999}
                                                            fallbackValue={item.quantity}
                                                            widthClass="w-[84px]"
                                                            onChange={(nextQty) =>
                                                                saveLoots(
                                                                    loots.map(s =>
                                                                        s.id === source.id
                                                                            ? {
                                                                                  ...s,
                                                                                  items: s.items.map(i =>
                                                                                      i.id === item.id
                                                                                          ? { ...i, quantity: nextQty }
                                                                                          : i
                                                                                  )
                                                                              }
                                                                            : s
                                                                    )
                                                                )
                                                            }
                                                        />
                                                    )}
                                                    <div className="flex items-center gap-0.5">
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                saveLoots(
                                                                    loots.map(s =>
                                                                        s.id === source.id
                                                                            ? {
                                                                                  ...s,
                                                                                  items: s.items.map(i =>
                                                                                      i.id === item.id
                                                                                          ? { ...i, isRevealed: !i.isRevealed }
                                                                                          : i
                                                                                  )
                                                                              }
                                                                            : s
                                                                    )
                                                                )
                                                            }
                                                            className={`p-1 rounded outline-none transition-colors ${
                                                                item.isRevealed
                                                                    ? "text-panel-active"
                                                                    : "opacity-45 hover:opacity-100"
                                                            }`}
                                                            title={item.isRevealed ? "已揭露" : "點擊揭露"}
                                                        >
                                                            {item.isRevealed ? (
                                                                <FaEye className="w-3 h-3" />
                                                            ) : (
                                                                <FaEyeSlash className="w-3 h-3" />
                                                            )}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                playClickSound();
                                                                setMovingItem(item);
                                                                setMoveTargetRegionId(source.id);
                                                                setMoveTargetPinId(item.pinId || "");
                                                            }}
                                                            className="p-1 rounded text-sky-300 opacity-75 hover:opacity-100 outline-none"
                                                            title="移動探索點或地區"
                                                        >
                                                            <FaRightLeft className="w-3 h-3" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setEditingItem(item);
                                                                setItemEditTab("basic");
                                                                setFormItem(item);
                                                                setItemEditorOpen(true);
                                                                playClickSound();
                                                            }}
                                                            className="p-1 rounded opacity-65 hover:opacity-100 outline-none"
                                                            title="編輯"
                                                        >
                                                            <FaPencil className="w-3 h-3" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                confirmDeleteItemId === item.id
                                                                    ? saveLoots(
                                                                          loots.map(s =>
                                                                              s.id === source.id
                                                                                  ? {
                                                                                        ...s,
                                                                                        items: s.items.filter(
                                                                                            i => i.id !== item.id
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
                                                            title="刪除"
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
                                                    {!isDepleted && !item.isInfinite && item.quantity > 1 && (
                                                        <InlineNumberInput
                                                            value={qty}
                                                            min={1}
                                                            max={item.quantity}
                                                            fallbackValue={1}
                                                            widthClass="w-16"
                                                            onChange={(nextQty) =>
                                                                setTakeQuantities(p => ({ ...p, [item.id]: nextQty }))
                                                            }
                                                        />
                                                    )}
                                                    <button
                                                        disabled={isDepleted || processingIds[item.id]}
                                                        onClick={() => handleTakeLoot(item)}
                                                        className={`px-3.5 py-1.5 rounded-full text-xs font-black outline-none transition-all ${
                                                            isDepleted
                                                                ? "bg-black/20 opacity-40 cursor-not-allowed"
                                                                : processingIds[item.id]
                                                                ? "bg-gray-600 text-gray-300 cursor-wait"
                                                                : "bg-panel-active text-white shadow-sm hover:brightness-110"
                                                        }`}
                                                    >
                                                        {processingIds[item.id] ? "處理中" : "拾取"}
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
                                    {activeTokenId ? activeTokenName : "尚未選取角色"}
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
                            <p className="text-sm font-black mb-1">請先設定角色</p>
                            <p className="text-xs opacity-65 max-w-[220px]">
                                請由右上方選單選擇玩家角色，或直接點選地圖上的角色棋子。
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
                                    className="py-1 flex items-center justify-between gap-2 cursor-pointer"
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

                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                playClickSound();
                                                const otherTokens = availableTokens.filter(t => t.id !== activeTokenId);
                                                setGoldGiftTargetId(otherTokens[0]?.id || "");
                                                setGoldGiftAmount("1");
                                                setGoldGiftOpen(true);
                                            }}
                                            title="轉交金幣給隊友"
                                            className="px-2 py-0.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 text-[11px] font-bold outline-none transition-colors"
                                        >
                                            轉交金幣
                                        </button>
                                        <span className="opacity-65">
                                            {isWalletExpanded ? (
                                                <FaCaretUp className="w-3.5 h-3.5" />
                                            ) : (
                                                <FaCaretDown className="w-3.5 h-3.5" />
                                            )}
                                        </span>
                                    </div>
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
                                                title="整合為金幣"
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

                            {/* Flat Inventory Filter Bar */}
                            <div className="flex items-center justify-between pb-1.5 border-b border-current/10 shrink-0">
                                <span className="text-xs font-bold opacity-80">
                                    行囊 {filteredInventory.length}
                                </span>
                                <div className="flex items-center gap-1">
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
                                        行囊內無物品
                                    </div>
                                ) : (
                                    filteredInventory.map(invItem => {
                                        const catObj = INVENTORY_CATEGORIES.find(c => c.id === invItem.category);
                                        const isNewItem = Boolean(invItem.addedAt && nowTimestamp - invItem.addedAt < 60000);

                                        return (
                                            <div
                                                key={invItem.id}
                                                onClick={() => {
                                                    playItemInspectSound();
                                                    setInspectingItem({
                                                        item: invItem,
                                                        sourceLabel: `角色行囊 | ${catObj?.name || "背包"}`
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
                                                            containerClassName="w-9 h-9 rounded-lg shrink-0 border border-white/15 bg-black/25"
                                                        />
                                                    )}
                                                    <div className="min-w-0 flex-1">
                                                        <div className="flex items-center gap-1.5">
                                                            {isNewItem && (
                                                                <span
                                                                    title="新獲得物資"
                                                                    className="w-2 h-2 rounded-full bg-yellow-400 shadow-[0_0_8px_rgba(250,204,21,0.9)] animate-pulse shrink-0"
                                                                />
                                                            )}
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
                                                                {Number(invItem.cost || 0).toFixed(2)} GP
                                                            </span>
                                                            <span className="opacity-35">•</span>
                                                            <span>{invItem.weight || 0} lb</span>
                                                        </div>
                                                    </div>
                                                </div>

                                                <div
                                                    onClick={(e) => e.stopPropagation()}
                                                    className="flex items-center shrink-0"
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            playClickSound();
                                                            const otherTokens = availableTokens.filter(
                                                                t => t.id !== activeTokenId
                                                            );
                                                            setGiftItemTarget(invItem);
                                                            setGiftRecipientId(otherTokens[0]?.id || "");
                                                            setGiftQty(1);
                                                        }}
                                                        title="贈與隊友"
                                                        className="p-2 rounded-lg text-[#bb99ff] hover:bg-panel-active hover:text-white transition-colors outline-none"
                                                    >
                                                        <FaHandHoldingHeart className="w-3.5 h-3.5" />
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

            {/* DM Add / Edit Map Pin Modal */}
            {isGM && pinEditorOpen && (
                <div
                    onClick={() => setPinEditorOpen(false)}
                    className="fixed inset-0 z-[360] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-[370px] flex flex-col rounded-2xl bg-panel-content text-white p-5 border border-panel-inactive shadow-2xl gap-3"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="font-bold text-base">
                                {editingPin ? "編輯探索標記點" : "新增探索標記點"}
                            </h3>
                            <button
                                onClick={() => setPinEditorOpen(false)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <input
                            autoFocus
                            type="text"
                            value={formPin.name || ""}
                            onChange={(e) => setFormPin({ ...formPin, name: e.target.value })}
                            placeholder="探索點名稱，例如：北側密室寶箱"
                            className="w-full bg-panel-base text-white text-sm font-bold rounded-xl p-2.5 outline-none border border-transparent focus:border-panel-active"
                        />

                        <input
                            type="text"
                            value={formPin.note || ""}
                            onChange={(e) => setFormPin({ ...formPin, note: e.target.value })}
                            placeholder="簡短環境提示或標記備註，選填"
                            className="w-full bg-panel-base text-gray-200 text-xs rounded-xl p-2.5 outline-none border border-transparent focus:border-panel-active"
                        />

                        <div className="flex flex-col gap-1.5">
                            <span className="text-[11px] font-bold text-gray-400">迷霧揭露視野範圍</span>
                            <div className="grid grid-cols-4 gap-1.5">
                                {LOOT_PIN_REVEAL_RADII.map(opt => {
                                    const active = (formPin.revealRadius ?? 14) === opt.value;
                                    return (
                                        <button
                                            key={opt.value}
                                            type="button"
                                            onClick={() => {
                                                playClickSound();
                                                setFormPin({ ...formPin, revealRadius: opt.value });
                                            }}
                                            className={`py-1.5 rounded-xl text-xs font-bold border transition-colors outline-none ${
                                                active
                                                    ? "bg-panel-active/25 border-panel-active text-white"
                                                    : "bg-panel-base border-transparent text-gray-400 hover:text-white"
                                            }`}
                                        >
                                            {opt.label}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <span className="text-[11px] font-bold text-gray-400">標記光暈顏色</span>
                            <div className="grid grid-cols-10 gap-1.5 items-center">
                                {LOOT_PIN_COLORS.map(c => {
                                    const active = (formPin.color || "#fbbf24") === c.id;
                                    return (
                                        <button
                                            key={c.id}
                                            type="button"
                                            onClick={() => {
                                                playClickSound();
                                                setFormPin({ ...formPin, color: c.id });
                                            }}
                                            title={c.label}
                                            style={{ backgroundColor: c.id }}
                                            className={`w-6 h-6 rounded-full border-2 transition-transform outline-none justify-self-center ${
                                                active ? "border-white scale-115 shadow-md" : "border-transparent opacity-75 hover:opacity-100"
                                            }`}
                                        />
                                    );
                                })}
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setFormPin({ ...formPin, isRevealed: !formPin.isRevealed });
                            }}
                            className={`w-full h-9 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 outline-none transition-colors ${
                                formPin.isRevealed
                                    ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                                    : "bg-panel-base border-transparent text-gray-400 hover:text-white"
                            }`}
                        >
                            {formPin.isRevealed ? (
                                <>
                                    <FaEye className="w-3.5 h-3.5" /> 立即對玩家揭露此探索點
                                </>
                            ) : (
                                <>
                                    <FaEyeSlash className="w-3.5 h-3.5" /> 暫時隱藏，僅 DM 可見
                                </>
                            )}
                        </button>

                        <div className="flex justify-end gap-2 mt-1 pt-2 border-t border-panel-base">
                            <button
                                onClick={() => setPinEditorOpen(false)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                onClick={handleSavePin}
                                disabled={!formPin.name?.trim()}
                                className="px-5 py-1.5 rounded-full text-xs font-bold bg-panel-active text-white outline-none disabled:opacity-50"
                            >
                                儲存標記
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Player Item Gift Modal */}
            {giftItemTarget && (
                <div
                    onClick={() => setGiftItemTarget(null)}
                    className="fixed inset-0 z-[280] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-[350px] flex flex-col rounded-2xl bg-panel-content text-white p-5 border border-panel-inactive shadow-2xl gap-3"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="font-bold text-base">贈與隊友</h3>
                            <button
                                onClick={() => setGiftItemTarget(null)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="p-2.5 rounded-xl bg-panel-base flex items-center justify-between">
                            <span className={`font-bold text-sm truncate ${RARITY_COLORS[giftItemTarget.rarity || "none"]}`}>
                                {giftItemTarget.name}
                            </span>
                            <span className="text-xs font-bold text-gray-400 shrink-0">
                                持有：{giftItemTarget.quantity}
                            </span>
                        </div>

                        <StorySelect
                            value={giftRecipientId}
                            options={otherPlayerOptions}
                            placeholder="選擇接收隊友"
                            emptyText="場上無其他玩家角色"
                            variant="subtle"
                            onChange={setGiftRecipientId}
                        />

                        <div className="flex items-center justify-between bg-panel-base px-3 py-2 rounded-xl">
                            <span className="text-xs font-bold text-gray-300">數量</span>
                            <InlineNumberInput
                                value={giftQty}
                                min={1}
                                max={giftItemTarget.quantity || 1}
                                fallbackValue={1}
                                widthClass="w-24"
                                onChange={setGiftQty}
                            />
                        </div>

                        <div className="flex justify-end gap-2 mt-1">
                            <button
                                onClick={() => setGiftItemTarget(null)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                onClick={handleExecuteItemGift}
                                disabled={!giftRecipientId}
                                className="px-5 py-1.5 rounded-full text-xs font-bold bg-panel-active text-white outline-none disabled:opacity-50"
                            >
                                確認
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Player Direct Gold Gift Modal */}
            {goldGiftOpen && (
                <div
                    onClick={() => setGoldGiftOpen(false)}
                    className="fixed inset-0 z-[280] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-[340px] flex flex-col rounded-2xl bg-panel-content text-white p-5 border border-panel-inactive shadow-2xl gap-3"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="font-bold text-base">轉交金幣</h3>
                            <button
                                onClick={() => setGoldGiftOpen(false)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <StorySelect
                            value={goldGiftTargetId}
                            options={otherPlayerOptions}
                            placeholder="選擇接收隊友"
                            emptyText="場上無其他玩家角色"
                            variant="subtle"
                            onChange={setGoldGiftTargetId}
                        />

                        <div className="flex items-center justify-between bg-panel-base px-3 py-2 rounded-xl">
                            <span className="text-xs font-bold text-amber-400">金額 GP</span>
                            <input
                                type="text"
                                inputMode="decimal"
                                value={goldGiftAmount}
                                onChange={(e) => {
                                    if (e.target.value === "" || /^\d*\.?\d*$/.test(e.target.value)) {
                                        setGoldGiftAmount(e.target.value);
                                    }
                                }}
                                className="w-24 bg-panel-content text-right text-sm font-black text-amber-300 rounded-lg px-2 py-1 outline-none"
                            />
                        </div>

                        <div className="flex justify-end gap-2 mt-1">
                            <button
                                onClick={() => setGoldGiftOpen(false)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                onClick={handleExecuteGoldGift}
                                disabled={!goldGiftTargetId}
                                className="px-5 py-1.5 rounded-full text-xs font-bold bg-amber-600 text-white outline-none disabled:opacity-50"
                            >
                                確認
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* DM Quick Move Item Modal */}
            {isGM && movingItem && (
                <div
                    onClick={() => setMovingItem(null)}
                    className="fixed inset-0 z-[280] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-[350px] flex flex-col rounded-2xl bg-panel-content text-white p-5 border border-panel-inactive shadow-2xl gap-3"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="font-bold text-base">移動物品位置</h3>
                            <button
                                onClick={() => setMovingItem(null)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <p className="text-xs font-bold text-amber-300 truncate">{movingItem.name}</p>

                        <StorySelect
                            value={moveTargetRegionId || source.id}
                            options={moveRegionOptions}
                            variant="subtle"
                            onChange={(val) => {
                                setMoveTargetRegionId(val);
                                setMoveTargetPinId("");
                            }}
                        />

                        <StorySelect
                            value={moveTargetPinId}
                            options={moveTargetPinOptions}
                            variant="subtle"
                            onChange={setMoveTargetPinId}
                        />

                        <div className="flex justify-end gap-2 mt-1">
                            <button
                                onClick={() => setMovingItem(null)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                onClick={handleConfirmMoveItem}
                                className="px-5 py-1.5 rounded-full text-xs font-bold bg-panel-active text-white outline-none"
                            >
                                確認
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* DM Import From Shop Modal */}
            {isGM && shopImportOpen && (
                <div
                    onClick={() => setShopImportOpen(false)}
                    className="fixed inset-0 z-[280] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-[400px] max-h-[80vh] flex flex-col rounded-2xl bg-panel-content text-white p-5 border border-panel-inactive shadow-2xl gap-3 overflow-hidden"
                    >
                        <div className="flex items-center justify-between shrink-0">
                            <h3 className="font-bold text-base">從商店匯入</h3>
                            <button
                                onClick={() => setShopImportOpen(false)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <StorySelect
                            value={importShopId}
                            options={shopImportSelectOptions}
                            placeholder="選擇來源商店"
                            emptyText="無可用商店"
                            variant="subtle"
                            onChange={(val) => {
                                setImportShopId(val);
                                setSelectedImportItemIds(new Set());
                            }}
                        />

                        <StorySelect
                            value={importTargetPinId}
                            options={importPinSelectOptions}
                            variant="subtle"
                            onChange={setImportTargetPinId}
                        />

                        <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar flex flex-col gap-1.5 pr-0.5">
                            {(() => {
                                const targetShop = shops.find(s => s.id === importShopId);
                                const items = targetShop?.items || [];
                                if (items.length === 0) {
                                    return (
                                        <p className="text-xs text-gray-500 text-center py-6 font-bold">
                                            商店內無商品
                                        </p>
                                    );
                                }
                                return items.map(it => {
                                    const checked = selectedImportItemIds.has(it.id);
                                    return (
                                        <label
                                            key={it.id}
                                            className={`flex items-center justify-between p-2.5 rounded-xl cursor-pointer border ${
                                                checked
                                                    ? "bg-panel-active/20 border-panel-active"
                                                    : "bg-panel-base border-transparent"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2 min-w-0">
                                                <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => {
                                                        const next = new Set(selectedImportItemIds);
                                                        if (next.has(it.id)) next.delete(it.id);
                                                        else next.add(it.id);
                                                        setSelectedImportItemIds(next);
                                                    }}
                                                />
                                                <span className={`text-xs font-bold truncate ${RARITY_COLORS[it.rarity || "none"]}`}>
                                                    {it.name}
                                                </span>
                                            </div>
                                            <span className="text-xs font-bold text-amber-400 shrink-0">
                                                {it.cost} GP
                                            </span>
                                        </label>
                                    );
                                });
                            })()}
                        </div>

                        <div className="flex justify-end gap-2 shrink-0">
                            <button
                                onClick={() => setShopImportOpen(false)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                onClick={handleConfirmImportFromShop}
                                disabled={selectedImportItemIds.size === 0}
                                className="px-5 py-1.5 rounded-full text-xs font-bold bg-panel-active text-white outline-none disabled:opacity-50"
                            >
                                匯入 {selectedImportItemIds.size} 項
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Logs Modal */}
            {logModalOpen && (
                <div
                    onClick={() => setLogModalOpen(false)}
                    className="fixed inset-0 z-[300] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-[420px] h-[75vh] flex flex-col shadow-2xl rounded-2xl bg-panel-content text-white p-5 border border-panel-inactive"
                    >
                        <div className="flex items-center justify-between mb-3 shrink-0">
                            <div className="flex items-center gap-2">
                                <FaScroll className="w-4 h-4 text-amber-400" />
                                <h3 className="font-bold text-base">冒險日誌</h3>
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
                                    尚無紀錄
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
                            關閉
                        </button>
                    </div>
                </div>
            )}

            {/* Item Detail Inspection Popup */}
            {inspectingItem && (
                <div
                    onClick={() => setInspectingItem(null)}
                    className="fixed inset-0 z-[250] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            backgroundColor: themeObj.bg,
                            color: themeObj.text,
                            borderColor: themeObj.border || "rgba(255,255,255,0.2)"
                        }}
                        className="w-full max-w-[400px] max-h-[82vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden"
                    >
                        {inspectingItem.item.imageUrl && (
                            <CroppedImage
                                src={inspectingItem.item.imageUrl}
                                alt={inspectingItem.item.name}
                                crop={inspectingItem.item.imageCrop}
                                title="點擊檢視完整圖片"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    playItemInspectSound();
                                    setLightboxImage({
                                        src: inspectingItem.item.imageUrl!,
                                        title: inspectingItem.item.name
                                    });
                                }}
                                containerClassName="w-full h-56 bg-black/30 border-b border-current/15 shrink-0"
                            />
                        )}
                        <div className="p-5 overflow-y-auto editor-scrollbar flex-1">
                            <div className="flex items-start justify-between gap-2 border-b border-current/15 pb-3 mb-3">
                                <div className="min-w-0 flex-1">
                                    <span className="text-[11px] font-bold opacity-70 block mb-0.5">
                                        {inspectingItem.sourceLabel}
                                    </span>
                                    <h3
                                        className={`text-xl font-black break-words ${
                                            RARITY_COLORS[inspectingItem.item.rarity || "none"]
                                        }`}
                                    >
                                        {inspectingItem.item.name}
                                    </h3>
                                </div>
                                <button
                                    onClick={() => setInspectingItem(null)}
                                    className="p-1.5 opacity-60 hover:opacity-100 outline-none shrink-0"
                                >
                                    <FaXmark className="w-4 h-4" />
                                </button>
                            </div>

                            <div className="flex flex-wrap items-center justify-center gap-2 py-2 px-3 mb-3.5 rounded-xl bg-black/25 border border-current/10 text-xs font-bold text-center">
                                <span className={RARITY_COLORS[inspectingItem.item.rarity || "none"]}>
                                    稀有度：{RARITY_LABELS[inspectingItem.item.rarity || "none"]}
                                </span>
                                <span className="opacity-40">|</span>
                                <span className="text-amber-400">
                                    價值：{Number(inspectingItem.item.cost || 0).toFixed(2)} GP
                                </span>
                                <span className="opacity-40">|</span>
                                <span>
                                    重量：{inspectingItem.item.weight || 0} lb
                                </span>
                                {inspectingItem.item.isCurrency && (
                                    <>
                                        <span className="opacity-40">|</span>
                                        <span className="text-amber-300">貨幣袋</span>
                                    </>
                                )}
                            </div>

                            <div className="opacity-95">
                                <ItemRichTextRenderer
                                    content={inspectingItem.item.description}
                                    emptyText="無詳細說明。"
                                />
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* DM Add / Edit Loot Item Modal with Unified StorySelect */}
            {isGM && itemEditorOpen && (
                <div className="fixed inset-0 z-[260] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
                    <div className="w-full max-w-[400px] max-h-[90vh] flex flex-col rounded-2xl bg-panel-content text-white p-5 border border-panel-inactive shadow-2xl overflow-hidden">
                        <div className="flex items-center justify-between mb-3 shrink-0">
                            <h3 className="font-bold text-base">
                                {editingItem ? "編輯戰利品" : "新增戰利品"}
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
                                物品圖片
                            </button>
                        </div>

                        <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar pr-0.5">
                            {itemEditTab === "basic" && (
                                <div className="flex flex-col gap-3">
                                    <input
                                        autoFocus
                                        type="text"
                                        value={formItem.name || ""}
                                        onChange={(e) => setFormItem({ ...formItem, name: e.target.value })}
                                        placeholder="戰利品名稱"
                                        className={`w-full bg-panel-base text-sm font-bold rounded-xl p-2.5 outline-none border border-transparent focus:border-panel-active ${
                                            RARITY_COLORS[formItem.rarity || "none"]
                                        }`}
                                    />

                                    <StorySelect
                                        value={formItem.pinId || ""}
                                        options={currentRegionPinOptions}
                                        variant="subtle"
                                        onChange={(val) => setFormItem({ ...formItem, pinId: val })}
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
                                            label="掉落數量"
                                            value={formItem.quantity ?? 1}
                                            min={0}
                                            step={1}
                                            isInteger={true}
                                            disabled={Boolean(formItem.isInfinite)}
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
                                            label="估算價值 GP"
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
                                        placeholder="輸入戰利品描述與效果..."
                                    />

                                    <div className="grid grid-cols-3 gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => setFormItem({ ...formItem, isRevealed: !formItem.isRevealed })}
                                            className={`h-9 rounded-xl text-xs font-bold border outline-none transition-colors ${
                                                formItem.isRevealed
                                                    ? "bg-panel-active/20 border-panel-active text-[#d8b4fe]"
                                                    : "bg-panel-base border-transparent text-gray-400"
                                            }`}
                                        >
                                            {formItem.isRevealed ? "已揭露" : "暫時隱藏"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setFormItem({ ...formItem, isInfinite: !formItem.isInfinite })}
                                            className={`h-9 rounded-xl text-xs font-bold border outline-none transition-colors ${
                                                formItem.isInfinite
                                                    ? "bg-sky-500/20 border-sky-500 text-sky-300"
                                                    : "bg-panel-base border-transparent text-gray-400"
                                            }`}
                                        >
                                            重複抽取
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setFormItem({ ...formItem, isCurrency: !formItem.isCurrency })}
                                            className={`h-9 rounded-xl text-xs font-bold border outline-none transition-colors ${
                                                formItem.isCurrency
                                                    ? "bg-amber-500/20 border-amber-500 text-amber-300"
                                                    : "bg-panel-base border-transparent text-gray-400"
                                            }`}
                                        >
                                            金錢拾取
                                        </button>
                                    </div>
                                </div>
                            )}

                            {itemEditTab === "image" && (
                                <div className="flex flex-col gap-3">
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
                                        <ImageCropper
                                            src={formItem.imageUrl}
                                            crop={formItem.imageCrop}
                                            aspectClassName="h-48"
                                            onChange={(nextCrop) =>
                                                setFormItem({ ...formItem, imageCrop: nextCrop })
                                            }
                                        />
                                    ) : (
                                        <div className="w-full h-48 rounded-xl bg-panel-base border border-dashed border-panel-inactive flex flex-col items-center justify-center text-gray-500 text-xs font-bold gap-2">
                                            <FaImage className="w-6 h-6 opacity-40" />
                                            <span>尚未設定圖片</span>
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
                                onClick={handleSaveLootItem}
                                disabled={!formItem.name?.trim()}
                                className="px-5 py-1.5 rounded-full text-xs font-bold bg-panel-active text-white outline-none disabled:opacity-50"
                            >
                                儲存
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
                            <h3 className="font-bold text-base">選擇戰利品匯入方式</h3>
                            <button
                                type="button"
                                onClick={() => setPendingImportItems(null)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <p className="text-xs text-gray-300 leading-relaxed">
                            即將匯入 <span className="text-amber-300 font-black">{pendingImportItems.length}</span> 件戰利品至「{source.name}」，目前全區已有{" "}
                            <span className="text-white font-black">{source.items.length}</span> 件戰利品。
                        </p>

                        <div className="flex flex-col gap-2 mt-1">
                            <button
                                type="button"
                                onClick={() => applyLootItemsImport(pendingImportItems, "replace_all")}
                                className="w-full py-2.5 px-3 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-500 text-white transition-colors outline-none"
                            >
                                清空全區並全部覆蓋
                            </button>
                            {selectedPinId && (
                                <button
                                    type="button"
                                    onClick={() => applyLootItemsImport(pendingImportItems, "replace_scope")}
                                    className="w-full py-2.5 px-3 rounded-xl text-xs font-black bg-amber-600 hover:bg-amber-500 text-white transition-colors outline-none"
                                >
                                    僅覆蓋「{activePinObj ? activePinObj.name : "一般發現物"}」
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={() => applyLootItemsImport(pendingImportItems, "append")}
                                className="w-full py-2.5 px-3 rounded-xl text-xs font-black bg-panel-active hover:brightness-110 text-white transition-all outline-none"
                            >
                                保留原有戰利品並附加匯入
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