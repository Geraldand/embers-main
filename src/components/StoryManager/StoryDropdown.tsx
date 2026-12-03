// src/components/StoryManager/StoryDropdown.tsx
import { useState, useEffect, useRef, ReactNode } from "react";
import { createPortal } from "react-dom";
import { FaCaretDown, FaCaretUp, FaCheck } from "react-icons/fa6";
import { LEGACY_THEMES } from "./constants";
import { playClickSound } from "../../utils";

export interface StorySelectOption {
    value: string;
    label: string;
    colorClass?: string;
    dotColor?: string;
    avatarUrl?: string;
    subLabel?: string;
    icon?: ReactNode;
}

interface MenuCoords {
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    openUp: boolean;
}

function computePortalCoords(
    triggerEl: HTMLElement,
    minWidth: number,
    alignRight: boolean
): MenuCoords {
    const rect = triggerEl.getBoundingClientRect();
    const pad = 10;
    const width = Math.min(Math.max(rect.width, minWidth), window.innerWidth - pad * 2);

    let left = alignRight ? rect.right - width : rect.left;
    if (left < pad) left = pad;
    if (left + width > window.innerWidth - pad) {
        left = Math.max(pad, window.innerWidth - width - pad);
    }

    const spaceBelow = window.innerHeight - rect.bottom - pad;
    const spaceAbove = rect.top - pad;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(260, (openUp ? spaceAbove : spaceBelow) - 8));
    const top = openUp ? rect.top - 6 : rect.bottom + 6;

    return { top, left, width, maxHeight, openUp };
}

// Unified panel-styled dropdown using viewport-safe portal positioning
export function StorySelect({
    value,
    options,
    onChange,
    placeholder = "請選擇...",
    emptyText = "尚無可選項目",
    minMenuWidth = 176,
    alignRight = false,
    variant = "field",
    fullWidth = true,
    className = ""
}: {
    value: string;
    options: StorySelectOption[];
    onChange: (nextValue: string) => void;
    placeholder?: string;
    emptyText?: string;
    minMenuWidth?: number;
    alignRight?: boolean;
    variant?: "field" | "ghost" | "subtle";
    fullWidth?: boolean;
    className?: string;
}) {
    const [open, setOpen] = useState(false);
    const [coords, setCoords] = useState<MenuCoords | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const menuRef = useRef<HTMLDivElement | null>(null);

    const syncCoords = () => {
        if (!triggerRef.current) return;
        setCoords(computePortalCoords(triggerRef.current, minMenuWidth, alignRight));
    };

    useEffect(() => {
        if (!open) return;
        syncCoords();

        const handleOutside = (e: MouseEvent) => {
            const target = e.target as Node;
            if (
                triggerRef.current?.contains(target) ||
                menuRef.current?.contains(target)
            ) {
                return;
            }
            setOpen(false);
        };
        const handleKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setOpen(false);
        };
        const handleReposition = () => syncCoords();

        window.addEventListener("mousedown", handleOutside);
        window.addEventListener("keydown", handleKey);
        window.addEventListener("resize", handleReposition);
        window.addEventListener("scroll", handleReposition, true);
        return () => {
            window.removeEventListener("mousedown", handleOutside);
            window.removeEventListener("keydown", handleKey);
            window.removeEventListener("resize", handleReposition);
            window.removeEventListener("scroll", handleReposition, true);
        };
    }, [open]);

    const active = options.find(o => o.value === value) || null;

    const triggerBase =
        variant === "ghost"
            ? `flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors outline-none cursor-pointer ${
                  open
                      ? "bg-panel-inactive/80 text-white"
                      : "bg-transparent hover:bg-white/10 text-current opacity-85 hover:opacity-100"
              }`
            : variant === "subtle"
            ? `flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors outline-none cursor-pointer ${
                  open
                      ? "bg-panel-content border-panel-active text-white"
                      : "bg-panel-base/80 hover:bg-panel-content border-panel-inactive/70 text-gray-100"
              }`
            : `flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-bold border transition-colors outline-none cursor-pointer ${
                  open
                      ? "bg-panel-content border-panel-active text-white"
                      : "bg-panel-content border-panel-inactive/60 hover:border-white/20 text-white"
              }`;

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                onClick={() => {
                    playClickSound();
                    setOpen(prev => !prev);
                }}
                className={`${fullWidth ? "w-full" : "shrink-0"} ${triggerBase} ${className}`}
            >
                <div className="flex items-center gap-2 min-w-0">
                    {active?.avatarUrl && (
                        <img
                            src={active.avatarUrl}
                            alt={active.label}
                            className="w-5 h-5 rounded-full object-cover border border-white/20 shrink-0"
                        />
                    )}
                    {active?.dotColor && (
                        <span
                            style={{ backgroundColor: active.dotColor }}
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                        />
                    )}
                    {active?.icon && <span className="shrink-0">{active.icon}</span>}
                    <span className={`truncate ${active?.colorClass || ""}`}>
                        {active ? active.label : placeholder}
                    </span>
                </div>
                {open ? (
                    <FaCaretUp className="w-3.5 h-3.5 opacity-70 shrink-0" />
                ) : (
                    <FaCaretDown className="w-3.5 h-3.5 opacity-70 shrink-0" />
                )}
            </button>

            {open &&
                coords &&
                createPortal(
                    <div
                        ref={menuRef}
                        style={{
                            position: "fixed",
                            top: coords.top,
                            left: coords.left,
                            width: coords.width,
                            maxHeight: coords.maxHeight,
                            transform: coords.openUp ? "translateY(-100%)" : "none"
                        }}
                        className="z-[9999] rounded-xl bg-panel-content border border-panel-inactive shadow-2xl p-1.5 overflow-y-auto editor-scrollbar flex flex-col gap-0.5 text-white animate-in fade-in duration-100"
                    >
                        {options.length === 0 ? (
                            <div className="px-3 py-2.5 text-center text-xs font-bold text-gray-400">
                                {emptyText}
                            </div>
                        ) : (
                            options.map(opt => {
                                const isSelected = opt.value === value;
                                return (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            onChange(opt.value);
                                            setOpen(false);
                                        }}
                                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left border transition-colors outline-none ${
                                            isSelected
                                                ? "border-panel-active bg-panel-active/20 text-white"
                                                : "border-transparent text-gray-200 hover:bg-panel-inactive/60"
                                        }`}
                                    >
                                        <div className="flex items-center gap-2 min-w-0">
                                            {opt.avatarUrl && (
                                                <img
                                                    src={opt.avatarUrl}
                                                    alt={opt.label}
                                                    className="w-6 h-6 rounded-full object-cover border border-white/20 shrink-0"
                                                />
                                            )}
                                            {opt.dotColor && (
                                                <span
                                                    style={{ backgroundColor: opt.dotColor }}
                                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                                />
                                            )}
                                            {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                                            <div className="min-w-0">
                                                <span
                                                    className={`block text-xs font-bold truncate ${
                                                        opt.colorClass || ""
                                                    }`}
                                                >
                                                    {opt.label}
                                                </span>
                                                {opt.subLabel && (
                                                    <span className="block text-[10px] text-gray-400 truncate">
                                                        {opt.subLabel}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        {isSelected && (
                                            <FaCheck className="w-3 h-3 text-[#bb99ff] shrink-0" />
                                        )}
                                    </button>
                                );
                            })
                        )}
                    </div>,
                    document.body
                )}
        </>
    );
}

// Inline 2-column theme swatch selector matching the SplashScreen recap editor aesthetic
export function ThemeSwatchPicker({
    value,
    onChange,
    defaultThemeId = "panel"
}: {
    value?: string;
    onChange: (themeId: string) => void;
    defaultThemeId?: string;
}) {
    const [open, setOpen] = useState(false);
    const activeId = value || defaultThemeId;
    const currentTheme = LEGACY_THEMES[activeId] || LEGACY_THEMES[defaultThemeId] || LEGACY_THEMES.panel;

    return (
        <div className="flex flex-col gap-1">
            <button
                type="button"
                onClick={() => {
                    playClickSound();
                    setOpen(prev => !prev);
                }}
                className={`w-full flex items-center justify-between bg-panel-content text-white text-xs font-bold rounded-xl px-3 py-2 outline-none border transition-colors ${
                    open
                        ? "border-panel-active"
                        : "border-panel-inactive/60 hover:border-white/20"
                }`}
            >
                <div className="flex items-center gap-2 min-w-0">
                    <span
                        style={{ backgroundColor: currentTheme.bg, color: currentTheme.text }}
                        className="w-5 h-5 rounded flex items-center justify-center text-[10px] font-black border border-white/25 shrink-0"
                    >
                        字
                    </span>
                    <span className="truncate">{currentTheme.label}</span>
                </div>
                {open ? (
                    <FaCaretUp className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                ) : (
                    <FaCaretDown className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                )}
            </button>

            {open && (
                <div className="grid grid-cols-2 gap-1.5 p-2 rounded-xl bg-panel-content border border-panel-inactive max-h-36 overflow-y-auto editor-scrollbar mt-0.5">
                    {Object.entries(LEGACY_THEMES).map(([k, v]) => {
                        const isSelected = activeId === k;
                        return (
                            <button
                                key={k}
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    onChange(k);
                                    setOpen(false);
                                }}
                                className={`flex items-center gap-2 p-1.5 rounded-lg border text-left transition-all outline-none ${
                                    isSelected
                                        ? "border-panel-active bg-panel-active/20"
                                        : "border-transparent hover:bg-panel-inactive/60"
                                }`}
                            >
                                <span
                                    style={{ backgroundColor: v.bg, color: v.text }}
                                    className="w-5 h-5 rounded flex items-center justify-center text-[10px] font-black border border-white/25 shrink-0"
                                >
                                    字
                                </span>
                                <span className="text-[11px] font-bold text-gray-200 truncate">
                                    {v.label}
                                </span>
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}