// src/components/SpellBook.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FULL_BACKUP_RESTORED_EVENT } from "./Settings/fullBackup"
import OBR from "@owlbear-rodeo/sdk";
import {
    FaArrowDownAZ,
    FaArrowDownWideShort,
    FaArrowLeft,
    FaArrowUpShortWide,
    FaCaretDown,
    FaCaretUp,
    FaCheck,
    FaCirclePlus,
    FaCopy,
    FaDownload,
    FaFloppyDisk,
    FaGear,
    FaMagnifyingGlass,
    FaPencil,
    FaSliders,
    FaTrash,
    FaUpload,
    FaVolumeHigh,
    FaWandMagicSparkles,
    FaXmark
} from "react-icons/fa6";
import { APP_KEY } from "../config";
import { constants } from "../constants";
import {
    downloadFileFromString,
    getMasterSoundVolume,
    loadJSONFile,
    playClickSound,
    safeJsonParse,
    setMasterSoundVolume
} from "../utils";
import { resolveSpellThumbnailUrl } from "../effects/thumbnailUtils";
import { getAllSpellNames, getSpell, spellIDs } from "../effects/spellCatalog";
import { EFFECT_TOOL_ID as toolID, selectSpellForCast as setSelectedSpell } from "../effects/spellSelectionBridge";
import { Spell, SpellInstance } from "../types/spells";
import { useOBR } from "../react-obr/providers";
import { StorySelect, StorySelectOption } from "./StoryManager/StoryDropdown";
import SpellDetails from "./SpellDetails";
import Settings from "./Settings";

const newSpellModalID = constants.NEW_SPELL_MODAL_ID;

type ModalType = "create-spell-group" | "add-spell" | "delete-spell-group" | "change-group-name";
type AddSourceFilter = "all" | "builtin" | "custom";
type AddSortMode = "newest" | "oldest" | "name";

export const playerMetadataSpellbookKey = `${APP_KEY}/spellbook`;

const ACTION_FILTER_OPTIONS: StorySelectOption[] = [
    { value: "all", label: "所有動作" },
    { value: "action", label: "主要動作" },
    { value: "bonus_action", label: "附贈動作" },
    { value: "reaction", label: "反應" },
    { value: "free_action", label: "自由動作" },
    { value: "feature", label: "職業特性" }
];

const SPELL_LEVEL_FILTER_OPTIONS: StorySelectOption[] = [
    { value: "all", label: "所有環階" },
    { value: "0", label: "戲法" },
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(l => ({ value: String(l), label: `第 ${l} 環` }))
];

// Derive a clean category label for both custom and built-in spells
function resolveSpellPickerCategory(id: string, spell: Spell, isCustom: boolean): string {
    const explicit = (spell.category || "").trim();
    if (explicit) return explicit;
    if (isCustom) return "未分類";
    if (typeof spell.level === "number" && Number.isFinite(spell.level)) {
        return spell.level === 0 ? "戲法" : `${spell.level} 環`;
    }

    const hay = `${id} ${spell.name || ""}`.toLowerCase();
    if (/(sword|axe|bow|arrow|dagger|claw|bite|slash|melee|strike|weapon|劍|斧|弓|箭|匕首|爪|咬|斬|打擊)/.test(hay)) {
        return "武器與物理";
    }
    if (/(heal|cure|bless|shield|armor|ward|aura|haste|protect|治|癒|護盾|祝福|光環|防護|增益)/.test(hay)) {
        return "治療與防護";
    }
    if (/(cone|breath|spray|wave|thunderwave|扇|吐息|波|噴射)/.test(hay)) {
        return "扇形與波浪";
    }
    if (/(beam|ray|bolt|missile|wall|line|lance|光束|射線|飛彈|牆|箭矢)/.test(hay)) {
        return "投射與光束";
    }
    return "範圍與場控";
}

// Graceful thumbnail renderer that handles external URLs and missing thumbnails without broken images
function SpellThumb({ spellDef, size = "md" }: { spellDef?: Spell; size?: "sm" | "md" | "lg" }) {
    const [failed, setFailed] = useState(false);

    const src = useMemo(
        () => resolveSpellThumbnailUrl(spellDef?.thumbnail, spellDef?.blueprints),
        [spellDef]
    );

    useEffect(() => {
        setFailed(false);
    }, [src]);

    const boxClass =
        size === "lg" ? "w-full h-16" : size === "sm" ? "w-7 h-7 rounded-lg" : "w-8 h-8 rounded-lg";

    if (!src || failed) {
        return (
            <div
                className={`${boxClass} bg-panel-base/90 border border-white/10 flex items-center justify-center shrink-0`}
            >
                <FaWandMagicSparkles className="w-3.5 h-3.5 text-[#bb99ff]/85" />
            </div>
        );
    }

    return (
        <img
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className={`${boxClass} object-cover bg-black/40 border border-white/10 shrink-0`}
        />
    );
}

export default function SpellBook() {
    const obr = useOBR();
    const [groups, _setGroups] = useState<Record<string, SpellInstance[]>>({});
    const [modalOpened, setModalOpened] = useState<ModalType | null>(null);
    const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
    const [searchKeyword, setSearchKeyword] = useState<string>("");
    const [debouncedSearch, setDebouncedSearch] = useState<string>("");

    const [detailsModalOpen, setDetailsModalOpen] = useState(false);
    const [settingsModalOpen, setSettingsModalOpen] = useState(false);
    const [selectedInstance, setSelectedInstance] = useState<{
        groupName: string;
        instance: SpellInstance;
    } | null>(null);

    const [groupName, setGroupName] = useState<string>("");
    const [newGroupName, setNewGroupName] = useState<string>("");

    // Multi-select & categorized Add Spell modal state
    const [selectedSpellIDs, setSelectedSpellIDs] = useState<string[]>([]);
    const [addSourceTab, setAddSourceTab] = useState<AddSourceFilter>("all");
    const [addCategoryFilter, setAddCategoryFilter] = useState<string>("all");
    const [addSortMode, setAddSortMode] = useState<AddSortMode>("newest");
    const [addSearchKeyword, setAddSearchKeyword] = useState<string>("");
    const [debouncedAddSearch, setDebouncedAddSearch] = useState<string>("");

    const [allSpellIDs, setAllSpellIDs] = useState<string[]>(spellIDs);
    const [editing, setEditing] = useState(false);
    const [isGM, setIsGM] = useState(false);
    const [refreshTick, setRefreshTick] = useState(0);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [tokenSpells, setTokenSpells] = useState<any[]>([]);
    const [selectedTokenName, setSelectedTokenName] = useState<string | null>(null);
    const [tokenTab, setTokenTab] = useState<"action" | "spell">("action");
    const [actionFilter, setActionFilter] = useState<string>("all");
    const [spellFilter, setSpellFilter] = useState<string>("all");

    const [showVolumeBar, setShowVolumeBar] = useState(false);
    const [masterVolume, setMasterVolume] = useState<number>(() => getMasterSoundVolume());

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedSearch(searchKeyword.trim().toLowerCase());
        }, 120);
        return () => window.clearTimeout(timer);
    }, [searchKeyword]);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedAddSearch(addSearchKeyword.trim().toLowerCase());
        }, 120);
        return () => window.clearTimeout(timer);
    }, [addSearchKeyword]);

    const verifyAndMigrateGroups = useCallback((json: unknown): Record<string, SpellInstance[]> | null => {
        if (typeof json !== "object" || Array.isArray(json) || json == null) return null;
        const migrated: Record<string, SpellInstance[]> = {};

        for (const [key, value] of Object.entries(json)) {
            if (typeof key !== "string" || !Array.isArray(value)) return null;
            migrated[key] = value
                .map((item: any) => {
                    if (typeof item === "string") {
                        const oldParamsStr = localStorage.getItem(`${APP_KEY}/spell-parameters/${item}`);
                        const parameters = safeJsonParse<Record<string, any>>(oldParamsStr, {});
                        return {
                            instanceId: `${item}-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
                            baseSpellId: item,
                            parameters
                        } as SpellInstance;
                    }
                    if (typeof item === "object" && item !== null && "instanceId" in item && "baseSpellId" in item) {
                        return item as SpellInstance;
                    }
                    return null;
                })
                .filter(Boolean) as SpellInstance[];
        }
        return migrated;
    }, []);

    const setGroups = useCallback((value: Record<string, SpellInstance[]> | null) => {
        if (value == null) {
            OBR.notification.show("無效的法術書 JSON", "ERROR");
            return;
        }
        localStorage.setItem(`${playerMetadataSpellbookKey}/${OBR.room.id}`, JSON.stringify(value));
        _setGroups(value);
    }, []);

    const closeModal = () => setModalOpened(null);

    const openAddSpellModal = (targetGroup: string) => {
        playClickSound();
        setGroupName(targetGroup);
        setSelectedSpellIDs([]);
        setAddSourceTab("all");
        setAddCategoryFilter("all");
        setAddSearchKeyword("");
        setDebouncedAddSearch("");
        setModalOpened("add-spell");
    };

    const toggleGroup = (name: string) =>
        setExpandedGroups(prev => ({ ...prev, [name]: prev[name] === undefined ? false : !prev[name] }));

    const confirmGroupName = useCallback(
        (gName: string) => {
            const trimmed = gName.trim();
            if (!trimmed || Object.keys(groups).includes(trimmed)) return;
            setGroups({ ...groups, [trimmed]: [] });
            closeModal();
        },
        [groups, setGroups]
    );

    const editGroupName = useCallback(
        (oldName: string, nextName: string) => {
            const trimmed = nextName.trim();
            if (!trimmed || Object.keys(groups).includes(trimmed)) return;
            const entries = Object.entries(groups).map(([k, v]) => (k === oldName ? [trimmed, v] : [k, v]));
            setGroups(Object.fromEntries(entries));
            closeModal();
        },
        [groups, setGroups]
    );

    const deleteSpellGroup = useCallback(
        (gName: string) => {
            setGroups(Object.fromEntries(Object.entries(groups).filter(([k]) => k !== gName)));
            closeModal();
        },
        [groups, setGroups]
    );

    const addSpellsToGroup = useCallback(
        (gName: string, baseIds: string[]) => {
            if (!baseIds || baseIds.length === 0) return;
            playClickSound();
            const nowSeed = Date.now().toString(36);
            const newInstances: SpellInstance[] = baseIds.map((baseId, idx) => {
                const baseSpell = getSpell(baseId, isGM);
                const defaultParams: Record<string, any> = {};
                if (baseSpell?.parameters) {
                    baseSpell.parameters.forEach(p => {
                        if (p.defaultValue !== undefined) defaultParams[p.id] = p.defaultValue;
                    });
                }
                return {
                    instanceId: `${baseId}-${nowSeed}-${idx}-${Math.random().toString(36).substring(2, 5)}`,
                    baseSpellId: baseId,
                    customName: baseSpell?.name,
                    parameters: defaultParams
                };
            });
            setGroups({ ...groups, [gName]: [...(groups[gName] ?? []), ...newInstances] });
            setSelectedSpellIDs([]);
            closeModal();
        },
        [groups, setGroups, isGM]
    );

    const duplicateSpellInGroup = useCallback(
        (gName: string, instance: SpellInstance) => {
            playClickSound();
            const clone: SpellInstance = {
                ...instance,
                instanceId: `${instance.baseSpellId}-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
                customName: `${instance.customName || instance.baseSpellId} 複製`,
                parameters: { ...(instance.parameters || {}) }
            };
            setGroups({
                ...groups,
                [gName]: [...(groups[gName] ?? []), clone]
            });
        },
        [groups, setGroups]
    );

    const updateSpellInstance = useCallback(
        (gName: string, updatedInstance: SpellInstance) => {
            setGroups({
                ...groups,
                [gName]: groups[gName].map(s =>
                    s.instanceId === updatedInstance.instanceId ? updatedInstance : s
                )
            });
        },
        [groups, setGroups]
    );

    const deleteSpellFromGroup = useCallback(
        (gName: string, instanceId: string) => {
            setGroups({
                ...groups,
                [gName]: groups[gName].filter(s => s.instanceId !== instanceId)
            });
        },
        [groups, setGroups]
    );

    const moveSpellGroup = useCallback(
        (oldIndex: number, newIndex: number) => {
            const entries = Object.entries(groups);
            const next = [...entries];
            [next[oldIndex], next[newIndex]] = [next[newIndex], next[oldIndex]];
            setGroups(Object.fromEntries(next));
        },
        [groups, setGroups]
    );

    const openSpellDetails = useCallback((gName: string, instance: SpellInstance) => {
        playClickSound();
        setSelectedInstance({ groupName: gName, instance });
        setDetailsModalOpen(true);
    }, []);

    const openWorkshopForSpell = useCallback((baseSpellId: string) => {
        playClickSound();
        Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight()]).then(
            ([viewWidth, viewHeight]) => {
                const width = Math.min(1220, Math.max(820, Math.floor(viewWidth * 0.92)));
                const height = Math.min(760, Math.max(520, Math.floor(viewHeight * 0.88)));
                OBR.modal.open({
                    id: newSpellModalID,
                    url: `/new-spell-modal/${encodeURIComponent(baseSpellId)}`,
                    width,
                    height,
                    fullScreen: false
                });
            }
        );
    }, []);

    const castSpell = useCallback(async (instance: SpellInstance) => {
        playClickSound();
        setSelectedSpell(instance.baseSpellId);
        await OBR.player.setMetadata({
            [`${APP_KEY}/selected-spell`]: instance.baseSpellId,
            [`${APP_KEY}/spell-parameters`]: instance.parameters || {}
        });
        await OBR.tool.activateTool(toolID);
    }, []);

    const castTokenSpell = async (spellData: any) => {
        playClickSound();
        setSelectedSpell(spellData.embersId);
        await OBR.player.setMetadata({
            [`${APP_KEY}/selected-spell`]: spellData.embersId,
            [`${APP_KEY}/spell-parameters`]: spellData.variants || {}
        });
        await OBR.tool.activateTool(toolID);
    };

    const clearTokenSpellbook = () => {
        playClickSound();
        setSelectedTokenName(null);
        setTokenSpells([]);
    };

    const refreshAvailableSpellList = useCallback(async () => {
        const fromScene = await getAllSpellNames();
        const localIds = safeJsonParse<string[]>(
            localStorage.getItem(constants.SPELL_LIST_METADATA_KEY),
            []
        ).map(id => (id.startsWith("$.") ? id : `$.${id}`));
        setAllSpellIDs(Array.from(new Set([...fromScene, ...localIds])));
        setRefreshTick(t => t + 1);
    }, []);

    useEffect(() => {
        if (!obr.ready) return;

        let currentSelection: string[] = [];

        const updateTokenSpells = async (selection?: string[] | null) => {
            currentSelection = selection || [];
            if (currentSelection.length !== 1) {
                setTokenSpells([]);
                setSelectedTokenName(null);
                return;
            }

            const items = await OBR.scene.items.getItems([currentSelection[0]]);
            if (items.length === 0) {
                setTokenSpells([]);
                setSelectedTokenName(null);
                return;
            }

            const item = items[0];
            const tokenName = (item as any).text?.plainText || item.name || "未命名棋子";
            const availableSpellsMap = new Map<string, any>();

            const processSpellOrAction = (entry: any, defaultType: "spell" | "action") => {
                if (!entry) return;
                const embersId = entry.embersId || (typeof entry === "string" ? entry : null);
                if (!embersId || typeof embersId !== "string" || embersId.trim() === "") return;

                const spellDef = getSpell(embersId, isGM);
                if (!spellDef) return;

                const name = entry.name || entry.title || entry.label || spellDef.name || embersId;
                const variants = entry.embersVariants || entry.variants || {};

                let baseType = defaultType;
                let subType = "other";
                let level = 0;

                if (
                    entry.type &&
                    ["action", "bonus_action", "reaction", "free_action", "feature"].includes(entry.type)
                ) {
                    baseType = "action";
                    subType = entry.type;
                } else {
                    baseType = "spell";
                    level = entry.level !== undefined ? Number(entry.level) : spellDef.level || 0;
                    subType = level.toString();
                }

                const uniqueKey = entry.id || `${baseType}-${embersId}-${name}`;
                availableSpellsMap.set(uniqueKey, {
                    type: baseType,
                    subType,
                    level,
                    name,
                    embersId,
                    variants
                });
            };

            for (const [key, rawValue] of Object.entries(item.metadata || {})) {
                if (rawValue === undefined || rawValue === null) continue;

                let val = rawValue;
                if (typeof val === "string") {
                    if (val.startsWith("{") || val.startsWith("[")) {
                        try {
                            val = JSON.parse(val);
                        } catch {
                            // Ignore malformed JSON strings
                        }
                    } else if (key.includes("equipped-spell") || key.includes("spell")) {
                        processSpellOrAction({ embersId: val }, "spell");
                    }
                }

                if (Array.isArray(val)) {
                    val.forEach(itemEntry =>
                        processSpellOrAction(itemEntry, key.includes("action") ? "action" : "spell")
                    );
                } else if (val && typeof val === "object") {
                    const obj = val as Record<string, any>;

                    if (Array.isArray(obj.actions)) obj.actions.forEach((act: any) => processSpellOrAction(act, "action"));
                    else if (obj.actions && typeof obj.actions === "object")
                        Object.values(obj.actions).forEach((act: any) => processSpellOrAction(act, "action"));

                    if (Array.isArray(obj.spells)) obj.spells.forEach((sp: any) => processSpellOrAction(sp, "spell"));
                    else if (obj.spells && typeof obj.spells === "object")
                        Object.values(obj.spells).forEach((sp: any) => processSpellOrAction(sp, "spell"));

                    if (obj["equipped-spell"]) {
                        const eq = obj["equipped-spell"];
                        if (Array.isArray(eq)) eq.forEach(sp => processSpellOrAction(sp, "spell"));
                        else processSpellOrAction({ embersId: eq }, "spell");
                    }

                    if (obj.embersId) {
                        const defaultType = key.includes("action") ? "action" : "spell";
                        processSpellOrAction(obj, defaultType);
                    }
                }
            }

            const finalSpells = Array.from(availableSpellsMap.values());
            if (finalSpells.length > 0) {
                setSelectedTokenName(tokenName);
                setTokenSpells(finalSpells);
            } else {
                setTokenSpells([]);
                setSelectedTokenName(null);
            }
        };

        OBR.player.getSelection().then(updateTokenSpells);

        let lastSelectionSig = "";
        let playerTimeoutId: number;
        const unsubPlayer = OBR.player.onChange(player => {
            const nextSel = player.selection || [];
            const sig = nextSel.join(",");
            if (sig === lastSelectionSig) return;
            lastSelectionSig = sig;
            clearTimeout(playerTimeoutId);
            playerTimeoutId = window.setTimeout(() => updateTokenSpells(nextSel), 100);
        });

        let itemTimeoutId: number;
        const unsubItems = OBR.scene.items.onChange(() => {
            if (currentSelection?.length === 1) {
                clearTimeout(itemTimeoutId);
                itemTimeoutId = window.setTimeout(() => updateTokenSpells(currentSelection), 200);
            }
        });

        return () => {
            clearTimeout(playerTimeoutId);
            clearTimeout(itemTimeoutId);
            unsubPlayer();
            unsubItems();
        };
    }, [obr.ready, isGM]);

    // Load spellbook and stay synchronized when spells are added from Workshop modal
    useEffect(() => {
        if (!obr.ready) return;
        const storageKey = `${playerMetadataSpellbookKey}/${OBR.room.id}`;
        const loadGroups = () => {
            const spellbookJSON = localStorage.getItem(storageKey);
            const parsedJSON = safeJsonParse<any>(spellbookJSON, {});
            const migrated = verifyAndMigrateGroups(parsedJSON);
            if (migrated) _setGroups(migrated);
        };
        loadGroups();

        const onStorage = (e: StorageEvent) => {
            if (e.key === storageKey) loadGroups();
            if (e.key === "eu.armindo.embers/master-sound-volume") {
                setMasterVolume(getMasterSoundVolume());
            }
        };
        const onFullRestore = () => {
            loadGroups();
            setMasterVolume(getMasterSoundVolume());
            refreshAvailableSpellList();
        };
        window.addEventListener("storage", onStorage);
        window.addEventListener(FULL_BACKUP_RESTORED_EVENT, onFullRestore);
        return () => {
            window.removeEventListener("storage", onStorage);
            window.removeEventListener(FULL_BACKUP_RESTORED_EVENT, onFullRestore);
        };
    }, [obr.ready, verifyAndMigrateGroups]);

    useEffect(() => {
        if (!obr.ready || !obr.player?.role) return;
        setIsGM(obr.player.role === "GM");
    }, [obr.ready, obr.player?.role]);

    useEffect(() => {
        if (!obr.ready || !obr.sceneReady) return;
        refreshAvailableSpellList();
        let lastSceneSig = "";
        let lastRoomSig = "";
        const unsubScene = OBR.scene.onMetadataChange(meta => {
            const sig = JSON.stringify(meta?.[constants.SPELL_LIST_METADATA_KEY] ?? null);
            if (sig === lastSceneSig) return;
            lastSceneSig = sig;
            refreshAvailableSpellList();
        });
        const unsubRoom = OBR.room.onMetadataChange(meta => {
            const sig = JSON.stringify(meta?.[constants.SPELL_LIST_METADATA_KEY] ?? null);
            if (sig === lastRoomSig) return;
            lastRoomSig = sig;
            refreshAvailableSpellList();
        });
        const onStorage = (e: StorageEvent) => {
            if (
                e.key === constants.SPELL_LIST_METADATA_KEY ||
                (e.key && e.key.startsWith(`${APP_KEY}/spells/`))
            ) {
                refreshAvailableSpellList();
            }
        };
        window.addEventListener("storage", onStorage);
        return () => {
            unsubScene();
            unsubRoom();
            window.removeEventListener("storage", onStorage);
        };
    }, [obr.ready, obr.sceneReady, refreshAvailableSpellList]);

    // Build categorized spell catalog for the multi-select Add Spell modal
    const addPickerCatalog = useMemo(() => {
        void refreshTick;
        const localCustomOrder = safeJsonParse<string[]>(
            localStorage.getItem(constants.SPELL_LIST_METADATA_KEY),
            []
        );
        const orderIndexMap = new Map(localCustomOrder.map((id, idx) => [`$.${id}`, idx]));

        return allSpellIDs
            .map((id, rawIdx) => {
                const sp = getSpell(id, isGM);
                if (!sp) return null;
                const isCustom = id.startsWith("$.");
                const category = resolveSpellPickerCategory(id, sp, isCustom);
                const sortTime = isCustom
                    ? typeof sp.createdAt === "number"
                        ? sp.createdAt
                        : (orderIndexMap.get(id) ?? rawIdx)
                    : rawIdx;
                return {
                    id,
                    spell: sp,
                    label: sp.name || id,
                    isCustom,
                    category,
                    sortTime
                };
            })
            .filter(
                (
                    entry
                ): entry is {
                    id: string;
                    spell: Spell;
                    label: string;
                    isCustom: boolean;
                    category: string;
                    sortTime: number;
                } => entry !== null
            );
    }, [allSpellIDs, isGM, refreshTick]);

    const addSourceCounts = useMemo(() => {
        let builtin = 0;
        let custom = 0;
        for (const item of addPickerCatalog) {
            if (item.isCustom) custom++;
            else builtin++;
        }
        return { all: addPickerCatalog.length, builtin, custom };
    }, [addPickerCatalog]);

    const addCategoryOptions: StorySelectOption[] = useMemo(() => {
        const cats = new Set<string>();
        for (const item of addPickerCatalog) {
            if (addSourceTab === "builtin" && item.isCustom) continue;
            if (addSourceTab === "custom" && !item.isCustom) continue;
            cats.add(item.category);
        }
        const sorted = Array.from(cats).sort((a, b) => {
            if (a === "未分類") return 1;
            if (b === "未分類") return -1;
            return a.localeCompare(b, "zh-Hant");
        });
        return [{ value: "all", label: "全部分類" }, ...sorted.map(c => ({ value: c, label: c }))];
    }, [addPickerCatalog, addSourceTab]);

    const filteredAddPickerItems = useMemo(() => {
        const list = addPickerCatalog.filter(item => {
            if (addSourceTab === "builtin" && item.isCustom) return false;
            if (addSourceTab === "custom" && !item.isCustom) return false;
            if (addCategoryFilter !== "all" && item.category !== addCategoryFilter) return false;
            if (!debouncedAddSearch) return true;
            return (
                item.label.toLowerCase().includes(debouncedAddSearch) ||
                item.id.toLowerCase().includes(debouncedAddSearch) ||
                item.category.toLowerCase().includes(debouncedAddSearch)
            );
        });

        return [...list].sort((a, b) => {
            if (addSortMode === "newest") {
                if (a.isCustom !== b.isCustom) return a.isCustom ? -1 : 1;
                if (a.isCustom && b.isCustom && b.sortTime !== a.sortTime) {
                    return b.sortTime - a.sortTime;
                }
            } else if (addSortMode === "oldest") {
                if (a.isCustom !== b.isCustom) return a.isCustom ? -1 : 1;
                if (a.isCustom && b.isCustom && a.sortTime !== b.sortTime) {
                    return a.sortTime - b.sortTime;
                }
            }
            return a.label.localeCompare(b.label, "zh-Hant");
        });
    }, [addPickerCatalog, addSourceTab, addCategoryFilter, debouncedAddSearch, addSortMode]);

    const existingGroupSpellIdSet = useMemo(() => {
        const list = groups[groupName] || [];
        return new Set(list.map(inst => inst.baseSpellId));
    }, [groups, groupName]);

    const toggleSpellSelection = (id: string) => {
        playClickSound();
        setSelectedSpellIDs(prev =>
            prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
        );
    };

    // Selected Token Spells & Actions View
    if (tokenSpells.length > 0) {
        const displayedSpells = tokenSpells.filter(s => {
            if (s.type !== tokenTab) return false;
            if (tokenTab === "action" && actionFilter !== "all" && s.subType !== actionFilter) return false;
            if (tokenTab === "spell" && spellFilter !== "all" && s.subType !== spellFilter) return false;
            if (debouncedSearch && !String(s.name || "").toLowerCase().includes(debouncedSearch)) return false;
            return true;
        });

        return (
            <div className="flex flex-col gap-3 px-1 pb-6 text-white font-sans select-none">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-panel-inactive">
                    <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-black text-white truncate">{selectedTokenName}</h3>
                        <span className="text-[11px] text-gray-400 font-bold">角色快捷動作與法術</span>
                    </div>
                    <button
                        type="button"
                        onClick={clearTokenSpellbook}
                        className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-full bg-panel-content hover:bg-panel-inactive border border-panel-inactive text-gray-200 transition-colors outline-none shrink-0"
                    >
                        <FaArrowLeft className="w-2.5 h-2.5" /> 法術書
                    </button>
                </div>

                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-panel-inactive shadow-sm">
                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            setTokenTab("action");
                        }}
                        className={`text-xs font-bold py-1.5 rounded-lg transition-all outline-none ${
                            tokenTab === "action"
                                ? "bg-panel-active text-white shadow-sm"
                                : "text-gray-400 hover:text-white"
                        }`}
                    >
                        動作
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            setTokenTab("spell");
                        }}
                        className={`text-xs font-bold py-1.5 rounded-lg transition-all outline-none ${
                            tokenTab === "spell"
                                ? "bg-panel-active text-white shadow-sm"
                                : "text-gray-400 hover:text-white"
                        }`}
                    >
                        法術
                    </button>
                </div>

                <div className="grid grid-cols-2 gap-2 items-center">
                    <div className="flex items-center border-b border-panel-inactive focus-within:border-panel-active px-1 py-1">
                        <FaMagnifyingGlass className="w-3 h-3 text-gray-400 mr-1.5 shrink-0" />
                        <input
                            type="text"
                            value={searchKeyword}
                            onChange={e => setSearchKeyword(e.target.value)}
                            placeholder="搜尋..."
                            className="flex-1 min-w-0 bg-transparent text-xs font-bold text-white outline-none placeholder:text-gray-500"
                        />
                    </div>
                    <StorySelect
                        value={tokenTab === "action" ? actionFilter : spellFilter}
                        options={tokenTab === "action" ? ACTION_FILTER_OPTIONS : SPELL_LEVEL_FILTER_OPTIONS}
                        variant="subtle"
                        alignRight
                        onChange={val =>
                            tokenTab === "action" ? setActionFilter(val) : setSpellFilter(val)
                        }
                    />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                    {displayedSpells.length === 0 ? (
                        <div className="col-span-2 py-8 text-center text-xs font-bold text-gray-500 rounded-2xl border border-dashed border-panel-inactive">
                            此分類下尚無項目
                        </div>
                    ) : (
                        displayedSpells.map((s, idx) => {
                            const spellDef = getSpell(s.embersId, isGM);
                            return (
                                <button
                                    key={`${s.embersId}-${idx}`}
                                    type="button"
                                    onClick={() => castTokenSpell(s)}
                                    className="text-left rounded-xl overflow-hidden flex flex-col bg-panel-content hover:bg-panel-inactive border border-white/5 hover:border-panel-active transition-all shadow-sm outline-none group"
                                >
                                    <SpellThumb spellDef={spellDef} size="lg" />
                                    <div className="px-2.5 py-2 flex items-center justify-between gap-1">
                                        <span className="text-xs font-bold text-white truncate">{s.name}</span>
                                        <span
                                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                                s.type === "action" ? "bg-rose-400" : "bg-[#bb99ff]"
                                            }`}
                                        />
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>
            </div>
        );
    }

    const groupEntries = Object.entries(groups);
    const addSortTitle =
        addSortMode === "newest"
            ? "目前排序：最新優先，點擊切換"
            : addSortMode === "oldest"
            ? "目前排序：最舊優先，點擊切換"
            : "目前排序：名稱順序，點擊切換";

    return (
        <div className="flex flex-col gap-3 px-1 pb-6 text-white font-sans select-none">
            <input
                ref={fileInputRef}
                className="hidden"
                accept=".json"
                type="file"
                onChange={event =>
                    loadJSONFile(event, json => {
                        const migrated = verifyAndMigrateGroups(json);
                        if (migrated) setGroups(migrated);
                    })
                }
            />

            {/* Header Bar */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-panel-inactive">
                <div className="flex items-center gap-2 min-w-0">
                    <FaWandMagicSparkles className="w-4 h-4 text-[#bb99ff] shrink-0" />
                    <h3 className="text-sm font-black text-white truncate">法術書</h3>
                </div>

                <div className="flex items-center gap-1 bg-panel-content rounded-full p-1 border border-white/5 shrink-0">
                    {editing && (
                        <>
                            <button
                                type="button"
                                title="新增法術組"
                                onClick={() => {
                                    playClickSound();
                                    setGroupName("");
                                    setModalOpened("create-spell-group");
                                }}
                                className="p-1.5 rounded-full text-gray-300 hover:text-[#bb99ff] transition-colors outline-none"
                            >
                                <FaCirclePlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                                type="button"
                                title="匯入法術書"
                                onClick={() => fileInputRef.current?.click()}
                                className="p-1.5 rounded-full text-gray-300 hover:text-white transition-colors outline-none"
                            >
                                <FaUpload className="w-3.5 h-3.5" />
                            </button>
                            <button
                                type="button"
                                title="匯出法術書"
                                onClick={() =>
                                    downloadFileFromString(JSON.stringify(groups, null, 2), "spellbook.json")
                                }
                                className="p-1.5 rounded-full text-gray-300 hover:text-white transition-colors outline-none"
                            >
                                <FaDownload className="w-3.5 h-3.5" />
                            </button>
                        </>
                    )}
                    <button
                        type="button"
                        title={editing ? "完成編輯" : "編輯法術書"}
                        onClick={() => {
                            playClickSound();
                            setEditing(prev => !prev);
                        }}
                        className={`p-1.5 rounded-full transition-colors outline-none ${
                            editing ? "bg-panel-active text-white shadow-sm" : "text-gray-300 hover:text-white"
                        }`}
                    >
                        {editing ? <FaFloppyDisk className="w-3.5 h-3.5" /> : <FaPencil className="w-3.5 h-3.5" />}
                    </button>
                    <button
                        type="button"
                        title="全域法術主音量"
                        onClick={() => {
                            playClickSound();
                            setMasterVolume(getMasterSoundVolume());
                            setShowVolumeBar(prev => !prev);
                        }}
                        className={`p-1.5 rounded-full transition-colors outline-none ${
                            showVolumeBar
                                ? "bg-amber-500/25 text-amber-300"
                                : "text-gray-300 hover:text-white"
                        }`}
                    >
                        <FaVolumeHigh className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        title="系統設定"
                        onClick={() => {
                            playClickSound();
                            setSettingsModalOpen(true);
                        }}
                        className="p-1.5 rounded-full text-gray-300 hover:text-white transition-colors outline-none"
                    >
                        <FaGear className="w-3.5 h-3.5" />
                    </button>
                </div>
            </div>

            {/* Quick Master Volume Bar */}
            {showVolumeBar && (
                <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-panel-content border border-panel-inactive">
                    <FaVolumeHigh className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span className="text-[11px] font-bold text-gray-300 shrink-0">主音量</span>
                    <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={masterVolume}
                        onChange={e => {
                            const next = setMasterSoundVolume(Number(e.target.value));
                            setMasterVolume(next);
                        }}
                        className="flex-1 accent-amber-400 h-1.5 cursor-pointer"
                    />
                    <span className="text-[11px] font-mono font-bold text-amber-300 w-9 text-right">
                        {Math.round(masterVolume * 100)}%
                    </span>
                </div>
            )}

            {/* Instant Search Bar */}
            {groupEntries.length > 0 && (
                <div className="flex items-center border-b border-panel-inactive focus-within:border-panel-active px-1 py-1 transition-colors">
                    <FaMagnifyingGlass className="w-3 h-3 text-gray-400 mr-1.5 shrink-0" />
                    <input
                        type="text"
                        value={searchKeyword}
                        onChange={e => setSearchKeyword(e.target.value)}
                        placeholder="搜尋法術名稱..."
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
            )}

            {/* Spell Groups */}
            <div className="flex flex-col gap-3.5">
                {groupEntries.map(([gName, spells], index) => {
                    const isExpanded = debouncedSearch ? true : expandedGroups[gName] !== false;
                    const resolvedItems = spells
                        .map(inst => ({
                            inst,
                            def: getSpell(inst.baseSpellId, isGM)
                        }))
                        .filter(({ inst, def }) => {
                            if (!def) return false;
                            if (!debouncedSearch) return true;
                            const label = (inst.customName || def.name || inst.baseSpellId).toLowerCase();
                            return (
                                label.includes(debouncedSearch) ||
                                inst.baseSpellId.toLowerCase().includes(debouncedSearch) ||
                                (def.category || "").toLowerCase().includes(debouncedSearch)
                            );
                        });

                    if (debouncedSearch && resolvedItems.length === 0) return null;

                    return (
                        <div key={gName} className="flex flex-col gap-2">
                            <div
                                onClick={() => toggleGroup(gName)}
                                className="flex items-center justify-between gap-2 py-0.5 cursor-pointer group"
                            >
                                <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-xs font-black tracking-wide text-gray-200 truncate">
                                        {gName}
                                    </span>
                                    <span className="text-[10px] font-mono font-bold text-gray-500">
                                        {resolvedItems.length}
                                    </span>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                    {editing && (
                                        <div
                                            onClick={e => e.stopPropagation()}
                                            className="flex items-center gap-0.5"
                                        >
                                            <button
                                                type="button"
                                                title="新增法術至此組"
                                                onClick={() => openAddSpellModal(gName)}
                                                className="p-1 rounded text-gray-300 hover:text-[#bb99ff] hover:bg-white/10 outline-none"
                                            >
                                                <FaCirclePlus className="w-3 h-3" />
                                            </button>
                                            <button
                                                type="button"
                                                title="修改組名"
                                                onClick={() => {
                                                    playClickSound();
                                                    setGroupName(gName);
                                                    setNewGroupName(gName);
                                                    setModalOpened("change-group-name");
                                                }}
                                                className="p-1 rounded text-gray-300 hover:text-white hover:bg-white/10 outline-none"
                                            >
                                                <FaPencil className="w-3 h-3" />
                                            </button>
                                            <button
                                                type="button"
                                                title="刪除此組"
                                                onClick={() => {
                                                    playClickSound();
                                                    if (spells.length === 0) {
                                                        deleteSpellGroup(gName);
                                                    } else {
                                                        setGroupName(gName);
                                                        setModalOpened("delete-spell-group");
                                                    }
                                                }}
                                                className="p-1 rounded text-gray-400 hover:text-rose-400 hover:bg-white/10 outline-none"
                                            >
                                                <FaTrash className="w-3 h-3" />
                                            </button>
                                            {index > 0 && (
                                                <button
                                                    type="button"
                                                    title="上移"
                                                    onClick={() => moveSpellGroup(index, index - 1)}
                                                    className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10 outline-none"
                                                >
                                                    <FaCaretUp className="w-3 h-3" />
                                                </button>
                                            )}
                                            {index < groupEntries.length - 1 && (
                                                <button
                                                    type="button"
                                                    title="下移"
                                                    onClick={() => moveSpellGroup(index, index + 1)}
                                                    className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10 outline-none"
                                                >
                                                    <FaCaretDown className="w-3 h-3" />
                                                </button>
                                            )}
                                        </div>
                                    )}
                                    {isExpanded ? (
                                        <FaCaretUp className="text-gray-500 w-3 h-3" />
                                    ) : (
                                        <FaCaretDown className="text-gray-500 w-3 h-3" />
                                    )}
                                </div>
                            </div>

                            {isExpanded && (
                                <div className="grid grid-cols-2 gap-2">
                                    {resolvedItems.map(({ inst, def }) => {
                                        const displayName = inst.customName || def!.name || inst.baseSpellId;
                                        const isCustom = inst.baseSpellId.startsWith("$.");
                                        const hasParams = (def!.parameters?.length ?? 0) > 0;

                                        return (
                                            <div
                                                key={inst.instanceId}
                                                onClick={() => (editing ? null : castSpell(inst))}
                                                className="relative flex items-center gap-2 p-2 rounded-xl bg-panel-content hover:bg-panel-inactive border border-white/5 hover:border-panel-active/70 cursor-pointer transition-all shadow-sm group"
                                            >
                                                <SpellThumb spellDef={def} />
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-xs font-bold text-white truncate">
                                                        {displayName}
                                                    </div>
                                                    <div className="flex items-center gap-1 mt-0.5">
                                                        <span className="text-[10px] font-bold text-gray-400 truncate">
                                                            {def!.category
                                                                ? def!.category
                                                                : isCustom
                                                                ? "自訂法術"
                                                                : hasParams
                                                                ? "可調參數"
                                                                : "點擊施放"}
                                                        </span>
                                                    </div>
                                                </div>

                                                <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                    {!editing && (
                                                        <>
                                                            {isCustom && isGM && (
                                                                <button
                                                                    type="button"
                                                                    title="在法術工坊編輯"
                                                                    onClick={e => {
                                                                        e.stopPropagation();
                                                                        openWorkshopForSpell(inst.baseSpellId);
                                                                    }}
                                                                    className="p-1 rounded-lg bg-panel-base/95 text-[#d8b4fe] hover:text-white border border-white/10 outline-none shadow-sm"
                                                                >
                                                                    <FaPencil className="w-2.5 h-2.5" />
                                                                </button>
                                                            )}
                                                            <button
                                                                type="button"
                                                                title="調整法術參數"
                                                                onClick={e => {
                                                                    e.stopPropagation();
                                                                    openSpellDetails(gName, inst);
                                                                }}
                                                                className="p-1 rounded-lg bg-panel-base/95 text-gray-300 hover:text-white border border-white/10 outline-none shadow-sm"
                                                            >
                                                                <FaSliders className="w-2.5 h-2.5" />
                                                            </button>
                                                        </>
                                                    )}
                                                    {editing && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                title="複製一份實例"
                                                                onClick={e => {
                                                                    e.stopPropagation();
                                                                    duplicateSpellInGroup(gName, inst);
                                                                }}
                                                                className="p-1 rounded-lg bg-panel-base/95 text-gray-300 hover:text-white border border-white/10 outline-none shadow-sm"
                                                            >
                                                                <FaCopy className="w-2.5 h-2.5" />
                                                            </button>
                                                            <button
                                                                type="button"
                                                                title="移除此法術"
                                                                onClick={e => {
                                                                    e.stopPropagation();
                                                                    deleteSpellFromGroup(gName, inst.instanceId);
                                                                }}
                                                                className="p-1 rounded-lg bg-panel-base/95 text-gray-400 hover:text-rose-400 border border-white/10 outline-none shadow-sm"
                                                            >
                                                                <FaTrash className="w-2.5 h-2.5" />
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}

                                    {editing && (
                                        <button
                                            type="button"
                                            onClick={() => openAddSpellModal(gName)}
                                            className="flex items-center justify-center gap-1.5 p-2 rounded-xl border border-dashed border-panel-inactive hover:border-panel-active text-xs font-bold text-gray-400 hover:text-[#bb99ff] transition-colors outline-none min-h-[48px]"
                                        >
                                            <FaCirclePlus className="w-3.5 h-3.5" /> 加入法術
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>

            {groupEntries.length === 0 && (
                <div className="py-10 px-4 rounded-2xl border border-dashed border-panel-inactive bg-panel-content/40 text-center flex flex-col items-center gap-2">
                    <FaWandMagicSparkles className="w-6 h-6 text-[#bb99ff] opacity-60" />
                    <p className="text-xs font-bold text-gray-300">尚未建立任何法術組</p>
                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            setGroupName("");
                            setModalOpened("create-spell-group");
                        }}
                        className="mt-1 px-4 py-1.5 rounded-full text-xs font-black bg-panel-active hover:brightness-110 text-white outline-none"
                    >
                        建立第一個法術組
                    </button>
                </div>
            )}

            {/* Spell Instance Parameters Modal */}
            {detailsModalOpen && (
                <div
                    onClick={() => setDetailsModalOpen(false)}
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 animate-in fade-in duration-150"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[380px] max-h-[85vh] flex flex-col shadow-2xl rounded-2xl bg-panel-content overflow-hidden border border-panel-inactive"
                    >
                        <div className="flex-1 overflow-y-auto editor-scrollbar p-4">
                            <SpellDetails
                                spellInstance={selectedInstance?.instance || null}
                                isGM={isGM}
                                onUpdate={updatedInstance => {
                                    if (selectedInstance) {
                                        updateSpellInstance(selectedInstance.groupName, updatedInstance);
                                        setSelectedInstance({ ...selectedInstance, instance: updatedInstance });
                                    }
                                }}
                            />
                        </div>
                        <div className="flex-none bg-panel-inactive/30 border-t border-panel-base p-3 flex justify-end px-4">
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setDetailsModalOpen(false);
                                }}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-300 hover:text-white outline-none"
                            >
                                關閉
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Settings Modal */}
            {settingsModalOpen && (
                <div
                    onClick={() => setSettingsModalOpen(false)}
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 animate-in fade-in duration-150"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[380px] max-h-[85vh] flex flex-col shadow-2xl rounded-2xl bg-panel-content overflow-hidden border border-panel-inactive"
                    >
                        <div className="flex-1 overflow-y-auto editor-scrollbar p-4">
                            <Settings />
                        </div>
                        <div className="flex-none bg-panel-inactive/30 border-t border-panel-base p-3 flex justify-end px-4">
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setMasterVolume(getMasterSoundVolume());
                                    setSettingsModalOpen(false);
                                }}
                                className="px-5 py-1.5 rounded-full text-xs font-black bg-panel-active text-white outline-none"
                            >
                                關閉設定
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Create Group Modal */}
            {modalOpened === "create-spell-group" && (
                <div
                    onClick={closeModal}
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[310px] flex flex-col gap-3 shadow-2xl rounded-2xl bg-panel-content p-5 border border-panel-inactive"
                    >
                        <h3 className="text-sm font-black text-white">建立新法術組</h3>
                        <input
                            autoFocus
                            type="text"
                            value={groupName}
                            onChange={e => setGroupName(e.target.value)}
                            onKeyDown={e => e.key === "Enter" && confirmGroupName(groupName)}
                            placeholder="輸入法術組名稱"
                            className="w-full bg-panel-base text-white text-xs font-bold rounded-xl p-2.5 outline-none border border-panel-inactive/60 focus:border-panel-active"
                        />
                        <div className="flex justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={closeModal}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                disabled={!groupName.trim()}
                                onClick={() => confirmGroupName(groupName)}
                                className="px-4 py-1.5 rounded-full text-xs font-black bg-panel-active text-white outline-none disabled:opacity-45"
                            >
                                建立
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Rename Group Modal */}
            {modalOpened === "change-group-name" && (
                <div
                    onClick={closeModal}
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[310px] flex flex-col gap-3 shadow-2xl rounded-2xl bg-panel-content p-5 border border-panel-inactive"
                    >
                        <h3 className="text-sm font-black text-white">修改法術組名稱</h3>
                        <input
                            autoFocus
                            type="text"
                            value={newGroupName}
                            onChange={e => setNewGroupName(e.target.value)}
                            onKeyDown={e => e.key === "Enter" && editGroupName(groupName, newGroupName)}
                            placeholder="輸入新的名稱"
                            className="w-full bg-panel-base text-white text-xs font-bold rounded-xl p-2.5 outline-none border border-panel-inactive/60 focus:border-panel-active"
                        />
                        <div className="flex justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={closeModal}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                disabled={!newGroupName.trim()}
                                onClick={() => editGroupName(groupName, newGroupName)}
                                className="px-4 py-1.5 rounded-full text-xs font-black bg-panel-active text-white outline-none disabled:opacity-45"
                            >
                                確認
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Group Modal */}
            {modalOpened === "delete-spell-group" && (
                <div
                    onClick={closeModal}
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[310px] flex flex-col gap-3 shadow-2xl rounded-2xl bg-panel-content p-5 border border-panel-inactive"
                    >
                        <h3 className="text-sm font-black text-rose-400">刪除法術組</h3>
                        <p className="text-xs text-gray-300 leading-relaxed">
                            確定要刪除「{groupName}」以及組內所有法術捷徑嗎？
                        </p>
                        <div className="flex justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={closeModal}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                onClick={() => deleteSpellGroup(groupName)}
                                className="px-4 py-1.5 rounded-full text-xs font-black bg-rose-600 text-white outline-none"
                            >
                                確定刪除
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Multi-Select & Categorized Add Spell Modal */}
            {modalOpened === "add-spell" && (
                <div
                    onClick={closeModal}
                    className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-3"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[360px] max-h-[84vh] flex flex-col gap-2.5 shadow-2xl rounded-2xl bg-panel-content p-4 border border-panel-inactive overflow-hidden"
                    >
                        <div className="flex items-center justify-between gap-2 shrink-0">
                            <h3 className="text-sm font-black text-white truncate">
                                新增法術至「{groupName}」
                            </h3>
                            <button
                                type="button"
                                onClick={closeModal}
                                className="text-gray-400 hover:text-white outline-none shrink-0"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        {/* Source Segmented Filter: All / Built-in / Custom */}
                        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-panel-base border border-white/5 shrink-0">
                            {(
                                [
                                    { id: "all", label: `全部 ${addSourceCounts.all}` },
                                    { id: "builtin", label: `預設 ${addSourceCounts.builtin}` },
                                    { id: "custom", label: `自訂 ${addSourceCounts.custom}` }
                                ] as const
                            ).map(tab => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setAddSourceTab(tab.id);
                                        setAddCategoryFilter("all");
                                    }}
                                    className={`py-1 rounded-lg text-[11px] font-bold transition-colors outline-none ${
                                        addSourceTab === tab.id
                                            ? "bg-panel-active text-white shadow-sm"
                                            : "text-gray-400 hover:text-white"
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>

                        {/* Search Input */}
                        <div className="flex items-center bg-panel-base rounded-xl border border-panel-inactive/70 focus-within:border-panel-active px-2.5 py-1.5 shrink-0 transition-colors">
                            <FaMagnifyingGlass className="w-3 h-3 text-gray-400 mr-2 shrink-0" />
                            <input
                                autoFocus
                                type="text"
                                value={addSearchKeyword}
                                onChange={e => setAddSearchKeyword(e.target.value)}
                                placeholder="搜尋預設、自訂法術或分類..."
                                className="flex-1 min-w-0 bg-transparent text-xs font-bold text-white outline-none placeholder:text-gray-500"
                            />
                            {addSearchKeyword && (
                                <button
                                    type="button"
                                    onClick={() => setAddSearchKeyword("")}
                                    className="text-gray-400 hover:text-white outline-none"
                                >
                                    <FaXmark className="w-3 h-3" />
                                </button>
                            )}
                        </div>

                        {/* Category Dropdown & Icon-only Sort Toggle */}
                        <div className="flex items-center gap-1.5 shrink-0">
                            <div className="flex-1 min-w-0">
                                <StorySelect
                                    value={addCategoryFilter}
                                    options={addCategoryOptions}
                                    variant="subtle"
                                    onChange={setAddCategoryFilter}
                                />
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setAddSortMode(prev =>
                                        prev === "newest" ? "oldest" : prev === "oldest" ? "name" : "newest"
                                    );
                                }}
                                title={addSortTitle}
                                className={`h-8 w-8 rounded-xl border flex items-center justify-center shrink-0 outline-none transition-colors ${
                                    addSortMode === "newest"
                                        ? "bg-panel-active/20 border-panel-active/60 text-[#d8b4fe]"
                                        : addSortMode === "oldest"
                                        ? "bg-sky-500/20 border-sky-400/50 text-sky-300"
                                        : "bg-panel-base border-panel-inactive text-gray-300 hover:text-white"
                                }`}
                            >
                                {addSortMode === "newest" && <FaArrowDownWideShort className="w-3.5 h-3.5" />}
                                {addSortMode === "oldest" && <FaArrowUpShortWide className="w-3.5 h-3.5" />}
                                {addSortMode === "name" && <FaArrowDownAZ className="w-3.5 h-3.5" />}
                            </button>
                        </div>

                        {/* Multi-select Spell List */}
                        <div className="flex-1 min-h-[160px] max-h-[300px] overflow-y-auto editor-scrollbar rounded-xl bg-panel-base/75 border border-white/5 divide-y divide-white/5">
                            {filteredAddPickerItems.length === 0 ? (
                                <div className="py-10 text-center text-xs font-bold text-gray-500">
                                    找不到符合條件的法術
                                </div>
                            ) : (
                                filteredAddPickerItems.map(item => {
                                    const checked = selectedSpellIDs.includes(item.id);
                                    const alreadyInGroup = existingGroupSpellIdSet.has(item.id);
                                    return (
                                        <button
                                            key={item.id}
                                            type="button"
                                            onClick={() => toggleSpellSelection(item.id)}
                                            className={`w-full text-left flex items-center gap-2.5 px-2.5 py-2 transition-colors outline-none ${
                                                checked
                                                    ? "bg-panel-active/20"
                                                    : "hover:bg-white/5"
                                            }`}
                                        >
                                            <div
                                                className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                                                    checked
                                                        ? "bg-panel-active border-panel-active text-white"
                                                        : "border-gray-500 bg-transparent"
                                                }`}
                                            >
                                                {checked && <FaCheck className="w-2.5 h-2.5" />}
                                            </div>

                                            <SpellThumb spellDef={item.spell} size="sm" />

                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="text-xs font-bold text-white truncate">
                                                        {item.label}
                                                    </span>
                                                    {item.isCustom && (
                                                        <span className="px-1.5 py-0.2 rounded bg-panel-active/25 text-[#d8b4fe] text-[9.5px] font-black shrink-0">
                                                            自訂
                                                        </span>
                                                    )}
                                                    {alreadyInGroup && (
                                                        <span className="text-[9.5px] font-bold text-emerald-400/85 shrink-0">
                                                            已在組內
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-gray-400">
                                                    <span className="truncate">{item.category}</span>
                                                    {item.isCustom && (
                                                        <span className="font-mono text-gray-500 truncate">
                                                            {item.id}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </button>
                                    );
                                })
                            )}
                        </div>

                        {/* Multi-select Footer */}
                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-panel-base shrink-0">
                            <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-bold text-gray-300 shrink-0">
                                    已選 {selectedSpellIDs.length} 項
                                </span>
                                {selectedSpellIDs.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setSelectedSpellIDs([]);
                                        }}
                                        className="text-[11px] font-bold text-gray-400 hover:text-rose-300 outline-none shrink-0"
                                    >
                                        清空
                                    </button>
                                )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={closeModal}
                                    className="px-3.5 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                                >
                                    取消
                                </button>
                                <button
                                    type="button"
                                    disabled={selectedSpellIDs.length === 0}
                                    onClick={() => addSpellsToGroup(groupName, selectedSpellIDs)}
                                    className="px-4 py-1.5 rounded-full text-xs font-black bg-panel-active text-white outline-none disabled:opacity-45"
                                >
                                    {selectedSpellIDs.length > 1
                                        ? `批次加入 ${selectedSpellIDs.length}`
                                        : "加入"}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}