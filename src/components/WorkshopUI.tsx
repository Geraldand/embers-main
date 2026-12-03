// src/components/WorkshopUI.tsx
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import OBR from "@owlbear-rodeo/sdk";
import {
    FaCheck,
    FaChevronDown,
    FaCircleQuestion,
    FaCloudArrowUp,
    FaMagnifyingGlass,
    FaWandMagicSparkles,
    FaXmark
} from "react-icons/fa6";
import { listThumbnailOptions } from "../effects/workshopEngine";
import { playClickSound } from "../utils";

// Floating help tooltip rendered in a portal so scrollable containers never clip it
export function HelpTip({ text, title }: { text: string; title?: string }) {
    const btnRef = useRef<HTMLButtonElement | null>(null);
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

    const updatePosition = () => {
        const el = btnRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const tooltipWidth = 230;
        const left = Math.max(
            12,
            Math.min(window.innerWidth - tooltipWidth - 12, rect.left + rect.width / 2 - tooltipWidth / 2)
        );
        const showBelow = rect.top < 110;
        const top = showBelow ? rect.bottom + 8 : Math.max(12, rect.top - 8);
        setPos({ top, left });
    };

    useEffect(() => {
        if (!open) return;
        updatePosition();
        const close = () => setOpen(false);
        window.addEventListener("scroll", close, true);
        window.addEventListener("resize", close);
        return () => {
            window.removeEventListener("scroll", close, true);
            window.removeEventListener("resize", close);
        };
    }, [open]);

    const showBelow = btnRef.current ? btnRef.current.getBoundingClientRect().top < 110 : false;

    return (
        <>
            <button
                ref={btnRef}
                type="button"
                onMouseEnter={() => {
                    updatePosition();
                    setOpen(true);
                }}
                onMouseLeave={() => setOpen(false)}
                onClick={e => {
                    e.stopPropagation();
                    updatePosition();
                    setOpen(prev => !prev);
                }}
                className="inline-flex items-center justify-center text-gray-500 hover:text-[#bb99ff] transition-colors outline-none shrink-0"
                aria-label="說明"
            >
                <FaCircleQuestion className="w-3 h-3" />
            </button>
            {open &&
                createPortal(
                    <div
                        style={{
                            position: "fixed",
                            left: pos.left,
                            top: pos.top,
                            width: 230,
                            transform: showBelow ? "none" : "translateY(-100%)"
                        }}
                        className="z-[9999] pointer-events-none rounded-xl bg-[#161925] border border-[#bb99ff]/40 shadow-2xl px-3 py-2 text-left"
                    >
                        {title && (
                            <div className="text-[11px] font-black text-[#d8b4fe] mb-0.5">{title}</div>
                        )}
                        <div className="text-[11px] font-medium text-gray-200 leading-relaxed">
                            {text}
                        </div>
                    </div>,
                    document.body
                )}
        </>
    );
}

export interface VisualSpellOption {
    value: string;
    label: string;
    thumbnailUrl?: string | null;
    badge?: string;
    subtitle?: string;
}

function MiniThumb({ url }: { url?: string | null }) {
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        setFailed(false);
    }, [url]);

    if (!url || failed) {
        return (
            <div className="w-7 h-7 rounded-lg bg-panel-base border border-white/10 flex items-center justify-center shrink-0">
                <FaWandMagicSparkles className="w-3 h-3 text-[#bb99ff]/80" />
            </div>
        );
    }

    return (
        <img
            src={url}
            alt=""
            loading="lazy"
            onError={() => setFailed(true)}
            className="w-7 h-7 rounded-lg object-cover bg-black/40 border border-white/10 shrink-0"
        />
    );
}

// Searchable visual spell selector with thumbnails in inline or dropdown mode
export function VisualSpellPicker({
    value,
    options,
    placeholder = "選擇法術...",
    searchPlaceholder = "搜尋法術名稱...",
    mode = "dropdown",
    alignRight = false,
    onChange
}: {
    value: string;
    options: VisualSpellOption[];
    placeholder?: string;
    searchPlaceholder?: string;
    mode?: "dropdown" | "inline";
    alignRight?: boolean;
    onChange: (value: string) => void;
}) {
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number }>({
        top: 0,
        left: 0,
        width: 240
    });
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);

    const selected = useMemo(
        () => options.find(opt => opt.value === value) || null,
        [options, value]
    );

    const filtered = useMemo(() => {
        const kw = search.trim().toLowerCase();
        if (!kw) return options;
        return options.filter(
            opt =>
                opt.label.toLowerCase().includes(kw) ||
                opt.value.toLowerCase().includes(kw) ||
                (opt.badge || "").toLowerCase().includes(kw)
        );
    }, [options, search]);

    useEffect(() => {
        if (mode !== "dropdown" || !open) return;

        const updatePos = () => {
            const el = triggerRef.current;
            if (!el) return;
            const rect = el.getBoundingClientRect();
            const menuWidth = Math.max(240, rect.width);
            const left = alignRight
                ? Math.max(8, rect.right - menuWidth)
                : Math.min(window.innerWidth - menuWidth - 8, rect.left);
            const top = Math.min(window.innerHeight - 280, rect.bottom + 6);
            setMenuPos({ top, left, width: menuWidth });
        };

        updatePos();
        const handleDown = (e: MouseEvent) => {
            if (
                triggerRef.current?.contains(e.target as Node) ||
                menuRef.current?.contains(e.target as Node)
            ) {
                return;
            }
            setOpen(false);
        };
        window.addEventListener("mousedown", handleDown);
        window.addEventListener("resize", updatePos);
        return () => {
            window.removeEventListener("mousedown", handleDown);
            window.removeEventListener("resize", updatePos);
        };
    }, [mode, open, alignRight]);

    const listBody = (
        <div className="flex flex-col gap-2">
            <div className="flex items-center rounded-lg bg-panel-base border border-panel-inactive focus-within:border-panel-active px-2 py-1.5">
                <FaMagnifyingGlass className="w-3 h-3 text-gray-400 mr-1.5 shrink-0" />
                <input
                    autoFocus={mode === "dropdown"}
                    type="text"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="flex-1 min-w-0 bg-transparent text-xs font-bold text-white outline-none placeholder:text-gray-500"
                />
                {search && (
                    <button
                        type="button"
                        onClick={() => setSearch("")}
                        className="text-gray-400 hover:text-white outline-none"
                    >
                        <FaXmark className="w-3 h-3" />
                    </button>
                )}
            </div>

            <div className="max-h-56 overflow-y-auto editor-scrollbar divide-y divide-white/5 pr-0.5">
                {filtered.length === 0 ? (
                    <div className="py-6 text-center text-xs font-bold text-gray-500">
                        找不到符合的項目
                    </div>
                ) : (
                    filtered.map(opt => {
                        const active = opt.value === value;
                        return (
                            <button
                                key={opt.value}
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    onChange(opt.value);
                                    if (mode === "dropdown") {
                                        setOpen(false);
                                        setSearch("");
                                    }
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 text-left transition-colors outline-none rounded-lg ${
                                    active
                                        ? "bg-panel-active/25 text-white"
                                        : "hover:bg-white/5 text-gray-200"
                                }`}
                            >
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                    <MiniThumb url={opt.thumbnailUrl} />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                            <span className="text-xs font-bold truncate">
                                                {opt.label}
                                            </span>
                                            {opt.badge && (
                                                <span className="text-[10px] font-bold text-[#d8b4fe] shrink-0">
                                                    {opt.badge}
                                                </span>
                                            )}
                                        </div>
                                        {opt.subtitle && (
                                            <div className="text-[10px] text-gray-400 truncate">
                                                {opt.subtitle}
                                            </div>
                                        )}
                                    </div>
                                </div>
                                {active && <FaCheck className="w-3 h-3 text-[#bb99ff] shrink-0" />}
                            </button>
                        );
                    })
                )}
            </div>
        </div>
    );

    if (mode === "inline") {
        return listBody;
    }

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                onClick={() => {
                    playClickSound();
                    setOpen(prev => !prev);
                }}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-panel-base hover:bg-panel-inactive/60 border border-panel-inactive/80 text-xs font-bold text-gray-200 outline-none transition-colors"
            >
                <span className="truncate">{selected ? selected.label : placeholder}</span>
                <FaChevronDown className="w-2.5 h-2.5 text-gray-400 shrink-0" />
            </button>

            {open &&
                createPortal(
                    <div
                        ref={menuRef}
                        style={{
                            position: "fixed",
                            top: menuPos.top,
                            left: menuPos.left,
                            width: menuPos.width
                        }}
                        className="z-[9990] rounded-xl bg-panel-content border border-panel-inactive p-2.5 shadow-2xl"
                    >
                        {listBody}
                    </div>,
                    document.body
                )}
        </>
    );
}

// Modal for selecting a custom spell thumbnail from built-in icons, external images, or OBR Cloud
export function ThumbnailPickerModal({
    currentThumbnail,
    onSelect,
    onClose
}: {
    currentThumbnail?: string;
    onSelect: (thumbnailValue: string | undefined) => void;
    onClose: () => void;
}) {
    const [search, setSearch] = useState("");
    const allOptions = useMemo(() => listThumbnailOptions(), []);

    const filtered = useMemo(() => {
        const kw = search.trim().toLowerCase();
        if (!kw) return allOptions;
        return allOptions.filter(
            opt =>
                opt.label.toLowerCase().includes(kw) ||
                opt.category.toLowerCase().includes(kw) ||
                opt.value.toLowerCase().includes(kw)
        );
    }, [allOptions, search]);

    const handlePickFromOBR = async () => {
        playClickSound();
        try {
            const assets = await OBR.assets.downloadImages(false);
            const url = assets?.[0]?.image?.url;
            if (url) {
                onSelect(url);
                onClose();
            }
        } catch {
            // Cancelled picker
        }
    };

    return (
        <div
            onClick={onClose}
            className="fixed inset-0 z-[360] flex items-center justify-center bg-black/75 p-4"
        >
            <div
                onClick={e => e.stopPropagation()}
                className="w-full max-w-[460px] max-h-[82vh] rounded-2xl bg-panel-content border border-panel-inactive p-4 flex flex-col gap-3 shadow-2xl overflow-hidden"
            >
                <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-white">選擇法術縮圖</h3>
                    <button
                        type="button"
                        onClick={onClose}
                        className="text-gray-400 hover:text-white outline-none"
                    >
                        <FaXmark className="w-4 h-4" />
                    </button>
                </div>

                <div className="flex items-center gap-2">
                    <div className="flex-1 flex items-center rounded-xl bg-panel-base border border-panel-inactive focus-within:border-panel-active px-2.5 py-1.5">
                        <FaMagnifyingGlass className="w-3 h-3 text-gray-400 mr-1.5 shrink-0" />
                        <input
                            autoFocus
                            type="text"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="搜尋火焰、寒冰、雷電或圖示名稱..."
                            className="flex-1 min-w-0 bg-transparent text-xs font-bold text-white outline-none placeholder:text-gray-500"
                        />
                    </div>
                    <button
                        type="button"
                        onClick={handlePickFromOBR}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-panel-base hover:bg-panel-inactive border border-panel-inactive text-xs font-bold text-[#d8b4fe] outline-none shrink-0"
                    >
                        <FaCloudArrowUp className="w-3.5 h-3.5" /> OBR 圖庫
                    </button>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar grid grid-cols-5 sm:grid-cols-6 gap-2 pr-1">
                    <button
                        type="button"
                        onClick={() => {
                            playClickSound();
                            onSelect(undefined);
                            onClose();
                        }}
                        className={`flex flex-col items-center justify-center gap-1 p-2 rounded-xl border transition-colors outline-none ${
                            !currentThumbnail
                                ? "bg-panel-active/25 border-panel-active text-white"
                                : "bg-panel-base border-white/5 hover:border-white/20 text-gray-300"
                        }`}
                    >
                        <FaWandMagicSparkles className="w-5 h-5 text-[#bb99ff]" />
                        <span className="text-[10px] font-bold truncate w-full text-center">自動</span>
                    </button>

                    {filtered.slice(0, 120).map(opt => {
                        const active = currentThumbnail === opt.value;
                        return (
                            <button
                                key={opt.value}
                                type="button"
                                title={opt.label}
                                onClick={() => {
                                    playClickSound();
                                    onSelect(opt.value);
                                    onClose();
                                }}
                                className={`flex flex-col items-center gap-1 p-1.5 rounded-xl border transition-colors outline-none ${
                                    active
                                        ? "bg-panel-active/25 border-panel-active text-white"
                                        : "bg-panel-base border-white/5 hover:border-white/25 text-gray-300"
                                }`}
                            >
                                <img
                                    src={opt.previewUrl}
                                    alt=""
                                    loading="lazy"
                                    className="w-10 h-10 rounded-lg object-cover bg-black/40"
                                />
                                <span className="text-[10px] font-bold truncate w-full text-center">
                                    {opt.label}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}