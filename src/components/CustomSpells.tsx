// src/components/CustomSpells.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import { FULL_BACKUP_RESTORED_EVENT } from "./Settings/fullBackup";
import {
    FaArrowDownAZ,
    FaArrowDownWideShort,
    FaArrowUpShortWide,
    FaArrowsRotate,
    FaCirclePlus,
    FaCopy,
    FaDownload,
    FaFilm,
    FaMagnifyingGlass,
    FaPencil,
    FaTag,
    FaTrash,
    FaUpload,
    FaWandMagicSparkles,
    FaXmark
} from "react-icons/fa6";
import { APP_KEY, ASSET_LOCATION } from "../config";
import { constants } from "../constants";
import { Spell, Spells } from "../types/spells";
import { getSpell, spellIDs } from "../effects/spellCatalog";
import { sendSpellsUpdate } from "../effects/localSpells";
import { StorySelect, StorySelectOption } from "./StoryManager/StoryDropdown";

const newSpellModalID = constants.NEW_SPELL_MODAL_ID;
import { useOBR } from "../react-obr/providers";
import {
    downloadFileFromString,
    loadJSONFile,
    playClickSound,
    safeJsonParse
} from "../utils";

type CustomSortMode = "newest" | "oldest" | "name";

const DEFAULT_CATEGORY_PRESETS = [
    "武器攻擊",
    "元素法術",
    "治療增益",
    "控制減益",
    "光環結界",
    "怪物特技",
    "環境演出"
];

function getWorkshopModalSize(viewWidth: number, viewHeight: number): [number, number] {
    const width = Math.min(1220, Math.max(820, Math.floor(viewWidth * 0.92)));
    const height = Math.min(760, Math.max(520, Math.floor(viewHeight * 0.88)));
    return [width, height];
}

function verifySpells(spells: unknown): Spells | null {
    if (spells == null || typeof spells !== "object" || Array.isArray(spells)) {
        return null;
    }
    for (const [key, spell] of Object.entries(spells)) {
        if (typeof key !== "string" || typeof spell !== "object" || Array.isArray(spell)) {
            return null;
        }
    }
    return spells as Spells;
}

function resolveSpellThumbUrl(spell: Spell): string | null {
    if (spell.thumbnail) {
        if (/^https?:\/\//i.test(spell.thumbnail) || spell.thumbnail.startsWith("data:")) {
            return spell.thumbnail;
        }
        return `${ASSET_LOCATION}/${spell.thumbnail}`;
    }
    const firstCustomImg = (spell.blueprints || []).find(
        bp => bp.customAsset?.url && bp.customAsset.mime !== "video/webm"
    );
    return firstCustomImg?.customAsset?.url || null;
}

export default function CustomSpells() {
    const obr = useOBR();
    const [customSpellIds, setCustomSpellIds] = useState<string[]>([]);
    const [searchKeyword, setSearchKeyword] = useState<string>("");
    const [debouncedSearch, setDebouncedSearch] = useState<string>("");
    const [categoryFilter, setCategoryFilter] = useState<string>("all");
    const [sortMode, setSortMode] = useState<CustomSortMode>("newest");
    const [copyDialogOpen, setCopyDialogOpen] = useState<boolean>(false);
    const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
    const [clearAllDialogOpen, setClearAllDialogOpen] = useState<boolean>(false);
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [categoryEditTarget, setCategoryEditTarget] = useState<{
        id: string;
        name: string;
        category: string;
    } | null>(null);
    const [statusNotice, setStatusNotice] = useState<string | null>(null);
    const [refreshTick, setRefreshTick] = useState<number>(0);

    const fileInputRef = useRef<HTMLInputElement | null>(null);

    // Debounce search input to keep scrolling and typing responsive
    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedSearch(searchKeyword.trim().toLowerCase());
        }, 120);
        return () => window.clearTimeout(timer);
    }, [searchKeyword]);

    const showNotice = useCallback((msg: string) => {
        setStatusNotice(msg);
        window.setTimeout(() => {
            setStatusNotice(prev => (prev === msg ? null : prev));
        }, 2400);
    }, []);

    // Persist spell ID list across localStorage, room metadata, and current scene metadata
    const persistSpellList = useCallback(async (nextList: string[]) => {
        const cleanList = Array.from(new Set(nextList.filter(Boolean)));
        localStorage.setItem(constants.SPELL_LIST_METADATA_KEY, JSON.stringify(cleanList));
        setCustomSpellIds(cleanList);
        setRefreshTick(t => t + 1);

        try {
            await Promise.all([
                OBR.scene.setMetadata({ [constants.SPELL_LIST_METADATA_KEY]: cleanList }),
                OBR.room.setMetadata({ [constants.SPELL_LIST_METADATA_KEY]: cleanList })
            ]);
            sendSpellsUpdate("all");
        } catch {
            // Scene may not be ready yet; localStorage copy remains intact
        }
    }, []);

    // Merge spell lists from localStorage, room metadata, and scene metadata so spells persist across map switches
    const loadAndReconcileSpells = useCallback(async () => {
        const localList = safeJsonParse<string[]>(
            localStorage.getItem(constants.SPELL_LIST_METADATA_KEY),
            []
        );

        let sceneList: string[] = [];
        let roomList: string[] = [];
        if (OBR.isReady) {
            try {
                const [sceneMeta, roomMeta] = await Promise.all([
                    OBR.scene.getMetadata(),
                    OBR.room.getMetadata()
                ]);
                if (Array.isArray(sceneMeta[constants.SPELL_LIST_METADATA_KEY])) {
                    sceneList = sceneMeta[constants.SPELL_LIST_METADATA_KEY] as string[];
                }
                if (Array.isArray(roomMeta[constants.SPELL_LIST_METADATA_KEY])) {
                    roomList = roomMeta[constants.SPELL_LIST_METADATA_KEY] as string[];
                }
            } catch {
                // Ignore metadata read errors before scene is open
            }
        }

        const merged = Array.from(new Set([...localList, ...roomList, ...sceneList])).filter(
            id => getSpell(`$.${id}`, true) !== undefined
        );
        setCustomSpellIds(merged);
        setRefreshTick(t => t + 1);

        // Restore missing scene metadata automatically when GM switches to another map
        if (OBR.isReady && obr.player?.role === "GM" && merged.length > sceneList.length) {
            OBR.scene.setMetadata({ [constants.SPELL_LIST_METADATA_KEY]: merged }).catch(() => {});
        }
    }, [obr.player?.role]);

    useEffect(() => {
        if (!obr.ready) return;
        loadAndReconcileSpells();

        let lastSceneSig = "";
        let lastRoomSig = "";
        const unsubScene = OBR.scene.onMetadataChange(meta => {
            const sig = JSON.stringify(meta?.[constants.SPELL_LIST_METADATA_KEY] ?? null);
            if (sig === lastSceneSig) return;
            lastSceneSig = sig;
            loadAndReconcileSpells();
        });
        const unsubRoom = OBR.room.onMetadataChange(meta => {
            const sig = JSON.stringify(meta?.[constants.SPELL_LIST_METADATA_KEY] ?? null);
            if (sig === lastRoomSig) return;
            lastRoomSig = sig;
            loadAndReconcileSpells();
        });
        const onStorage = (e: StorageEvent) => {
            if (
                e.key === constants.SPELL_LIST_METADATA_KEY ||
                (e.key && e.key.startsWith(`${APP_KEY}/spells/`))
            ) {
                loadAndReconcileSpells();
            }
        };
        const onFullRestore = () => {
            loadAndReconcileSpells();
        };
        window.addEventListener("storage", onStorage);
        window.addEventListener(FULL_BACKUP_RESTORED_EVENT, onFullRestore);

        return () => {
            unsubScene();
            unsubRoom();
            window.removeEventListener("storage", onStorage);
            window.removeEventListener(FULL_BACKUP_RESTORED_EVENT, onFullRestore);
        };
    }, [obr.ready, loadAndReconcileSpells]);

    const openWorkshopModal = useCallback((spellId?: string) => {
        playClickSound();
        Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]).then(
            ([viewWidth, viewHeight]) => {
                const [width, height] = getWorkshopModalSize(viewWidth, viewHeight);
                const url = spellId ? `/new-spell-modal/${spellId}` : "/new-spell-modal";
                OBR.modal.open({
                    id: newSpellModalID,
                    url,
                    width,
                    height,
                    fullScreen: false
                });
            }
        );
    }, []);

    const handleDeleteSpell = async (spellID: string) => {
        playClickSound();
        localStorage.removeItem(`${APP_KEY}/spells/${spellID}`);
        const next = customSpellIds.filter(id => id !== spellID);
        await persistSpellList(next);
        setConfirmDeleteId(null);
        showNotice("已刪除自訂法術");
    };

    const handleRemoveAllSpells = async () => {
        playClickSound();
        for (const id of customSpellIds) {
            localStorage.removeItem(`${APP_KEY}/spells/${id}`);
        }
        await persistSpellList([]);
        setClearAllDialogOpen(false);
        showNotice("已清空全部自訂法術");
    };

    const handleExportSpells = () => {
        playClickSound();
        const bundle: Spells = {};
        for (const id of customSpellIds) {
            const raw = localStorage.getItem(`${APP_KEY}/spells/${id}`);
            if (!raw) continue;
            const parsed = safeJsonParse<Spell | null>(raw, null);
            if (parsed) bundle[id] = parsed;
        }
        downloadFileFromString(JSON.stringify(bundle, null, 2), "embers_custom_spells.json");
        showNotice(`已匯出 ${Object.keys(bundle).length} 項自訂法術`);
    };

    const handleImportSpells = async (spells: Spells | null) => {
        if (!spells) {
            OBR.notification.show("法術 JSON 格式無效", "ERROR");
            return;
        }
        const nextList = [...customSpellIds];
        const baseNow = Date.now();
        let count = 0;
        for (const [id, spell] of Object.entries(spells)) {
            const cleanId = id.replace(/^\$\./, "").trim();
            if (!cleanId) continue;
            const withTimestamp: Spell = {
                ...spell,
                createdAt: typeof spell.createdAt === "number" ? spell.createdAt : baseNow + count
            };
            localStorage.setItem(`${APP_KEY}/spells/${cleanId}`, JSON.stringify(withTimestamp));
            if (!nextList.includes(cleanId)) {
                nextList.push(cleanId);
            }
            count++;
        }
        await persistSpellList(nextList);
        showNotice(`已匯入 ${count} 項自訂法術並同步全房`);
    };

    const handleSaveQuickCategory = () => {
        if (!categoryEditTarget) return;
        playClickSound();
        const storageKey = `${APP_KEY}/spells/${categoryEditTarget.id}`;
        const raw = localStorage.getItem(storageKey);
        const existing = safeJsonParse<Spell | null>(raw, null) || getSpell(`$.${categoryEditTarget.id}`, true);
        if (!existing) {
            setCategoryEditTarget(null);
            return;
        }

        const trimmed = categoryEditTarget.category.trim();
        const updated: Spell = { ...existing };
        if (trimmed) {
            updated.category = trimmed;
        } else {
            delete updated.category;
        }

        localStorage.setItem(storageKey, JSON.stringify(updated));
        sendSpellsUpdate("all");
        setRefreshTick(t => t + 1);
        setCategoryEditTarget(null);
        showNotice(trimmed ? `已歸類至「${trimmed}」` : "已改為未分類");
    };

    const handleCopySpellCode = (spellID: string) => {
        playClickSound();
        navigator.clipboard?.writeText(`$.${spellID}`).catch(() => {});
        showNotice(`已複製代碼：$.${spellID}`);
    };

    const handleManualSyncAll = () => {
        playClickSound();
        sendSpellsUpdate("all");
        showNotice("已向全房玩家推送最新法術庫");
    };

    const handleCycleSortMode = () => {
        playClickSound();
        setSortMode(prev => (prev === "newest" ? "oldest" : prev === "oldest" ? "name" : "newest"));
    };

    const allResolvedCustomSpells = useMemo(() => {
        void refreshTick;
        return customSpellIds
            .map((id, orderIdx) => {
                const spell = getSpell(`$.${id}`, true);
                if (!spell) return null;
                const category = (spell.category || "").trim();
                const sortTime = typeof spell.createdAt === "number" ? spell.createdAt : orderIdx;
                return { id, spell, category, sortTime };
            })
            .filter(
                (entry): entry is { id: string; spell: Spell; category: string; sortTime: number } =>
                    entry !== null
            );
    }, [customSpellIds, refreshTick]);

    const existingCategoryNames = useMemo(() => {
        const set = new Set<string>();
        for (const item of allResolvedCustomSpells) {
            if (item.category) set.add(item.category);
        }
        return Array.from(set).sort((a, b) => a.localeCompare(b, "zh-Hant"));
    }, [allResolvedCustomSpells]);

    const categoryFilterOptions: StorySelectOption[] = useMemo(() => {
        const hasUncategorized = allResolvedCustomSpells.some(item => !item.category);
        const opts: StorySelectOption[] = [{ value: "all", label: "全部分類" }];
        for (const cat of existingCategoryNames) {
            opts.push({ value: cat, label: cat });
        }
        if (hasUncategorized) {
            opts.push({ value: "__uncategorized__", label: "未分類" });
        }
        return opts;
    }, [existingCategoryNames, allResolvedCustomSpells]);

    // Reset filter if the active category no longer has any items
    useEffect(() => {
        if (
            categoryFilter !== "all" &&
            categoryFilter !== "__uncategorized__" &&
            !existingCategoryNames.includes(categoryFilter)
        ) {
            setCategoryFilter("all");
        }
    }, [categoryFilter, existingCategoryNames]);

    const resolvedSpells = useMemo(() => {
        const filtered = allResolvedCustomSpells.filter(({ id, spell, category }) => {
            if (categoryFilter === "__uncategorized__" && category !== "") return false;
            if (
                categoryFilter !== "all" &&
                categoryFilter !== "__uncategorized__" &&
                category !== categoryFilter
            ) {
                return false;
            }
            if (!debouncedSearch) return true;
            return (
                id.toLowerCase().includes(debouncedSearch) ||
                (spell.name || "").toLowerCase().includes(debouncedSearch) ||
                category.toLowerCase().includes(debouncedSearch)
            );
        });

        return [...filtered].sort((a, b) => {
            if (sortMode === "newest") {
                if (b.sortTime !== a.sortTime) return b.sortTime - a.sortTime;
            } else if (sortMode === "oldest") {
                if (a.sortTime !== b.sortTime) return a.sortTime - b.sortTime;
            }
            return (a.spell.name || a.id).localeCompare(b.spell.name || b.id, "zh-Hant");
        });
    }, [allResolvedCustomSpells, categoryFilter, debouncedSearch, sortMode]);

    const categoryPresetSuggestions = useMemo(() => {
        return Array.from(new Set([...DEFAULT_CATEGORY_PRESETS, ...existingCategoryNames]));
    }, [existingCategoryNames]);

    const templateOptions: StorySelectOption[] = useMemo(() => {
        const builtinOpts = spellIDs
            .slice()
            .sort((a, b) => a.localeCompare(b))
            .map(id => {
                const sp = getSpell(id, true);
                return sp ? { value: id, label: sp.name || id } : null;
            })
            .filter((o): o is StorySelectOption => o !== null);
        return builtinOpts;
    }, []);

    const sortButtonTitle =
        sortMode === "newest"
            ? "目前排序：最新優先，點擊切換"
            : sortMode === "oldest"
            ? "目前排序：最舊優先，點擊切換"
            : "目前排序：名稱順序，點擊切換";

    return (
        <div className="flex flex-col gap-2.5 px-1 pb-6 text-white font-sans select-none">
            <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={e => loadJSONFile(e, json => handleImportSpells(verifySpells(json)))}
            />

            {statusNotice && (
                <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[300] px-4 py-1.5 rounded-full bg-slate-200/95 text-slate-950 border border-white shadow-lg text-xs font-black animate-in fade-in slide-in-from-top-2 duration-150 pointer-events-none">
                    {statusNotice}
                </div>
            )}

            {/* Header & Primary Workshop Entry */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-panel-inactive">
                <div className="flex items-center gap-2 min-w-0">
                    <FaWandMagicSparkles className="w-4 h-4 text-[#bb99ff] shrink-0" />
                    <h3 className="text-sm font-black text-white truncate">自訂法術工坊</h3>
                    <span className="text-[11px] font-mono font-bold text-gray-400">
                        {customSpellIds.length}
                    </span>
                </div>

                <button
                    type="button"
                    onClick={() => openWorkshopModal()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-panel-active hover:brightness-110 text-white shadow-sm outline-none transition-all shrink-0"
                >
                    <FaCirclePlus className="w-3.5 h-3.5" /> 新增法術
                </button>
            </div>

            {/* Search & Compact Utility Strip */}
            <div className="flex items-center justify-between gap-2">
                <div className="flex-1 min-w-0 flex items-center border-b border-panel-inactive focus-within:border-panel-active px-1 py-1 transition-colors">
                    <FaMagnifyingGlass className="w-3 h-3 text-gray-400 mr-1.5 shrink-0" />
                    <input
                        type="text"
                        value={searchKeyword}
                        onChange={e => setSearchKeyword(e.target.value)}
                        placeholder="搜尋法術名稱、分類或代碼..."
                        className="flex-1 min-w-0 bg-transparent text-xs font-bold text-white outline-none placeholder:text-gray-500"
                    />
                    {searchKeyword && (
                        <button
                            type="button"
                            onClick={() => setSearchKeyword("")}
                            className="text-gray-400 hover:text-white outline-none"
                        >
                            <FaXmark className="w-3 h-3" />
                        </button>
                    )}
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            setSelectedTemplateId("");
                            setCopyDialogOpen(true);
                        }}
                        title="複製現有法術並魔改"
                        className="p-1.5 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 outline-none transition-colors"
                    >
                        <FaCopy className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        title="匯入法術包 JSON"
                        className="p-1.5 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 outline-none transition-colors"
                    >
                        <FaUpload className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={handleExportSpells}
                        disabled={customSpellIds.length === 0}
                        title="匯出全部自訂法術包"
                        className="p-1.5 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 disabled:opacity-35 outline-none transition-colors"
                    >
                        <FaDownload className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={handleManualSyncAll}
                        disabled={customSpellIds.length === 0}
                        title="立即推送法術庫給全房玩家"
                        className="p-1.5 rounded-lg text-sky-300 hover:text-white hover:bg-white/10 disabled:opacity-35 outline-none transition-colors"
                    >
                        <FaArrowsRotate className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            setClearAllDialogOpen(true);
                        }}
                        disabled={customSpellIds.length === 0}
                        title="清空全部自訂法術"
                        className="p-1.5 rounded-lg text-gray-400 hover:text-rose-400 hover:bg-white/10 disabled:opacity-35 outline-none transition-colors"
                    >
                        <FaTrash className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>

            {/* Category Filter Dropdown & Icon-only Sort Toggle */}
            {customSpellIds.length > 0 && (
                <div className="flex items-center gap-1.5">
                    <div className="flex-1 min-w-0">
                        <StorySelect
                            value={categoryFilter}
                            options={categoryFilterOptions}
                            variant="subtle"
                            onChange={setCategoryFilter}
                        />
                    </div>
                    <button
                        type="button"
                        onClick={handleCycleSortMode}
                        title={sortButtonTitle}
                        className={`h-8 w-8 rounded-xl border flex items-center justify-center shrink-0 outline-none transition-colors ${
                            sortMode === "newest"
                                ? "bg-panel-active/20 border-panel-active/60 text-[#d8b4fe]"
                                : sortMode === "oldest"
                                ? "bg-sky-500/20 border-sky-400/50 text-sky-300"
                                : "bg-panel-content border-panel-inactive text-gray-300 hover:text-white"
                        }`}
                    >
                        {sortMode === "newest" && <FaArrowDownWideShort className="w-3.5 h-3.5" />}
                        {sortMode === "oldest" && <FaArrowUpShortWide className="w-3.5 h-3.5" />}
                        {sortMode === "name" && <FaArrowDownAZ className="w-3.5 h-3.5" />}
                    </button>
                </div>
            )}

            {/* Flat Ledger List of Custom Spells */}
            {resolvedSpells.length === 0 ? (
                <div className="py-10 px-4 rounded-2xl border border-dashed border-panel-inactive bg-panel-content/40 text-center flex flex-col items-center gap-2">
                    <FaWandMagicSparkles className="w-6 h-6 text-[#bb99ff] opacity-60" />
                    <p className="text-xs font-bold text-gray-300">
                        {customSpellIds.length === 0
                            ? "尚無自訂法術"
                            : "找不到符合條件的自訂法術"}
                    </p>
                    {customSpellIds.length === 0 && (
                        <p className="text-[11px] text-gray-400 leading-relaxed max-w-[240px]">
                            點擊右上角「新增法術」即可開啟拼貼工坊，自由疊加內建特效、GitHub Pages WebM 與 OBR 圖庫素材。
                        </p>
                    )}
                </div>
            ) : (
                <div className="divide-y divide-white/10 border-t border-white/10">
                    {resolvedSpells.map(({ id, spell, category }) => {
                        const thumbUrl = resolveSpellThumbUrl(spell);
                        const layerCount = Array.isArray(spell.blueprints)
                            ? spell.blueprints.length
                            : 0;
                        const hasExternal = (spell.blueprints || []).some(bp => Boolean(bp.customAsset));

                        return (
                            <div
                                key={id}
                                className="flex items-center justify-between gap-2 py-2.5 px-1.5 hover:bg-white/5 transition-colors group"
                            >
                                <div
                                    onClick={() => openWorkshopModal(encodeURIComponent(`$.${id}`))}
                                    className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
                                >
                                    {thumbUrl ? (
                                        <img
                                            src={thumbUrl}
                                            alt=""
                                            loading="lazy"
                                            decoding="async"
                                            className="w-9 h-9 rounded-lg object-cover bg-black/40 border border-white/10 shrink-0"
                                        />
                                    ) : (
                                        <div className="w-9 h-9 rounded-lg bg-panel-content border border-panel-inactive flex items-center justify-center shrink-0">
                                            <FaFilm className="w-3.5 h-3.5 text-[#bb99ff]" />
                                        </div>
                                    )}

                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-sm font-bold text-white truncate">
                                                {spell.name || id}
                                            </span>
                                            {category && (
                                                <span className="px-1.5 py-0.5 rounded bg-panel-active/20 border border-panel-active/40 text-[9.5px] font-bold text-[#d8b4fe] shrink-0">
                                                    {category}
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-1.5 mt-0.5">
                                            <span className="text-[10px] font-bold text-gray-400 shrink-0">
                                                {layerCount} 層
                                            </span>
                                            {hasExternal && (
                                                <span className="text-[10px] font-bold text-sky-300 shrink-0">
                                                    外部
                                                </span>
                                            )}
                                            <span className="text-[10.5px] font-mono text-gray-500 truncate">
                                                $.{id}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setCategoryEditTarget({
                                                id,
                                                name: spell.name || id,
                                                category
                                            });
                                        }}
                                        title="設定分類"
                                        className={`p-1.5 rounded-lg hover:bg-white/10 outline-none transition-colors ${
                                            category
                                                ? "text-[#d8b4fe] hover:text-white"
                                                : "text-gray-400 hover:text-white"
                                        }`}
                                    >
                                        <FaTag className="w-3 h-3" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleCopySpellCode(id)}
                                        title={`複製角色卡代碼 $.${id}`}
                                        className="p-1.5 rounded-lg text-gray-400 hover:text-amber-300 hover:bg-white/10 outline-none transition-colors"
                                    >
                                        <FaCopy className="w-3 h-3" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => openWorkshopModal(encodeURIComponent(`$.${id}`))}
                                        title="在法術工坊編輯與試放"
                                        className="p-1.5 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 outline-none transition-colors"
                                    >
                                        <FaPencil className="w-3 h-3" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            confirmDeleteId === id
                                                ? handleDeleteSpell(id)
                                                : setConfirmDeleteId(id)
                                        }
                                        onMouseLeave={() => setConfirmDeleteId(null)}
                                        title={confirmDeleteId === id ? "再次點擊確認刪除" : "刪除自訂法術"}
                                        className={`p-1.5 rounded-lg outline-none transition-colors ${
                                            confirmDeleteId === id
                                                ? "bg-rose-600 text-white"
                                                : "text-gray-400 hover:text-rose-400 hover:bg-white/10"
                                        }`}
                                    >
                                        {confirmDeleteId === id ? (
                                            <FaXmark className="w-3 h-3" />
                                        ) : (
                                            <FaTrash className="w-3 h-3" />
                                        )}
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Modal: Quick Category Assignment */}
            {categoryEditTarget && (
                <div
                    onClick={() => setCategoryEditTarget(null)}
                    className="fixed inset-0 z-[220] flex items-center justify-center bg-black/75 p-4 animate-in fade-in duration-150"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[330px] rounded-2xl bg-panel-content border border-panel-inactive p-5 flex flex-col gap-3 shadow-2xl"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm font-black text-white truncate">
                                分類設定：{categoryEditTarget.name}
                            </h4>
                            <button
                                type="button"
                                onClick={() => setCategoryEditTarget(null)}
                                className="text-gray-400 hover:text-white outline-none shrink-0"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                            {categoryPresetSuggestions.map(cat => {
                                const active = categoryEditTarget.category === cat;
                                return (
                                    <button
                                        key={cat}
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setCategoryEditTarget(prev =>
                                                prev ? { ...prev, category: cat } : null
                                            );
                                        }}
                                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border outline-none transition-colors ${
                                            active
                                                ? "bg-panel-active/25 border-panel-active text-white"
                                                : "bg-panel-base border-white/10 text-gray-300 hover:text-white"
                                        }`}
                                    >
                                        {cat}
                                    </button>
                                );
                            })}
                        </div>

                        <input
                            autoFocus
                            type="text"
                            value={categoryEditTarget.category}
                            onChange={e =>
                                setCategoryEditTarget(prev =>
                                    prev ? { ...prev, category: e.target.value } : null
                                )
                            }
                            onKeyDown={e => e.key === "Enter" && handleSaveQuickCategory()}
                            placeholder="輸入自訂分類名稱，留空為未分類"
                            className="w-full bg-panel-base text-white text-xs font-bold rounded-xl p-2.5 outline-none border border-panel-inactive/60 focus:border-panel-active"
                        />

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-panel-base">
                            <button
                                type="button"
                                onClick={() =>
                                    setCategoryEditTarget(prev =>
                                        prev ? { ...prev, category: "" } : null
                                    )
                                }
                                className="text-xs font-bold text-gray-400 hover:text-rose-300 outline-none"
                            >
                                清除分類
                            </button>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setCategoryEditTarget(null)}
                                    className="px-3.5 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                                >
                                    取消
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSaveQuickCategory}
                                    className="px-5 py-1.5 rounded-full text-xs font-black bg-panel-active text-white outline-none"
                                >
                                    儲存
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Copy Built-in Spell to Remix in Workshop */}
            {copyDialogOpen && (
                <div
                    onClick={() => setCopyDialogOpen(false)}
                    className="fixed inset-0 z-[220] flex items-center justify-center bg-black/75 p-4 animate-in fade-in duration-150"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[340px] rounded-2xl bg-panel-content border border-panel-inactive p-5 flex flex-col gap-3 shadow-2xl"
                    >
                        <div className="flex items-center justify-between">
                            <h4 className="text-sm font-black text-white">複製現有法術魔改</h4>
                            <button
                                type="button"
                                onClick={() => setCopyDialogOpen(false)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <p className="text-xs text-gray-300 leading-relaxed">
                            選擇一個內建法術作為起點，載入工坊後即可自由增減圖層、調整延遲與替換外部特效。
                        </p>

                        <StorySelect
                            value={selectedTemplateId}
                            options={templateOptions}
                            placeholder="選擇要複製的內建法術..."
                            variant="subtle"
                            onChange={setSelectedTemplateId}
                        />

                        <div className="flex justify-end gap-2 pt-2 border-t border-panel-base">
                            <button
                                type="button"
                                onClick={() => setCopyDialogOpen(false)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                disabled={!selectedTemplateId}
                                onClick={() => {
                                    const target = selectedTemplateId;
                                    setCopyDialogOpen(false);
                                    openWorkshopModal(encodeURIComponent(target));
                                }}
                                className="px-5 py-1.5 rounded-full text-xs font-black bg-panel-active text-white outline-none disabled:opacity-45"
                            >
                                開啟工坊
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Confirm Clear All Custom Spells */}
            {clearAllDialogOpen && (
                <div
                    onClick={() => setClearAllDialogOpen(false)}
                    className="fixed inset-0 z-[220] flex items-center justify-center bg-black/75 p-4 animate-in fade-in duration-150"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[330px] rounded-2xl bg-panel-content border border-panel-inactive p-5 flex flex-col gap-3 shadow-2xl"
                    >
                        <h4 className="text-sm font-black text-rose-400">確認清空全部自訂法術</h4>
                        <p className="text-xs text-gray-300 leading-relaxed">
                            確定要永久移除全部 {customSpellIds.length} 項自訂法術嗎？建議清空前先點擊匯出按鈕保留備份檔。
                        </p>
                        <div className="flex justify-end gap-2 pt-2 border-t border-panel-base">
                            <button
                                type="button"
                                onClick={() => setClearAllDialogOpen(false)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                onClick={handleRemoveAllSpells}
                                className="px-4 py-1.5 rounded-full text-xs font-black bg-rose-600 hover:bg-rose-500 text-white outline-none"
                            >
                                確定清空
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}