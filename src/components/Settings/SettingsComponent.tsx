// src/components/Settings/SettingsComponent.tsx
import { useCallback, useEffect, useRef, useState } from "react";
import OBR, { GridScale, isImage } from "@owlbear-rodeo/sdk";
import {
    FaCloudArrowUp,
    FaCrosshairs,
    FaDownload,
    FaFloppyDisk,
    FaGear,
    FaMinus,
    FaPlus,
    FaRotateLeft,
    FaTrash,
    FaUpload,
    FaUserShield,
    FaVolumeHigh
} from "react-icons/fa6";
import {
    getGlobalSettingsValue,
    getSettingsValue,
    GLOBAL_STORAGE_KEYS,
    GRID_UNIT_FACTORS,
    LOCAL_STORAGE_KEYS,
    setGlobalSettingsValue,
    setSettingsValue,
    SETTINGS_CHANNEL
} from "./settings";
import {
    collectFullEmbersBackup,
    EmbersBackupSummary,
    getEmbersBackupSummary,
    restoreFullEmbersBackup
} from "./fullBackup";
import { useOBR } from "../../react-obr/providers";
import { SimplifiedItem } from "../../types/misc";
import {
    downloadFileFromString,
    getMasterSoundVolume,
    loadJSONFile,
    playClickSound,
    setMasterSoundVolume
} from "../../utils";
import { StorySelect, StorySelectOption } from "../StoryManager/StoryDropdown";
import { storyStore } from "../StoryManager/store";
import { HelpTip } from "../WorkshopUI";

const SUMMON_RULE_OPTIONS: StorySelectOption[] = [
    { value: "caster", label: "由施法者擁有" },
    { value: "gm-only", label: "僅限遊戲主持者" }
];

function parseGridScale(raw: string): GridScale {
    const regexMatch = raw.match(/(\d*)(\.\d*)?([a-zA-Z]*)/);
    if (regexMatch) {
        const multiplier = parseFloat(regexMatch[1]);
        const digits = parseFloat(regexMatch[2]);
        const unit = regexMatch[3] || "";
        if (!isNaN(multiplier) && !isNaN(digits)) {
            return {
                raw,
                parsed: {
                    multiplier: multiplier + digits,
                    unit,
                    digits: regexMatch[2].length - 1
                }
            };
        }
        if (!isNaN(multiplier) && isNaN(digits)) {
            return { raw, parsed: { multiplier, unit, digits: 0 } };
        }
    }
    return { raw, parsed: { multiplier: 1, unit: "", digits: 0 } };
}

function tryComputeGridScaling(gridScale: GridScale | null) {
    if (gridScale == null) {
        return null;
    }
    const gridScaleFactor = gridScale.parsed.multiplier;
    const unitFactor = GRID_UNIT_FACTORS[gridScale.parsed.unit] ?? 1;
    return 5 / (gridScaleFactor * unitFactor);
}

function ToggleSwitch({
    checked,
    onChange
}: {
    checked: boolean;
    onChange: (next: boolean) => void;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            onClick={() => {
                playClickSound();
                onChange(!checked);
            }}
            className={`relative w-10 h-5 rounded-full transition-colors outline-none shrink-0 ${
                checked ? "bg-panel-active" : "bg-panel-base border border-panel-inactive"
            }`}
        >
            <span
                className={`block w-3.5 h-3.5 rounded-full bg-white shadow-sm transition-transform ${
                    checked ? "translate-x-5" : "translate-x-1"
                }`}
            />
        </button>
    );
}

export default function Settings() {
    const obr = useOBR();

    const [masterVolume, setMasterVolume] = useState<number>(() => getMasterSoundVolume());
    const [gridScalingFactor, setGridScalingFactor] = useState<number | null>(null);
    const [keepTargets, setKeepTargets] = useState<boolean>(false);
    const [lightweightTarget, setLightweightTarget] = useState<boolean>(false);
    const [defaultCaster, setDefaultCaster] = useState<SimplifiedItem[]>([]);
    const [gridScale, setGridScale] = useState<GridScale | null>(null);

    const [playersCastSpells, setPlayersCastSpells] = useState<boolean>(true);
    const [summonedEntities, setSummonedEntities] = useState<string>("caster");
    const [statusNote, setStatusNote] = useState<string | null>(null);

    const [includeStory, setIncludeStory] = useState<boolean>(true);
    const [includeSpellbook, setIncludeSpellbook] = useState<boolean>(true);
    const [includeCustomSpells, setIncludeCustomSpells] = useState<boolean>(true);
    const [includeSettings, setIncludeSettings] = useState<boolean>(true);
    const [backupRestoreMode, setBackupRestoreMode] = useState<"merge" | "overwrite">("overwrite");
    const [backupSummary, setBackupSummary] = useState<EmbersBackupSummary>(() =>
        getEmbersBackupSummary()
    );
    const fullBackupInputRef = useRef<HTMLInputElement | null>(null);

    const flashNote = (msg: string) => {
        setStatusNote(msg);
        window.setTimeout(() => {
            setStatusNote(prev => (prev === msg ? null : prev));
        }, 2000);
    };

    const reloadSettings = useCallback(() => {
        const storedScale = getSettingsValue(LOCAL_STORAGE_KEYS.GRID_SCALING_FACTOR);
        setGridScalingFactor(typeof storedScale === "number" && storedScale > 0 ? storedScale : null);
        setKeepTargets(Boolean(getSettingsValue(LOCAL_STORAGE_KEYS.KEEP_SELECTED_TARGETS)));
        setLightweightTarget(Boolean(getSettingsValue(LOCAL_STORAGE_KEYS.LIGHTWEIGHT_TARGET_MARKER)));
        const storedCaster = getSettingsValue(LOCAL_STORAGE_KEYS.DEFAULT_CASTER);
        setDefaultCaster(Array.isArray(storedCaster) ? storedCaster : []);
        setMasterVolume(getMasterSoundVolume());
    }, []);

    useEffect(() => {
        reloadSettings();
        storyStore
            .ensureReady("ui")
            .then(() => setBackupSummary(getEmbersBackupSummary()))
            .catch(() => {});
    }, [reloadSettings]);

    useEffect(() => {
        if (!obr.ready || !obr.sceneReady) return;
        getGlobalSettingsValue(GLOBAL_STORAGE_KEYS.PLAYERS_CAN_CAST_SPELLS).then(val =>
            setPlayersCastSpells(Boolean(val))
        );
        getGlobalSettingsValue(GLOBAL_STORAGE_KEYS.SUMMONED_ENTITIES_RULE).then(val =>
            setSummonedEntities(typeof val === "string" ? val : "caster")
        );
    }, [obr.ready, obr.sceneReady]);

    useEffect(() => {
        if (!obr.ready || !obr.sceneReady) return;
        const unsubGrid = OBR.scene.grid.onChange(grid => {
            setGridScale(parseGridScale(grid.scale));
        });
        OBR.scene.grid.getScale().then(scale => setGridScale(scale));
        return unsubGrid;
    }, [obr.ready, obr.sceneReady]);

    useEffect(() => {
        if (!obr.ready || !obr.sceneReady) return;
        return OBR.broadcast.onMessage(SETTINGS_CHANNEL, () => {
            reloadSettings();
        });
    }, [obr.ready, obr.sceneReady, reloadSettings]);

    const handleVolumeChange = (raw: number) => {
        const next = setMasterSoundVolume(raw);
        setMasterVolume(next);
    };

    const handleGridScaleChange = (next: number | null) => {
        if (next == null || !Number.isFinite(next) || next <= 0) {
            setGridScalingFactor(null);
            setSettingsValue(LOCAL_STORAGE_KEYS.GRID_SCALING_FACTOR, null);
            return;
        }
        const clamped = Number(Math.max(0.2, Math.min(5, next)).toFixed(1));
        setGridScalingFactor(clamped);
        setSettingsValue(LOCAL_STORAGE_KEYS.GRID_SCALING_FACTOR, clamped);
    };

    const handleKeepTargetsChange = (next: boolean) => {
        setKeepTargets(next);
        setSettingsValue(LOCAL_STORAGE_KEYS.KEEP_SELECTED_TARGETS, next);
    };

    const handleLightweightTargetChange = (next: boolean) => {
        setLightweightTarget(next);
        setSettingsValue(LOCAL_STORAGE_KEYS.LIGHTWEIGHT_TARGET_MARKER, next);
        flashNote(next ? "已切換為輕量向量準心（零影片解碼）" : "已切換回動態法陣目標標記");
    };

    const handleSetCasterFromSelection = async () => {
        playClickSound();
        const itemIDs = await OBR.player.getSelection();
        if (!itemIDs || itemIDs.length === 0) {
            flashNote("請先在地圖上點選一顆角色棋子");
            return;
        }
        const items = await OBR.scene.items.getItems(itemIDs);
        const images = items.filter(item => isImage(item));
        if (images.length === 0) {
            flashNote("目前選取的物件不是圖片棋子");
            return;
        }
        const simplified = images.map(selected => ({ ...selected, type: "CHARACTER" })) as unknown as SimplifiedItem[];
        setDefaultCaster(simplified);
        setSettingsValue(LOCAL_STORAGE_KEYS.DEFAULT_CASTER, simplified);
        flashNote(`已設為預設施法者：${images.map(i => i.name).join("、")}`);
    };

    const handlePickCasterAsset = async () => {
        playClickSound();
        try {
            const selection = await OBR.assets.downloadImages(true);
            if (selection.length > 0) {
                const simplified = selection as unknown as SimplifiedItem[];
                setDefaultCaster(simplified);
                setSettingsValue(LOCAL_STORAGE_KEYS.DEFAULT_CASTER, simplified);
                flashNote("已更新預設施法者圖片");
            }
        } catch {
            // Cancelled picker
        }
    };

    const handleClearCaster = () => {
        playClickSound();
        setDefaultCaster([]);
        setSettingsValue(LOCAL_STORAGE_KEYS.DEFAULT_CASTER, []);
        flashNote("已清除預設施法者");
    };

    const handlePlayersCastChange = (next: boolean) => {
        setPlayersCastSpells(next);
        setGlobalSettingsValue(GLOBAL_STORAGE_KEYS.PLAYERS_CAN_CAST_SPELLS, next);
    };

    const handleSummonRuleChange = (next: string) => {
        setSummonedEntities(next);
        setGlobalSettingsValue(GLOBAL_STORAGE_KEYS.SUMMONED_ENTITIES_RULE, next);
    };
    const handleExportFullProject = async () => {
        if (!includeStory && !includeSpellbook && !includeCustomSpells && !includeSettings) {
            flashNote("請至少勾選一項備份項目");
            return;
        }
        playClickSound();
        const payload = await collectFullEmbersBackup({
            includeStory,
            includeSpellbook,
            includeCustomSpells,
            includeSettings
        });
        const dateStr = new Date().toISOString().split("T")[0];
        downloadFileFromString(
            JSON.stringify(payload, null, 2),
            `embers_full_backup_${dateStr}.json`
        );
        setBackupSummary(getEmbersBackupSummary());
        flashNote("完整專案備份已下載");
    };

    const handleImportFullProject = (e: React.ChangeEvent<HTMLInputElement>) => {
        loadJSONFile(e, async json => {
            try {
                const parts = await restoreFullEmbersBackup(
                    json,
                    {
                        includeStory,
                        includeSpellbook,
                        includeCustomSpells,
                        includeSettings
                    },
                    backupRestoreMode,
                    obr.player?.role === "GM"
                );
                reloadSettings();
                if (obr.ready && obr.sceneReady) {
                    getGlobalSettingsValue(GLOBAL_STORAGE_KEYS.PLAYERS_CAN_CAST_SPELLS).then(val =>
                        setPlayersCastSpells(Boolean(val))
                    );
                    getGlobalSettingsValue(GLOBAL_STORAGE_KEYS.SUMMONED_ENTITIES_RULE).then(val =>
                        setSummonedEntities(typeof val === "string" ? val : "caster")
                    );
                }
                setBackupSummary(getEmbersBackupSummary());
                if (parts.length > 0) {
                    flashNote(`已還原：${parts.join("、")}`);
                } else {
                    flashNote("備份檔內無符合已勾選項目的資料");
                }
            } catch {
                flashNote("全備份匯入失敗，請確認檔案格式");
            }
        });
    };
    const autoScaleValue = Number((tryComputeGridScaling(gridScale) ?? 1).toFixed(2));
    const displayScaleValue = gridScalingFactor ?? autoScaleValue;

    return (
        <div className="flex flex-col gap-4 text-white font-sans select-none">
            <div className="flex items-center justify-between pb-2 border-b border-panel-inactive">
                <div className="flex items-center gap-2">
                    <FaGear className="w-4 h-4 text-[#bb99ff]" />
                    <h3 className="text-sm font-black text-white">系統設定</h3>
                </div>
                {statusNote && (
                    <span className="text-[11px] font-bold text-emerald-300 truncate max-w-[190px]">
                        {statusNote}
                    </span>
                )}
            </div>

            {/* Personal Local Settings */}
            <div className="flex flex-col gap-2.5">
                <span className="text-[11px] font-black tracking-wide text-gray-400">
                    個人偏好設定
                </span>

                {/* Master Sound Volume */}
                <div className="p-3 rounded-xl bg-panel-base border border-panel-inactive/70 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                            <FaVolumeHigh className="w-3.5 h-3.5 text-amber-300" />
                            全域法術主音量
                            <HelpTip
                                title="全域法術主音量"
                                text="控制所有內建與外部法術音效的整體音量倍率，預設 35% 可避免原檔響度過大刺耳。"
                            />
                        </span>
                        <div className="flex items-center gap-1.5">
                            <span className="text-xs font-mono font-bold text-amber-300">
                                {Math.round(masterVolume * 100)}%
                            </span>
                            {Math.abs(masterVolume - 0.35) > 0.01 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        handleVolumeChange(0.35);
                                    }}
                                    title="恢復預設 35%"
                                    className="text-gray-400 hover:text-white outline-none"
                                >
                                    <FaRotateLeft className="w-3 h-3" />
                                </button>
                            )}
                        </div>
                    </div>
                    <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={masterVolume}
                        onChange={e => handleVolumeChange(Number(e.target.value))}
                        className="w-full accent-amber-400 h-1.5 cursor-pointer"
                    />
                </div>

                {/* Default Caster Token */}
                <div className="p-3 rounded-xl bg-panel-base border border-panel-inactive/70 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                            預設施法者
                            <HelpTip
                                title="預設施法者"
                                text="設定後，施放投射物或扇形法術時只需點選目標，系統會自動把這顆棋子當作起點。"
                            />
                        </span>
                        {defaultCaster.length > 0 && (
                            <button
                                type="button"
                                onClick={handleClearCaster}
                                className="flex items-center gap-1 text-[11px] font-bold text-gray-400 hover:text-rose-400 outline-none"
                            >
                                <FaTrash className="w-2.5 h-2.5" /> 清除
                            </button>
                        )}
                    </div>

                    <div className="text-[11px] text-gray-300 font-bold truncate px-2 py-1.5 rounded-lg bg-panel-content border border-white/5">
                        {defaultCaster.length === 0
                            ? "尚未設定，施法時需自行點選起點與終點"
                            : defaultCaster.map(img => img.name).join("、")}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                        <button
                            type="button"
                            onClick={handleSetCasterFromSelection}
                            className="flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-panel-content hover:bg-panel-inactive border border-panel-inactive/70 text-[11px] font-bold text-sky-300 outline-none transition-colors"
                        >
                            <FaCrosshairs className="w-3 h-3" /> 套用目前選取
                        </button>
                        <button
                            type="button"
                            onClick={handlePickCasterAsset}
                            className="flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-panel-content hover:bg-panel-inactive border border-panel-inactive/70 text-[11px] font-bold text-[#d8b4fe] outline-none transition-colors"
                        >
                            <FaCloudArrowUp className="w-3 h-3" /> 從圖庫選取
                        </button>
                    </div>
                </div>

                {/* Grid Scaling Factor */}
                <div className="p-3 rounded-xl bg-panel-base border border-panel-inactive/70 flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                            範圍縮放倍率
                            <HelpTip
                                title="範圍縮放倍率"
                                text="調整所有範圍型法術的整體尺寸倍率。未手動修改時會自動依地圖格線比例計算。"
                            />
                        </span>
                        <span className="text-[10px] text-gray-400 font-bold">
                            {gridScalingFactor == null ? `自動比例・${autoScaleValue}x` : "已套用自訂倍率"}
                        </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        {gridScalingFactor != null && (
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    handleGridScaleChange(null);
                                }}
                                title="恢復自動計算"
                                className="p-1.5 rounded-lg text-gray-400 hover:text-[#bb99ff] outline-none"
                            >
                                <FaRotateLeft className="w-3 h-3" />
                            </button>
                        )}
                        <div className="flex items-center rounded-lg bg-panel-content border border-panel-inactive overflow-hidden">
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    handleGridScaleChange(displayScaleValue - 0.1);
                                }}
                                className="px-2 py-1.5 text-gray-400 hover:text-white hover:bg-white/10 outline-none"
                            >
                                <FaMinus className="w-2.5 h-2.5" />
                            </button>
                            <span className="w-11 text-center text-xs font-mono font-bold text-white">
                                {displayScaleValue.toFixed(1)}
                            </span>
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    handleGridScaleChange(displayScaleValue + 0.1);
                                }}
                                className="px-2 py-1.5 text-gray-400 hover:text-white hover:bg-white/10 outline-none"
                            >
                                <FaPlus className="w-2.5 h-2.5" />
                            </button>
                        </div>
                    </div>
                </div>

                {/* Keep Selected Targets */}
                <div className="p-3 rounded-xl bg-panel-base border border-panel-inactive/70 flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="text-xs font-bold text-white">切換工具保留目標標記</span>
                        <span className="text-[10px] text-gray-400 leading-relaxed">
                            建議保持關閉，可避免切回施法工具時誤觸舊目標造成重複施放。
                        </span>
                    </div>
                    <ToggleSwitch checked={keepTargets} onChange={handleKeepTargetsChange} />
                </div>

                {/* Lightweight Vector Target Marker */}
                <div className="p-3 rounded-xl bg-panel-base border border-panel-inactive/70 flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="text-xs font-bold text-white">輕量目標準心（效能模式）</span>
                        <span className="text-[10px] text-gray-400 leading-relaxed">
                            開啟後選取棋子改用零解碼延遲的向量準心，適合中低階裝置或大量多目標施法。
                        </span>
                    </div>
                    <ToggleSwitch checked={lightweightTarget} onChange={handleLightweightTargetChange} />
                </div>
            </div>

            {/* GM Scene Settings */}
            {obr.player?.role === "GM" && (
                <div className="flex flex-col gap-2.5 pt-2 border-t border-panel-inactive">
                    <span className="flex items-center gap-1.5 text-[11px] font-black tracking-wide text-gray-400">
                        <FaUserShield className="w-3 h-3 text-[#bb99ff]" />
                        遊戲主持者房間設定
                    </span>

                    <div className="p-3 rounded-xl bg-panel-base border border-panel-inactive/70 flex items-center justify-between gap-3">
                        <div className="flex flex-col gap-0.5 min-w-0">
                            <span className="text-xs font-bold text-white">允許玩家透過角色卡施法</span>
                            <span className="text-[10px] text-gray-400">
                                關閉後僅有遊戲主持者能觸發場上法術特效。
                            </span>
                        </div>
                        <ToggleSwitch checked={playersCastSpells} onChange={handlePlayersCastChange} />
                    </div>

                    <div className="p-3 rounded-xl bg-panel-base border border-panel-inactive/70 flex flex-col gap-1.5">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                            常駐法術與召喚物歸屬
                            <HelpTip
                                title="召喚物歸屬規則"
                                text="決定施放常駐光環或召喚物時由哪一方寫入地圖物件，預設由施法者負責寫入。"
                            />
                        </span>
                        <StorySelect
                            value={summonedEntities}
                            options={SUMMON_RULE_OPTIONS}
                            variant="subtle"
                            onChange={handleSummonRuleChange}
                        />
                    </div>
                </div>
            )}
            
        {/* Full Project Backup & Restore Center */}
            <div className="flex flex-col gap-2.5 pt-2 border-t border-panel-inactive">
                <input
                    ref={fullBackupInputRef}
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={handleImportFullProject}
                />
                <span className="flex items-center gap-1.5 text-[11px] font-black tracking-wide text-gray-400">
                    <FaFloppyDisk className="w-3 h-3 text-emerald-300" />
                    全專案統一備份與還原
                </span>

                <div className="p-3 rounded-xl bg-panel-base border border-panel-inactive/70 flex flex-col gap-2">
                    <div className="grid grid-cols-2 gap-1.5">
                        {obr.player?.role === "GM" && (
                            <label className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-panel-content border border-white/5 cursor-pointer text-[11px] font-bold">
                                <input
                                    type="checkbox"
                                    checked={includeStory}
                                    onChange={e => setIncludeStory(e.target.checked)}
                                    className="accent-[#bb99ff]"
                                />
                                <span className="truncate">
                                    故事商店 ({backupSummary.shopCount}店/{backupSummary.lootCount}區)
                                </span>
                            </label>
                        )}
                        <label className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-panel-content border border-white/5 cursor-pointer text-[11px] font-bold">
                            <input
                                type="checkbox"
                                checked={includeSpellbook}
                                onChange={e => setIncludeSpellbook(e.target.checked)}
                                className="accent-[#bb99ff]"
                            />
                            <span className="truncate">
                                法術書 ({backupSummary.spellbookGroupCount}組)
                            </span>
                        </label>
                        {obr.player?.role === "GM" && (
                            <label className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-panel-content border border-white/5 cursor-pointer text-[11px] font-bold">
                                <input
                                    type="checkbox"
                                    checked={includeCustomSpells}
                                    onChange={e => setIncludeCustomSpells(e.target.checked)}
                                    className="accent-[#bb99ff]"
                                />
                                <span className="truncate">
                                    自訂法術與素材 ({backupSummary.customSpellCount}項)
                                </span>
                            </label>
                        )}
                        <label className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-panel-content border border-white/5 cursor-pointer text-[11px] font-bold">
                            <input
                                type="checkbox"
                                checked={includeSettings}
                                onChange={e => setIncludeSettings(e.target.checked)}
                                className="accent-[#bb99ff]"
                            />
                            <span className="truncate">系統與細微設定</span>
                        </label>
                    </div>

                    <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-panel-content border border-white/5">
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setBackupRestoreMode("merge");
                            }}
                            className={`py-1 rounded-md text-[11px] font-bold transition-colors outline-none ${
                                backupRestoreMode === "merge"
                                    ? "bg-emerald-600 text-white"
                                    : "text-gray-400 hover:text-white"
                            }`}
                        >
                            還原模式：合併保留
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setBackupRestoreMode("overwrite");
                            }}
                            className={`py-1 rounded-md text-[11px] font-bold transition-colors outline-none ${
                                backupRestoreMode === "overwrite"
                                    ? "bg-rose-600 text-white"
                                    : "text-gray-400 hover:text-white"
                            }`}
                        >
                            還原模式：完全覆蓋
                        </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                        <button
                            type="button"
                            onClick={handleExportFullProject}
                            className="flex items-center justify-center gap-1.5 py-2 rounded-full bg-panel-active hover:brightness-110 text-xs font-black text-white outline-none transition-all"
                        >
                            <FaDownload className="w-3 h-3" /> 匯出全備份
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                fullBackupInputRef.current?.click();
                            }}
                            className="flex items-center justify-center gap-1.5 py-2 rounded-full bg-panel-content hover:bg-panel-inactive border border-panel-inactive text-xs font-black text-white outline-none transition-colors"
                        >
                            <FaUpload className="w-3 h-3" /> 匯入還原
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}