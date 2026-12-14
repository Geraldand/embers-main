// src/views/NewSpellModal.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import OBR, { Vector2 } from "@owlbear-rodeo/sdk";
import { useParams } from "react-router";
import {
    FaArrowDown,
    FaArrowUp,
    FaArrowsRotate,
    FaBookMedical,
    FaBookmark,
    FaChevronDown,
    FaChevronRight,
    FaCirclePlus,
    FaCloudArrowUp,
    FaCode,
    FaCopy,
    FaCrosshairs,
    FaEye,
    FaEyeSlash,
    FaFilm,
    FaFloppyDisk,
    FaFolderPlus,
    FaGlobe,
    FaLayerGroup,
    FaLink,
    FaMagnifyingGlass,
    FaMinus,
    FaMusic,
    FaPlay,
    FaPlus,
    FaRotateLeft,
    FaRotateRight,
    FaStop,
    FaTag,
    FaTrash,
    FaVolumeHigh,
    FaWandMagicSparkles,
    FaXmark
} from "react-icons/fa6";
import { APP_KEY } from "../config";
import { constants } from "../constants";
import { ReplicationType, Spell, SpellInstance } from "../types/spells";
import { EffectType, SoundTrackItem } from "../types/effects";
import { useOBR } from "../react-obr/providers";
import { getSpell, previewSpellOnMap, spellIDs, Target } from "../effects/spells";
import { sendSpellsUpdate } from "../effects/localSpells";
import { evaluateMotionSample, hasActiveMotion } from "../effects/advancedRuntime";
import {
    addManualExternalSound,
    buildWorkshopPreset,
    compileWorkshopToSpell,
    computeLayerTimings,
    computePreviewLayerGeometry,
    createLayerFromBuiltin,
    createLayerFromExternal,
    createUid,
    createWorkshopGroup,
    EffectColorSwatch,
    ELEMENT_FILTER_TAGS,
    expandPreviewInstances,
    ExternalAssetEntry,
    ExternalSoundEntry,
    extractWorkshopDataFromSpell,
    getBuiltinColorSwatches,
    getEffectTypeLabel,
    getExternalColorSwatches,
    GITHUB_MANIFEST_EXAMPLE,
    importGitHubManifest,
    isLayerEffectivelyEnabled,
    listBuiltinEffectFamilies,
    listBuiltinEffects,
    loadExternalAssets,
    loadExternalSounds,
    loadManifestUrls,
    loadWorkshopSnippets,
    probeExternalMedia,
    resolveSpellThumbnailUrl,
    saveExternalAssets,
    saveExternalSounds,
    saveWorkshopSnippets,
    spellNeedsTwoTargets,
    WorkshopGroup,
    WorkshopLayer,
    WorkshopSnippet
} from "../effects/workshopEngine";
import { StorySelect, StorySelectOption } from "../components/StoryManager/StoryDropdown";
import {
    HelpTip,
    ThumbnailPickerModal,
    VisualSpellOption,
    VisualSpellPicker
} from "../components/WorkshopUI";
import { InspectorTab, WorkshopInspector } from "./WorkshopControls";
import { playClickSound, prepareSpellSound, safeJsonParse } from "../utils";

export const newSpellModalID = constants.NEW_SPELL_MODAL_ID;

const REPLICATE_OPTIONS: StorySelectOption[] = [
    { value: "first_to_all", label: "起點連發至各目標" },
    { value: "all", label: "每個目標各放一次" },
    { value: "no", label: "單次施放" }
];

const TARGET_MODE_OPTIONS: StorySelectOption[] = [
    { value: "auto", label: "自動判斷目標數" },
    { value: "dual", label: "多點施放" },
    { value: "single", label: "單點範圍" }
];

const EFFECT_TYPE_OPTIONS: StorySelectOption[] = [
    { value: "CIRCLE", label: "範圍/光環" },
    { value: "TARGET", label: "投射物" },
    { value: "WALL", label: "光束/牆" },
    { value: "CONE", label: "扇形" }
];

const PRESET_QUICK_OPTIONS: StorySelectOption[] = [
    { value: "", label: "套用演出範本..." },
    { value: "chain_lightning", label: "連鎖閃電彈跳" },
    { value: "target_fork_nova", label: "主目標裂變分岔" },
    { value: "missile_burst", label: "飛彈命中放射擴散" },
    { value: "meteor_rain", label: "範圍隨機流星雨" },
    { value: "spinning_aura", label: "自轉護體法陣" },
    { value: "line_knockback", label: "蓄力沿線衝擊波" }
];
const SPELL_CATEGORY_PRESETS = [
    "武器攻擊",
    "元素法術",
    "治療增益",
    "控制減益",
    "光環結界",
    "怪物特技",
    "環境演出"
];
const PREVIEW_COLS = 10;
const PREVIEW_ROWS = 6;

const DEFAULT_EXTRA_TARGETS: Vector2[] = [
    { x: 7.4, y: 3.0 },
    { x: 5.8, y: 1.4 },
    { x: 8.2, y: 4.8 },
    { x: 4.6, y: 4.9 },
    { x: 8.5, y: 1.5 },
    { x: 3.4, y: 1.3 }
];

interface HistorySnapshot {
    layers: WorkshopLayer[];
    groups: WorkshopGroup[];
}

interface BarDragState {
    uid: string;
    mode: "move" | "resize";
    startX: number;
    trackWidth: number;
    initialDelay: number;
    initialDuration: number;
}

interface QuickPreviewState {
    layer: WorkshopLayer;
    builtinId?: string;
    externalEntry?: ExternalAssetEntry;
}

function sanitizeSpellId(raw: string): string {
    return raw
        .trim()
        .toLowerCase()
        .replace(/^\$\./, "")
        .replace(/[^a-z0-9_\-\u4e00-\u9fff]+/g, "_")
        .replace(/^_+|_+$/g, "");
}
// Resolve folder category for external effect assets from manifest metadata or URL path
function resolveExternalAssetCategory(entry: ExternalAssetEntry): string {
    const raw = (entry.category || "").trim();
    if (raw && raw !== "外部特效") return raw;
    try {
        const cleanUrl = (entry.asset.url || "").split(/[?#]/)[0];
        const marker = "/effects/";
        const idx = cleanUrl.toLowerCase().indexOf(marker);
        if (idx !== -1) {
            const rel = cleanUrl.slice(idx + marker.length).split("/").filter(Boolean);
            if (rel.length > 1) {
                const top = decodeURIComponent(rel[0]);
                const isRecolor = top.toLowerCase() === "recolor" || top === "多色";
                if (isRecolor && rel.length > 2) {
                    return decodeURIComponent(rel[1]);
                }
                if (!isRecolor && top !== "_recolor") {
                    return top;
                }
            }
        }
    } catch {
        // Ignore malformed URL encoding
    }
    return raw || "未分類";
}

// Resolve folder category for external sounds from the subfolder after /sounds/
function resolveExternalSoundCategory(url: string): string {
    try {
        const cleanUrl = (url || "").split(/[?#]/)[0];
        const marker = "/sounds/";
        const idx = cleanUrl.toLowerCase().indexOf(marker);
        if (idx !== -1) {
            const rel = cleanUrl.slice(idx + marker.length).split("/").filter(Boolean);
            if (rel.length > 1) {
                return decodeURIComponent(rel[0]);
            }
        }
    } catch {
        // Ignore malformed URL encoding
    }
    return "未分類";
}
function getLayerSoundTracks(layer: WorkshopLayer): SoundTrackItem[] {
    if (Array.isArray(layer.sounds) && layer.sounds.length > 0) {
        return layer.sounds.filter(s => s && typeof s.url === "string" && s.url.trim() !== "");
    }
    if (layer.sound.trim()) {
        return [
            {
                id: `${layer.uid}-single`,
                url: layer.sound.trim(),
                delay: layer.soundDelay || 0,
                volume: layer.volume ?? 0.45,
                perInstance: layer.soundPerInstance === true
            }
        ];
    }
    return [];
}

function PreviewStageItem({
    url,
    isVideo,
    isPersistent,
    style
}: {
    url: string;
    isVideo: boolean;
    isPersistent: boolean;
    style: React.CSSProperties;
}) {
    const videoRef = useRef<HTMLVideoElement | null>(null);

    useEffect(() => {
        if (!isVideo || !videoRef.current) return;
        videoRef.current.currentTime = 0;
        videoRef.current.play().catch(() => {});
    }, [url, isVideo]);

    if (isVideo) {
        return (
            <video
                ref={videoRef}
                src={url}
                autoPlay
                muted
                playsInline
                loop={isPersistent}
                crossOrigin="anonymous"
                style={style}
                className="pointer-events-none select-none object-fill"
            />
        );
    }

    return (
        <img
            src={url}
            alt=""
            draggable={false}
            style={style}
            className="pointer-events-none select-none object-fill"
        />
    );
}

export default function NewSpellModal() {
    const obr = useOBR();
    const { spellID: querySpellID } = useParams();

    // Spell metadata
    const [spellName, setSpellName] = useState<string>("");
    const [spellID, setSpellID] = useState<string>("");
    const [spellCategory, setSpellCategory] = useState<string>("");
    const [spellCreatedAt, setSpellCreatedAt] = useState<number | undefined>(undefined);
    const [categoryModalOpen, setCategoryModalOpen] = useState<boolean>(false);
    const [showIdEditor, setShowIdEditor] = useState<boolean>(false);
    const [thumbnail, setThumbnail] = useState<string | undefined>(undefined);
    const [thumbPickerOpen, setThumbPickerOpen] = useState<boolean>(false);
    const [targetMode, setTargetMode] = useState<"auto" | "single" | "dual">("auto");
    const [replicate, setReplicate] = useState<ReplicationType>("first_to_all");
    const [copyDelay, setCopyDelay] = useState<number>(150);

    // Layers, groups & history
    const [layers, setLayers] = useState<WorkshopLayer[]>([]);
    const [groups, setGroups] = useState<WorkshopGroup[]>([]);
    const [pastHistory, setPastHistory] = useState<HistorySnapshot[]>([]);
    const [futureHistory, setFutureHistory] = useState<HistorySnapshot[]>([]);

    const [selectedLayerUid, setSelectedLayerUid] = useState<string | null>(null);
    const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
    const [inspectorTab, setInspectorTab] = useState<InspectorTab>("basic");

    // Left library state
    const [libTab, setLibTab] = useState<"builtin" | "external" | "snippets">("builtin");
    const [externalSubTab, setExternalSubTab] = useState<"effects" | "sounds">("effects");
    const [libTypeFilter, setLibTypeFilter] = useState<"all" | EffectType>("all");
    const [elementFilter, setElementFilter] = useState<string>("all");
    const [externalCategoryFilter, setExternalCategoryFilter] = useState<string>("all");
    const [libSearch, setLibSearch] = useState<string>("");
    const [debouncedLibSearch, setDebouncedLibSearch] = useState<string>("");

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedLibSearch(libSearch.trim().toLowerCase());
        }, 120);
        return () => window.clearTimeout(timer);
    }, [libSearch]);
    const [externalAssets, setExternalAssets] = useState<ExternalAssetEntry[]>(() => loadExternalAssets());
    const [externalSounds, setExternalSounds] = useState<ExternalSoundEntry[]>(() => loadExternalSounds());
    const [snippets, setSnippets] = useState<WorkshopSnippet[]>(() => loadWorkshopSnippets());

    // External URL, Sound URL & GitHub manifest modals
    const [addExternalOpen, setAddExternalOpen] = useState(false);
    const [extName, setExtName] = useState("");
    const [extUrl, setExtUrl] = useState("");
    const [extType, setExtType] = useState<EffectType>("CIRCLE");
    const [extProbing, setExtProbing] = useState(false);

    const [addSoundOpen, setAddSoundOpen] = useState(false);
    const [manualSoundName, setManualSoundName] = useState("");
    const [manualSoundUrl, setManualSoundUrl] = useState("");

    const [manifestModalOpen, setManifestModalOpen] = useState(false);
    const [manifestUrlInput, setManifestUrlInput] = useState(() => loadManifestUrls()[0] || "");
    const [manifestLoading, setManifestLoading] = useState(false);
    const [showManifestExample, setShowManifestExample] = useState(false);

    // Add to Spellbook quick modal
    const [addToBookOpen, setAddToBookOpen] = useState(false);
    const [targetBookGroup, setTargetBookGroup] = useState<string>("");
    const [availableBookGroups, setAvailableBookGroups] = useState<string[]>([]);

    const [templateSpellId, setTemplateSpellId] = useState<string>("");

    // Multi-target preview sandbox state
    const [casterGrid, setCasterGrid] = useState<Vector2>({ x: 2.0, y: 3.0 });
    const [targetGrids, setTargetGrids] = useState<Vector2[]>([{ x: 7.4, y: 3.0 }]);
    const [draggingToken, setDraggingToken] = useState<
        { kind: "caster" } | { kind: "target"; index: number } | null
    >(null);

    // Playback & solo mode state
    const [isPlaying, setIsPlaying] = useState<boolean>(false);
    const [loopPreview, setLoopPreview] = useState<boolean>(false);
    const [soloMode, setSoloMode] = useState<boolean>(false);
    const [activePlayUids, setActivePlayUids] = useState<string[] | null>(null);
    const [playheadMs, setPlayheadMs] = useState<number>(0);
    const [playSessionKey, setPlaySessionKey] = useState<number>(0);
    const [toast, setToast] = useState<{ text: string; tone: "ok" | "err" } | null>(null);

    const [barDrag, setBarDrag] = useState<BarDragState | null>(null);
    const [quickPreview, setQuickPreview] = useState<QuickPreviewState | null>(null);

    const previewBoxRef = useRef<HTMLDivElement | null>(null);
    const [previewCellPx, setPreviewCellPx] = useState<number>(40);
    const playedSoundsRef = useRef<Set<string>>(new Set());

    const builtinEffects = useMemo(() => listBuiltinEffects(), []);
    const builtinFamilies = useMemo(() => listBuiltinEffectFamilies(), []);

    const showToast = useCallback((text: string, tone: "ok" | "err" = "ok") => {
        setToast({ text, tone });
        window.setTimeout(() => {
            setToast(prev => (prev?.text === text ? null : prev));
        }, 2600);
    }, []);

    const commitHistory = useCallback(
        (nextLayers: WorkshopLayer[], nextGroups: WorkshopGroup[] = groups) => {
            setPastHistory(prev => [...prev.slice(-24), { layers, groups }]);
            setFutureHistory([]);
            setLayers(nextLayers);
            setGroups(nextGroups);
        },
        [layers, groups]
    );

    const handleUndo = useCallback(() => {
        setPastHistory(prev => {
            if (prev.length === 0) return prev;
            const last = prev[prev.length - 1];
            setFutureHistory(f => [{ layers, groups }, ...f.slice(0, 24)]);
            setLayers(last.layers);
            setGroups(last.groups);
            return prev.slice(0, -1);
        });
    }, [layers, groups]);

    const handleRedo = useCallback(() => {
        setFutureHistory(prev => {
            if (prev.length === 0) return prev;
            const [first, ...rest] = prev;
            setPastHistory(p => [...p.slice(-24), { layers, groups }]);
            setLayers(first.layers);
            setGroups(first.groups);
            return rest;
        });
    }, [layers, groups]);

    useEffect(() => {
        const el = previewBoxRef.current;
        if (!el) return;
        const measure = () => {
            const rect = el.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                const cell = Math.max(
                    24,
                    Math.min(54, Math.floor(Math.min(rect.width / PREVIEW_COLS, rect.height / PREVIEW_ROWS)))
                );
                setPreviewCellPx(cell);
            }
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    useEffect(() => {
        if (!querySpellID) return;
        const decoded = decodeURIComponent(querySpellID);
        const loaded = getSpell(decoded, true);
        if (!loaded) return;

        const cleanId = decoded.startsWith("$.") ? decoded.slice(2) : `${decoded}_custom`;
        setSpellName(loaded.name || cleanId);
        setSpellID(cleanId);
        setSpellCategory(loaded.category || "");
        setSpellCreatedAt(decoded.startsWith("$.") ? loaded.createdAt : undefined);
        setThumbnail(loaded.thumbnail);
        setReplicate(loaded.replicate || "first_to_all");
        setCopyDelay(loaded.copy ?? 150);
        const extracted = extractWorkshopDataFromSpell(loaded);
        setLayers(extracted.layers);
        setGroups(extracted.groups);
        setSelectedLayerUid(extracted.layers[0]?.uid || null);
    }, [querySpellID]);

    const selectedLayer = useMemo(
        () => layers.find(l => l.uid === selectedLayerUid) || null,
        [layers, selectedLayerUid]
    );

    const layerGeometries = useMemo(() => {
        const map = new Map<string, ReturnType<typeof computePreviewLayerGeometry>>();
        for (const layer of layers) {
            map.set(layer.uid, computePreviewLayerGeometry(layer, casterGrid, targetGrids));
        }
        return map;
    }, [layers, casterGrid, targetGrids]);

    const layerTimings = useMemo(
        () => computeLayerTimings(layers, layerGeometries, groups, targetGrids.length + 1),
        [layers, layerGeometries, groups, targetGrids.length]
    );

    const effectivePlayUidSet = useMemo(() => {
        if (activePlayUids && activePlayUids.length > 0) {
            return new Set(activePlayUids);
        }
        if (soloMode) {
            if (selectedLayerUid) return new Set([selectedLayerUid]);
            if (selectedGroupId) {
                return new Set(layers.filter(l => l.groupId === selectedGroupId).map(l => l.uid));
            }
        }
        return null;
    }, [activePlayUids, soloMode, selectedLayerUid, selectedGroupId, layers]);

    const totalTimelineMs = useMemo(() => {
        let maxEnd = 1500;
        for (const layer of layers) {
            if (!isLayerEffectivelyEnabled(layer, groups)) continue;
            const timing = layerTimings.get(layer.uid);
            if (timing) {
                maxEnd = Math.max(maxEnd, timing.startMs + timing.totalSpanMs);
            }
        }
        return Math.min(25000, Math.max(1200, maxEnd + 200));
    }, [layers, groups, layerTimings]);

    const playbackEndMs = useMemo(() => {
        if (!effectivePlayUidSet) return totalTimelineMs;
        let maxSpan = 1200;
        for (const layer of layers) {
            if (!effectivePlayUidSet.has(layer.uid)) continue;
            const timing = layerTimings.get(layer.uid);
            if (timing) {
                const end = activePlayUids ? timing.totalSpanMs + 200 : timing.startMs + timing.totalSpanMs + 200;
                maxSpan = Math.max(maxSpan, end);
            }
        }
        return Math.min(25000, maxSpan);
    }, [effectivePlayUidSet, activePlayUids, layers, layerTimings, totalTimelineMs]);

    // Real-time timeline playback loop supporting multiple sound tracks per layer
    useEffect(() => {
        if (!isPlaying) return;
        let rafId: number;
        const startAt = performance.now();
        playedSoundsRef.current = new Set();

        const tick = (now: number) => {
            const elapsed = now - startAt;

            for (const layer of layers) {
                const allowed = effectivePlayUidSet
                    ? effectivePlayUidSet.has(layer.uid)
                    : isLayerEffectivelyEnabled(layer, groups);
                if (!allowed) continue;

                const tracks = getLayerSoundTracks(layer);
                if (tracks.length === 0) continue;

                const geo = layerGeometries.get(layer.uid);
                const timing = layerTimings.get(layer.uid);
                if (!geo || !timing) continue;

                const baseStart = activePlayUids ? 0 : timing.startMs;

                tracks.forEach((track, tIdx) => {
                    const trackDelay = Math.max(0, track.delay ?? 0);
                    if (track.perInstance) {
                        const instances = expandPreviewInstances(layer, geo, casterGrid, targetGrids);
                        for (const inst of instances) {
                            const triggerAt = baseStart + inst.extraDelayMs + trackDelay;
                            const sKey = `${inst.key}-t${tIdx}`;
                            if (elapsed >= triggerAt && !playedSoundsRef.current.has(sKey)) {
                                playedSoundsRef.current.add(sKey);
                                prepareSpellSound(track.url, geo.effectiveDurationMs, 1.0, track.volume, {
                                    skipThrottle: true
                                })
                                    .then(fn => fn && fn())
                                    .catch(() => {});
                            }
                        }
                    } else {
                        const triggerAt = baseStart + trackDelay;
                        const sKey = `${layer.uid}-t${tIdx}`;
                        if (elapsed >= triggerAt && !playedSoundsRef.current.has(sKey)) {
                            playedSoundsRef.current.add(sKey);
                            prepareSpellSound(track.url, timing.singleDurationMs, 1.0, track.volume, {
                                skipThrottle: true
                            })
                                .then(fn => fn && fn())
                                .catch(() => {});
                        }
                    }
                });
            }

            if (elapsed >= playbackEndMs) {
                if (loopPreview) {
                    setPlaySessionKey(k => k + 1);
                    setPlayheadMs(0);
                    return;
                }
                setPlayheadMs(0);
                setIsPlaying(false);
                setActivePlayUids(null);
                return;
            }
            setPlayheadMs(elapsed);
            rafId = requestAnimationFrame(tick);
        };

        rafId = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(rafId);
    }, [
        isPlaying,
        playSessionKey,
        playbackEndMs,
        loopPreview,
        layers,
        groups,
        layerGeometries,
        layerTimings,
        effectivePlayUidSet,
        activePlayUids,
        casterGrid,
        targetGrids
    ]);

    const startPlayback = useCallback(
        (onlyUids: string[] | null = null) => {
            setQuickPreview(null);
            playClickSound();
            const hasPlayable = onlyUids
                ? onlyUids.length > 0
                : layers.some(l => isLayerEffectivelyEnabled(l, groups));
            if (!hasPlayable) {
                showToast("請先加入或啟用至少一層特效", "err");
                return;
            }
            setActivePlayUids(onlyUids);
            setPlayheadMs(0);
            setPlaySessionKey(k => k + 1);
            setIsPlaying(true);
        },
        [layers, groups, showToast]
    );

    const stopPlayback = useCallback(() => {
        playClickSound();
        setIsPlaying(false);
        setPlayheadMs(0);
        setActivePlayUids(null);
    }, []);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement | null)?.tagName;
            if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
            if (e.code === "Space") {
                e.preventDefault();
                if (isPlaying) stopPlayback();
                else startPlayback(null);
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
                e.preventDefault();
                if (e.shiftKey) handleRedo();
                else handleUndo();
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
                e.preventDefault();
                handleRedo();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [isPlaying, startPlayback, stopPlayback, handleUndo, handleRedo]);

    // Timeline bar drag with 4px movement threshold to prevent accidental duration overwrites
    useEffect(() => {
        if (!barDrag) return;
        let hasDragged = false;
        const onMove = (e: PointerEvent) => {
            const deltaPx = e.clientX - barDrag.startX;
            if (!hasDragged && Math.abs(deltaPx) < 4) return;
            hasDragged = true;

            const deltaMs = (deltaPx / Math.max(80, barDrag.trackWidth)) * totalTimelineMs;
            const snappedDelta = Math.round(deltaMs / 50) * 50;

            setLayers(prev =>
                prev.map(l => {
                    if (l.uid !== barDrag.uid) return l;
                    if (barDrag.mode === "move") {
                        return { ...l, delay: Math.max(0, barDrag.initialDelay + snappedDelta) };
                    }
                    return {
                        ...l,
                        timingMode: "duration",
                        duration: Math.max(150, Math.min(20000, barDrag.initialDuration + snappedDelta))
                    };
                })
            );
        };
        const onUp = () => setBarDrag(null);
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        return () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
        };
    }, [barDrag, totalTimelineMs]);

    const updateSelectedLayer = (patch: Partial<WorkshopLayer>) => {
        if (!selectedLayerUid) return;
        setLayers(prev => prev.map(l => (l.uid === selectedLayerUid ? { ...l, ...patch } : l)));
    };

    const addBuiltinLayer = (effectId: string) => {
        playClickSound();
        setQuickPreview(null);
        const next = createLayerFromBuiltin(effectId, layers.length, selectedGroupId || undefined);
        commitHistory([...layers, next]);
        setSelectedLayerUid(next.uid);
    };

    const addExternalLayer = (entry: ExternalAssetEntry) => {
        playClickSound();
        setQuickPreview(null);
        const next = createLayerFromExternal(entry, layers.length, selectedGroupId || undefined);
        commitHistory([...layers, next]);
        setSelectedLayerUid(next.uid);

        if (entry.needsProbe || !entry.asset.width || !entry.asset.height) {
            probeExternalMedia(entry.asset.url)
                .then(probed => {
                    const updatedAsset = {
                        ...entry.asset,
                        mime: probed.mime,
                        width: probed.width,
                        height: probed.height,
                        duration: probed.duration
                    };
                    setLayers(prev =>
                        prev.map(l =>
                            l.uid === next.uid
                                ? {
                                      ...l,
                                      duration: l.timingMode === "auto" ? probed.duration : l.duration,
                                      customAsset: {
                                          ...(l.customAsset || updatedAsset),
                                          mime: probed.mime,
                                          width: probed.width,
                                          height: probed.height,
                                          duration: probed.duration
                                      }
                                  }
                                : l
                        )
                    );
                    setExternalAssets(prev => {
                        const updatedList = prev.map(item =>
                            item.id === entry.id
                                ? { ...item, needsProbe: false, asset: updatedAsset }
                                : item
                        );
                        saveExternalAssets(updatedList);
                        return updatedList;
                    });
                })
                .catch(() => {});
        }
    };

    const previewBuiltinEffect = (effectId: string) => {
        playClickSound();
        setIsPlaying(false);
        setActivePlayUids(null);
        setPlayheadMs(0);
        const previewLayer = createLayerFromBuiltin(effectId, 0);
        setQuickPreview({ layer: previewLayer, builtinId: effectId });
    };

    const previewExternalAsset = (entry: ExternalAssetEntry) => {
        playClickSound();
        setIsPlaying(false);
        setActivePlayUids(null);
        setPlayheadMs(0);
        const previewLayer = createLayerFromExternal(entry, 0);
        setQuickPreview({ layer: previewLayer, externalEntry: entry });

        if (entry.needsProbe || !entry.asset.width || !entry.asset.height) {
            probeExternalMedia(entry.asset.url)
                .then(probed => {
                    const updatedAsset = {
                        ...entry.asset,
                        mime: probed.mime,
                        width: probed.width,
                        height: probed.height,
                        duration: probed.duration
                    };
                    setExternalAssets(prev => {
                        const next = prev.map(item =>
                            item.id === entry.id
                                ? { ...item, needsProbe: false, asset: updatedAsset }
                                : item
                        );
                        saveExternalAssets(next);
                        return next;
                    });
                    setQuickPreview(prev =>
                        prev && prev.externalEntry?.id === entry.id
                            ? {
                                  ...prev,
                                  externalEntry: { ...entry, needsProbe: false, asset: updatedAsset },
                                  layer: {
                                      ...prev.layer,
                                      duration: probed.duration,
                                      customAsset: updatedAsset
                                  }
                              }
                            : prev
                    );
                })
                .catch(() => {});
        }
    };

    const handleAttachExternalSoundToSelected = (sound: ExternalSoundEntry) => {
        playClickSound();
        if (!selectedLayer) {
            showToast("請先在時間軸點選一個圖層再加入音效", "err");
            return;
        }
        const existingTracks = getLayerSoundTracks(selectedLayer);
        const nextTracks: SoundTrackItem[] = [
            ...existingTracks,
            {
                id: createUid(),
                url: sound.url,
                delay: 0,
                volume: 0.45,
                perInstance: false
            }
        ];
        updateSelectedLayer({
            sounds: nextTracks,
            sound: nextTracks[0].url,
            soundDelay: nextTracks[0].delay ?? 0,
            volume: nextTracks[0].volume ?? 0.45,
            soundPerInstance: nextTracks[0].perInstance === true
        });
        setInspectorTab("sound");
        showToast(`已將「${sound.name}」加入至目前圖層音效軌`);
    };

    const handleChangeCustomEffectType = (nextType: EffectType) => {
        if (!selectedLayer || selectedLayer.sourceKind !== "custom" || !selectedLayer.customAsset) {
            return;
        }
        const nextAnchorX = nextType === "CIRCLE" ? 0.5 : nextType === "TARGET" ? 0.12 : 0;
        const nextPadding = nextType === "TARGET" ? 0.78 : 0.9;
        updateSelectedLayer({
            effectType: nextType,
            anchorMode: nextType === "CIRCLE" ? "target" : "caster_to_target",
            size: nextType === "CONE" ? 3 : selectedLayer.size || 2,
            customAsset: {
                ...selectedLayer.customAsset,
                effectType: nextType,
                anchorX: nextAnchorX,
                anchorY: 0.5,
                paddingRatio: nextPadding
            }
        });
    };

    const handleReprobeSelectedLayer = async () => {
        if (!selectedLayer || selectedLayer.sourceKind !== "custom" || !selectedLayer.customAsset) {
            return;
        }
        playClickSound();
        const targetUid = selectedLayer.uid;
        const targetUrl = selectedLayer.customAsset.url;
        const probed = await probeExternalMedia(targetUrl);
        setLayers(prev =>
            prev.map(l =>
                l.uid === targetUid && l.customAsset
                    ? {
                          ...l,
                          duration: l.timingMode === "auto" ? probed.duration : l.duration,
                          customAsset: {
                              ...l.customAsset,
                              mime: probed.mime,
                              width: probed.width,
                              height: probed.height,
                              duration: probed.duration
                          }
                      }
                    : l
            )
        );
        setExternalAssets(prev => {
            const next = prev.map(item =>
                item.asset.url === targetUrl
                    ? {
                          ...item,
                          needsProbe: false,
                          asset: {
                              ...item.asset,
                              mime: probed.mime,
                              width: probed.width,
                              height: probed.height,
                              duration: probed.duration
                          }
                      }
                    : item
            );
            saveExternalAssets(next);
            return next;
        });
        showToast(`已偵測 ${probed.width}x${probed.height}・${(probed.duration / 1000).toFixed(2)}s`);
    };

    const handleSaveCustomAssetPreset = () => {
        if (!selectedLayer || selectedLayer.sourceKind !== "custom" || !selectedLayer.customAsset) {
            return;
        }
        playClickSound();
        const targetUrl = selectedLayer.customAsset.url;
        const savedAsset = {
            ...selectedLayer.customAsset,
            effectType: selectedLayer.effectType
        };
        setExternalAssets(prev => {
            const exists = prev.some(item => item.asset.url === targetUrl);
            const next = exists
                ? prev.map(item =>
                      item.asset.url === targetUrl
                          ? {
                                ...item,
                                name: selectedLayer.label.trim() || item.name,
                                needsProbe: false,
                                asset: savedAsset
                            }
                          : item
                  )
                : [
                      {
                          id: createUid(),
                          name: selectedLayer.label.trim() || "外部特效",
                          category: "已自訂",
                          needsProbe: false,
                          origin: "manual" as const,
                          asset: savedAsset
                      },
                      ...prev
                  ];
            saveExternalAssets(next);
            return next;
        });
        showToast("已存為外部素材預設值");
    };

    const handleApplyQuickPreset = (presetId: string) => {
        if (!presetId) return;
        playClickSound();
        setQuickPreview(null);
        const built = buildWorkshopPreset(presetId);
        if (!built) {
            showToast("找不到可用的內建特效來建立此範本", "err");
            return;
        }
        commitHistory(built.layers, built.groups);
        setSelectedLayerUid(built.layers[0]?.uid || null);
        setSelectedGroupId(built.groups[0]?.id || null);
        if (!spellName.trim()) setSpellName(built.name);
        if (!spellID.trim()) setSpellID(built.id);
        if (
            (presetId === "chain_lightning" || presetId === "target_fork_nova") &&
            targetGrids.length < 3
        ) {
            setTargetGrids(DEFAULT_EXTRA_TARGETS.slice(0, 3));
        }
        showToast(`已套用「${built.name}」範本`);
    };

    const handleLoadTemplateSpell = (rawSpellId: string) => {
        setTemplateSpellId(rawSpellId);
        if (!rawSpellId) return;
        setQuickPreview(null);
        const tpl = getSpell(rawSpellId, true);
        if (!tpl) return;
        const extracted = extractWorkshopDataFromSpell(tpl);
        if (extracted.layers.length === 0) {
            showToast("此法術無可視化特效圖層可載入", "err");
            return;
        }
        commitHistory(extracted.layers, extracted.groups);
        setSelectedLayerUid(extracted.layers[0].uid);
        if (!spellName.trim()) setSpellName(`${tpl.name || rawSpellId} 改`);
        if (!spellID.trim()) setSpellID(sanitizeSpellId(`${rawSpellId}_remix`));
        if (!thumbnail && tpl.thumbnail) setThumbnail(tpl.thumbnail);
        setReplicate(tpl.replicate || "first_to_all");
        setCopyDelay(tpl.copy ?? 150);
        showToast(`已載入「${tpl.name || rawSpellId}」的 ${extracted.layers.length} 層特效`);
    };

    const handleAddGroup = () => {
        playClickSound();
        const grp = createWorkshopGroup(`群組 ${groups.length + 1}`, groups.length);
        const nextGroups = [...groups, grp];
        const nextLayers =
            selectedLayer && !selectedLayer.groupId
                ? layers.map(l => (l.uid === selectedLayer.uid ? { ...l, groupId: grp.id } : l))
                : layers;
        commitHistory(nextLayers, nextGroups);
        setSelectedGroupId(grp.id);
    };

    const handleSaveSnippet = (group?: WorkshopGroup) => {
        playClickSound();
        let targetLayers: WorkshopLayer[] = [];
        let snippetName = "";
        let snippetGroup: Omit<WorkshopGroup, "id"> | undefined;

        if (group) {
            targetLayers = layers.filter(l => l.groupId === group.id);
            snippetName = group.name;
            snippetGroup = {
                name: group.name,
                color: group.color,
                enabled: true,
                collapsed: false,
                delayOffset: group.delayOffset
            };
        } else if (selectedLayer) {
            targetLayers = [selectedLayer];
            snippetName = selectedLayer.label;
        }

        if (targetLayers.length === 0) {
            showToast("請先選取至少一層特效或非空群組", "err");
            return;
        }

        const entry: WorkshopSnippet = {
            id: createUid(),
            name: snippetName || "常用積木",
            createdAt: Date.now(),
            group: snippetGroup,
            layers: targetLayers.map(l => ({
                ...l,
                color: { ...l.color },
                motion: { ...l.motion },
                pattern: { ...l.pattern },
                sounds: l.sounds.map(s => ({ ...s })),
                customAsset: l.customAsset ? { ...l.customAsset } : undefined
            }))
        };
        const next = [entry, ...snippets];
        setSnippets(next);
        saveWorkshopSnippets(next);
        showToast(`已收藏積木「${entry.name}」`);
    };

    const handleInsertSnippet = (snippet: WorkshopSnippet) => {
        playClickSound();
        setQuickPreview(null);
        let nextGroups = groups;
        let targetGroupId: string | undefined = selectedGroupId || undefined;

        if (snippet.group) {
            const createdGroup: WorkshopGroup = {
                id: createUid(),
                ...snippet.group
            };
            nextGroups = [...groups, createdGroup];
            targetGroupId = createdGroup.id;
            setSelectedGroupId(createdGroup.id);
        }

        const uidMap = new Map<string, string>();
        for (const l of snippet.layers) {
            uidMap.set(l.uid, createUid());
        }

        const clonedLayers: WorkshopLayer[] = snippet.layers.map(l => ({
            ...l,
            uid: uidMap.get(l.uid)!,
            groupId: targetGroupId,
            triggerParentUid: l.triggerParentUid ? uidMap.get(l.triggerParentUid) : undefined,
            color: { ...l.color },
            motion: { ...l.motion },
            pattern: { ...l.pattern },
            sounds: Array.isArray(l.sounds) ? l.sounds.map(s => ({ ...s, id: createUid() })) : [],
            customAsset: l.customAsset ? { ...l.customAsset } : undefined
        }));

        commitHistory([...layers, ...clonedLayers], nextGroups);
        setSelectedLayerUid(clonedLayers[0]?.uid || null);
        showToast(`已插入積木「${snippet.name}」`);
    };

    const handlePickOBRImage = async () => {
        playClickSound();
        try {
            const assets = await OBR.assets.downloadImages(false);
            if (!assets || assets.length === 0 || !assets[0].image?.url) return;
            const picked = assets[0];
            const entry: ExternalAssetEntry = {
                id: createUid(),
                name: picked.name || "OBR 雲端圖案",
                category: "OBR 圖庫",
                needsProbe: false,
                origin: "obr",
                asset: {
                    url: picked.image.url,
                    mime: "image/webp",
                    effectType: "CIRCLE",
                    width: picked.image.width || 400,
                    height: picked.image.height || 400,
                    duration: 2400,
                    anchorX: 0.5,
                    anchorY: 0.5,
                    paddingRatio: 0.92
                }
            };
            const next = [entry, ...externalAssets];
            setExternalAssets(next);
            saveExternalAssets(next);
            addExternalLayer(entry);
            showToast(`已從雲端圖庫加入「${entry.name}」`);
        } catch {
            // Cancelled picker
        }
    };

    const handleAddManualExternalUrl = async () => {
        const trimmedUrl = extUrl.trim();
        if (!trimmedUrl) return;
        setExtProbing(true);
        try {
            const probed = await probeExternalMedia(trimmedUrl);
            const entry: ExternalAssetEntry = {
                id: createUid(),
                name: extName.trim() || trimmedUrl.split("/").pop()?.replace(/\.[^.]+$/, "") || "外部特效",
                category: "手動網址",
                needsProbe: false,
                origin: "manual",
                asset: {
                    url: trimmedUrl,
                    mime: probed.mime,
                    effectType: extType,
                    width: probed.width,
                    height: probed.height,
                    duration: probed.duration,
                    anchorX: extType === "CIRCLE" ? 0.5 : extType === "TARGET" ? 0.12 : 0,
                    anchorY: 0.5,
                    paddingRatio: extType === "TARGET" ? 0.78 : 0.9
                }
            };
            const next = [entry, ...externalAssets];
            setExternalAssets(next);
            saveExternalAssets(next);
            addExternalLayer(entry);
            setExtName("");
            setExtUrl("");
            setAddExternalOpen(false);
            showToast(`已偵測尺寸 ${probed.width}x${probed.height} 並加入圖層`);
        } catch {
            showToast("無法解析此網址", "err");
        } finally {
            setExtProbing(false);
        }
    };

    const handleAddManualSoundUrl = () => {
        if (!manualSoundUrl.trim()) return;
        const nextSounds = addManualExternalSound(manualSoundName, manualSoundUrl);
        setExternalSounds(nextSounds);
        setManualSoundName("");
        setManualSoundUrl("");
        setAddSoundOpen(false);
        showToast("已加入外部音效清單");
    };

    const handleSyncGitHubManifest = async (urlOverride?: string) => {
        const trimmed = (urlOverride ?? manifestUrlInput).trim();
        if (!trimmed) {
            setManifestModalOpen(true);
            return;
        }
        setManifestLoading(true);
        try {
            const result = await importGitHubManifest(trimmed);
            setExternalAssets(result.assets);
            setExternalSounds(result.sounds);
            setManifestModalOpen(false);
            showToast(`同步完成：共 ${result.assets.length} 筆特效、${result.sounds.length} 筆音效`);
        } catch (err: any) {
            showToast(err?.message || "清單讀取失敗，請確認網址與 GitHub Actions 是否發佈成功", "err");
        } finally {
            setManifestLoading(false);
        }
    };

    const handleTestOnMap = async (localOnly: boolean) => {
        playClickSound();
        const soloUids =
            soloMode && selectedLayerUid
                ? [selectedLayerUid]
                : soloMode && selectedGroupId
                ? layers.filter(l => l.groupId === selectedGroupId).map(l => l.uid)
                : undefined;

        const playableCount = soloUids
            ? soloUids.length
            : layers.filter(l => isLayerEffectivelyEnabled(l, groups)).length;

        if (playableCount === 0) {
            showToast("請先加入或啟用至少一層特效再進行地圖實測", "err");
            return;
        }

        const draftSpell = compileWorkshopToSpell({
            name: spellName || "測試法術",
            thumbnail,
            targetMode,
            replicate,
            copyDelay,
            layers,
            groups,
            soloLayerUids: soloUids
        });

        try {
            const [selection, dpi, vw, vh] = await Promise.all([
                OBR.player.getSelection(),
                OBR.scene.grid.getDpi(),
                OBR.viewport.getWidth(),
                OBR.viewport.getHeight()
            ]);
            const safeDpi = dpi || 150;
            const targets: Target[] = [];

            if (selection && selection.length > 0) {
                const items = await OBR.scene.items.getItems(selection);
                for (const item of items) {
                    targets.push({
                        id: item.id,
                        position: { x: item.position.x, y: item.position.y },
                        size: 1,
                        count: 1
                    });
                }
            }

            if (targets.length === 0) {
                const center = await OBR.viewport.inverseTransformPoint({ x: vw / 2, y: vh / 2 });
                const allPreviewPts = [casterGrid, ...targetGrids];
                const avgX = allPreviewPts.reduce((acc, p) => acc + p.x, 0) / allPreviewPts.length;
                const avgY = allPreviewPts.reduce((acc, p) => acc + p.y, 0) / allPreviewPts.length;

                if ((draftSpell.minTargets || 1) >= 2 || targetGrids.length > 1) {
                    for (const pt of allPreviewPts) {
                        targets.push({
                            id: undefined,
                            position: {
                                x: center.x + (pt.x - avgX) * safeDpi,
                                y: center.y + (pt.y - avgY) * safeDpi
                            },
                            size: 1,
                            count: 1
                        });
                    }
                } else {
                    targets.push({
                        id: undefined,
                        position: { x: center.x, y: center.y },
                        size: 1,
                        count: 1
                    });
                }
            } else if (targets.length === 1 && (draftSpell.minTargets || 1) >= 2) {
                for (const tg of targetGrids) {
                    targets.push({
                        id: undefined,
                        position: {
                            x: targets[0].position.x + (tg.x - casterGrid.x) * safeDpi,
                            y: targets[0].position.y + (tg.y - casterGrid.y) * safeDpi
                        },
                        size: 1,
                        count: 1
                    });
                }
            }

            const res = await previewSpellOnMap(draftSpell, targets, localOnly);
            if (!res.ok) {
                showToast(res.error || "地圖試放失敗", "err");
            } else {
                showToast(
                    soloUids
                        ? "已於本機地圖試放所選圖層"
                        : localOnly
                        ? "已於本機地圖投影測試，僅自己可見"
                        : "已於全房地圖施放測試特效"
                );
            }
        } catch {
            showToast("地圖尚未就緒，請先開啟場景", "err");
        }
    };

    const persistCurrentSpell = async (): Promise<{ id: string; name: string } | null> => {
        const activeLayers = layers.filter(l => isLayerEffectivelyEnabled(l, groups));
        if (activeLayers.length === 0) {
            showToast("請至少啟用一層特效", "err");
            return null;
        }
        const finalName = spellName.trim() || "未命名自訂法術";
        const finalId = sanitizeSpellId(spellID || finalName) || `spell_${Date.now().toString(36)}`;
        setSpellName(finalName);
        setSpellID(finalId);

        const compiled = compileWorkshopToSpell({
            name: finalName,
            thumbnail,
            targetMode,
            replicate,
            copyDelay,
            layers,
            groups
        });

        const existingRaw = localStorage.getItem(`${APP_KEY}/spells/${finalId}`);
        const existingParsed = safeJsonParse<Spell | null>(existingRaw, null);
        const finalCreatedAt = spellCreatedAt ?? existingParsed?.createdAt ?? Date.now();
        const trimmedCategory = spellCategory.trim();
        const compiledWithMeta: Spell = {
            ...compiled,
            ...(trimmedCategory ? { category: trimmedCategory } : {}),
            createdAt: finalCreatedAt
        };
        setSpellCreatedAt(finalCreatedAt);

        localStorage.setItem(`${APP_KEY}/spells/${finalId}`, JSON.stringify(compiledWithMeta));
        const localList = safeJsonParse<string[]>(
            localStorage.getItem(constants.SPELL_LIST_METADATA_KEY),
            []
        );
        const mergedList = Array.from(new Set([...localList, finalId]));
        localStorage.setItem(constants.SPELL_LIST_METADATA_KEY, JSON.stringify(mergedList));

        try {
            const [sceneMeta, roomMeta] = await Promise.all([
                OBR.scene.getMetadata(),
                OBR.room.getMetadata()
            ]);
            const sceneList = Array.isArray(sceneMeta[constants.SPELL_LIST_METADATA_KEY])
                ? (sceneMeta[constants.SPELL_LIST_METADATA_KEY] as string[])
                : [];
            const roomList = Array.isArray(roomMeta[constants.SPELL_LIST_METADATA_KEY])
                ? (roomMeta[constants.SPELL_LIST_METADATA_KEY] as string[])
                : [];
            const finalSceneList = Array.from(new Set([...sceneList, finalId]));
            const finalRoomList = Array.from(new Set([...roomList, ...mergedList]));

            await Promise.all([
                OBR.scene.setMetadata({ [constants.SPELL_LIST_METADATA_KEY]: finalSceneList }),
                OBR.room.setMetadata({ [constants.SPELL_LIST_METADATA_KEY]: finalRoomList })
            ]);
            sendSpellsUpdate("all");
        } catch {
            // Local save already succeeded
        }

        return { id: finalId, name: finalName };
    };

    const handleSaveSpell = async () => {
        playClickSound();
        const saved = await persistCurrentSpell();
        if (saved) {
            showToast(`已儲存「${saved.name}」並同步給全房玩家`);
        }
    };

    const handleOpenAddToSpellbook = async () => {
        playClickSound();
        const saved = await persistCurrentSpell();
        if (!saved) return;

        const bookKey = `${APP_KEY}/spellbook/${OBR.room.id}`;
        const bookData = safeJsonParse<Record<string, SpellInstance[]>>(
            localStorage.getItem(bookKey),
            {}
        );
        const groupNames = Object.keys(bookData);
        setAvailableBookGroups(groupNames);
        setTargetBookGroup(groupNames[0] || "自訂法術");
        setAddToBookOpen(true);
    };

    const handleConfirmAddToSpellbook = () => {
        playClickSound();
        const targetGroup = targetBookGroup.trim() || "自訂法術";
        const cleanId = sanitizeSpellId(spellID || spellName);
        if (!cleanId) return;
        const baseSpellId = `$.${cleanId}`;
        const bookKey = `${APP_KEY}/spellbook/${OBR.room.id}`;
        const bookData = safeJsonParse<Record<string, SpellInstance[]>>(
            localStorage.getItem(bookKey),
            {}
        );
        const existingGroup = Array.isArray(bookData[targetGroup]) ? bookData[targetGroup] : [];
        const alreadyInGroup = existingGroup.some(inst => inst.baseSpellId === baseSpellId);

        if (!alreadyInGroup) {
            const newInst: SpellInstance = {
                instanceId: `${baseSpellId}-${Date.now().toString(36)}`,
                baseSpellId,
                customName: spellName.trim() || cleanId,
                parameters: {}
            };
            bookData[targetGroup] = [...existingGroup, newInst];
            localStorage.setItem(bookKey, JSON.stringify(bookData));
        }

        setAddToBookOpen(false);
        showToast(
            alreadyInGroup
                ? `「${spellName || cleanId}」已在法術組「${targetGroup}」中`
                : `已加入法術書「${targetGroup}」，切回法術書即可施放`
        );
    };

    const handleCopySpellCode = () => {
        const idToCopy = sanitizeSpellId(spellID || spellName);
        if (!idToCopy) {
            showToast("請先輸入法術名稱或識別碼", "err");
            return;
        }
        navigator.clipboard?.writeText(`$.${idToCopy}`).catch(() => {});
        showToast(`已複製角色卡代碼：$.${idToCopy}`);
    };

    // Filter collapsed built-in families by geometry type, element tag, and keyword
    const filteredBuiltinFamilies = useMemo(() => {
        const kw = debouncedLibSearch;
        return builtinFamilies.filter(family => {
            if (libTypeFilter !== "all" && family.type !== libTypeFilter) return false;
            if (elementFilter !== "all" && !family.elementTags.includes(elementFilter)) return false;
            if (!kw) return true;
            return (
                family.displayName.toLowerCase().includes(kw) ||
                family.familyKey.toLowerCase().includes(kw) ||
                family.defaultEffectId.toLowerCase().includes(kw) ||
                family.hint.toLowerCase().includes(kw) ||
                family.swatches.some(
                    s =>
                        s.label.toLowerCase().includes(kw) ||
                        (s.effectId || "").toLowerCase().includes(kw)
                )
            );
        });
    }, [builtinFamilies, debouncedLibSearch, libTypeFilter, elementFilter]);

    // Collect folder categories for external effects and sounds
    const externalEffectCategories = useMemo(() => {
        const set = new Set<string>();
        for (const item of externalAssets) {
            set.add(resolveExternalAssetCategory(item));
        }
        const trailing = new Set(["外部特效", "手動網址", "OBR 圖庫", "已自訂", "未分類"]);
        return Array.from(set).sort((a, b) => {
            const aTail = trailing.has(a);
            const bTail = trailing.has(b);
            if (aTail !== bTail) return aTail ? 1 : -1;
            return a.localeCompare(b, "zh-Hant");
        });
    }, [externalAssets]);

    const externalSoundCategories = useMemo(() => {
        const set = new Set<string>();
        for (const s of externalSounds) {
            set.add(resolveExternalSoundCategory(s.url));
        }
        return Array.from(set).sort((a, b) => {
            if (a === "未分類") return 1;
            if (b === "未分類") return -1;
            return a.localeCompare(b, "zh-Hant");
        });
    }, [externalSounds]);

    const activeExternalCategories =
        externalSubTab === "effects" ? externalEffectCategories : externalSoundCategories;

    useEffect(() => {
        if (
            externalCategoryFilter !== "all" &&
            !activeExternalCategories.includes(externalCategoryFilter)
        ) {
            setExternalCategoryFilter("all");
        }
    }, [externalCategoryFilter, activeExternalCategories]);

    // Collapse multi-color external manifest assets into one primary row per colorGroup
    const filteredExternalRows = useMemo(() => {
        const kw = debouncedLibSearch;
        const matching = externalAssets.filter(item => {
            const cat = resolveExternalAssetCategory(item);
            if (libTypeFilter !== "all" && item.asset.effectType !== libTypeFilter) return false;
            if (externalCategoryFilter !== "all" && cat !== externalCategoryFilter) return false;
            if (!kw) return true;
            return (
                item.name.toLowerCase().includes(kw) ||
                cat.toLowerCase().includes(kw) ||
                item.asset.url.toLowerCase().includes(kw)
            );
        });

        const grouped = new Map<string, ExternalAssetEntry[]>();
        const rows: Array<{ primary: ExternalAssetEntry; swatches: EffectColorSwatch[] }> = [];

        for (const item of matching) {
            if (!item.colorGroup) {
                rows.push({ primary: item, swatches: [] });
                continue;
            }
            const list = grouped.get(item.colorGroup) ?? [];
            list.push(item);
            grouped.set(item.colorGroup, list);
        }

        for (const list of grouped.values()) {
            const primary =
                list.find(item => (item.colorTag || "").toLowerCase() === "original") || list[0];
            const swatches = getExternalColorSwatches(primary.asset.url, externalAssets);
            rows.push({ primary, swatches });
        }

        return rows;
    }, [externalAssets, debouncedLibSearch, libTypeFilter, externalCategoryFilter]);

    const filteredExternalSounds = useMemo(() => {
        const kw = debouncedLibSearch;
        return externalSounds.filter(s => {
            const cat = resolveExternalSoundCategory(s.url);
            if (externalCategoryFilter !== "all" && cat !== externalCategoryFilter) return false;
            if (!kw) return true;
            return (
                s.name.toLowerCase().includes(kw) ||
                cat.toLowerCase().includes(kw) ||
                s.url.toLowerCase().includes(kw)
            );
        });
    }, [externalSounds, debouncedLibSearch, externalCategoryFilter]);

    const categoryPickerSuggestions = useMemo(() => {
        const savedIds = safeJsonParse<string[]>(
            localStorage.getItem(constants.SPELL_LIST_METADATA_KEY),
            []
        );
        const found = new Set<string>(SPELL_CATEGORY_PRESETS);
        for (const id of savedIds) {
            const sp = getSpell(`$.${id}`, true);
            if (sp?.category?.trim()) found.add(sp.category.trim());
        }
        return Array.from(found);
    }, [categoryModalOpen]);
    const templateSpellOptions: VisualSpellOption[] = useMemo(() => {
        const localIds = safeJsonParse<string[]>(
            localStorage.getItem(constants.SPELL_LIST_METADATA_KEY),
            []
        );
        const customOpts: VisualSpellOption[] = [];
        for (const id of localIds) {
            const sp = getSpell(`$.${id}`, true);
            if (!sp) continue;
            customOpts.push({
                value: `$.${id}`,
                label: sp.name || id,
                thumbnailUrl: resolveSpellThumbnailUrl(sp.thumbnail, sp.blueprints),
                badge: "自訂"
            });
        }

        const builtinOpts: VisualSpellOption[] = [];
        for (const id of spellIDs.slice().sort((a, b) => a.localeCompare(b))) {
            const sp = getSpell(id, true);
            if (!sp) continue;
            builtinOpts.push({
                value: id,
                label: sp.name || id,
                thumbnailUrl: resolveSpellThumbnailUrl(sp.thumbnail, sp.blueprints)
            });
        }

        return [...customOpts, ...builtinOpts];
    }, [spellName]);

    const resolvedHeaderThumb = useMemo(() => {
        const direct = resolveSpellThumbnailUrl(thumbnail);
        if (direct) return direct;
        const firstEnabled = layers.find(l => isLayerEffectivelyEnabled(l, groups));
        if (!firstEnabled) return null;
        if (firstEnabled.sourceKind === "custom" && firstEnabled.customAsset?.mime !== "video/webm") {
            return firstEnabled.customAsset?.url || null;
        }
        const firstBuiltin = builtinEffects.find(b => b.id === firstEnabled.effectId);
        return firstBuiltin?.thumbnailUrl || null;
    }, [thumbnail, layers, groups, builtinEffects]);

    const quickPreviewSwatches: EffectColorSwatch[] = useMemo(() => {
        if (!quickPreview) return [];
        if (quickPreview.builtinId) {
            return getBuiltinColorSwatches(quickPreview.builtinId);
        }
        if (quickPreview.externalEntry) {
            return getExternalColorSwatches(quickPreview.externalEntry.asset.url, externalAssets);
        }
        return [];
    }, [quickPreview, externalAssets]);

    const previewWidthPx = previewCellPx * PREVIEW_COLS;
    const previewHeightPx = previewCellPx * PREVIEW_ROWS;
    const primaryTarget = targetGrids[0] ?? { x: 7.4, y: 3.0 };
    const previewDistanceSquares = Math.hypot(
        primaryTarget.x - casterGrid.x,
        primaryTarget.y - casterGrid.y
    );
    const previewAngleDeg = Math.round(
        Math.atan2(primaryTarget.y - casterGrid.y, primaryTarget.x - casterGrid.x) * (180 / Math.PI)
    );
    const needsTwoNow =
        targetMode === "dual"
            ? true
            : targetMode === "single"
            ? false
            : spellNeedsTwoTargets(layers, groups) ||
              targetGrids.length > 1 ||
              Boolean(
                  quickPreview &&
                      (quickPreview.layer.effectType === "TARGET" ||
                          quickPreview.layer.effectType === "WALL" ||
                          quickPreview.layer.effectType === "CONE")
              );

    const renderTimelineLayerRow = (layer: WorkshopLayer, idx: number, indent = false) => {
        const isSelected = layer.uid === selectedLayerUid;
        const timing = layerTimings.get(layer.uid);
        const startMs = timing?.startMs ?? layer.delay;
        const spanMs = timing?.totalSpanMs ?? layer.duration ?? 1500;
        const leftPct = Math.min(93, (startMs / totalTimelineMs) * 100);
        const widthPct = Math.max(4.5, Math.min(100 - leftPct, (spanMs / totalTimelineMs) * 100));
        const playheadPct = Math.min(100, (playheadMs / totalTimelineMs) * 100);
        const effectiveEnabled = isLayerEffectivelyEnabled(layer, groups);
        const soundCount = getLayerSoundTracks(layer).length;

        return (
            <div
                key={layer.uid}
                onClick={() => {
                    playClickSound();
                    setQuickPreview(null);
                    setSelectedLayerUid(layer.uid);
                    setSelectedGroupId(layer.groupId || null);
                }}
                className={`flex items-center gap-2 py-1.5 pr-1.5 ${
                    indent ? "pl-5" : "pl-1.5"
                } cursor-pointer transition-colors ${
                    isSelected ? "bg-panel-active/20" : "hover:bg-white/5"
                } ${!effectiveEnabled ? "opacity-45" : ""}`}
            >
                <div className="w-36 sm:w-44 shrink-0 flex items-center gap-1 min-w-0">
                    <button
                        type="button"
                        onClick={e => {
                            e.stopPropagation();
                            startPlayback([layer.uid]);
                        }}
                        title="僅播放此圖層"
                        className="p-1 rounded text-emerald-300 hover:bg-emerald-500/20 outline-none shrink-0"
                    >
                        <FaPlay className="w-2.5 h-2.5" />
                    </button>
                    <button
                        type="button"
                        onClick={e => {
                            e.stopPropagation();
                            setLayers(prev =>
                                prev.map(l => (l.uid === layer.uid ? { ...l, enabled: !l.enabled } : l))
                            );
                        }}
                        className={`p-0.5 outline-none shrink-0 ${
                            layer.enabled ? "text-[#bb99ff]" : "text-gray-500"
                        }`}
                        title="開關此圖層"
                    >
                        {layer.enabled ? <FaEye className="w-3 h-3" /> : <FaEyeSlash className="w-3 h-3" />}
                    </button>
                    <span className="text-xs font-bold truncate flex-1 text-gray-100">
                        {layer.label}
                    </span>
                    {(layer.triggerMode === "after_prev" || layer.triggerMode === "parent") && (
                        <span className="text-[9px] font-black text-emerald-300 shrink-0">接續</span>
                    )}
                    {soundCount > 0 && (
                        <span
                            title={`已掛載 ${soundCount} 條音效軌`}
                            className="flex items-center gap-0.5 text-[9px] font-mono font-bold text-amber-300 shrink-0"
                        >
                            <FaVolumeHigh className="w-2.5 h-2.5" />
                            {soundCount > 1 ? soundCount : ""}
                        </span>
                    )}
                </div>

                <div className="flex-1 h-5 rounded bg-black/35 relative overflow-hidden border border-white/5">
                    <div
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        onPointerDown={e => {
                            e.stopPropagation();
                            const track = e.currentTarget.parentElement;
                            if (!track) return;
                            setSelectedLayerUid(layer.uid);
                            setBarDrag({
                                uid: layer.uid,
                                mode: "move",
                                startX: e.clientX,
                                trackWidth: track.getBoundingClientRect().width,
                                initialDelay: layer.delay,
                                initialDuration: timing?.singleDurationMs ?? layer.duration
                            });
                        }}
                        title="左右拖曳調整延遲，拖曳右側邊緣調整時長"
                        className={`absolute top-0.5 bottom-0.5 rounded px-1.5 flex items-center text-[10px] font-mono font-bold cursor-grab active:cursor-grabbing ${
                            layer.sourceKind === "custom"
                                ? "bg-sky-500/45 border border-sky-400/70 text-sky-100"
                                : "bg-panel-active/55 border border-[#bb99ff]/75 text-white"
                        }`}
                    >
                        <span className="truncate pointer-events-none">
                            {startMs > 0 ? `+${(startMs / 1000).toFixed(1)}s` : "0s"}
                        </span>
                        <div
                            onPointerDown={e => {
                                e.stopPropagation();
                                const track = e.currentTarget.parentElement?.parentElement;
                                if (!track) return;
                                setSelectedLayerUid(layer.uid);
                                setBarDrag({
                                    uid: layer.uid,
                                    mode: "resize",
                                    startX: e.clientX,
                                    trackWidth: track.getBoundingClientRect().width,
                                    initialDelay: layer.delay,
                                    initialDuration: timing?.singleDurationMs ?? layer.duration
                                });
                            }}
                            className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-white/40 rounded-r"
                        />
                    </div>
                    {isPlaying && !activePlayUids && (
                        <div
                            style={{ left: `${playheadPct}%` }}
                            className="absolute top-0 bottom-0 w-0.5 bg-amber-300 pointer-events-none"
                        />
                    )}
                </div>

                <div onClick={e => e.stopPropagation()} className="flex items-center gap-0.5 shrink-0">
                    <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => {
                            const next = [...layers];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            commitHistory(next);
                        }}
                        className="p-1 text-gray-400 hover:text-white disabled:opacity-25 outline-none"
                        title="上移"
                    >
                        <FaArrowUp className="w-2.5 h-2.5" />
                    </button>
                    <button
                        type="button"
                        disabled={idx === layers.length - 1}
                        onClick={() => {
                            const next = [...layers];
                            [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                            commitHistory(next);
                        }}
                        className="p-1 text-gray-400 hover:text-white disabled:opacity-25 outline-none"
                        title="下移"
                    >
                        <FaArrowDown className="w-2.5 h-2.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            const clone: WorkshopLayer = {
                                ...layer,
                                uid: createUid(),
                                label: `${layer.label} 複製`,
                                color: { ...layer.color },
                                motion: { ...layer.motion },
                                pattern: { ...layer.pattern },
                                sounds: layer.sounds.map(s => ({ ...s, id: createUid() })),
                                delay: layer.delay + 200
                            };
                            commitHistory([...layers, clone]);
                            setSelectedLayerUid(clone.uid);
                        }}
                        className="p-1 text-gray-400 hover:text-white outline-none"
                        title="複製圖層"
                    >
                        <FaCopy className="w-2.5 h-2.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            commitHistory(layers.filter(l => l.uid !== layer.uid));
                            if (selectedLayerUid === layer.uid) setSelectedLayerUid(null);
                        }}
                        className="p-1 text-gray-400 hover:text-rose-400 outline-none"
                        title="刪除圖層"
                    >
                        <FaTrash className="w-2.5 h-2.5" />
                    </button>
                </div>
            </div>
        );
    };

    if (!obr.ready) {
        return (
            <div className="fixed inset-0 w-screen h-screen flex items-center justify-center bg-panel-base text-gray-400 text-sm font-bold">
                正在啟動法術拼貼工坊...
            </div>
        );
    }

    const ungroupedLayers = layers
        .map((layer, index) => ({ layer, index }))
        .filter(item => !item.layer.groupId || !groups.some(g => g.id === item.layer.groupId));

    return (
        <div className="fixed inset-0 w-screen h-screen flex flex-col bg-panel-base text-white font-sans overflow-hidden select-none">
            {toast && (
                <div
                    className={`fixed top-3 left-1/2 -translate-x-1/2 z-[400] px-4 py-1.5 rounded-full text-xs font-black shadow-lg border animate-in fade-in slide-in-from-top-2 duration-150 pointer-events-none ${
                        toast.tone === "ok"
                            ? "bg-slate-200/95 text-slate-950 border-white"
                            : "bg-rose-600 text-white border-rose-300"
                    }`}
                >
                    {toast.text}
                </div>
            )}

            {/* Top Studio Header Bar */}
            <div className="px-3.5 py-2 bg-panel-content border-b border-panel-inactive flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {/* Clickable Spell Thumbnail Picker Button */}
                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            setThumbPickerOpen(true);
                        }}
                        title="點擊設定法術縮圖"
                        className="w-8 h-8 rounded-lg bg-panel-base border border-panel-inactive hover:border-panel-active overflow-hidden flex items-center justify-center shrink-0 transition-colors outline-none"
                    >
                        {resolvedHeaderThumb ? (
                            <img
                                src={resolvedHeaderThumb}
                                alt=""
                                className="w-full h-full object-cover"
                            />
                        ) : (
                            <FaWandMagicSparkles className="w-3.5 h-3.5 text-[#bb99ff]" />
                        )}
                    </button>

                    <input
                        type="text"
                        value={spellName}
                        onChange={e => setSpellName(e.target.value)}
                        placeholder="輸入法術名稱"
                        className="w-32 sm:w-40 bg-panel-base text-white text-xs sm:text-sm font-black rounded-lg px-2.5 py-1.5 outline-none border border-panel-inactive/70 focus:border-panel-active"
                    />
                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            setCategoryModalOpen(true);
                        }}
                        title="設定法術分類"
                        className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold border outline-none shrink-0 transition-colors max-w-[96px] ${
                            spellCategory.trim()
                                ? "bg-panel-active/20 border-panel-active/60 text-[#d8b4fe]"
                                : "bg-panel-base border-panel-inactive/70 text-gray-400 hover:text-white"
                        }`}
                    >
                        <FaTag className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{spellCategory.trim() || "分類"}</span>
                    </button>
                    {showIdEditor && (
                        <input
                            type="text"
                            value={spellID}
                            onChange={e => setSpellID(e.target.value)}
                            placeholder="識別代碼 ID"
                            title="系統覆寫與角色卡連動用的唯一代碼"
                            className="w-28 bg-panel-base text-gray-300 text-xs font-mono font-bold rounded-lg px-2 py-1.5 outline-none border border-panel-active/70"
                        />
                    )}

                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            setShowIdEditor(prev => !prev);
                        }}
                        title={showIdEditor ? "隱藏進階識別代碼" : "手動編輯識別代碼 ID"}
                        className={`p-1.5 rounded-lg outline-none shrink-0 transition-colors ${
                            showIdEditor
                                ? "bg-panel-active/25 text-[#d8b4fe]"
                                : "text-gray-400 hover:text-white hover:bg-white/10"
                        }`}
                    >
                        <FaCode className="w-3.5 h-3.5" />
                    </button>

                    <button
                        type="button"
                        onClick={handleCopySpellCode}
                        title="複製角色卡連動代碼"
                        className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 outline-none shrink-0"
                    >
                        <FaCopy className="w-3.5 h-3.5" />
                    </button>

                    <div className="hidden lg:block w-36 shrink-0">
                        <StorySelect
                            value=""
                            options={PRESET_QUICK_OPTIONS}
                            variant="subtle"
                            minMenuWidth={175}
                            onChange={handleApplyQuickPreset}
                        />
                    </div>
                    <div className="hidden md:block w-36 shrink-0">
                        <VisualSpellPicker
                            value={templateSpellId}
                            options={templateSpellOptions}
                            placeholder="載入既有法術..."
                            searchPlaceholder="搜尋內建或自訂法術..."
                            onChange={handleLoadTemplateSpell}
                        />
                    </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                    <button
                        type="button"
                        disabled={pastHistory.length === 0}
                        onClick={handleUndo}
                        title="復原上一步"
                        className="p-1.5 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 disabled:opacity-30 outline-none"
                    >
                        <FaRotateLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        disabled={futureHistory.length === 0}
                        onClick={handleRedo}
                        title="重做下一步"
                        className="p-1.5 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 disabled:opacity-30 outline-none"
                    >
                        <FaRotateRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => handleTestOnMap(true)}
                        title="在當前地圖投影測試，僅自己畫面可見"
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-black bg-sky-500/20 hover:bg-sky-500/35 text-sky-300 border border-sky-400/40 outline-none transition-colors"
                    >
                        <FaCrosshairs className="w-3 h-3" /> {soloMode ? "試放所選" : "本機試放"}
                    </button>
                    <button
                        type="button"
                        onClick={handleOpenAddToSpellbook}
                        title="儲存後立即加入主法術書分組"
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-black bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-400/40 outline-none transition-colors"
                    >
                        <FaBookMedical className="w-3 h-3" /> 加法術書
                    </button>
                    <button
                        type="button"
                        onClick={handleSaveSpell}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-black bg-panel-active hover:brightness-110 text-white shadow-sm outline-none transition-all"
                    >
                        <FaFloppyDisk className="w-3 h-3" /> 儲存
                    </button>
                    <button
                        type="button"
                        onClick={() => OBR.modal.close(newSpellModalID)}
                        title="關閉法術工坊"
                        className="p-1.5 rounded-lg bg-panel-inactive/80 hover:bg-rose-600 text-white outline-none transition-colors"
                    >
                        <FaXmark className="w-4 h-4" />
                    </button>
                </div>
            </div>

            {/* 3-Column Studio Workspace */}
            <div className="flex-1 min-h-0 grid grid-cols-[224px_minmax(0,1fr)_292px] lg:grid-cols-[252px_minmax(0,1fr)_316px] divide-x divide-panel-inactive overflow-hidden">
                {/* LEFT COLUMN: Built-in Families, External (Effects + Sounds) & Snippets */}
                <div className="h-full min-h-0 flex flex-col p-2.5 bg-black/15 overflow-hidden">
                    <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-panel-content mb-2 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setLibTab("builtin");
                            }}
                            className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors outline-none ${
                                libTab === "builtin"
                                    ? "bg-panel-active text-white"
                                    : "text-gray-400 hover:text-white"
                            }`}
                        >
                            內建
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setLibTab("external");
                            }}
                            className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors outline-none ${
                                libTab === "external"
                                    ? "bg-panel-active text-white"
                                    : "text-gray-400 hover:text-white"
                            }`}
                        >
                            外部 {externalAssets.length + externalSounds.length}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setLibTab("snippets");
                            }}
                            className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors outline-none ${
                                libTab === "snippets"
                                    ? "bg-panel-active text-white"
                                    : "text-gray-400 hover:text-white"
                            }`}
                        >
                            積木 {snippets.length}
                        </button>
                    </div>

                    {libTab === "external" && (
                        <div className="flex flex-col gap-1.5 mb-2 shrink-0">
                            <div className="grid grid-cols-3 gap-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setManifestModalOpen(true);
                                    }}
                                    title="設定並同步 GitHub Pages 清單"
                                    className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl bg-panel-content hover:bg-panel-inactive border border-panel-inactive/70 text-[10px] font-bold text-sky-300 outline-none"
                                >
                                    <FaGlobe className="w-3 h-3" />
                                    <span>GitHub 同步</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        if (externalSubTab === "sounds") setAddSoundOpen(true);
                                        else setAddExternalOpen(true);
                                    }}
                                    title="手動貼上單筆網址"
                                    className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl bg-panel-content hover:bg-panel-inactive border border-panel-inactive/70 text-[10px] font-bold text-amber-300 outline-none"
                                >
                                    <FaLink className="w-3 h-3" />
                                    <span>{externalSubTab === "sounds" ? "音效網址" : "特效網址"}</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={handlePickOBRImage}
                                    title="從 Owlbear Rodeo 雲端圖庫選圖"
                                    className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl bg-panel-content hover:bg-panel-inactive border border-panel-inactive/70 text-[10px] font-bold text-[#bb99ff] outline-none"
                                >
                                    <FaCloudArrowUp className="w-3 h-3" />
                                    <span>OBR 圖庫</span>
                                </button>
                            </div>

                            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-panel-content/80">
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setExternalSubTab("effects");
                                        setExternalCategoryFilter("all");
                                    }}
                                    className={`py-1 rounded text-[10px] font-bold outline-none ${
                                        externalSubTab === "effects"
                                            ? "bg-sky-500/30 text-sky-200"
                                            : "text-gray-400 hover:text-white"
                                    }`}
                                >
                                    特效・{externalAssets.length}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setExternalSubTab("sounds");
                                        setExternalCategoryFilter("all");
                                    }}
                                    className={`py-1 rounded text-[10px] font-bold outline-none ${
                                        externalSubTab === "sounds"
                                            ? "bg-amber-500/30 text-amber-200"
                                            : "text-gray-400 hover:text-white"
                                    }`}
                                >
                                    音效・{externalSounds.length}
                                </button>
                            </div>
                        </div>
                    )}

                    {libTab !== "snippets" && (
                        <div className="flex flex-col gap-1.5 mb-2 shrink-0">
                            <div className="flex items-center border-b border-panel-inactive focus-within:border-panel-active px-1 py-1">
                                <FaMagnifyingGlass className="w-3 h-3 text-gray-400 mr-1.5 shrink-0" />
                                <input
                                    type="text"
                                    value={libSearch}
                                    onChange={e => setLibSearch(e.target.value)}
                                    placeholder={
                                        libTab === "external" && externalSubTab === "sounds"
                                            ? "搜尋音效名稱..."
                                            : "搜尋名稱、火焰、寒冰..."
                                    }
                                    className="flex-1 min-w-0 bg-transparent text-xs font-bold text-white outline-none placeholder:text-gray-500"
                                />
                                {libSearch && (
                                    <button
                                        type="button"
                                        onClick={() => setLibSearch("")}
                                        className="text-gray-400 hover:text-white outline-none"
                                    >
                                        <FaXmark className="w-3 h-3" />
                                    </button>
                                )}
                            </div>

                            {(libTab === "builtin" || externalSubTab === "effects") && (
                                <div className="grid grid-cols-4 gap-1">
                                    {(
                                        [
                                            { id: "all", label: "全部" },
                                            { id: "TARGET", label: "投射" },
                                            { id: "CIRCLE", label: "範圍" },
                                            { id: "CONE", label: "扇形" }
                                        ] as const
                                    ).map(f => (
                                        <button
                                            key={f.id}
                                            type="button"
                                            onClick={() => {
                                                playClickSound();
                                                setLibTypeFilter(f.id);
                                            }}
                                            className={`py-1 rounded-lg text-[10px] font-bold transition-colors outline-none ${
                                                libTypeFilter === f.id
                                                    ? "bg-panel-active/25 text-[#d8b4fe]"
                                                    : "text-gray-400 hover:text-white hover:bg-white/5"
                                            }`}
                                        >
                                            {f.label}
                                        </button>
                                    ))}
                                </div>
                            )}
                            {/* Element Tag Filter Pills for Built-in Effects */}
                            {libTab === "builtin" && (
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                    {ELEMENT_FILTER_TAGS.map(tag => (
                                        <button
                                            key={tag.id}
                                            type="button"
                                            onClick={() => {
                                                playClickSound();
                                                setElementFilter(tag.id);
                                            }}
                                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold transition-colors outline-none ${
                                                elementFilter === tag.id
                                                    ? "bg-sky-500/25 text-sky-200 border border-sky-400/40"
                                                    : "bg-panel-content/70 text-gray-400 hover:text-white border border-transparent"
                                            }`}
                                        >
                                            {tag.label}
                                        </button>
                                    ))}
                                </div>
                            )}

                            {/* Folder Category Filter Pills for External Effects and Sounds */}
                            {libTab === "external" && activeExternalCategories.length > 0 && (
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setExternalCategoryFilter("all");
                                        }}
                                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold transition-colors outline-none ${
                                            externalCategoryFilter === "all"
                                                ? "bg-sky-500/25 text-sky-200 border border-sky-400/40"
                                                : "bg-panel-content/70 text-gray-400 hover:text-white border border-transparent"
                                        }`}
                                    >
                                        全部
                                    </button>
                                    {activeExternalCategories.map(cat => (
                                        <button
                                            key={cat}
                                            type="button"
                                            onClick={() => {
                                                playClickSound();
                                                setExternalCategoryFilter(cat);
                                            }}
                                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold transition-colors outline-none ${
                                                externalCategoryFilter === cat
                                                    ? "bg-sky-500/25 text-sky-200 border border-sky-400/40"
                                                    : "bg-panel-content/70 text-gray-400 hover:text-white border border-transparent"
                                            }`}
                                        >
                                            {cat}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar divide-y divide-white/10 pr-0.5">
                        {libTab === "builtin" &&
                            (filteredBuiltinFamilies.length === 0 ? (
                                <div className="py-10 text-center text-xs text-gray-500 font-bold">
                                    找不到符合條件的內建特效
                                </div>
                            ) : (
                                filteredBuiltinFamilies.slice(0, 140).map(family => {
                                    const isPreviewing =
                                        quickPreview?.builtinId === family.defaultEffectId ||
                                        family.swatches.some(s => s.effectId === quickPreview?.builtinId);

                                    return (
                                        <div
                                            key={`${family.type}-${family.familyKey}`}
                                            onClick={() => previewBuiltinEffect(family.defaultEffectId)}
                                            title="點擊於中央畫布試看效果，點右側加號加入時間軸"
                                            className={`flex items-center justify-between gap-2 py-2 px-1.5 cursor-pointer group transition-colors ${
                                                isPreviewing ? "bg-panel-active/20" : "hover:bg-white/5"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2 min-w-0 flex-1">
                                                {family.thumbnailUrl ? (
                                                    <img
                                                        src={family.thumbnailUrl}
                                                        alt=""
                                                        loading="lazy"
                                                        decoding="async"
                                                        className="w-8 h-8 rounded-lg object-cover bg-black/40 border border-white/10 shrink-0"
                                                    />
                                                ) : (
                                                    <div className="w-8 h-8 rounded-lg bg-black/30 flex items-center justify-center shrink-0">
                                                        <FaFilm className="w-3.5 h-3.5 text-gray-500" />
                                                    </div>
                                                )}
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-xs font-bold text-gray-100 truncate">
                                                        {family.displayName}
                                                    </div>
                                                    <div className="flex items-center gap-1 text-[10px] text-gray-400 truncate">
                                                        <span className="text-[#bb99ff] font-bold shrink-0">
                                                            {getEffectTypeLabel(family.type)}
                                                        </span>
                                                        {family.hint && <span className="truncate">・{family.hint}</span>}
                                                    </div>
                                                    {family.swatches.length > 1 && (
                                                        <div className="flex items-center gap-1 mt-1">
                                                            {family.swatches.slice(0, 6).map(sw => (
                                                                <span
                                                                    key={sw.key}
                                                                    style={{ backgroundColor: sw.hex }}
                                                                    title={sw.label}
                                                                    className="w-2 h-2 rounded-full border border-white/25"
                                                                />
                                                            ))}
                                                            {family.swatches.length > 6 && (
                                                                <span className="text-[9px] text-gray-400 font-mono">
                                                                    +{family.swatches.length - 6}
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={e => {
                                                    e.stopPropagation();
                                                    addBuiltinLayer(family.defaultEffectId);
                                                }}
                                                title="加入至時間軸"
                                                className="p-1 rounded text-gray-400 hover:text-[#bb99ff] hover:bg-white/10 outline-none shrink-0 transition-colors"
                                            >
                                                <FaCirclePlus className="w-4 h-4" />
                                            </button>
                                        </div>
                                    );
                                })
                            ))}

                        {libTab === "external" && externalSubTab === "effects" &&
                            (filteredExternalRows.length === 0 ? (
                                <div className="py-10 px-3 text-center text-xs text-gray-400 font-bold leading-relaxed">
                                    尚無外部特效。點擊上方「GitHub 同步」讀取倉庫內的 WebM，或選取 OBR 圖庫圖片。
                                </div>
                            ) : (
                                filteredExternalRows.map(({ primary: entry, swatches }) => {
                                    const isPreviewing =
                                        quickPreview?.externalEntry?.id === entry.id ||
                                        swatches.some(s => s.assetEntry?.id === quickPreview?.externalEntry?.id);

                                    return (
                                        <div
                                            key={entry.id}
                                            onClick={() => previewExternalAsset(entry)}
                                            title="點擊於中央畫布試看效果，點右側加號加入時間軸"
                                            className={`flex items-center justify-between gap-2 py-2 px-1.5 cursor-pointer group transition-colors ${
                                                isPreviewing ? "bg-panel-active/20" : "hover:bg-white/5"
                                            }`}
                                        >
                                            <div className="flex items-center gap-2 min-w-0 flex-1">
                                                <div className="w-8 h-8 rounded-lg bg-black/40 border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                                                    {entry.asset.mime === "video/webm" ? (
                                                        <FaFilm className="w-3.5 h-3.5 text-sky-400" />
                                                    ) : (
                                                        <img
                                                            src={entry.asset.url}
                                                            alt=""
                                                            loading="lazy"
                                                            decoding="async"
                                                            className="w-full h-full object-cover"
                                                        />
                                                    )}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="text-xs font-bold text-gray-100 truncate">
                                                        {entry.name}
                                                    </div>
                                                    <div className="text-[10px] text-gray-400 truncate">
                                                        <span className="text-amber-300 font-bold">
                                                            {getEffectTypeLabel(entry.asset.effectType)}
                                                        </span>
                                                        <span>・{resolveExternalAssetCategory(entry)}</span>
                                                    </div>
                                                    {swatches.length > 1 && (
                                                        <div className="flex items-center gap-1 mt-1">
                                                            {swatches.slice(0, 6).map(sw => (
                                                                <span
                                                                    key={sw.key}
                                                                    style={{ backgroundColor: sw.hex }}
                                                                    title={sw.label}
                                                                    className="w-2 h-2 rounded-full border border-white/25"
                                                                />
                                                            ))}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            <div
                                                onClick={e => e.stopPropagation()}
                                                className="flex items-center gap-1 shrink-0"
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => addExternalLayer(entry)}
                                                    className="p-1 text-gray-400 hover:text-[#bb99ff] outline-none"
                                                    title="加入圖層"
                                                >
                                                    <FaCirclePlus className="w-4 h-4" />
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const next = entry.colorGroup
                                                            ? externalAssets.filter(
                                                                  a => a.colorGroup !== entry.colorGroup
                                                              )
                                                            : externalAssets.filter(a => a.id !== entry.id);
                                                        setExternalAssets(next);
                                                        saveExternalAssets(next);
                                                    }}
                                                    className="p-1 text-gray-500 hover:text-rose-400 outline-none"
                                                    title="移除"
                                                >
                                                    <FaTrash className="w-3 h-3" />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })
                            ))}

                        {libTab === "external" && externalSubTab === "sounds" &&
                            (filteredExternalSounds.length === 0 ? (
                                <div className="py-10 px-3 text-center text-xs text-gray-400 font-bold leading-relaxed">
                                    尚無外部音效。將 MP3 推至倉庫的 sounds 資料夾後按「GitHub 同步」，或直接點上方「音效網址」貼入。
                                </div>
                            ) : (
                                filteredExternalSounds.map(sound => (
                                    <div
                                        key={sound.id}
                                        className="flex items-center justify-between gap-1.5 py-2 px-1.5 hover:bg-white/5 transition-colors"
                                    >
                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    prepareSpellSound(sound.url, undefined, 1.0, 0.5, {
                                                        skipThrottle: true
                                                    })
                                                        .then(fn => {
                                                            if (fn) fn();
                                                            else showToast("音效載入失敗，請確認檔案已發佈", "err");
                                                        })
                                                        .catch(() => showToast("音效載入失敗", "err"));
                                                }}
                                                title="立即試聽"
                                                className="w-7 h-7 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0 outline-none"
                                            >
                                                <FaPlay className="w-2.5 h-2.5" />
                                            </button>
                                            <div className="min-w-0 flex-1">
                                                <div className="text-xs font-bold text-gray-100 truncate">
                                                    {sound.name}
                                                </div>
                                                <div className="text-[10px] text-gray-400 truncate">
                                                    {resolveExternalSoundCategory(sound.url) !== "未分類" && (
                                                        <span className="text-amber-300 font-bold">
                                                            {resolveExternalSoundCategory(sound.url)}・
                                                        </span>
                                                    )}
                                                    <span className="font-mono">
                                                        {decodeURIComponent(sound.url.split("/").pop() || "")}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-0.5 shrink-0">
                                            <button
                                                type="button"
                                                onClick={() => handleAttachExternalSoundToSelected(sound)}
                                                title="加入至目前選取圖層的音效軌"
                                                className="p-1 text-gray-300 hover:text-emerald-300 outline-none"
                                            >
                                                <FaCirclePlus className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const next = externalSounds.filter(s => s.id !== sound.id);
                                                    setExternalSounds(next);
                                                    saveExternalSounds(next);
                                                }}
                                                title="移除此音效"
                                                className="p-1 text-gray-500 hover:text-rose-400 outline-none"
                                            >
                                                <FaTrash className="w-3 h-3" />
                                            </button>
                                        </div>
                                    </div>
                                ))
                            ))}

                        {libTab === "snippets" &&
                            (snippets.length === 0 ? (
                                <div className="py-10 px-3 text-center text-xs text-gray-400 font-bold leading-relaxed">
                                    尚無收藏積木。可在時間軸上方點擊「收藏所選」或群組旁的書籤圖示，將常用的法術組合存成積木重複使用。
                                </div>
                            ) : (
                                snippets.map(sn => (
                                    <div
                                        key={sn.id}
                                        onClick={() => handleInsertSnippet(sn)}
                                        className="flex items-center justify-between gap-2 py-2 px-1.5 hover:bg-white/5 cursor-pointer group transition-colors"
                                    >
                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                            <div className="w-7 h-7 rounded-lg bg-panel-active/20 border border-panel-active/50 flex items-center justify-center shrink-0">
                                                <FaBookmark className="w-3 h-3 text-[#bb99ff]" />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="text-xs font-bold text-gray-100 truncate">
                                                    {sn.name}
                                                </div>
                                                <div className="text-[10px] text-gray-400">
                                                    {sn.group ? "群組積木" : "單層積木"}・{sn.layers.length} 層
                                                </div>
                                            </div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={e => {
                                                e.stopPropagation();
                                                const next = snippets.filter(s => s.id !== sn.id);
                                                setSnippets(next);
                                                saveWorkshopSnippets(next);
                                            }}
                                            className="p-1 text-gray-500 hover:text-rose-400 outline-none shrink-0"
                                            title="刪除積木"
                                        >
                                            <FaTrash className="w-3 h-3" />
                                        </button>
                                    </div>
                                ))
                            ))}
                    </div>
                </div>

                {/* CENTER COLUMN: Multi-Target Sandbox Canvas + Grouped Draggable Timeline */}
                <div className="h-full min-h-0 flex flex-col overflow-hidden">
                    <div
                        ref={previewBoxRef}
                        className="flex-1 min-h-0 bg-[#121521] relative flex items-center justify-center overflow-hidden p-2"
                    >
                        <div
                            style={{
                                width: previewWidthPx,
                                height: previewHeightPx,
                                backgroundSize: `${previewCellPx}px ${previewCellPx}px`,
                                backgroundImage:
                                    "linear-gradient(to right, rgba(255,255,255,0.07) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.07) 1px, transparent 1px)"
                            }}
                            onPointerMove={e => {
                                if (!draggingToken) return;
                                const rect = e.currentTarget.getBoundingClientRect();
                                const gx = Math.max(
                                    0.5,
                                    Math.min(PREVIEW_COLS - 0.5, (e.clientX - rect.left) / previewCellPx)
                                );
                                const gy = Math.max(
                                    0.5,
                                    Math.min(PREVIEW_ROWS - 0.5, (e.clientY - rect.top) / previewCellPx)
                                );
                                if (draggingToken.kind === "caster") {
                                    setCasterGrid({ x: gx, y: gy });
                                } else {
                                    const idx = draggingToken.index;
                                    setTargetGrids(prev => prev.map((pt, i) => (i === idx ? { x: gx, y: gy } : pt)));
                                }
                            }}
                            onPointerUp={() => setDraggingToken(null)}
                            onPointerLeave={() => setDraggingToken(null)}
                            className="relative rounded-xl border border-white/15 bg-[#161a29] overflow-hidden shadow-inner"
                        >
                            {needsTwoNow && (
                                <svg
                                    width={previewWidthPx}
                                    height={previewHeightPx}
                                    className="absolute inset-0 pointer-events-none"
                                >
                                    {targetGrids.map((tg, i) => {
                                        const fromPt = i === 0 ? casterGrid : targetGrids[i - 1];
                                        return (
                                            <line
                                                key={`chain-line-${i}`}
                                                x1={fromPt.x * previewCellPx}
                                                y1={fromPt.y * previewCellPx}
                                                x2={tg.x * previewCellPx}
                                                y2={tg.y * previewCellPx}
                                                stroke={i === 0 ? "rgba(187,153,255,0.4)" : "rgba(56,189,248,0.35)"}
                                                strokeWidth="1.5"
                                                strokeDasharray="5 5"
                                            />
                                        );
                                    })}
                                </svg>
                            )}

                            <div
                                onPointerDown={e => {
                                    e.stopPropagation();
                                    setDraggingToken({ kind: "caster" });
                                }}
                                style={{
                                    left: casterGrid.x * previewCellPx,
                                    top: casterGrid.y * previewCellPx,
                                    width: previewCellPx * 0.86,
                                    height: previewCellPx * 0.86,
                                    transform: "translate(-50%, -50%)"
                                }}
                                title="拖曳調整施法者位置"
                                className="absolute z-10 rounded-full bg-sky-500/25 border-2 border-sky-400 flex items-center justify-center cursor-grab active:cursor-grabbing shadow-md"
                            >
                                <span className="text-[10px] font-black text-sky-200 pointer-events-none">
                                    施法
                                </span>
                            </div>

                            {needsTwoNow &&
                                targetGrids.map((tg, i) => (
                                    <div
                                        key={`target-tok-${i}`}
                                        onPointerDown={e => {
                                            e.stopPropagation();
                                            setDraggingToken({ kind: "target", index: i });
                                        }}
                                        style={{
                                            left: tg.x * previewCellPx,
                                            top: tg.y * previewCellPx,
                                            width: previewCellPx * 0.86,
                                            height: previewCellPx * 0.86,
                                            transform: "translate(-50%, -50%)"
                                        }}
                                        title={`拖曳調整目標 ${i + 1} 位置`}
                                        className={`absolute z-10 rounded-full border-2 flex items-center justify-center cursor-grab active:cursor-grabbing shadow-md ${
                                            i === 0
                                                ? "bg-rose-500/25 border-rose-400"
                                                : "bg-amber-500/25 border-amber-400"
                                        }`}
                                    >
                                        <span
                                            className={`text-[10px] font-black pointer-events-none ${
                                                i === 0 ? "text-rose-200" : "text-amber-200"
                                            }`}
                                        >
                                            {targetGrids.length > 1 ? `目標${i + 1}` : "目標"}
                                        </span>
                                    </div>
                                ))}

                            {/* Active Playing Effect Layers */}
                            {isPlaying &&
                                layers.flatMap(layer => {
                                    const allowed = effectivePlayUidSet
                                        ? effectivePlayUidSet.has(layer.uid)
                                        : isLayerEffectivelyEnabled(layer, groups);
                                    if (!allowed) return [];
                                    const geo = layerGeometries.get(layer.uid);
                                    const timing = layerTimings.get(layer.uid);
                                    if (!geo || !timing) return [];

                                    const instances = expandPreviewInstances(layer, geo, casterGrid, targetGrids);
                                    const motionActive = hasActiveMotion(layer.motion);
                                    const baseStart = activePlayUids ? 0 : timing.startMs;

                                    return instances.map(inst => {
                                        const instStart = baseStart + inst.extraDelayMs;
                                        const instEnd = instStart + geo.effectiveDurationMs;
                                        if (playheadMs < instStart || playheadMs > instEnd) {
                                            return null;
                                        }

                                        const localElapsed = playheadMs - instStart;
                                        const progress = Math.min(
                                            1,
                                            localElapsed / Math.max(1, geo.effectiveDurationMs)
                                        );

                                        let curX = inst.originX;
                                        let curY = inst.originY;
                                        let curRot = inst.rotationDeg;
                                        let motionScale = 1;

                                        if (motionActive) {
                                            const sample = evaluateMotionSample(
                                                layer.motion,
                                                progress,
                                                localElapsed,
                                                { x: inst.originX, y: inst.originY },
                                                { x: inst.pathSourceX, y: inst.pathSourceY },
                                                { x: inst.pathDestX, y: inst.pathDestY },
                                                1
                                            );
                                            curX = sample.position.x;
                                            curY = sample.position.y;
                                            motionScale = sample.scaleMultiplier;
                                            if (
                                                sample.tangentAngleDeg !== undefined &&
                                                Math.abs(layer.motion.spinSpeed ?? 0) < 0.1
                                            ) {
                                                curRot = sample.tangentAngleDeg + (layer.rotationOffset || 0);
                                            } else {
                                                curRot = inst.rotationDeg + sample.rotationDelta;
                                            }
                                        }

                                        const widthPx = inst.widthSquares * previewCellPx;
                                        const heightPx = inst.heightSquares * previewCellPx;
                                        const leftPx = curX * previewCellPx - widthPx * geo.anchorPxXRatio;
                                        const topPx = curY * previewCellPx - heightPx * geo.anchorPxYRatio;
                                        const sx =
                                            (layer.scaleX || 1) *
                                            (layer.flipX ? -1 : 1) *
                                            motionScale *
                                            inst.instanceScale;
                                        const sy =
                                            (layer.scaleY || 1) *
                                            (layer.flipY ? -1 : 1) *
                                            motionScale *
                                            inst.instanceScale;

                                        return (
                                            <PreviewStageItem
                                                key={`${playSessionKey}-${inst.key}`}
                                                url={geo.url}
                                                isVideo={geo.isVideo}
                                                isPersistent={geo.isPersistent}
                                                style={{
                                                    position: "absolute",
                                                    left: leftPx,
                                                    top: topPx,
                                                    width: widthPx,
                                                    height: heightPx,
                                                    transformOrigin: `${geo.anchorPxXRatio * 100}% ${geo.anchorPxYRatio * 100}%`,
                                                    transform: `rotate(${curRot}deg) scale(${sx}, ${sy})`,
                                                    zIndex: 20 + Math.min(80, Math.max(0, Math.round(layer.zIndex / 10)))
                                                }}
                                            />
                                        );
                                    });
                                })}

                            {/* Single-Item Library Quick Preview with Inline Color Swatches */}
                            {!isPlaying &&
                                quickPreview &&
                                (() => {
                                    const geo = computePreviewLayerGeometry(
                                        quickPreview.layer,
                                        casterGrid,
                                        targetGrids
                                    );
                                    if (!geo) return null;
                                    const widthPx = geo.widthSquares * previewCellPx;
                                    const heightPx = geo.heightSquares * previewCellPx;
                                    const leftPx = geo.originX * previewCellPx - widthPx * geo.anchorPxXRatio;
                                    const topPx = geo.originY * previewCellPx - heightPx * geo.anchorPxYRatio;

                                    return (
                                        <>
                                            <PreviewStageItem
                                                key={`quick-${quickPreview.layer.uid}-${geo.url}`}
                                                url={geo.url}
                                                isVideo={geo.isVideo}
                                                isPersistent={true}
                                                style={{
                                                    position: "absolute",
                                                    left: leftPx,
                                                    top: topPx,
                                                    width: widthPx,
                                                    height: heightPx,
                                                    transformOrigin: `${geo.anchorPxXRatio * 100}% ${geo.anchorPxYRatio * 100}%`,
                                                    transform: `rotate(${geo.rotationDeg}deg)`,
                                                    zIndex: 25
                                                }}
                                            />
                                            <div className="absolute top-1.5 left-1.5 z-30 flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/80 border border-[#bb99ff]/50 shadow-lg max-w-[75%]">
                                                <span className="text-[10px] font-bold text-[#d8b4fe] max-w-[140px] truncate">
                                                    預覽：{quickPreview.layer.label}
                                                </span>

                                                {quickPreviewSwatches.length > 1 && (
                                                    <div className="flex items-center gap-1 border-l border-white/15 pl-1.5">
                                                        {quickPreviewSwatches.map(sw => {
                                                            const active = sw.effectId
                                                                ? sw.effectId === quickPreview.builtinId
                                                                : sw.assetEntry?.id === quickPreview.externalEntry?.id;
                                                            return (
                                                                <button
                                                                    key={sw.key}
                                                                    type="button"
                                                                    title={`試看 ${sw.label}`}
                                                                    onClick={() => {
                                                                        if (sw.effectId) {
                                                                            previewBuiltinEffect(sw.effectId);
                                                                        } else if (sw.assetEntry) {
                                                                            previewExternalAsset(sw.assetEntry);
                                                                        }
                                                                    }}
                                                                    style={{ backgroundColor: sw.hex }}
                                                                    className={`w-3 h-3 rounded-full border outline-none transition-transform ${
                                                                        active
                                                                            ? "border-white scale-125"
                                                                            : "border-white/30 opacity-75 hover:opacity-100"
                                                                    }`}
                                                                />
                                                            );
                                                        })}
                                                    </div>
                                                )}

                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        if (quickPreview.builtinId) {
                                                            addBuiltinLayer(quickPreview.builtinId);
                                                        } else if (quickPreview.externalEntry) {
                                                            addExternalLayer(quickPreview.externalEntry);
                                                        }
                                                    }}
                                                    className="px-2 py-0.5 rounded bg-panel-active hover:brightness-110 text-[10px] font-black text-white outline-none"
                                                >
                                                    加入
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setQuickPreview(null)}
                                                    className="text-gray-400 hover:text-white outline-none"
                                                    title="結束試看"
                                                >
                                                    <FaXmark className="w-3 h-3" />
                                                </button>
                                            </div>
                                        </>
                                    );
                                })()}

                            {/* Selected Layer Footprint Guide When Stopped & Not Quick-Previewing */}
                            {!isPlaying &&
                                !quickPreview &&
                                selectedLayer &&
                                isLayerEffectivelyEnabled(selectedLayer, groups) &&
                                (() => {
                                    const geo = layerGeometries.get(selectedLayer.uid);
                                    if (!geo) return null;
                                    const instances = expandPreviewInstances(
                                        selectedLayer,
                                        geo,
                                        casterGrid,
                                        targetGrids
                                    );
                                    return instances.map(inst => {
                                        const widthPx =
                                            inst.widthSquares *
                                            previewCellPx *
                                            Math.abs(selectedLayer.scaleX || 1) *
                                            inst.instanceScale;
                                        const heightPx =
                                            inst.heightSquares *
                                            previewCellPx *
                                            Math.abs(selectedLayer.scaleY || 1) *
                                            inst.instanceScale;
                                        const leftPx = inst.originX * previewCellPx - widthPx * geo.anchorPxXRatio;
                                        const topPx = inst.originY * previewCellPx - heightPx * geo.anchorPxYRatio;
                                        return (
                                            <div
                                                key={`guide-${inst.key}`}
                                                style={{
                                                    left: leftPx,
                                                    top: topPx,
                                                    width: widthPx,
                                                    height: heightPx,
                                                    transformOrigin: `${geo.anchorPxXRatio * 100}% ${geo.anchorPxYRatio * 100}%`,
                                                    transform: `rotate(${inst.rotationDeg}deg)`
                                                }}
                                                className="absolute z-[15] border border-dashed border-[#bb99ff]/65 bg-[#bb99ff]/10 rounded-lg pointer-events-none"
                                            />
                                        );
                                    });
                                })()}

                            <div className="absolute top-1.5 right-1.5 z-20 flex items-center gap-1 bg-black/65 rounded-lg p-1 border border-white/10">
                                <button
                                    type="button"
                                    disabled={targetGrids.length >= 6}
                                    onClick={() => {
                                        playClickSound();
                                        const nextPt =
                                            DEFAULT_EXTRA_TARGETS[targetGrids.length] ?? {
                                                x: 5 + Math.random() * 3,
                                                y: 1.5 + Math.random() * 3
                                            };
                                        setTargetGrids(prev => [...prev, nextPt]);
                                    }}
                                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-panel-active/35 hover:bg-panel-active/60 text-[10px] font-bold text-white disabled:opacity-35 outline-none"
                                    title="在預覽畫布新增目標以測試連鎖與分岔"
                                >
                                    <FaPlus className="w-2.5 h-2.5" /> 目標
                                </button>
                                {targetGrids.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setTargetGrids(prev => prev.slice(0, -1));
                                        }}
                                        className="p-1 rounded bg-white/10 hover:bg-rose-600/70 text-gray-200 outline-none"
                                        title="移除最後一個目標"
                                    >
                                        <FaMinus className="w-2.5 h-2.5" />
                                    </button>
                                )}
                            </div>

                            <div className="absolute bottom-1.5 left-2 px-2 py-0.5 rounded bg-black/65 text-[10px] font-mono font-bold text-gray-300 pointer-events-none">
                                {needsTwoNow
                                    ? `目標數 ${targetGrids.length} ・ 主距離 ${previewDistanceSquares.toFixed(1)} 格・${Math.round(previewDistanceSquares * 5)} 呎・${previewAngleDeg}°`
                                    : "單點範圍施放模式"}
                            </div>
                        </div>
                    </div>

                    {/* Playback Controls Strip */}
                    <div className="px-3 py-1.5 bg-panel-content border-y border-panel-inactive flex items-center justify-between gap-2 shrink-0">
                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={isPlaying ? stopPlayback : () => startPlayback(null)}
                                className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black outline-none transition-colors ${
                                    isPlaying
                                        ? "bg-rose-600 text-white"
                                        : "bg-panel-active text-white hover:brightness-110"
                                }`}
                            >
                                {isPlaying ? <FaStop className="w-3 h-3" /> : <FaPlay className="w-3 h-3" />}
                                <span>{isPlaying ? "停止" : soloMode ? "播放所選" : "全部播放"}</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setSoloMode(prev => !prev);
                                }}
                                className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors outline-none ${
                                    soloMode
                                        ? "bg-emerald-500/25 text-emerald-300 border border-emerald-400/50"
                                        : "text-gray-400 hover:text-white hover:bg-white/10"
                                }`}
                            >
                                僅播所選
                            </button>
                            <HelpTip
                                title="僅播所選與單層試播"
                                text="開啟後，預覽播放與本機試放都只會播放你選取的單一圖層或群組；也可直接點擊時間軸每一列左側的綠色播放鍵單獨預覽。"
                            />

                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setLoopPreview(prev => !prev);
                                }}
                                className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-colors outline-none ${
                                    loopPreview
                                        ? "bg-panel-active/25 text-[#d8b4fe]"
                                        : "text-gray-400 hover:text-white hover:bg-white/10"
                                }`}
                            >
                                循環
                            </button>

                            <span className="text-[11px] font-mono font-bold text-gray-300 ml-1">
                                {(playheadMs / 1000).toFixed(2)}s / {(playbackEndMs / 1000).toFixed(2)}s
                            </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setCasterGrid({ x: 2.0, y: 3.0 });
                                    setTargetGrids([{ x: 7.4, y: 3.0 }]);
                                }}
                                title="重置預覽棋子位置"
                                className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 outline-none"
                            >
                                <FaArrowsRotate className="w-3 h-3" />
                            </button>
                            <div className="w-28 shrink-0">
                                <StorySelect
                                    value={targetMode}
                                    options={TARGET_MODE_OPTIONS}
                                    variant="ghost"
                                    minMenuWidth={135}
                                    alignRight={true}
                                    onChange={val => setTargetMode(val as "auto" | "single" | "dual")}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Grouped & Draggable Timeline Panel */}
                    <div className="h-[205px] shrink-0 flex flex-col bg-panel-base overflow-hidden">
                        <div className="px-3 py-1.5 border-b border-panel-inactive/70 flex items-center justify-between gap-2 text-[11px] font-bold text-gray-400 shrink-0">
                            <div className="flex items-center gap-2">
                                <span className="flex items-center gap-1.5 text-gray-200">
                                    <FaLayerGroup className="w-3 h-3 text-[#bb99ff]" />
                                    時間軸・{layers.length} 層
                                    <HelpTip
                                        title="時間軸操作"
                                        text="左右拖曳紫色或藍色色塊可調整延遲時間，拖曳色塊右緣可調整播放長度；點擊新增群組可將多層打包成同一組管理。"
                                    />
                                </span>
                                <button
                                    type="button"
                                    onClick={handleAddGroup}
                                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-panel-content hover:bg-panel-inactive text-[10px] font-bold text-sky-300 outline-none"
                                >
                                    <FaFolderPlus className="w-2.5 h-2.5" /> 新增群組
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleSaveSnippet()}
                                    disabled={!selectedLayer}
                                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-panel-content hover:bg-panel-inactive text-[10px] font-bold text-amber-300 disabled:opacity-35 outline-none"
                                >
                                    <FaBookmark className="w-2.5 h-2.5" /> 收藏所選
                                </button>
                            </div>
                            <div className="w-32">
                                <StorySelect
                                    value={replicate}
                                    options={REPLICATE_OPTIONS}
                                    variant="ghost"
                                    minMenuWidth={150}
                                    alignRight={true}
                                    onChange={val => setReplicate(val as ReplicationType)}
                                />
                            </div>
                        </div>

                        <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar divide-y divide-white/10 px-2">
                            {layers.length === 0 && groups.length === 0 ? (
                                <div className="h-full flex items-center justify-center text-xs text-gray-500 font-bold text-center px-4">
                                    點選左側特效可在上方畫布先行試看，按右側加號即可加入時間軸開始拼貼
                                </div>
                            ) : (
                                <>
                                    {groups.map(grp => {
                                        const grpItems = layers
                                            .map((layer, index) => ({ layer, index }))
                                            .filter(item => item.layer.groupId === grp.id);
                                        const isGroupSelected = selectedGroupId === grp.id && !selectedLayerUid;

                                        return (
                                            <div key={grp.id} className="bg-white/[0.02]">
                                                <div
                                                    onClick={() => {
                                                        playClickSound();
                                                        setQuickPreview(null);
                                                        setSelectedGroupId(grp.id);
                                                        setSelectedLayerUid(null);
                                                    }}
                                                    className={`flex items-center justify-between gap-2 py-1.5 px-1.5 cursor-pointer ${
                                                        isGroupSelected ? "bg-panel-active/20" : "hover:bg-white/5"
                                                    } ${!grp.enabled ? "opacity-50" : ""}`}
                                                >
                                                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                                        <button
                                                            type="button"
                                                            onClick={e => {
                                                                e.stopPropagation();
                                                                setGroups(prev =>
                                                                    prev.map(g =>
                                                                        g.id === grp.id
                                                                            ? { ...g, collapsed: !g.collapsed }
                                                                            : g
                                                                    )
                                                                );
                                                            }}
                                                            className="p-0.5 text-gray-400 hover:text-white outline-none"
                                                        >
                                                            {grp.collapsed ? (
                                                                <FaChevronRight className="w-2.5 h-2.5" />
                                                            ) : (
                                                                <FaChevronDown className="w-2.5 h-2.5" />
                                                            )}
                                                        </button>
                                                        <span
                                                            style={{ backgroundColor: grp.color }}
                                                            className="w-2 h-2 rounded-full shrink-0"
                                                        />
                                                        <input
                                                            type="text"
                                                            value={grp.name}
                                                            onClick={e => e.stopPropagation()}
                                                            onChange={e =>
                                                                setGroups(prev =>
                                                                    prev.map(g =>
                                                                        g.id === grp.id
                                                                            ? { ...g, name: e.target.value }
                                                                            : g
                                                                    )
                                                                )
                                                            }
                                                            className="w-28 bg-transparent text-xs font-black text-white outline-none border-b border-transparent focus:border-panel-active"
                                                        />
                                                        <span className="text-[10px] text-gray-400 font-mono">
                                                            {grpItems.length}
                                                        </span>
                                                    </div>

                                                    <div
                                                        onClick={e => e.stopPropagation()}
                                                        className="flex items-center gap-1 shrink-0"
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                startPlayback(grpItems.map(i => i.layer.uid))
                                                            }
                                                            title="僅播放此群組"
                                                            className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 text-[10px] font-bold outline-none"
                                                        >
                                                            <FaPlay className="w-2 h-2" /> 播群組
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setGroups(prev =>
                                                                    prev.map(g =>
                                                                        g.id === grp.id
                                                                            ? {
                                                                                  ...g,
                                                                                  delayOffset: Math.max(
                                                                                      0,
                                                                                      g.delayOffset - 100
                                                                                  )
                                                                              }
                                                                            : g
                                                                    )
                                                                )
                                                            }
                                                            title="整組提前 100ms"
                                                            className="px-1 py-0.5 rounded bg-panel-content text-gray-300 hover:text-white text-[10px] font-mono outline-none"
                                                        >
                                                            -0.1s
                                                        </button>
                                                        <span className="text-[10px] font-mono text-sky-300 w-10 text-center">
                                                            +{(grp.delayOffset / 1000).toFixed(1)}s
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setGroups(prev =>
                                                                    prev.map(g =>
                                                                        g.id === grp.id
                                                                            ? { ...g, delayOffset: g.delayOffset + 100 }
                                                                            : g
                                                                    )
                                                                )
                                                            }
                                                            title="整組延後 100ms"
                                                            className="px-1 py-0.5 rounded bg-panel-content text-gray-300 hover:text-white text-[10px] font-mono outline-none"
                                                        >
                                                            +0.1s
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleSaveSnippet(grp)}
                                                            title="將整個群組存為常用積木"
                                                            className="p-1 text-gray-400 hover:text-amber-300 outline-none"
                                                        >
                                                            <FaBookmark className="w-2.5 h-2.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                setGroups(prev =>
                                                                    prev.map(g =>
                                                                        g.id === grp.id
                                                                            ? { ...g, enabled: !g.enabled }
                                                                            : g
                                                                    )
                                                                )
                                                            }
                                                            title="開關整組"
                                                            className={`p-1 outline-none ${
                                                                grp.enabled ? "text-[#bb99ff]" : "text-gray-500"
                                                            }`}
                                                        >
                                                            {grp.enabled ? (
                                                                <FaEye className="w-3 h-3" />
                                                            ) : (
                                                                <FaEyeSlash className="w-3 h-3" />
                                                            )}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                playClickSound();
                                                                commitHistory(
                                                                    layers.map(l =>
                                                                        l.groupId === grp.id
                                                                            ? { ...l, groupId: undefined }
                                                                            : l
                                                                    ),
                                                                    groups.filter(g => g.id !== grp.id)
                                                                );
                                                                if (selectedGroupId === grp.id) {
                                                                    setSelectedGroupId(null);
                                                                }
                                                            }}
                                                            title="解散群組，保留圖層"
                                                            className="p-1 text-gray-400 hover:text-rose-400 outline-none"
                                                        >
                                                            <FaTrash className="w-2.5 h-2.5" />
                                                        </button>
                                                    </div>
                                                </div>

                                                {!grp.collapsed && (
                                                    <div className="divide-y divide-white/5">
                                                        {grpItems.map(({ layer, index }) =>
                                                            renderTimelineLayerRow(layer, index, true)
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}

                                    {ungroupedLayers.map(({ layer, index }) =>
                                        renderTimelineLayerRow(layer, index, false)
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </div>

                {/* RIGHT COLUMN: Slimmed 3-Tab Inspector */}
                <WorkshopInspector
                    selectedLayer={selectedLayer}
                    allLayers={layers}
                    groups={groups}
                    inspectorTab={inspectorTab}
                    externalAssets={externalAssets}
                    externalSounds={externalSounds}
                    onTabChange={setInspectorTab}
                    onUpdateLayer={updateSelectedLayer}
                    onChangeCustomEffectType={handleChangeCustomEffectType}
                    onReprobeCustomLayer={handleReprobeSelectedLayer}
                    onSaveCustomPreset={handleSaveCustomAssetPreset}
                    onShowToast={showToast}
                />
            </div>

            {/* Modal: Spell Thumbnail Picker */}
            {thumbPickerOpen && (
                <ThumbnailPickerModal
                    currentThumbnail={thumbnail}
                    onSelect={val => setThumbnail(val)}
                    onClose={() => setThumbPickerOpen(false)}
                />
            )}

            {/* Modal: Save & Add to Spellbook Group */}
            {addToBookOpen && (
                <div
                    onClick={() => setAddToBookOpen(false)}
                    className="fixed inset-0 z-[360] flex items-center justify-center bg-black/75 p-4"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[340px] rounded-2xl bg-panel-content border border-panel-inactive p-5 flex flex-col gap-3 shadow-2xl"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-black text-white">加入法術書分組</h3>
                            <button
                                type="button"
                                onClick={() => setAddToBookOpen(false)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <p className="text-xs text-gray-300 leading-relaxed">
                            法術已儲存並同步，選擇要放入的法術組或輸入新組名：
                        </p>

                        {availableBookGroups.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                                {availableBookGroups.map(name => (
                                    <button
                                        key={name}
                                        type="button"
                                        onClick={() => setTargetBookGroup(name)}
                                        className={`px-2.5 py-1 rounded-full text-xs font-bold border outline-none ${
                                            targetBookGroup === name
                                                ? "bg-panel-active/25 border-panel-active text-white"
                                                : "bg-panel-base border-white/10 text-gray-300"
                                        }`}
                                    >
                                        {name}
                                    </button>
                                ))}
                            </div>
                        )}

                        <input
                            type="text"
                            value={targetBookGroup}
                            onChange={e => setTargetBookGroup(e.target.value)}
                            placeholder="輸入法術組名稱"
                            className="w-full bg-panel-base text-white text-xs font-bold rounded-xl p-2.5 outline-none border border-panel-inactive/60 focus:border-panel-active"
                        />

                        <div className="flex justify-end gap-2 pt-2 border-t border-panel-base">
                            <button
                                type="button"
                                onClick={() => setAddToBookOpen(false)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                onClick={handleConfirmAddToSpellbook}
                                className="px-5 py-1.5 rounded-full text-xs font-black bg-panel-active text-white outline-none"
                            >
                                確認加入
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Add Single External WebM / Image URL */}
            {addExternalOpen && (
                <div
                    onClick={() => setAddExternalOpen(false)}
                    className="fixed inset-0 z-[350] flex items-center justify-center bg-black/75 p-4"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[390px] rounded-2xl bg-panel-content border border-panel-inactive p-5 flex flex-col gap-3 shadow-2xl"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-black text-white">加入外部 WebM 或圖片網址</h3>
                            <button
                                type="button"
                                onClick={() => setAddExternalOpen(false)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <input
                            autoFocus
                            type="text"
                            value={extName}
                            onChange={e => setExtName(e.target.value)}
                            placeholder="素材顯示名稱，例如：蒼藍光束"
                            className="w-full bg-panel-base text-white text-xs font-bold rounded-xl p-2.5 outline-none border border-panel-inactive/60 focus:border-panel-active"
                        />

                        <input
                            type="text"
                            value={extUrl}
                            onChange={e => setExtUrl(e.target.value)}
                            placeholder="https://帳號.github.io/倉庫/effects/beam.webm"
                            className="w-full bg-panel-base text-white text-xs font-mono rounded-xl p-2.5 outline-none border border-panel-inactive/60 focus:border-panel-active"
                        />

                        <div className="flex flex-col gap-1">
                            <span className="text-[11px] font-bold text-gray-400">特效幾何類型</span>
                            <StorySelect
                                value={extType}
                                options={EFFECT_TYPE_OPTIONS}
                                variant="subtle"
                                onChange={val => setExtType(val as EffectType)}
                            />
                        </div>

                        <div className="flex justify-end gap-2 pt-2 border-t border-panel-base">
                            <button
                                type="button"
                                onClick={() => setAddExternalOpen(false)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                disabled={!extUrl.trim() || extProbing}
                                onClick={handleAddManualExternalUrl}
                                className="px-5 py-1.5 rounded-full text-xs font-black bg-panel-active text-white outline-none disabled:opacity-45"
                            >
                                {extProbing ? "偵測中..." : "加入並使用"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Add Single External Sound URL */}
            {addSoundOpen && (
                <div
                    onClick={() => setAddSoundOpen(false)}
                    className="fixed inset-0 z-[350] flex items-center justify-center bg-black/75 p-4"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[390px] rounded-2xl bg-panel-content border border-panel-inactive p-5 flex flex-col gap-3 shadow-2xl"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-black text-white flex items-center gap-1.5">
                                <FaMusic className="w-3.5 h-3.5 text-amber-300" /> 加入外部音效網址
                            </h3>
                            <button
                                type="button"
                                onClick={() => setAddSoundOpen(false)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <input
                            autoFocus
                            type="text"
                            value={manualSoundName}
                            onChange={e => setManualSoundName(e.target.value)}
                            placeholder="音效名稱，例如：火槍擊發"
                            className="w-full bg-panel-base text-white text-xs font-bold rounded-xl p-2.5 outline-none border border-panel-inactive/60 focus:border-panel-active"
                        />

                        <input
                            type="text"
                            value={manualSoundUrl}
                            onChange={e => setManualSoundUrl(e.target.value)}
                            placeholder="https://geraldand.github.io/embers-assets/sounds/Gun.mp3"
                            className="w-full bg-panel-base text-white text-xs font-mono rounded-xl p-2.5 outline-none border border-panel-inactive/60 focus:border-panel-active"
                        />

                        <div className="flex justify-end gap-2 pt-2 border-t border-panel-base">
                            <button
                                type="button"
                                onClick={() => setAddSoundOpen(false)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                disabled={!manualSoundUrl.trim()}
                                onClick={handleAddManualSoundUrl}
                                className="px-5 py-1.5 rounded-full text-xs font-black bg-panel-active text-white outline-none disabled:opacity-45"
                            >
                                加入清單
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal: Sync GitHub Pages Manifest JSON */}
            {manifestModalOpen && (
                <div
                    onClick={() => setManifestModalOpen(false)}
                    className="fixed inset-0 z-[350] flex items-center justify-center bg-black/75 p-4"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[460px] rounded-2xl bg-panel-content border border-panel-inactive p-5 flex flex-col gap-3 shadow-2xl"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-black text-white">同步 GitHub Pages 素材清單</h3>
                            <button
                                type="button"
                                onClick={() => setManifestModalOpen(false)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <p className="text-xs text-gray-300 leading-relaxed">
                            推送新的 WebM 特效或 MP3 音效至 GitHub 倉庫並等待 Actions 完成後，點選立即同步即可強制破除快取並清除已刪除的舊項目。
                        </p>

                        <input
                            autoFocus
                            type="text"
                            value={manifestUrlInput}
                            onChange={e => setManifestUrlInput(e.target.value)}
                            placeholder="https://geraldand.github.io/embers-assets/manifest.json"
                            className="w-full bg-panel-base text-white text-xs font-mono rounded-xl p-2.5 outline-none border border-panel-inactive/60 focus:border-panel-active"
                        />

                        <div className="flex items-center justify-between">
                            <button
                                type="button"
                                onClick={() => setShowManifestExample(prev => !prev)}
                                className="text-[11px] font-bold text-sky-300 hover:text-white outline-none"
                            >
                                {showManifestExample ? "隱藏 JSON 範本" : "檢視 manifest.json 格式範本"}
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    navigator.clipboard?.writeText(GITHUB_MANIFEST_EXAMPLE).catch(() => {});
                                    showToast("已複製 manifest.json 範本");
                                }}
                                className="text-[11px] font-bold text-amber-300 hover:text-white outline-none"
                            >
                                複製範本
                            </button>
                        </div>

                        {showManifestExample && (
                            <pre className="max-h-44 overflow-auto editor-scrollbar p-2.5 rounded-xl bg-panel-base text-[10px] font-mono text-gray-200 border border-panel-inactive/60 select-text">
                                {GITHUB_MANIFEST_EXAMPLE}
                            </pre>
                        )}

                        <div className="flex justify-end gap-2 pt-2 border-t border-panel-base">
                            <button
                                type="button"
                                onClick={() => setManifestModalOpen(false)}
                                className="px-4 py-1.5 rounded-full text-xs font-bold text-gray-400 hover:text-white outline-none"
                            >
                                取消
                            </button>
                            <button
                                type="button"
                                disabled={!manifestUrlInput.trim() || manifestLoading}
                                onClick={() => handleSyncGitHubManifest()}
                                className="px-5 py-1.5 rounded-full text-xs font-black bg-panel-active text-white outline-none disabled:opacity-45"
                            >
                                {manifestLoading ? "同步中..." : "立即同步"}
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* Modal: Spell Category Picker */}
            {categoryModalOpen && (
                <div
                    onClick={() => setCategoryModalOpen(false)}
                    className="fixed inset-0 z-[360] flex items-center justify-center bg-black/75 p-4"
                >
                    <div
                        onClick={e => e.stopPropagation()}
                        className="w-full max-w-[340px] rounded-2xl bg-panel-content border border-panel-inactive p-5 flex flex-col gap-3 shadow-2xl"
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-black text-white">設定法術分類</h3>
                            <button
                                type="button"
                                onClick={() => setCategoryModalOpen(false)}
                                className="text-gray-400 hover:text-white outline-none"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                            {categoryPickerSuggestions.map(cat => {
                                const active = spellCategory === cat;
                                return (
                                    <button
                                        key={cat}
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setSpellCategory(cat);
                                        }}
                                        className={`px-2.5 py-1 rounded-full text-xs font-bold border outline-none transition-colors ${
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
                            value={spellCategory}
                            onChange={e => setSpellCategory(e.target.value)}
                            onKeyDown={e => e.key === "Enter" && setCategoryModalOpen(false)}
                            placeholder="輸入自訂分類，留空為未分類"
                            className="w-full bg-panel-base text-white text-xs font-bold rounded-xl p-2.5 outline-none border border-panel-inactive/60 focus:border-panel-active"
                        />

                        <div className="flex items-center justify-between pt-2 border-t border-panel-base">
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setSpellCategory("");
                                }}
                                className="text-xs font-bold text-gray-400 hover:text-rose-300 outline-none"
                            >
                                清除分類
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setCategoryModalOpen(false);
                                }}
                                className="px-5 py-1.5 rounded-full text-xs font-black bg-panel-active text-white outline-none"
                            >
                                確定
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}