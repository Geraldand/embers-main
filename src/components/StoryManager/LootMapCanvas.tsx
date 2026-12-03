// src/components/StoryManager/LootMapCanvas.tsx
import { useState, useRef, useEffect, useId } from "react";
import {
    FaBoxOpen,
    FaSkull,
    FaDoorOpen,
    FaBookOpen,
    FaGem,
    FaCompass,
    FaStar,
    FaLocationDot,
    FaExpand,
    FaXmark,
    FaMagnifyingGlassPlus,
    FaMagnifyingGlassMinus,
    FaArrowsRotate,
    FaEye,
    FaEyeSlash,
    FaPencil,
    FaTrash,
    FaCirclePlus,
    FaCaretDown,
    FaCaretUp,
    FaMap,
    FaCloud
} from "react-icons/fa6";
import { LootMapPin, LootItem } from "./types";
import { playClickSound } from "../../utils";

export function LootPinIcon({ iconKey, className = "w-3.5 h-3.5" }: { iconKey?: string; className?: string }) {
    switch (iconKey) {
        case "chest":
            return <FaBoxOpen className={className} />;
        case "skull":
            return <FaSkull className={className} />;
        case "door":
            return <FaDoorOpen className={className} />;
        case "book":
            return <FaBookOpen className={className} />;
        case "gem":
            return <FaGem className={className} />;
        case "camp":
            return <FaCompass className={className} />;
        case "star":
            return <FaStar className={className} />;
        case "pin":
        default:
            return <FaLocationDot className={className} />;
    }
}

interface LootMapCanvasProps {
    regionName: string;
    mapImageUrl: string;
    pins: LootMapPin[];
    items: LootItem[];
    selectedPinId: string | null;
    isGM: boolean;
    fogEnabled: boolean;
    newlyRevealedPinIds: Set<string>;
    isCollapsed: boolean;
    onToggleCollapse: () => void;
    onToggleFog?: () => void;
    onSelectPin: (pinId: string | null) => void;
    onAddPin?: (x: number, y: number) => void;
    onMovePin?: (pinId: string, x: number, y: number) => void;
    onToggleRevealPin?: (pinId: string) => void;
    onEditPin?: (pin: LootMapPin) => void;
    onDeletePin?: (pinId: string) => void;
}

export default function LootMapCanvas({
    regionName,
    mapImageUrl,
    pins,
    items,
    selectedPinId,
    isGM,
    fogEnabled,
    newlyRevealedPinIds,
    isCollapsed,
    onToggleCollapse,
    onToggleFog,
    onSelectPin,
    onAddPin,
    onMovePin,
    onToggleRevealPin,
    onEditPin,
    onDeletePin
}: LootMapCanvasProps) {
    const rawUid = useId().replace(/:/g, "");
    const [placingMode, setPlacingMode] = useState(false);
    const [fullscreenOpen, setFullscreenOpen] = useState(false);
    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [confirmDeletePinId, setConfirmDeletePinId] = useState<string | null>(null);
    const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 1000, h: 1000 });

    const [draggingPin, setDraggingPin] = useState<{ id: string; x: number; y: number } | null>(null);
    const dragInfoRef = useRef<{
        pinId: string;
        rect: DOMRect;
        startClientX: number;
        startClientY: number;
        moved: boolean;
    } | null>(null);

    const [isPanning, setIsPanning] = useState(false);
    const panStartRef = useRef<{ clientX: number; clientY: number; origX: number; origY: number } | null>(null);
    const panLiveRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
    const panMovedRef = useRef<boolean>(false);

    const embeddedStageRef = useRef<HTMLDivElement | null>(null);
    const fullStageRef = useRef<HTMLDivElement | null>(null);

    const revealedPins = pins.filter(p => p.isRevealed);
    const visiblePins = isGM ? pins : revealedPins;
    const selectedPin = visiblePins.find(p => p.id === selectedPinId) || null;
    const hasFreshReveal = newlyRevealedPinIds.size > 0;

    useEffect(() => {
        if (!fullscreenOpen) {
            setZoom(1);
            setPan({ x: 0, y: 0 });
            panLiveRef.current = { x: 0, y: 0 };
            panMovedRef.current = false;
        }
    }, [fullscreenOpen]);

    useEffect(() => {
        if (!fullscreenOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.stopPropagation();
                setFullscreenOpen(false);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [fullscreenOpen]);

    const getVisibleItemCountForPin = (pinId: string) => {
        return items.filter(i => i.pinId === pinId && (isGM || i.isRevealed)).length;
    };

    const clampPercent = (val: number) => Math.max(2, Math.min(98, Number(val.toFixed(1))));

    const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
        const img = e.currentTarget;
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
        }
    };

    const handleMapClick = (e: React.MouseEvent<HTMLDivElement>) => {
        if (panMovedRef.current) {
            panMovedRef.current = false;
            return;
        }
        if (isGM && placingMode && onAddPin) {
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return;
            const x = clampPercent(((e.clientX - rect.left) / rect.width) * 100);
            const y = clampPercent(((e.clientY - rect.top) / rect.height) * 100);
            setPlacingMode(false);
            onAddPin(x, y);
            return;
        }
        if (selectedPinId) {
            playClickSound();
            onSelectPin(null);
        }
    };

    const handlePinPointerDown = (
        e: React.PointerEvent<HTMLButtonElement>,
        pin: LootMapPin,
        stageEl: HTMLDivElement | null
    ) => {
        e.stopPropagation();
        if (!isGM || !onMovePin || !stageEl) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const rect = stageEl.getBoundingClientRect();
        dragInfoRef.current = {
            pinId: pin.id,
            rect,
            startClientX: e.clientX,
            startClientY: e.clientY,
            moved: false
        };
    };

    const handlePinPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
        const info = dragInfoRef.current;
        if (!info) return;
        const dist = Math.hypot(e.clientX - info.startClientX, e.clientY - info.startClientY);
        if (dist > 4) info.moved = true;
        if (!info.moved) return;

        const x = clampPercent(((e.clientX - info.rect.left) / info.rect.width) * 100);
        const y = clampPercent(((e.clientY - info.rect.top) / info.rect.height) * 100);
        setDraggingPin({ id: info.pinId, x, y });
    };

    const handlePinPointerUp = (e: React.PointerEvent<HTMLButtonElement>, pin: LootMapPin) => {
        const info = dragInfoRef.current;
        dragInfoRef.current = null;
        try {
            e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
            // Ignore capture release error
        }

        if (info && info.moved && draggingPin && onMovePin) {
            onMovePin(pin.id, draggingPin.x, draggingPin.y);
            setDraggingPin(null);
            return;
        }
        setDraggingPin(null);
        playClickSound();
        onSelectPin(pin.id);
    };

    // Render opaque circular fog mask aligned to the natural image aspect ratio
    const renderFogOverlay = (suffix: string) => {
        if (!fogEnabled) return null;
        const vw = 1000;
        const vh = imgSize.w > 0 ? Math.max(100, Math.round((1000 * imgSize.h) / imgSize.w)) : 1000;
        const baseUnit = Math.min(vw, vh);
        const maskId = `fog-mask-${rawUid}-${suffix}`;
        const gradId = `fog-grad-${rawUid}-${suffix}`;
        const bleed = 24;

        const gmGuidePins = isGM
            ? pins.filter(p => p.isRevealed || p.id === selectedPinId)
            : [];

        return (
            <>
                <svg
                    viewBox={`0 0 ${vw} ${vh}`}
                    preserveAspectRatio="none"
                    style={{ overflow: "visible" }}
                    className="absolute inset-0 w-full h-full pointer-events-none z-[5]"
                >
                    <defs>
                        <radialGradient id={gradId}>
                            <stop offset="0%" stopColor="black" stopOpacity="1" />
                            <stop offset="50%" stopColor="black" stopOpacity="1" />
                            <stop offset="66%" stopColor="black" stopOpacity="0.88" />
                            <stop offset="80%" stopColor="black" stopOpacity="0.48" />
                            <stop offset="92%" stopColor="black" stopOpacity="0.12" />
                            <stop offset="100%" stopColor="black" stopOpacity="0" />
                        </radialGradient>
                        <mask
                            id={maskId}
                            maskUnits="userSpaceOnUse"
                            x={-bleed}
                            y={-bleed}
                            width={vw + bleed * 2}
                            height={vh + bleed * 2}
                        >
                            <rect
                                x={-bleed}
                                y={-bleed}
                                width={vw + bleed * 2}
                                height={vh + bleed * 2}
                                fill="white"
                            />
                            {revealedPins.map(pin => {
                                const isDragging = draggingPin?.id === pin.id;
                                const px = isDragging ? draggingPin.x : pin.x;
                                const py = isDragging ? draggingPin.y : pin.y;
                                const cx = (px / 100) * vw;
                                const cy = (py / 100) * vh;
                                const r = ((pin.revealRadius ?? 14) / 100) * baseUnit;
                                return (
                                    <circle
                                        key={pin.id}
                                        cx={cx}
                                        cy={cy}
                                        r={r}
                                        fill={`url(#${gradId})`}
                                    />
                                );
                            })}
                        </mask>
                    </defs>

                    <rect
                        x={-bleed}
                        y={-bleed}
                        width={vw + bleed * 2}
                        height={vh + bleed * 2}
                        fill={isGM ? "#0e111d" : "#080a12"}
                        fillOpacity={isGM ? 0.54 : 1}
                        mask={`url(#${maskId})`}
                    />

                    {gmGuidePins.map(pin => {
                        const isDragging = draggingPin?.id === pin.id;
                        const px = isDragging ? draggingPin.x : pin.x;
                        const py = isDragging ? draggingPin.y : pin.y;
                        const cx = (px / 100) * vw;
                        const cy = (py / 100) * vh;
                        const r = ((pin.revealRadius ?? 14) / 100) * baseUnit;
                        const isSelected = selectedPinId === pin.id;
                        return (
                            <circle
                                key={`ring-${pin.id}`}
                                cx={cx}
                                cy={cy}
                                r={r}
                                fill="none"
                                stroke={pin.color || "#bb99ff"}
                                strokeOpacity={isSelected ? 0.85 : 0.42}
                                strokeWidth={isSelected ? 4 : 2.5}
                                strokeDasharray={pin.isRevealed ? "10 8" : "5 8"}
                            />
                        );
                    })}
                </svg>

                {!isGM && revealedPins.length === 0 && (
                    <div className="absolute inset-0 z-[8] flex items-center justify-center pointer-events-none px-4 text-center">
                        <span className="px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold text-gray-300">
                            尚未揭露任何探索區域
                        </span>
                    </div>
                )}
            </>
        );
    };

    const renderPinsOnStage = (stageRef: React.RefObject<HTMLDivElement | null>, isLarge: boolean) => {
        return visiblePins.map(pin => {
            const isSelected = selectedPinId === pin.id;
            const isFresh = newlyRevealedPinIds.has(pin.id);
            const isDragging = draggingPin?.id === pin.id;
            const px = isDragging ? draggingPin.x : pin.x;
            const py = isDragging ? draggingPin.y : pin.y;
            const accent = pin.color || "#bb99ff";
            const itemCount = getVisibleItemCountForPin(pin.id);

            return (
                <button
                    key={pin.id}
                    type="button"
                    onPointerDown={(e) => handlePinPointerDown(e, pin, stageRef.current)}
                    onPointerMove={handlePinPointerMove}
                    onPointerUp={(e) => handlePinPointerUp(e, pin)}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (!isGM) {
                            playClickSound();
                            onSelectPin(pin.id);
                        }
                    }}
                    style={{
                        left: `${px}%`,
                        top: `${py}%`,
                        transform: "translate(-50%, -50%)"
                    }}
                    title={`${pin.name}・${itemCount} 件戰利品`}
                    className={`group/pin absolute z-10 outline-none select-none touch-none ${
                        isGM ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                    } ${isFresh ? "loot-pin-reveal-pop" : ""}`}
                >
                    {(isFresh || isSelected) && (
                        <span
                            style={{ borderColor: accent, backgroundColor: `${accent}33` }}
                            className={`absolute inset-0 rounded-full border-2 pointer-events-none ${
                                isFresh ? "loot-pin-ripple" : ""
                            }`}
                        />
                    )}

                    <span
                        style={{
                            backgroundColor: isSelected ? accent : "#1c2033",
                            borderColor: accent,
                            color: isSelected ? "#0f172a" : accent,
                            boxShadow: isFresh || isSelected ? `0 0 14px ${accent}bb` : "0 4px 12px rgba(0,0,0,0.65)"
                        }}
                        className={`relative flex items-center justify-center rounded-full border-2 transition-transform duration-150 ${
                            isLarge ? "w-8 h-8" : "w-6 h-6"
                        } ${isSelected ? "scale-110" : "group-hover/pin:scale-110"} ${
                            !pin.isRevealed ? "opacity-55 border-dashed" : ""
                        }`}
                    >
                        <LootPinIcon iconKey={pin.iconKey} className={isLarge ? "w-3.5 h-3.5" : "w-2.5 h-2.5"} />
                        {itemCount > 0 && (
                            <span
                                style={{ backgroundColor: accent }}
                                className="absolute -top-1.5 -right-1.5 min-w-[15px] h-[15px] px-0.5 rounded-full text-[9px] font-black text-slate-950 flex items-center justify-center shadow"
                            >
                                {itemCount}
                            </span>
                        )}
                    </span>

                    <span
                        className={`absolute left-1/2 -translate-x-1/2 top-[calc(100%+3px)] px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-bold text-white whitespace-nowrap pointer-events-none transition-opacity shadow ${
                            isSelected || isFresh || isLarge
                                ? "opacity-100"
                                : "opacity-0 group-hover/pin:opacity-100"
                        }`}
                    >
                        {pin.name}
                    </span>
                </button>
            );
        });
    };

    return (
        <>
            {/* Compact Embedded Map Container */}
            <div
                className={`mb-2 rounded-xl border overflow-hidden shrink-0 transition-all ${
                    hasFreshReveal
                        ? "border-amber-400/75 shadow-[0_0_14px_rgba(251,191,36,0.28)] bg-black/35"
                        : "border-current/15 bg-black/25"
                }`}
            >
                <div className="px-2.5 py-1 flex items-center justify-between gap-2 bg-black/25 border-b border-current/10">
                    <div className="flex items-center gap-2 min-w-0">
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                onToggleCollapse();
                            }}
                            className="flex items-center gap-1.5 text-xs font-black outline-none hover:opacity-100 opacity-90"
                        >
                            <FaMap className="w-3 h-3 text-sky-400 shrink-0" />
                            <span className="truncate">探索地圖</span>
                            {isCollapsed ? (
                                <FaCaretDown className="w-3 h-3 opacity-70" />
                            ) : (
                                <FaCaretUp className="w-3 h-3 opacity-70" />
                            )}
                        </button>

                        {hasFreshReveal && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black animate-pulse shrink-0">
                                發現新區域
                            </span>
                        )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                        {isGM && onToggleFog && (
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    onToggleFog();
                                }}
                                title={fogEnabled ? "迷霧模式開啟中：僅揭露已公開標記周圍" : "全圖模式：玩家可看見完整地圖"}
                                className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold transition-colors outline-none ${
                                    fogEnabled
                                        ? "bg-panel-active/35 text-[#e9d5ff] border border-panel-active/60"
                                        : "bg-white/10 hover:bg-white/20 text-gray-300"
                                }`}
                            >
                                <FaCloud className="w-2.5 h-2.5" />
                                <span>{fogEnabled ? "迷霧中" : "全圖"}</span>
                            </button>
                        )}

                        {isGM && !isCollapsed && (
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setPlacingMode(prev => !prev);
                                }}
                                className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold transition-colors outline-none ${
                                    placingMode
                                        ? "bg-amber-400 text-slate-950"
                                        : "bg-white/10 hover:bg-white/20 text-gray-200"
                                }`}
                                title="點擊地圖任意處新增探索標記"
                            >
                                <FaCirclePlus className="w-3 h-3" />
                                <span>{placingMode ? "點擊地圖放置" : "新增標記"}</span>
                            </button>
                        )}

                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setFullscreenOpen(true);
                            }}
                            title="放大檢視探索地圖"
                            className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold transition-colors outline-none ${
                                hasFreshReveal
                                    ? "bg-amber-400/25 text-amber-300 hover:bg-amber-400 hover:text-slate-950"
                                    : "bg-white/10 hover:bg-white/20 text-gray-200"
                            }`}
                        >
                            <FaExpand className="w-2.5 h-2.5" />
                            <span>放大</span>
                        </button>
                    </div>
                </div>

                {!isCollapsed && (
                    <div className="relative w-full h-[126px] sm:h-[144px] bg-black/50 flex items-center justify-center overflow-hidden p-1.5">
                        <div
                            ref={embeddedStageRef}
                            onClick={handleMapClick}
                            className={`relative inline-flex items-center justify-center max-w-full max-h-full ${
                                placingMode ? "cursor-crosshair" : ""
                            }`}
                        >
                            <div className="relative overflow-hidden rounded-lg bg-[#080a12]">
                                <img
                                    src={mapImageUrl}
                                    alt={regionName}
                                    draggable={false}
                                    onLoad={handleImageLoad}
                                    className="max-w-full max-h-[114px] sm:max-h-[132px] object-contain select-none pointer-events-none block"
                                />
                                {renderFogOverlay("embed")}
                            </div>
                            {renderPinsOnStage(embeddedStageRef, false)}
                        </div>

                        {placingMode && (
                            <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black shadow-lg pointer-events-none z-20">
                                請點擊地圖任意位置放置標記
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Fullscreen Zoomable Interactive Map */}
            {fullscreenOpen && (
                <div
                    onClick={() => setFullscreenOpen(false)}
                    className="fixed inset-0 z-[340] flex flex-col bg-black/92 animate-in fade-in duration-150 select-none text-white"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex items-center justify-between gap-2 px-4 py-2.5 bg-panel-base/95 border-b border-panel-inactive shrink-0"
                    >
                        <div className="flex items-center gap-2 min-w-0">
                            <FaMap className="w-4 h-4 text-sky-400 shrink-0" />
                            <span className="font-black text-sm truncate">{regionName}・探索地圖</span>
                            {hasFreshReveal && (
                                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black shrink-0">
                                    發現新區域
                                </span>
                            )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                            {isGM && onToggleFog && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        onToggleFog();
                                    }}
                                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold outline-none transition-colors ${
                                        fogEnabled
                                            ? "bg-panel-active text-white"
                                            : "bg-panel-inactive hover:bg-white/20 text-gray-200"
                                    }`}
                                >
                                    <FaCloud className="w-3 h-3" />
                                    <span>{fogEnabled ? "迷霧遮罩：開" : "迷霧遮罩：關"}</span>
                                </button>
                            )}

                            {isGM && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setPlacingMode(prev => !prev);
                                    }}
                                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold outline-none transition-colors ${
                                        placingMode
                                            ? "bg-amber-400 text-slate-950"
                                            : "bg-panel-inactive hover:bg-panel-active text-white"
                                    }`}
                                >
                                    <FaCirclePlus className="w-3 h-3" />
                                    <span>{placingMode ? "點擊地圖放置" : "新增標記"}</span>
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={() =>
                                    setZoom(z => {
                                        const next = Math.max(1, Number((z - 0.25).toFixed(2)));
                                        if (next <= 1) {
                                            panLiveRef.current = { x: 0, y: 0 };
                                            setPan({ x: 0, y: 0 });
                                        }
                                        return next;
                                    })
                                }
                                title="縮小"
                                className="p-1.5 rounded-lg bg-panel-inactive hover:bg-white/20 outline-none"
                            >
                                <FaMagnifyingGlassMinus className="w-3.5 h-3.5" />
                            </button>
                            <span className="text-xs font-mono font-bold w-11 text-center text-gray-300">
                                {Math.round(zoom * 100)}%
                            </span>
                            <button
                                type="button"
                                onClick={() => setZoom(z => Math.min(3, Number((z + 0.25).toFixed(2))))}
                                title="放大"
                                className="p-1.5 rounded-lg bg-panel-inactive hover:bg-white/20 outline-none"
                            >
                                <FaMagnifyingGlassPlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    setZoom(1);
                                    panLiveRef.current = { x: 0, y: 0 };
                                    setPan({ x: 0, y: 0 });
                                }}
                                title="重置縮放"
                                className="p-1.5 rounded-lg bg-panel-inactive hover:bg-white/20 outline-none"
                            >
                                <FaArrowsRotate className="w-3 h-3" />
                            </button>
                            <button
                                type="button"
                                onClick={() => setFullscreenOpen(false)}
                                title="關閉地圖"
                                className="p-1.5 ml-1 rounded-lg bg-panel-inactive hover:bg-rose-600 text-white outline-none transition-colors"
                            >
                                <FaXmark className="w-4 h-4" />
                            </button>
                        </div>
                    </div>

                    <div
                        onClick={(e) => e.stopPropagation()}
                        onWheel={(e) => {
                            e.preventDefault();
                            const delta = e.deltaY < 0 ? 0.18 : -0.18;
                            setZoom(z => {
                                const next = Math.max(1, Math.min(3, Number((z + delta).toFixed(2))));
                                if (next <= 1) {
                                    panLiveRef.current = { x: 0, y: 0 };
                                    setPan({ x: 0, y: 0 });
                                }
                                return next;
                            });
                        }}
                        onPointerDown={(e) => {
                            if (placingMode || zoom <= 1) return;
                            if ((e.target as HTMLElement).closest("button")) return;
                            e.currentTarget.setPointerCapture(e.pointerId);
                            setIsPanning(true);
                            panMovedRef.current = false;
                            panStartRef.current = {
                                clientX: e.clientX,
                                clientY: e.clientY,
                                origX: panLiveRef.current.x,
                                origY: panLiveRef.current.y
                            };
                        }}
                        onPointerMove={(e) => {
                            const start = panStartRef.current;
                            if (!start || !fullStageRef.current) return;
                            const dx = e.clientX - start.clientX;
                            const dy = e.clientY - start.clientY;
                            if (Math.hypot(dx, dy) > 3) {
                                panMovedRef.current = true;
                            }
                            const nextX = start.origX + dx;
                            const nextY = start.origY + dy;
                            panLiveRef.current = { x: nextX, y: nextY };
                            fullStageRef.current.style.transform = `translate3d(${nextX}px, ${nextY}px, 0) scale(${zoom})`;
                        }}
                        onPointerUp={(e) => {
                            if (!panStartRef.current) return;
                            try {
                                e.currentTarget.releasePointerCapture(e.pointerId);
                            } catch {
                                // Ignore release errors
                            }
                            panStartRef.current = null;
                            setIsPanning(false);
                            setPan({ ...panLiveRef.current });
                        }}
                        onPointerCancel={() => {
                            if (!panStartRef.current) return;
                            panStartRef.current = null;
                            setIsPanning(false);
                            setPan({ ...panLiveRef.current });
                        }}
                        className={`flex-1 min-h-0 flex items-center justify-center p-4 overflow-hidden relative touch-none ${
                            placingMode
                                ? "cursor-crosshair"
                                : zoom > 1
                                ? isPanning
                                    ? "cursor-grabbing"
                                    : "cursor-grab"
                                : ""
                        }`}
                    >
                        <div
                            ref={fullStageRef}
                            onClick={handleMapClick}
                            style={{
                                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                                transformOrigin: "center center",
                                willChange: "transform"
                            }}
                            className={`relative inline-flex items-center justify-center max-w-full max-h-full ${
                                isPanning ? "" : "transition-transform duration-100"
                            }`}
                        >
                            <div className="relative overflow-hidden rounded-xl shadow-2xl bg-[#080a12]">
                                <img
                                    src={mapImageUrl}
                                    alt={regionName}
                                    draggable={false}
                                    onLoad={handleImageLoad}
                                    className="max-w-[90vw] max-h-[72vh] object-contain pointer-events-none block"
                                />
                                {renderFogOverlay("full")}
                            </div>
                            {renderPinsOnStage(fullStageRef, true)}
                        </div>
                    </div>

                    {/* Fixed-Height Footer Bar Always Mounted */}
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="h-[58px] px-4 bg-panel-content border-t border-panel-inactive flex items-center justify-between gap-3 shrink-0"
                    >
                        {selectedPin ? (
                            <>
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <span
                                        style={{
                                            backgroundColor: `${selectedPin.color || "#bb99ff"}26`,
                                            color: selectedPin.color || "#bb99ff",
                                            borderColor: `${selectedPin.color || "#bb99ff"}66`
                                        }}
                                        className="w-8 h-8 rounded-lg border flex items-center justify-center shrink-0"
                                    >
                                        <LootPinIcon iconKey={selectedPin.iconKey} className="w-4 h-4" />
                                    </span>
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <span className="font-black text-sm truncate">{selectedPin.name}</span>
                                            <span className="text-xs font-bold text-amber-300 shrink-0">
                                                {getVisibleItemCountForPin(selectedPin.id)} 件戰利品
                                            </span>
                                            {isGM && !selectedPin.isRevealed && (
                                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/80 text-white shrink-0">
                                                    尚未揭露
                                                </span>
                                            )}
                                        </div>
                                        {selectedPin.note && (
                                            <p className="text-xs text-gray-300 truncate">{selectedPin.note}</p>
                                        )}
                                    </div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                    {isGM && onToggleRevealPin && (
                                        <button
                                            type="button"
                                            onClick={() => onToggleRevealPin(selectedPin.id)}
                                            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold outline-none transition-colors ${
                                                selectedPin.isRevealed
                                                    ? "bg-emerald-500/20 text-emerald-300"
                                                    : "bg-panel-inactive text-gray-200 hover:bg-panel-active"
                                            }`}
                                        >
                                            {selectedPin.isRevealed ? <FaEye className="w-3 h-3" /> : <FaEyeSlash className="w-3 h-3" />}
                                            <span>{selectedPin.isRevealed ? "已揭露" : "揭露此處"}</span>
                                        </button>
                                    )}
                                    {isGM && onEditPin && (
                                        <button
                                            type="button"
                                            onClick={() => onEditPin(selectedPin)}
                                            className="p-2 rounded-lg bg-panel-inactive hover:bg-white/20 text-gray-200 outline-none"
                                            title="編輯標記"
                                        >
                                            <FaPencil className="w-3 h-3" />
                                        </button>
                                    )}
                                    {isGM && onDeletePin && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (confirmDeletePinId === selectedPin.id) {
                                                    onDeletePin(selectedPin.id);
                                                    setConfirmDeletePinId(null);
                                                } else {
                                                    setConfirmDeletePinId(selectedPin.id);
                                                }
                                            }}
                                            onMouseLeave={() => setConfirmDeletePinId(null)}
                                            className={`p-2 rounded-lg outline-none ${
                                                confirmDeletePinId === selectedPin.id
                                                    ? "bg-rose-600 text-white"
                                                    : "bg-panel-inactive hover:text-rose-400 text-gray-300"
                                            }`}
                                            title={confirmDeletePinId === selectedPin.id ? "再點一次確認刪除" : "刪除標記"}
                                        >
                                            {confirmDeletePinId === selectedPin.id ? (
                                                <FaXmark className="w-3 h-3" />
                                            ) : (
                                                <FaTrash className="w-3 h-3" />
                                            )}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setFullscreenOpen(false);
                                        }}
                                        className="px-3.5 py-1.5 rounded-full text-xs font-black bg-panel-active text-white hover:brightness-110 outline-none"
                                    >
                                        查看戰利品
                                    </button>
                                </div>
                            </>
                        ) : (
                            <>
                                <span className="text-xs font-bold text-gray-400 truncate">
                                    {isGM
                                        ? "點擊標記點檢視或揭露，拖曳標記點可即時移動視野與座標，滾輪可縮放地圖"
                                        : "點擊地圖上的發光標記點即可檢視該區域的探索資訊與戰利品"}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setFullscreenOpen(false);
                                    }}
                                    className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-panel-inactive hover:bg-panel-active text-white transition-colors outline-none shrink-0"
                                >
                                    返回戰利品清單
                                </button>
                            </>
                        )}
                    </div>
                </div>
            )}
        </>
    );
}