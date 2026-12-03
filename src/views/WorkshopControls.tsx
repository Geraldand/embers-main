// src/views/WorkshopControls.tsx
import { useState } from "react";
import { Layer } from "@owlbear-rodeo/sdk";
import {
    FaArrowsRotate,
    FaCheck,
    FaChevronDown,
    FaChevronRight,
    FaCirclePlus,
    FaFloppyDisk,
    FaMinus,
    FaMusic,
    FaPalette,
    FaPlay,
    FaPlus,
    FaRotateLeft,
    FaSliders,
    FaTrash,
    FaVolumeHigh
} from "react-icons/fa6";
import {
    AnchorPointMode,
    EffectType,
    MotionMode,
    PatternMode,
    RotationMode,
    ScaleMode,
    SoundTrackItem,
    TriggerAnchor
} from "../types/effects";
import {
    createUid,
    EffectColorSwatch,
    ExternalAssetEntry,
    ExternalSoundEntry,
    getBuiltinColorSwatches,
    getBuiltinPreviewInfo,
    getBuiltinShortName,
    getBuiltinVariantCount,
    getExternalColorSwatches,
    WorkshopGroup,
    WorkshopLayer
} from "../effects/workshopEngine";
import { StorySelect, StorySelectOption } from "../components/StoryManager/StoryDropdown";
import { HelpTip } from "../components/WorkshopUI";
import {
    getMasterSoundVolume,
    playClickSound,
    prepareSpellSound,
    setMasterSoundVolume
} from "../utils";

export type InspectorTab = "basic" | "motion" | "sound";

const RENDER_LAYER_OPTIONS: StorySelectOption[] = [
    { value: "ATTACHMENT", label: "特效層 ATTACHMENT" },
    { value: "POST_PROCESS", label: "最頂層 POST_PROCESS" },
    { value: "CHARACTER", label: "角色層 CHARACTER" },
    { value: "MAP", label: "地表層 MAP" }
];

const TIMING_MODE_OPTIONS: StorySelectOption[] = [
    { value: "auto", label: "自動播完一次" },
    { value: "duration", label: "自訂播放時長" },
    { value: "loops", label: "指定循環次數" },
    { value: "persistent", label: "常駐不消失" }
];

const EFFECT_TYPE_OPTIONS: StorySelectOption[] = [
    { value: "CIRCLE", label: "範圍/光環" },
    { value: "TARGET", label: "投射物" },
    { value: "WALL", label: "光束/牆" },
    { value: "CONE", label: "扇形" }
];

const ROTATION_MODE_OPTIONS: StorySelectOption[] = [
    { value: "caster_to_target", label: "自動朝向目標" },
    { value: "target_to_caster", label: "反向面對施法者" },
    { value: "fixed", label: "固定水平角度" },
    { value: "random", label: "每次隨機角度" }
];

const ANCHOR_CIRCLE_OPTIONS: StorySelectOption[] = [
    { value: "caster", label: "施法者位置" },
    { value: "target", label: "主目標位置" },
    { value: "all_targets", label: "全部選取目標" },
    { value: "midpoint", label: "施法者與目標中點" },
    { value: "path_ratio", label: "路徑百分比位置" }
];

const ANCHOR_PROJECTILE_OPTIONS: StorySelectOption[] = [
    { value: "caster_to_target", label: "施法者射向目標" },
    { value: "target_to_caster", label: "目標吸回施法者" },
    { value: "all_targets", label: "施法者齊發所有目標" }
];

const MOTION_MODE_OPTIONS: StorySelectOption[] = [
    { value: "none", label: "無位移" },
    { value: "linear", label: "直線飛行" },
    { value: "arc", label: "拋物線弧度" },
    { value: "boomerang", label: "迴旋鏢往返" },
    { value: "orbit", label: "環繞中心公轉" }
];

const SCALE_MODE_OPTIONS: StorySelectOption[] = [
    { value: "none", label: "無縮放動畫" },
    { value: "pop_in", label: "爆發彈入" },
    { value: "shrink_out", label: "結尾收縮" },
    { value: "pulse", label: "脈動呼吸" },
    { value: "expand", label: "持續擴張" },
    { value: "custom_ramp", label: "自訂起訖倍率" }
];

const EASING_OPTIONS: StorySelectOption[] = [
    { value: "EASE_OUT", label: "先快後慢" },
    { value: "LINEAR", label: "等速直線" },
    { value: "EASE_IN", label: "先慢後快" },
    { value: "EASE_IN_OUT", label: "平滑加減速" }
];

const PATTERN_MODE_OPTIONS: StorySelectOption[] = [
    { value: "single", label: "單發施放" },
    { value: "chain_bounce", label: "多目標連鎖彈跳" },
    { value: "target_fork", label: "主目標分岔擴散" },
    { value: "radial_burst", label: "放射狀擴散" },
    { value: "rain_zone", label: "範圍隨機雨落" },
    { value: "line_march", label: "沿線波浪推進" }
];

const TRIGGER_ANCHOR_OPTIONS: StorySelectOption[] = [
    { value: "end", label: "父層結束時" },
    { value: "mid", label: "父層過半時" },
    { value: "start", label: "父層開始時" }
];

// Custom numeric stepper replacing browser spin arrows
export function NumberStepper({
    label,
    help,
    value,
    step = 1,
    min,
    max,
    unit,
    defaultValue,
    compact = false,
    onChange
}: {
    label?: string;
    help?: string;
    value: number;
    step?: number;
    min?: number;
    max?: number;
    unit?: string;
    defaultValue?: number;
    compact?: boolean;
    onChange: (next: number) => void;
}) {
    const clamp = (raw: number) => {
        let v = raw;
        if (min !== undefined) v = Math.max(min, v);
        if (max !== undefined) v = Math.min(max, v);
        const decimals = step < 1 ? Math.min(3, String(step).split(".")[1]?.length ?? 2) : 0;
        return Number(v.toFixed(decimals));
    };

    const showReset = defaultValue !== undefined && Math.abs(value - defaultValue) > 0.001;

    return (
        <div className="flex flex-col gap-0.5 min-w-0">
            {label && (
                <div className="flex items-center justify-between gap-1">
                    <span className="flex items-center gap-1 text-[10px] text-gray-400 font-bold truncate">
                        <span className="truncate">{label}</span>
                        {help && <HelpTip text={help} />}
                    </span>
                    {showReset && (
                        <button
                            type="button"
                            onClick={() => onChange(defaultValue!)}
                            title="重設預設值"
                            className="text-gray-500 hover:text-[#bb99ff] outline-none shrink-0"
                        >
                            <FaRotateLeft className="w-2.5 h-2.5" />
                        </button>
                    )}
                </div>
            )}
            <div className="flex items-center rounded-lg bg-panel-content border border-panel-inactive/80 focus-within:border-panel-active overflow-hidden">
                <button
                    type="button"
                    onClick={() => onChange(clamp(value - step))}
                    className={`${
                        compact ? "px-1.5 py-1" : "px-2 py-1"
                    } text-gray-400 hover:text-white hover:bg-white/10 outline-none shrink-0 transition-colors`}
                >
                    <FaMinus className="w-2.5 h-2.5" />
                </button>
                <input
                    type="number"
                    value={Number.isFinite(value) ? value : 0}
                    step={step}
                    onChange={e => {
                        const parsed = parseFloat(e.target.value);
                        if (!isNaN(parsed)) onChange(clamp(parsed));
                    }}
                    className="flex-1 min-w-0 w-0 bg-transparent text-white text-xs font-mono font-bold text-center py-1 outline-none"
                />
                {unit && (
                    <span className="text-[10px] font-mono text-gray-400 pr-1 shrink-0 pointer-events-none">
                        {unit}
                    </span>
                )}
                <button
                    type="button"
                    onClick={() => onChange(clamp(value + step))}
                    className={`${
                        compact ? "px-1.5 py-1" : "px-2 py-1"
                    } text-gray-400 hover:text-white hover:bg-white/10 outline-none shrink-0 transition-colors`}
                >
                    <FaPlus className="w-2.5 h-2.5" />
                </button>
            </div>
        </div>
    );
}

interface WorkshopInspectorProps {
    selectedLayer: WorkshopLayer | null;
    allLayers: WorkshopLayer[];
    groups: WorkshopGroup[];
    inspectorTab: InspectorTab;
    externalAssets?: ExternalAssetEntry[];
    externalSounds: ExternalSoundEntry[];
    onTabChange: (tab: InspectorTab) => void;
    onUpdateLayer: (patch: Partial<WorkshopLayer>) => void;
    onChangeCustomEffectType: (nextType: EffectType) => void;
    onReprobeCustomLayer: () => void;
    onSaveCustomPreset: () => void;
    onShowToast: (text: string, tone?: "ok" | "err") => void;
}

export function WorkshopInspector({
    selectedLayer,
    allLayers,
    groups,
    inspectorTab,
    externalAssets,
    externalSounds,
    onTabChange,
    onUpdateLayer,
    onChangeCustomEffectType,
    onReprobeCustomLayer,
    onSaveCustomPreset,
    onShowToast
}: WorkshopInspectorProps) {
    const [showBasicAdvanced, setShowBasicAdvanced] = useState(false);
    const [showMotionAdvanced, setShowMotionAdvanced] = useState(false);
    const [masterVolume, setMasterVolume] = useState<number>(() => getMasterSoundVolume());

    if (!selectedLayer) {
        return (
            <div className="h-full min-h-0 flex flex-col bg-black/15 overflow-hidden">
                <div className="my-auto text-center px-5 flex flex-col items-center gap-2">
                    <span className="text-xs text-gray-300 font-bold">尚未選取圖層</span>
                    <p className="text-[11px] text-gray-400 leading-relaxed">
                        點擊左側項目可先於畫布試看效果，按加號加入時間軸後，點選任一圖層即可調整色票、位置、角度、動態軌跡與多重音效。
                    </p>
                </div>
            </div>
        );
    }

    const variantCount =
        selectedLayer.sourceKind === "builtin"
            ? getBuiltinVariantCount(selectedLayer.effectId)
            : 1;

    const variantOptions: StorySelectOption[] = [
        { value: "auto", label: "自動隨機變體" },
        ...Array.from({ length: variantCount }, (_, i) => ({
            value: String(i),
            label: `固定變體 #${i + 1}`
        }))
    ];

    const groupAssignOptions: StorySelectOption[] = [
        { value: "", label: "未分組" },
        ...groups.map(g => ({ value: g.id, label: g.name }))
    ];

    const parentLayerOptions: StorySelectOption[] = [
        { value: "", label: "選擇基準父層..." },
        ...allLayers
            .filter(l => l.uid !== selectedLayer.uid)
            .map((l, idx) => ({ value: l.uid, label: `${idx + 1}. ${l.label}` }))
    ];

    const soundLibraryOptions: StorySelectOption[] = [
        { value: "", label: "從外部音效庫挑選..." },
        ...externalSounds.map(s => ({ value: s.url, label: s.name }))
    ];

    const anchorOptions =
        selectedLayer.effectType === "TARGET" || selectedLayer.effectType === "WALL"
            ? ANCHOR_PROJECTILE_OPTIONS
            : ANCHOR_CIRCLE_OPTIONS;

    // Collect clean transparent-background color variants for the selected layer
    const colorSwatches: EffectColorSwatch[] =
        selectedLayer.sourceKind === "builtin"
            ? getBuiltinColorSwatches(selectedLayer.effectId)
            : selectedLayer.customAsset
            ? getExternalColorSwatches(selectedLayer.customAsset.url, externalAssets)
            : [];

    const handleSelectColorSwatch = (swatch: EffectColorSwatch) => {
        playClickSound();
        if (swatch.effectId) {
            const info = getBuiltinPreviewInfo(swatch.effectId, selectedLayer.size || 2);
            onUpdateLayer({
                effectId: swatch.effectId,
                label: getBuiltinShortName(swatch.effectId),
                duration:
                    selectedLayer.timingMode === "auto" && info
                        ? info.durationMs
                        : selectedLayer.duration
            });
            return;
        }
        if (swatch.assetEntry && selectedLayer.customAsset) {
            const nextEntry = swatch.assetEntry;
            onUpdateLayer({
                effectId: `custom:${nextEntry.id}`,
                label: nextEntry.name,
                duration:
                    selectedLayer.timingMode === "auto"
                        ? nextEntry.asset.duration || selectedLayer.duration
                        : selectedLayer.duration,
                customAsset: {
                    ...selectedLayer.customAsset,
                    url: nextEntry.asset.url,
                    mime: nextEntry.asset.mime,
                    width: nextEntry.asset.width || selectedLayer.customAsset.width,
                    height: nextEntry.asset.height || selectedLayer.customAsset.height,
                    duration: nextEntry.asset.duration || selectedLayer.customAsset.duration
                }
            });
        }
    };

    // Normalize legacy single sound field into multi-track array seamlessly
    const soundTracks: SoundTrackItem[] =
        Array.isArray(selectedLayer.sounds) && selectedLayer.sounds.length > 0
            ? selectedLayer.sounds
            : selectedLayer.sound.trim()
            ? [
                  {
                      id: "legacy-0",
                      url: selectedLayer.sound.trim(),
                      delay: selectedLayer.soundDelay || 0,
                      volume: selectedLayer.volume ?? 0.45,
                      perInstance: selectedLayer.soundPerInstance === true
                  }
              ]
            : [];

    const commitSoundTracks = (nextTracks: SoundTrackItem[]) => {
        const first = nextTracks[0];
        onUpdateLayer({
            sounds: nextTracks,
            sound: first?.url || "",
            soundDelay: first?.delay ?? 0,
            volume: first?.volume ?? 0.45,
            soundPerInstance: first?.perInstance === true
        });
    };

    const handleAddSoundTrack = () => {
        playClickSound();
        const defaultUrl = externalSounds[0]?.url || "";
        const next: SoundTrackItem[] = [
            ...soundTracks,
            {
                id: createUid(),
                url: defaultUrl,
                delay: 0,
                volume: 0.45,
                perInstance: false
            }
        ];
        commitSoundTracks(next);
    };

    const handleUpdateTrack = (index: number, patch: Partial<SoundTrackItem>) => {
        const next = soundTracks.map((t, i) => (i === index ? { ...t, ...patch } : t));
        commitSoundTracks(next);
    };

    const handleDeleteTrack = (index: number) => {
        playClickSound();
        const next = soundTracks.filter((_, i) => i !== index);
        commitSoundTracks(next);
    };

    const handleTestSoundTrack = (track: SoundTrackItem) => {
        if (!track.url.trim()) {
            onShowToast("請先選擇或貼上音效網址", "err");
            return;
        }
        prepareSpellSound(track.url.trim(), undefined, 1.0, track.volume ?? 0.45, {
            skipThrottle: true
        })
            .then(fn => {
                if (fn) fn();
                else onShowToast("音效載入失敗，請檢查網址與檔案是否已推送", "err");
            })
            .catch(() => onShowToast("音效載入失敗，請檢查網址", "err"));
    };

    return (
        <div className="h-full min-h-0 flex flex-col bg-black/15 overflow-hidden">
            {/* Layer Title & Clean 3-Tab Bar */}
            <div className="p-2.5 pb-2 border-b border-panel-inactive flex flex-col gap-2 shrink-0">
                <div className="flex items-center gap-1.5">
                    <input
                        type="text"
                        value={selectedLayer.label}
                        onChange={e => onUpdateLayer({ label: e.target.value })}
                        placeholder="圖層名稱"
                        className="flex-1 min-w-0 bg-panel-content text-white text-xs font-bold rounded-lg px-2.5 py-1.5 outline-none border border-panel-inactive/70 focus:border-panel-active"
                    />
                    {groups.length > 0 && (
                        <div className="w-24 shrink-0">
                            <StorySelect
                                value={selectedLayer.groupId || ""}
                                options={groupAssignOptions}
                                variant="subtle"
                                alignRight={true}
                                minMenuWidth={130}
                                onChange={val => onUpdateLayer({ groupId: val || undefined })}
                            />
                        </div>
                    )}
                </div>

                <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-panel-content">
                    {(
                        [
                            { id: "basic", label: "基本", icon: FaSliders },
                            { id: "motion", label: "動態與連鎖", icon: FaArrowsRotate },
                            { id: "sound", label: `音效 ${soundTracks.length || ""}`.trim(), icon: FaMusic }
                        ] as const
                    ).map(tab => {
                        const Icon = tab.icon;
                        const active = inspectorTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    onTabChange(tab.id);
                                }}
                                className={`flex items-center justify-center gap-1 py-1.5 rounded-lg text-[11px] font-bold transition-colors outline-none ${
                                    active
                                        ? "bg-panel-active text-white shadow-sm"
                                        : "text-gray-400 hover:text-white"
                                }`}
                            >
                                <Icon className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">{tab.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Tab Body */}
            <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar p-3 flex flex-col gap-3">
                {inspectorTab === "basic" && (
                    <>
                        {/* Same-Family Color Variant Swatches */}
                        {colorSwatches.length > 1 && (
                            <div className="flex flex-col gap-1.5 p-2.5 rounded-xl bg-panel-content/75 border border-panel-inactive/70">
                                <span className="flex items-center gap-1.5 text-[11px] font-bold text-gray-200">
                                    <FaPalette className="w-3 h-3 text-[#bb99ff]" />
                                    同系列色票切換
                                    <HelpTip
                                        title="乾淨多色切換"
                                        text="直接切換此特效的透明底官方多色變體或雲端多色 WebM，保留所有尺寸、角度與音效設定，絕不在地圖產生黑塊。"
                                    />
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                    {colorSwatches.map(swatch => {
                                        const isCurrent = swatch.effectId
                                            ? swatch.effectId === selectedLayer.effectId
                                            : swatch.assetEntry?.asset.url === selectedLayer.customAsset?.url;
                                        return (
                                            <button
                                                key={swatch.key}
                                                type="button"
                                                onClick={() => handleSelectColorSwatch(swatch)}
                                                title={`切換為 ${swatch.label}`}
                                                className={`flex items-center gap-1.5 px-2 py-1 rounded-full text-[11px] font-bold border transition-all outline-none ${
                                                    isCurrent
                                                        ? "bg-panel-active/25 border-[#bb99ff] text-white shadow-sm"
                                                        : "bg-panel-base border-white/10 text-gray-300 hover:border-white/30 hover:text-white"
                                                }`}
                                            >
                                                <span
                                                    style={{ backgroundColor: swatch.hex }}
                                                    className="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0"
                                                />
                                                <span>{swatch.label}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Core Placement & Orientation */}
                        <div className="flex flex-col gap-2">
                            <div className="flex flex-col gap-1">
                                <span className="flex items-center gap-1 text-[11px] font-bold text-gray-400">
                                    施放基準位置
                                    <HelpTip
                                        title="施放基準位置"
                                        text="決定特效出現在施法者、目標、全部目標或路徑中的哪個位置。選取路徑百分比可把特效精準放在半路或目標後方。"
                                    />
                                </span>
                                <StorySelect
                                    value={selectedLayer.anchorMode}
                                    options={anchorOptions}
                                    variant="subtle"
                                    onChange={val =>
                                        onUpdateLayer({ anchorMode: val as AnchorPointMode })
                                    }
                                />
                            </div>

                            {selectedLayer.anchorMode === "path_ratio" && (
                                <div className="flex flex-col gap-1">
                                    <div className="flex justify-between text-[11px] font-bold">
                                        <span className="text-gray-400">路徑推進位置</span>
                                        <span className="font-mono text-sky-300">
                                            {Math.round((selectedLayer.pathRatio ?? 0.5) * 100)}%
                                        </span>
                                    </div>
                                    <input
                                        type="range"
                                        min={-0.5}
                                        max={1.5}
                                        step={0.05}
                                        value={selectedLayer.pathRatio ?? 0.5}
                                        onChange={e =>
                                            onUpdateLayer({ pathRatio: Number(e.target.value) })
                                        }
                                        className="w-full accent-sky-400 h-1.5 cursor-pointer"
                                    />
                                </div>
                            )}

                            {(selectedLayer.effectType === "CIRCLE" ||
                                selectedLayer.effectType === "CONE") && (
                                <div className="flex flex-col gap-1">
                                    <span className="flex items-center gap-1 text-[11px] font-bold text-gray-400">
                                        朝向與角度模式
                                        <HelpTip
                                            title="朝向模式"
                                            text="有方向性的斬擊或命中爆發請選自動朝向目標，特效就會依施法者與目標連線自動旋轉對準，不再歪掉。"
                                        />
                                    </span>
                                    <StorySelect
                                        value={selectedLayer.rotationMode}
                                        options={ROTATION_MODE_OPTIONS}
                                        variant="subtle"
                                        onChange={val =>
                                            onUpdateLayer({ rotationMode: val as RotationMode })
                                        }
                                    />
                                </div>
                            )}

                            {selectedLayer.effectType === "CIRCLE" &&
                                selectedLayer.anchorMode !== "midpoint" &&
                                selectedLayer.anchorMode !== "path_ratio" && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onUpdateLayer({ attachToToken: !selectedLayer.attachToToken })
                                        }
                                        className={`w-full py-1.5 rounded-lg text-xs font-bold border outline-none flex items-center justify-center gap-1.5 ${
                                            selectedLayer.attachToToken
                                                ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                                                : "bg-panel-content border-transparent text-gray-400"
                                        }`}
                                    >
                                        <FaCheck className="w-3 h-3" />
                                        {selectedLayer.attachToToken ? "已設定跟隨棋子移動" : "固定於施放座標"}
                                    </button>
                                )}
                        </div>

                        {/* Core Size, Timing & Delay */}
                        <div className="flex flex-col gap-2 pt-2 border-t border-panel-inactive/60">
                            {selectedLayer.effectType === "CIRCLE" ||
                            selectedLayer.effectType === "CONE" ? (
                                <div className="flex flex-col gap-1">
                                    <div className="flex items-center justify-between text-[11px] font-bold">
                                        <span className="text-gray-400">影響大小</span>
                                        <span className="font-mono text-amber-300">
                                            {selectedLayer.size} 格・{Math.round(selectedLayer.size * 5)} 呎
                                        </span>
                                    </div>
                                    <input
                                        type="range"
                                        min={0.5}
                                        max={12}
                                        step={0.5}
                                        value={selectedLayer.size}
                                        onChange={e => onUpdateLayer({ size: Number(e.target.value) })}
                                        className="w-full accent-amber-400 h-1.5 cursor-pointer"
                                    />
                                </div>
                            ) : (
                                <NumberStepper
                                    label="發射道數"
                                    help="單次施放同時射出的彈道數量，例如魔法飛彈可設為 3 道。"
                                    value={selectedLayer.copies}
                                    min={1}
                                    max={10}
                                    step={1}
                                    defaultValue={1}
                                    onChange={val => onUpdateLayer({ copies: Math.round(val) })}
                                />
                            )}

                            <div className="grid grid-cols-2 gap-1.5">
                                <NumberStepper
                                    label="起始延遲 ms"
                                    help="這層特效要延遲幾毫秒才開始播放，亦可直接在左側時間軸左右拖曳色塊調整。"
                                    value={selectedLayer.delay}
                                    step={50}
                                    min={0}
                                    max={10000}
                                    defaultValue={0}
                                    compact
                                    onChange={val => onUpdateLayer({ delay: Math.round(val) })}
                                />
                                <div className="flex flex-col gap-0.5">
                                    <span className="flex items-center gap-1 text-[10px] font-bold text-gray-400">
                                        播放模式
                                        <HelpTip
                                            title="播放模式"
                                            text="自動播完一次會依影片真實秒數收尾最穩定；常駐不消失則會留在場上並顯示在運行中清單。"
                                        />
                                    </span>
                                    <StorySelect
                                        value={selectedLayer.timingMode}
                                        options={TIMING_MODE_OPTIONS}
                                        variant="subtle"
                                        onChange={val =>
                                            onUpdateLayer({
                                                timingMode: val as WorkshopLayer["timingMode"]
                                            })
                                        }
                                    />
                                </div>
                            </div>

                            {selectedLayer.timingMode === "duration" && (
                                <NumberStepper
                                    label="自訂播放時長 ms"
                                    value={selectedLayer.duration}
                                    step={100}
                                    min={100}
                                    max={25000}
                                    onChange={val => onUpdateLayer({ duration: Math.round(val) })}
                                />
                            )}

                            {selectedLayer.timingMode === "loops" && (
                                <NumberStepper
                                    label="循環播放次數"
                                    value={selectedLayer.loops}
                                    step={1}
                                    min={1}
                                    max={20}
                                    defaultValue={1}
                                    onChange={val => onUpdateLayer({ loops: Math.round(val) })}
                                />
                            )}

                            {selectedLayer.sourceKind === "builtin" && variantCount > 1 && (
                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-bold text-gray-400">
                                        內建變體樣式・共 {variantCount} 款
                                    </span>
                                    <StorySelect
                                        value={
                                            selectedLayer.forceVariant == undefined
                                                ? "auto"
                                                : String(selectedLayer.forceVariant)
                                        }
                                        options={variantOptions}
                                        variant="subtle"
                                        onChange={val =>
                                            onUpdateLayer({
                                                forceVariant: val === "auto" ? undefined : Number(val)
                                            })
                                        }
                                    />
                                </div>
                            )}
                        </div>

                        {/* Collapsible Fine-Tune Section */}
                        <div className="pt-2 border-t border-panel-inactive/60">
                            <button
                                type="button"
                                onClick={() => setShowBasicAdvanced(prev => !prev)}
                                className="w-full flex items-center justify-between text-[11px] font-bold text-gray-300 hover:text-white outline-none py-0.5"
                            >
                                <span className="flex items-center gap-1.5">
                                    {showBasicAdvanced ? (
                                        <FaChevronDown className="w-2.5 h-2.5 text-[#bb99ff]" />
                                    ) : (
                                        <FaChevronRight className="w-2.5 h-2.5 text-gray-400" />
                                    )}
                                    進階幾何微調
                                    <HelpTip
                                        title="進階幾何微調"
                                        text="包含沿施法方向的軸線偏移、畫面座標偏移、寬高拉伸、鏡像翻轉與渲染層級。"
                                    />
                                </span>
                                <span className="text-[10px] text-gray-500">
                                    {showBasicAdvanced ? "收合" : "展開"}
                                </span>
                            </button>

                            {showBasicAdvanced && (
                                <div className="flex flex-col gap-2 mt-2">
                                    <div className="grid grid-cols-2 gap-1.5">
                                        <NumberStepper
                                            label="軸線前後 格"
                                            help="沿施法方向往前推或往後退，轉向時會自動跟著旋轉。"
                                            value={selectedLayer.axialOffsetX}
                                            step={0.25}
                                            min={-10}
                                            max={10}
                                            defaultValue={0}
                                            compact
                                            onChange={val => onUpdateLayer({ axialOffsetX: val })}
                                        />
                                        <NumberStepper
                                            label="軸線左右 格"
                                            help="往施法者左手或右手側邊平移。"
                                            value={selectedLayer.axialOffsetY}
                                            step={0.25}
                                            min={-10}
                                            max={10}
                                            defaultValue={0}
                                            compact
                                            onChange={val => onUpdateLayer({ axialOffsetY: val })}
                                        />
                                    </div>

                                    <div className="grid grid-cols-3 gap-1.5">
                                        <NumberStepper
                                            label="畫面 X"
                                            value={selectedLayer.offsetX}
                                            step={0.25}
                                            min={-10}
                                            max={10}
                                            defaultValue={0}
                                            compact
                                            onChange={val => onUpdateLayer({ offsetX: val })}
                                        />
                                        <NumberStepper
                                            label="畫面 Y"
                                            value={selectedLayer.offsetY}
                                            step={0.25}
                                            min={-10}
                                            max={10}
                                            defaultValue={0}
                                            compact
                                            onChange={val => onUpdateLayer({ offsetY: val })}
                                        />
                                        <NumberStepper
                                            label="微調角度"
                                            value={selectedLayer.rotationOffset}
                                            step={15}
                                            min={-360}
                                            max={360}
                                            defaultValue={0}
                                            compact
                                            onChange={val => onUpdateLayer({ rotationOffset: Math.round(val) })}
                                        />
                                    </div>

                                    <div className="grid grid-cols-2 gap-1.5">
                                        <NumberStepper
                                            label="寬度倍率 X"
                                            value={selectedLayer.scaleX}
                                            step={0.1}
                                            min={0.2}
                                            max={4}
                                            defaultValue={1}
                                            compact
                                            onChange={val => onUpdateLayer({ scaleX: val })}
                                        />
                                        <NumberStepper
                                            label="高度倍率 Y"
                                            value={selectedLayer.scaleY}
                                            step={0.1}
                                            min={0.2}
                                            max={4}
                                            defaultValue={1}
                                            compact
                                            onChange={val => onUpdateLayer({ scaleY: val })}
                                        />
                                    </div>

                                    <div className="grid grid-cols-2 gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => onUpdateLayer({ flipX: !selectedLayer.flipX })}
                                            className={`py-1.5 rounded-lg text-xs font-bold border outline-none ${
                                                selectedLayer.flipX
                                                    ? "bg-panel-active/25 border-panel-active text-white"
                                                    : "bg-panel-content border-transparent text-gray-400"
                                            }`}
                                        >
                                            水平鏡像翻轉
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => onUpdateLayer({ flipY: !selectedLayer.flipY })}
                                            className={`py-1.5 rounded-lg text-xs font-bold border outline-none ${
                                                selectedLayer.flipY
                                                    ? "bg-panel-active/25 border-panel-active text-white"
                                                    : "bg-panel-content border-transparent text-gray-400"
                                            }`}
                                        >
                                            垂直鏡像翻轉
                                        </button>
                                    </div>

                                    <div className="grid grid-cols-[minmax(0,1fr)_92px] gap-1.5 items-end">
                                        <div className="flex flex-col gap-0.5">
                                            <span className="text-[10px] font-bold text-gray-400">渲染圖層</span>
                                            <StorySelect
                                                value={selectedLayer.layer}
                                                options={RENDER_LAYER_OPTIONS}
                                                variant="subtle"
                                                onChange={val => onUpdateLayer({ layer: val as Layer })}
                                            />
                                        </div>
                                        <NumberStepper
                                            label="層級順序"
                                            value={selectedLayer.zIndex}
                                            step={10}
                                            min={0}
                                            max={999}
                                            compact
                                            onChange={val => onUpdateLayer({ zIndex: Math.round(val) })}
                                        />
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* External Asset Tuning */}
                        {selectedLayer.sourceKind === "custom" && selectedLayer.customAsset && (
                            <div className="flex flex-col gap-2 p-2.5 rounded-xl bg-panel-content/60 border border-panel-inactive/70">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-1 text-[11px] font-bold text-sky-300">
                                        外部素材校正
                                        <HelpTip
                                            title="外部素材校正"
                                            text="可切換此外部檔案是範圍、投射物或扇形，調整錨點與有效比例後按存為預設，之後每次加入都會自動套用。"
                                        />
                                    </span>
                                    <span className="text-[10px] font-mono text-gray-400">
                                        {selectedLayer.customAsset.width}x{selectedLayer.customAsset.height}・
                                        {((selectedLayer.customAsset.duration || 1800) / 1000).toFixed(1)}s
                                    </span>
                                </div>

                                <StorySelect
                                    value={selectedLayer.effectType}
                                    options={EFFECT_TYPE_OPTIONS}
                                    variant="subtle"
                                    onChange={val => onChangeCustomEffectType(val as EffectType)}
                                />

                                <div className="grid grid-cols-3 gap-1.5">
                                    <NumberStepper
                                        label="錨點 X"
                                        value={selectedLayer.customAsset.anchorX ?? 0.5}
                                        step={0.05}
                                        min={0}
                                        max={1}
                                        compact
                                        onChange={val =>
                                            onUpdateLayer({
                                                customAsset: { ...selectedLayer.customAsset!, anchorX: val }
                                            })
                                        }
                                    />
                                    <NumberStepper
                                        label="錨點 Y"
                                        value={selectedLayer.customAsset.anchorY ?? 0.5}
                                        step={0.05}
                                        min={0}
                                        max={1}
                                        compact
                                        onChange={val =>
                                            onUpdateLayer({
                                                customAsset: { ...selectedLayer.customAsset!, anchorY: val }
                                            })
                                        }
                                    />
                                    <NumberStepper
                                        label="有效比例"
                                        value={selectedLayer.customAsset.paddingRatio ?? 0.9}
                                        step={0.05}
                                        min={0.2}
                                        max={1.5}
                                        compact
                                        onChange={val =>
                                            onUpdateLayer({
                                                customAsset: { ...selectedLayer.customAsset!, paddingRatio: val }
                                            })
                                        }
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-1.5">
                                    <button
                                        type="button"
                                        onClick={onReprobeCustomLayer}
                                        className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-panel-base hover:bg-panel-inactive text-[11px] font-bold text-gray-200 outline-none"
                                    >
                                        <FaArrowsRotate className="w-2.5 h-2.5 text-sky-300" /> 重測尺寸
                                    </button>
                                    <button
                                        type="button"
                                        onClick={onSaveCustomPreset}
                                        className="flex items-center justify-center gap-1 py-1.5 rounded-lg bg-panel-active/25 hover:bg-panel-active/45 border border-panel-active/60 text-[11px] font-bold text-[#e9d5ff] outline-none"
                                    >
                                        <FaFloppyDisk className="w-2.5 h-2.5" /> 存為預設
                                    </button>
                                </div>
                            </div>
                        )}
                    </>
                )}

                {inspectorTab === "motion" && (
                    <>
                        {/* Chain Trigger */}
                        <div className="flex flex-col gap-2">
                            <span className="flex items-center gap-1 text-[11px] font-bold text-gray-400">
                                串接觸發方式
                                <HelpTip
                                    title="串接觸發方式"
                                    text="選擇接續上層或指定父層後，這層會在前一段飛彈命中或蓄力結束時自動接棒播出，不需手動算毫秒。"
                                />
                            </span>
                            <div className="grid grid-cols-3 gap-1">
                                {(
                                    [
                                        { id: "delay", label: "固定延遲" },
                                        { id: "after_prev", label: "接續上層" },
                                        { id: "parent", label: "指定父層" }
                                    ] as const
                                ).map(mode => (
                                    <button
                                        key={mode.id}
                                        type="button"
                                        onClick={() => onUpdateLayer({ triggerMode: mode.id })}
                                        className={`py-1.5 rounded-lg text-[11px] font-bold border outline-none ${
                                            selectedLayer.triggerMode === mode.id
                                                ? "bg-panel-active/25 border-panel-active text-white"
                                                : "bg-panel-content border-transparent text-gray-400"
                                        }`}
                                    >
                                        {mode.label}
                                    </button>
                                ))}
                            </div>

                            {selectedLayer.triggerMode === "parent" && (
                                <div className="grid grid-cols-2 gap-1.5">
                                    <StorySelect
                                        value={selectedLayer.triggerParentUid || ""}
                                        options={parentLayerOptions}
                                        variant="subtle"
                                        onChange={val =>
                                            onUpdateLayer({ triggerParentUid: val || undefined })
                                        }
                                    />
                                    <StorySelect
                                        value={selectedLayer.triggerAnchor || "end"}
                                        options={TRIGGER_ANCHOR_OPTIONS}
                                        variant="subtle"
                                        onChange={val =>
                                            onUpdateLayer({ triggerAnchor: val as TriggerAnchor })
                                        }
                                    />
                                </div>
                            )}
                        </div>

                        {/* Multi-Target Pattern */}
                        <div className="flex flex-col gap-2 pt-2 border-t border-panel-inactive/60">
                            <span className="flex items-center gap-1 text-[11px] font-bold text-gray-400">
                                多目標連鎖與陣型
                                <HelpTip
                                    title="連鎖與陣型"
                                    text="連鎖彈跳會像連鎖閃電依序跳過所有目標；主目標分岔會先打中第一個目標再分岔至其餘目標；放射與雨落適合範圍爆散。"
                                />
                            </span>
                            <StorySelect
                                value={selectedLayer.pattern.mode || "single"}
                                options={PATTERN_MODE_OPTIONS}
                                variant="subtle"
                                onChange={val =>
                                    onUpdateLayer({
                                        pattern: { ...selectedLayer.pattern, mode: val as PatternMode }
                                    })
                                }
                            />

                            {selectedLayer.pattern.mode && selectedLayer.pattern.mode !== "single" && (
                                <div className="grid grid-cols-3 gap-1.5">
                                    {selectedLayer.pattern.mode !== "chain_bounce" &&
                                        selectedLayer.pattern.mode !== "target_fork" && (
                                            <NumberStepper
                                                label="數量"
                                                value={selectedLayer.pattern.count ?? 6}
                                                step={1}
                                                min={1}
                                                max={24}
                                                compact
                                                onChange={val =>
                                                    onUpdateLayer({
                                                        pattern: { ...selectedLayer.pattern, count: Math.round(val) }
                                                    })
                                                }
                                            />
                                        )}
                                    {(selectedLayer.pattern.mode === "radial_burst" ||
                                        selectedLayer.pattern.mode === "rain_zone") && (
                                        <NumberStepper
                                            label="半徑 格"
                                            value={selectedLayer.pattern.radius ?? 2}
                                            step={0.5}
                                            min={0.5}
                                            max={10}
                                            compact
                                            onChange={val =>
                                                onUpdateLayer({
                                                    pattern: { ...selectedLayer.pattern, radius: val }
                                                })
                                            }
                                        />
                                    )}
                                    <NumberStepper
                                        label="間隔 ms"
                                        value={selectedLayer.pattern.staggerMs ?? 80}
                                        step={20}
                                        min={0}
                                        max={1500}
                                        compact
                                        onChange={val =>
                                            onUpdateLayer({
                                                pattern: { ...selectedLayer.pattern, staggerMs: Math.round(val) }
                                            })
                                        }
                                    />
                                </div>
                            )}

                            {selectedLayer.pattern.mode === "radial_burst" && (
                                <div className="grid grid-cols-2 gap-1.5">
                                    <NumberStepper
                                        label="起始角 度"
                                        value={selectedLayer.pattern.startAngleDeg ?? 0}
                                        step={15}
                                        min={-360}
                                        max={360}
                                        defaultValue={0}
                                        compact
                                        onChange={val =>
                                            onUpdateLayer({
                                                pattern: {
                                                    ...selectedLayer.pattern,
                                                    startAngleDeg: Math.round(val)
                                                }
                                            })
                                        }
                                    />
                                    <NumberStepper
                                        label="展開扇角 度"
                                        value={selectedLayer.pattern.spreadAngleDeg ?? 360}
                                        step={15}
                                        min={15}
                                        max={360}
                                        defaultValue={360}
                                        compact
                                        onChange={val =>
                                            onUpdateLayer({
                                                pattern: {
                                                    ...selectedLayer.pattern,
                                                    spreadAngleDeg: Math.round(val)
                                                }
                                            })
                                        }
                                    />
                                </div>
                            )}
                        </div>

                        {/* Flight Trajectory */}
                        <div className="flex flex-col gap-2 pt-2 border-t border-panel-inactive/60">
                            <span className="flex items-center gap-1 text-[11px] font-bold text-gray-400">
                                飛行軌跡與動態
                                <HelpTip
                                    title="飛行軌跡"
                                    text="可讓靜態圖片或圓形光球實際沿直線、拋物線、迴旋鏢或環繞公轉移動，亦支援自轉與縮放動畫。"
                                />
                            </span>
                            <StorySelect
                                value={selectedLayer.motion.mode || "none"}
                                options={MOTION_MODE_OPTIONS}
                                variant="subtle"
                                onChange={val =>
                                    onUpdateLayer({
                                        motion: { ...selectedLayer.motion, mode: val as MotionMode }
                                    })
                                }
                            />

                            {(selectedLayer.motion.mode === "arc" ||
                                selectedLayer.motion.mode === "boomerang") && (
                                <NumberStepper
                                    label="弧度高度 格"
                                    value={selectedLayer.motion.arcHeight ?? 1.5}
                                    step={0.25}
                                    min={-6}
                                    max={6}
                                    defaultValue={1.5}
                                    onChange={val =>
                                        onUpdateLayer({
                                            motion: { ...selectedLayer.motion, arcHeight: val }
                                        })
                                    }
                                />
                            )}

                            {selectedLayer.motion.mode === "orbit" && (
                                <div className="grid grid-cols-2 gap-1.5">
                                    <NumberStepper
                                        label="公轉半徑 格"
                                        value={selectedLayer.motion.orbitRadius ?? 1.2}
                                        step={0.2}
                                        min={0.2}
                                        max={6}
                                        defaultValue={1.2}
                                        compact
                                        onChange={val =>
                                            onUpdateLayer({
                                                motion: { ...selectedLayer.motion, orbitRadius: val }
                                            })
                                        }
                                    />
                                    <NumberStepper
                                        label="旋轉圈數"
                                        value={selectedLayer.motion.orbitTurns ?? 1.5}
                                        step={0.25}
                                        min={0.25}
                                        max={8}
                                        defaultValue={1.5}
                                        compact
                                        onChange={val =>
                                            onUpdateLayer({
                                                motion: { ...selectedLayer.motion, orbitTurns: val }
                                            })
                                        }
                                    />
                                </div>
                            )}
                        </div>

                        {/* Collapsible Advanced Motion & Wave Controls */}
                        <div className="pt-2 border-t border-panel-inactive/60">
                            <button
                                type="button"
                                onClick={() => setShowMotionAdvanced(prev => !prev)}
                                className="w-full flex items-center justify-between text-[11px] font-bold text-gray-300 hover:text-white outline-none py-0.5"
                            >
                                <span className="flex items-center gap-1.5">
                                    {showMotionAdvanced ? (
                                        <FaChevronDown className="w-2.5 h-2.5 text-[#bb99ff]" />
                                    ) : (
                                        <FaChevronRight className="w-2.5 h-2.5 text-gray-400" />
                                    )}
                                    進階動態與多波次
                                </span>
                                <span className="text-[10px] text-gray-500">
                                    {showMotionAdvanced ? "收合" : "展開"}
                                </span>
                            </button>

                            {showMotionAdvanced && (
                                <div className="flex flex-col gap-2.5 mt-2">
                                    {selectedLayer.motion.mode && selectedLayer.motion.mode !== "none" && (
                                        <div className="grid grid-cols-2 gap-1.5">
                                            <StorySelect
                                                value={selectedLayer.motion.easing || "EASE_OUT"}
                                                options={EASING_OPTIONS}
                                                variant="subtle"
                                                onChange={val =>
                                                    onUpdateLayer({
                                                        motion: {
                                                            ...selectedLayer.motion,
                                                            easing: val as NonNullable<WorkshopLayer["motion"]["easing"]>
                                                        }
                                                    })
                                                }
                                            />
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    onUpdateLayer({
                                                        motion: {
                                                            ...selectedLayer.motion,
                                                            reverse: !selectedLayer.motion.reverse
                                                        }
                                                    })
                                                }
                                                className={`py-1.5 rounded-lg text-xs font-bold border outline-none ${
                                                    selectedLayer.motion.reverse
                                                        ? "bg-amber-500/20 border-amber-400 text-amber-300"
                                                        : "bg-panel-content border-transparent text-gray-400"
                                                }`}
                                            >
                                                反向軌跡
                                            </button>
                                        </div>
                                    )}

                                    <div className="flex flex-col gap-1">
                                        <span className="text-[10px] font-bold text-gray-400">縮放曲線</span>
                                        <StorySelect
                                            value={selectedLayer.motion.scaleMode || "none"}
                                            options={SCALE_MODE_OPTIONS}
                                            variant="subtle"
                                            onChange={val =>
                                                onUpdateLayer({
                                                    motion: { ...selectedLayer.motion, scaleMode: val as ScaleMode }
                                                })
                                            }
                                        />
                                    </div>

                                    {selectedLayer.motion.scaleMode === "custom_ramp" && (
                                        <div className="grid grid-cols-2 gap-1.5">
                                            <NumberStepper
                                                label="起始倍率"
                                                value={selectedLayer.motion.startScale ?? 0.4}
                                                step={0.1}
                                                min={0.1}
                                                max={3}
                                                compact
                                                onChange={val =>
                                                    onUpdateLayer({
                                                        motion: { ...selectedLayer.motion, startScale: val }
                                                    })
                                                }
                                            />
                                            <NumberStepper
                                                label="結束倍率"
                                                value={selectedLayer.motion.endScale ?? 1.2}
                                                step={0.1}
                                                min={0.1}
                                                max={3}
                                                compact
                                                onChange={val =>
                                                    onUpdateLayer({
                                                        motion: { ...selectedLayer.motion, endScale: val }
                                                    })
                                                }
                                            />
                                        </div>
                                    )}

                                    <div className="flex flex-col gap-1">
                                        <div className="flex justify-between text-[11px] font-bold">
                                            <span className="text-gray-400">持續自轉速度</span>
                                            <span className="font-mono text-sky-300">
                                                {Math.round(selectedLayer.motion.spinSpeed ?? 0)}°/秒
                                            </span>
                                        </div>
                                        <input
                                            type="range"
                                            min={-540}
                                            max={540}
                                            step={15}
                                            value={selectedLayer.motion.spinSpeed ?? 0}
                                            onChange={e =>
                                                onUpdateLayer({
                                                    motion: { ...selectedLayer.motion, spinSpeed: Number(e.target.value) }
                                                })
                                            }
                                            className="w-full accent-sky-400 h-1.5 cursor-pointer"
                                        />
                                    </div>

                                    <div className="grid grid-cols-2 gap-1.5">
                                        <NumberStepper
                                            label="重複波次"
                                            value={selectedLayer.pattern.waves ?? 1}
                                            step={1}
                                            min={1}
                                            max={8}
                                            defaultValue={1}
                                            compact
                                            onChange={val =>
                                                onUpdateLayer({
                                                    pattern: { ...selectedLayer.pattern, waves: Math.round(val) }
                                                })
                                            }
                                        />
                                        <NumberStepper
                                            label="波次間隔 ms"
                                            value={selectedLayer.pattern.waveDelayMs ?? 350}
                                            step={50}
                                            min={50}
                                            max={3000}
                                            defaultValue={350}
                                            compact
                                            onChange={val =>
                                                onUpdateLayer({
                                                    pattern: { ...selectedLayer.pattern, waveDelayMs: Math.round(val) }
                                                })
                                            }
                                        />
                                    </div>

                                    <div className="flex flex-col gap-1">
                                        <div className="flex justify-between text-[11px] font-bold">
                                            <span className="text-gray-400">隨機散射偏差</span>
                                            <span className="font-mono text-gray-200">
                                                {(selectedLayer.pattern.scatterRadius ?? 0).toFixed(1)} 格
                                            </span>
                                        </div>
                                        <input
                                            type="range"
                                            min={0}
                                            max={3}
                                            step={0.2}
                                            value={selectedLayer.pattern.scatterRadius ?? 0}
                                            onChange={e =>
                                                onUpdateLayer({
                                                    pattern: {
                                                        ...selectedLayer.pattern,
                                                        scatterRadius: Number(e.target.value)
                                                    }
                                                })
                                            }
                                            className="w-full accent-[#bb99ff] h-1.5 cursor-pointer"
                                        />
                                    </div>
                                </div>
                            )}
                        </div>
                    </>
                )}

                {inspectorTab === "sound" && (
                    <div className="flex flex-col gap-3">
                        <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1 text-xs font-black text-white">
                                多重音效軌・{soundTracks.length}
                                <HelpTip
                                    title="多重音效軌"
                                    text="可為同一層特效疊加多段聲音，例如先播上膛聲、延遲 200ms 再播槍聲或爆炸聲。外部 MP3 請先推送到 GitHub 並在左側同步。"
                                />
                            </span>
                            <button
                                type="button"
                                onClick={handleAddSoundTrack}
                                className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-panel-active hover:brightness-110 text-[11px] font-black text-white outline-none"
                            >
                                <FaCirclePlus className="w-3 h-3" /> 新增音效
                            </button>
                        </div>

                        {soundTracks.length === 0 ? (
                            <div className="py-6 px-3 rounded-xl border border-dashed border-panel-inactive bg-panel-content/30 text-center flex flex-col items-center gap-2">
                                <FaMusic className="w-5 h-5 text-amber-300/60" />
                                <p className="text-[11px] text-gray-400 font-bold leading-relaxed">
                                    尚未設定音效。點擊右上角「新增音效」，或從左側「外部 → 音效」直接將音檔加入此圖層。
                                </p>
                            </div>
                        ) : (
                            <div className="flex flex-col gap-2.5">
                                {soundTracks.map((track, idx) => (
                                    <div
                                        key={track.id || idx}
                                        className="flex flex-col gap-2 p-2.5 rounded-xl bg-panel-content/80 border border-panel-inactive/80"
                                    >
                                        <div className="flex items-center justify-between gap-1">
                                            <span className="text-[11px] font-black text-amber-300">
                                                音效 #{idx + 1}
                                            </span>
                                            <div className="flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => handleTestSoundTrack(track)}
                                                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 text-[10px] font-bold outline-none"
                                                >
                                                    <FaPlay className="w-2 h-2" /> 試聽
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteTrack(idx)}
                                                    className="p-1 text-gray-400 hover:text-rose-400 outline-none"
                                                    title="刪除此音效軌"
                                                >
                                                    <FaTrash className="w-3 h-3" />
                                                </button>
                                            </div>
                                        </div>

                                        {externalSounds.length > 0 && (
                                            <StorySelect
                                                value={
                                                    externalSounds.some(s => s.url === track.url)
                                                        ? track.url
                                                        : ""
                                                }
                                                options={soundLibraryOptions}
                                                variant="subtle"
                                                onChange={val => {
                                                    if (val) handleUpdateTrack(idx, { url: val });
                                                }}
                                            />
                                        )}

                                        <input
                                            type="text"
                                            value={track.url}
                                            onChange={e => handleUpdateTrack(idx, { url: e.target.value })}
                                            placeholder="貼上音效網址或 /sounds/xxx.mp3"
                                            className="w-full bg-panel-base text-white text-[11px] font-mono rounded-lg px-2 py-1.5 outline-none border border-panel-inactive/70 focus:border-panel-active"
                                        />

                                        <div className="grid grid-cols-2 gap-1.5 items-end">
                                            <NumberStepper
                                                label="獨立延遲 ms"
                                                value={track.delay ?? 0}
                                                step={50}
                                                min={0}
                                                max={8000}
                                                defaultValue={0}
                                                compact
                                                onChange={val =>
                                                    handleUpdateTrack(idx, { delay: Math.round(val) })
                                                }
                                            />
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    handleUpdateTrack(idx, {
                                                        perInstance: !track.perInstance
                                                    })
                                                }
                                                className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border outline-none ${
                                                    track.perInstance
                                                        ? "bg-amber-500/20 border-amber-400 text-amber-300"
                                                        : "bg-panel-base border-transparent text-gray-400"
                                                }`}
                                            >
                                                每發連鎖重播
                                            </button>
                                        </div>

                                        <div className="flex items-center gap-2">
                                            <FaVolumeHigh className="w-3 h-3 text-gray-400 shrink-0" />
                                            <input
                                                type="range"
                                                min={0}
                                                max={1}
                                                step={0.05}
                                                value={track.volume ?? 0.45}
                                                onChange={e =>
                                                    handleUpdateTrack(idx, {
                                                        volume: Number(e.target.value)
                                                    })
                                                }
                                                className="flex-1 accent-amber-400 h-1.5 cursor-pointer"
                                            />
                                            <span className="text-[11px] font-mono font-bold text-gray-300 w-9 text-right">
                                                {Math.round((track.volume ?? 0.45) * 100)}%
                                            </span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        {/* Global Master Volume Calibration */}
                        <div className="mt-1 p-2.5 rounded-xl bg-panel-content/50 border border-panel-inactive/60 flex flex-col gap-1.5">
                            <div className="flex items-center justify-between">
                                <span className="flex items-center gap-1 text-[11px] font-bold text-gray-300">
                                    全域法術主音量
                                    <HelpTip
                                        title="全域主音量"
                                        text="統一縮放所有內建與外部法術音效的實際輸出響度，覺得原檔太大聲時可往左調低。"
                                    />
                                </span>
                                <span className="text-[11px] font-mono font-bold text-amber-300">
                                    {Math.round(masterVolume * 100)}%
                                </span>
                            </div>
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
                                className="w-full accent-amber-400 h-1.5 cursor-pointer"
                            />
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}