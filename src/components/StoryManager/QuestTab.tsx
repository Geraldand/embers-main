// src/components/StoryManager/QuestTab.tsx
import { useState, useRef, useEffect } from "react";
import OBR from "@owlbear-rodeo/sdk";
import {
    FaCirclePlus,
    FaPencil,
    FaEye,
    FaEyeSlash,
    FaTrash,
    FaGear,
    FaXmark,
    FaCaretUp,
    FaCaretDown,
    FaBookBookmark,
    FaImage,
    FaCloudArrowUp,
    FaCircleQuestion,
    FaArrowLeft,
    FaTowerBroadcast,
    FaCompass
} from "react-icons/fa6";
import { Quest, QuestCategory, KeywordItem, QuestStatus, ItemImageLayout } from "./types";
import { useStoryData } from "./store";
import { LEGACY_THEMES } from "./constants";
import { ImageCropper, CroppedImage, AdaptiveItemDetailHeader, DEFAULT_IMAGE_CROP, openGlobalImageViewer } from "./ImageCropper";
import { StorySelect, StorySelectOption, ThemeSwatchPicker } from "./StoryDropdown";

const STATUS_CONFIG: Record<QuestStatus, { label: string; badgeClass: string; dotColor?: string }> = {
    none: { label: "無狀態標籤", badgeClass: "" },
    active: { label: "進行中", badgeClass: "bg-sky-500/20 text-sky-300 border-sky-400/30", dotColor: "#38bdf8" },
    important: { label: "重要", badgeClass: "bg-amber-500/20 text-amber-300 border-amber-400/40", dotColor: "#fbbf24" },
    completed: { label: "已完成", badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-400/30", dotColor: "#34d399" },
    failed: { label: "已失敗", badgeClass: "bg-rose-500/20 text-rose-300 border-rose-400/30", dotColor: "#fb7185" }
};

function playClickSound() {
    try {
        const audio = new Audio("/click.mp3");
        audio.volume = 0.15;
        audio.play().catch(() => {});
    } catch (e) {}
}

function playKeywordOpenSound() {
    try {
        const audio = new Audio("/quest_check.mp3");
        audio.volume = 0.3;
        audio.play().catch(() => {});
    } catch (e) {}
}

// Resize and compress local image file into lightweight WebP data URL
function compressImageFile(file: File, maxDimension = 520, quality = 0.78): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                let { width, height } = img;
                if (width > maxDimension || height > maxDimension) {
                    if (width > height) {
                        height = Math.round((height * maxDimension) / width);
                        width = maxDimension;
                    } else {
                        width = Math.round((width * maxDimension) / height);
                        height = maxDimension;
                    }
                }
                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    reject(new Error("Canvas context unavailable"));
                    return;
                }
                ctx.drawImage(img, 0, 0, width, height);
                resolve(canvas.toDataURL("image/webp", quality));
            };
            img.onerror = reject;
            img.src = e.target?.result as string;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

export default function QuestTab() {
    const {
        categories,
        quests,
        keywords,
        isGM,
        unreadQuestIds,
        clearUnreadQuest,
        saveSingleQuest,
        deleteSingleQuest,
        reorderQuests,
        saveCategoriesProxy,
        saveKeywords,
        broadcastKeyword
    } = useStoryData();

    const [viewMode, setViewMode] = useState<"quests" | "compendium">("quests");
    const [modalOpen, setModalOpen] = useState(false);
    const [categoryModalOpen, setCategoryModalOpen] = useState(false);
    const [keywordModalOpen, setKeywordModalOpen] = useState(false);
    const [editingQuest, setEditingQuest] = useState<Quest | null>(null);
    const [form, setForm] = useState<Partial<Quest>>({});
    const [categoryForm, setCategoryForm] = useState<QuestCategory[]>([]);
    const [expandedQuests, setExpandedQuests] = useState<Record<string, boolean>>({});
    const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

    const [editingKeyword, setEditingKeyword] = useState<KeywordItem | null>(null);
    const [keywordEditTab, setKeywordEditTab] = useState<"basic" | "image">("basic");
    const [keywordForm, setKeywordForm] = useState<Partial<KeywordItem>>({});
    const [confirmDeleteKeywordId, setConfirmDeleteKeywordId] = useState<string | null>(null);
    const [activeKeywordModal, setActiveKeywordModal] = useState<KeywordItem | null>(null);
    const [keywordHistory, setKeywordHistory] = useState<KeywordItem[]>([]);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const titleInputRef = useRef<HTMLInputElement | null>(null);
    const descTextareaRef = useRef<HTMLTextAreaElement | null>(null);
    const activeFieldRef = useRef<"title" | "description">("description");

    const marqueeRef = useRef<HTMLDivElement | null>(null);
    const isMarqueePausedRef = useRef(false);
    const scrollPosRef = useRef(0);
    const scrollDirRef = useRef<1 | -1>(1);

    useEffect(() => {
        const handleForceOpenKeyword = (e: any) => {
            if (e.detail) {
                playKeywordOpenSound();
                setKeywordHistory([]);
                setActiveKeywordModal(e.detail);
            }
        };
        window.addEventListener("force-open-keyword", handleForceOpenKeyword);
        return () => window.removeEventListener("force-open-keyword", handleForceOpenKeyword);
    }, []);

    useEffect(() => {
        if (activeKeywordModal) {
            const updated = keywords.find(k => k.id === activeKeywordModal.id);
            if (updated) setActiveKeywordModal(updated);
        }
    }, [keywords]);

    useEffect(() => {
        if (!modalOpen || !isGM || keywords.length === 0) return;
        let animationFrameId: number;
        let lastTime = performance.now();
        scrollPosRef.current = 0;
        scrollDirRef.current = 1;

        const step = (now: number) => {
            const dt = now - lastTime;
            lastTime = now;
            const el = marqueeRef.current;
            if (el) {
                if (!isMarqueePausedRef.current) {
                    const maxScroll = el.scrollWidth - el.clientWidth;
                    if (maxScroll > 2) {
                        scrollPosRef.current += scrollDirRef.current * (dt * 0.022);
                        if (scrollPosRef.current >= maxScroll) {
                            scrollPosRef.current = maxScroll;
                            scrollDirRef.current = -1;
                        } else if (scrollPosRef.current <= 0) {
                            scrollPosRef.current = 0;
                            scrollDirRef.current = 1;
                        }
                        el.scrollLeft = scrollPosRef.current;
                    }
                } else {
                    scrollPosRef.current = el.scrollLeft;
                }
            }
            animationFrameId = requestAnimationFrame(step);
        };

        animationFrameId = requestAnimationFrame(step);
        return () => cancelAnimationFrame(animationFrameId);
    }, [modalOpen, isGM, keywords.length]);

    const openKeywordCard = (target: KeywordItem, fromModal: boolean = false) => {
        playKeywordOpenSound();
        if (fromModal && activeKeywordModal && activeKeywordModal.id !== target.id) {
            setKeywordHistory(prev => [...prev, activeKeywordModal]);
        } else if (!fromModal) {
            setKeywordHistory([]);
        }
        setActiveKeywordModal(target);
    };

    const handleBackKeyword = () => {
        playClickSound();
        if (keywordHistory.length === 0) return;
        const previous = keywordHistory[keywordHistory.length - 1];
        setKeywordHistory(prev => prev.slice(0, -1));
        setActiveKeywordModal(previous);
    };

    const handleSaveQuest = () => {
        playClickSound();
        const status: QuestStatus = form.status || "none";
        const newQuest: Quest = {
            id: editingQuest?.id || Date.now().toString(36),
            title: form.title?.trim() || "未命名任務",
            description: form.description || "",
            categoryId: form.categoryId || categories[0]?.id || "main",
            isVisible: form.isVisible ?? false,
            isCompleted: status === "completed" || status === "failed",
            status,
            revealedSecrets: editingQuest?.revealedSecrets || [],
            markerStyle: "none",
            createdAt: editingQuest?.createdAt || Date.now()
        };
        saveSingleQuest(newQuest);
        setModalOpen(false);
    };

    const handleSaveCategories = () => {
        playClickSound();
        saveCategoriesProxy(categoryForm);
        setCategoryModalOpen(false);
    };

    const handleDelete = (id: string) => {
        playClickSound();
        deleteSingleQuest(id);
        setConfirmDeleteId(null);
    };

    const openEditModal = (quest?: Quest) => {
        playClickSound();
        activeFieldRef.current = "description";
        if (quest) {
            setEditingQuest(quest);
            setForm({
                ...quest,
                status: quest.status || (quest.isCompleted ? "completed" : "none")
            });
        } else {
            setEditingQuest(null);
            setForm({
                categoryId: categories[0]?.id,
                isVisible: true,
                isCompleted: false,
                status: "none",
                markerStyle: "none"
            });
        }
        setModalOpen(true);
    };

    const handleInsertSnippetAtCursor = (snippet: string) => {
        playClickSound();
        const targetField = activeFieldRef.current;
        const el = targetField === "title" ? titleInputRef.current : descTextareaRef.current;
        const currentVal = (targetField === "title" ? form.title : form.description) || "";

        if (el && typeof el.selectionStart === "number" && typeof el.selectionEnd === "number") {
            const start = el.selectionStart;
            const end = el.selectionEnd;
            const nextVal = currentVal.slice(0, start) + snippet + currentVal.slice(end);
            setForm(prev => ({ ...prev, [targetField]: nextVal }));

            requestAnimationFrame(() => {
                el.focus();
                const newPos = start + snippet.length;
                el.setSelectionRange(newPos, newPos);
            });
        } else {
            setForm(prev => ({
                ...prev,
                [targetField]: currentVal + snippet
            }));
        }
    };

    const handleMoveQuest = (categoryId: string, questId: string, direction: "up" | "down") => {
        playClickSound();
        const visibleList = isGM ? quests : quests.filter(q => q.isVisible);
        const categoryQuests = visibleList.filter(q => q.categoryId === categoryId);
        const currentIndex = categoryQuests.findIndex(q => q.id === questId);
        if (currentIndex === -1) return;

        const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
        if (targetIndex < 0 || targetIndex >= categoryQuests.length) return;

        const firstId = categoryQuests[currentIndex].id;
        const secondId = categoryQuests[targetIndex].id;

        const globalIndexA = quests.findIndex(q => q.id === firstId);
        const globalIndexB = quests.findIndex(q => q.id === secondId);
        if (globalIndexA === -1 || globalIndexB === -1) return;

        const nextQuests = [...quests];
        const temp = nextQuests[globalIndexA];
        nextQuests[globalIndexA] = nextQuests[globalIndexB];
        nextQuests[globalIndexB] = temp;

        reorderQuests(nextQuests);
    };

    const handleMoveCategory = (index: number, direction: "up" | "down") => {
        const targetIndex = direction === "up" ? index - 1 : index + 1;
        if (targetIndex < 0 || targetIndex >= categoryForm.length) return;
        const nextCats = [...categoryForm];
        const temp = nextCats[index];
        nextCats[index] = nextCats[targetIndex];
        nextCats[targetIndex] = temp;
        setCategoryForm(nextCats);
    };

    const startCreateKeyword = () => {
        playClickSound();
        setEditingKeyword(null);
        setKeywordEditTab("basic");
        setKeywordForm({
            keyword: "",
            subtitle: "",
            description: "",
            imageUrl: "",
            imageCrop: { ...DEFAULT_IMAGE_CROP },
            themeId: "standard",
            isVisible: true
        });
    };

    const startEditKeyword = (item: KeywordItem) => {
        playClickSound();
        setEditingKeyword(item);
        setKeywordEditTab("basic");
        setKeywordForm({
            ...item,
            imageCrop: item.imageCrop || { ...DEFAULT_IMAGE_CROP },
            isVisible: item.isVisible ?? true
        });
    };

    const handleSaveKeyword = () => {
        if (!keywordForm.keyword?.trim()) return;
        playClickSound();
        const newItem: KeywordItem = {
            id: editingKeyword?.id || Date.now().toString(36),
            keyword: keywordForm.keyword.trim(),
            subtitle: keywordForm.subtitle?.trim() || "",
            description: keywordForm.description || "",
            imageUrl: keywordForm.imageUrl || "",
            imageCrop: keywordForm.imageCrop || { ...DEFAULT_IMAGE_CROP },
            imageLayout: keywordForm.imageLayout || "auto",
            themeId: keywordForm.themeId || "standard",
            isVisible: keywordForm.isVisible ?? true,
            revealedSecrets: [],
            createdAt: editingKeyword?.createdAt || Date.now()
        };
        const exists = keywords.some(k => k.id === newItem.id);
        const nextKeywords = exists
            ? keywords.map(k => (k.id === newItem.id ? newItem : k))
            : [...keywords, newItem];
        saveKeywords(nextKeywords);
        setEditingKeyword(null);
        setKeywordForm({});
    };

    const handleDeleteKeyword = (id: string) => {
        playClickSound();
        saveKeywords(keywords.filter(k => k.id !== id));
        setConfirmDeleteKeywordId(null);
        if (editingKeyword?.id === id) {
            setEditingKeyword(null);
            setKeywordForm({});
        }
    };

    const handlePickOBRAsset = async () => {
        try {
            const assets = await OBR.assets.downloadImages(false);
            if (assets && assets.length > 0 && assets[0].image?.url) {
                setKeywordForm(prev => ({
                    ...prev,
                    imageUrl: assets[0].image.url,
                    imageCrop: { ...DEFAULT_IMAGE_CROP }
                }));
            }
        } catch (e) {
            console.warn("Failed to pick OBR image asset", e);
        }
    };

    const handleLocalImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const compressedDataUrl = await compressImageFile(file);
            setKeywordForm(prev => ({
                ...prev,
                imageUrl: compressedDataUrl,
                imageCrop: { ...DEFAULT_IMAGE_CROP }
            }));
        } catch (err) {
            console.error("Failed to compress image", err);
        } finally {
            e.target.value = "";
        }
    };

    const renderFormattedText = (
        text: string,
        accentColor: string,
        options?: {
            insideModal?: boolean;
        }
    ) => {
        if (!text) return null;
        const regex = /(?:\[([^\]|]+)(?:\|([^\]]+))?\]|【([^】|]+)(?:\|([^】]+))?】)/g;
        const parts: React.ReactNode[] = [];
        let lastIndex = 0;
        let match: RegExpExecArray | null;

        while ((match = regex.exec(text)) !== null) {
            if (match.index > lastIndex) {
                parts.push(
                    <span key={`txt-${lastIndex}`}>{text.substring(lastIndex, match.index)}</span>
                );
            }

            const rawFirst = (match[1] ?? match[3] ?? "").trim();
            const rawSecond = (match[2] ?? match[4] ?? "").trim();
            const displayLabel = rawFirst;
            const targetKey = rawSecond || rawFirst;

            const matchedEntry = keywords.find(
                k => k.keyword.trim().toLowerCase() === targetKey.toLowerCase()
            );

            parts.push(
                <span
                    key={`kw-${match.index}`}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (matchedEntry) {
                            openKeywordCard(matchedEntry, options?.insideModal);
                        } else if (isGM) {
                            playClickSound();
                            setActiveKeywordModal(null);
                            setKeywordModalOpen(true);
                            setEditingKeyword(null);
                            setKeywordEditTab("basic");
                            setKeywordForm({
                                keyword: targetKey,
                                subtitle: "",
                                description: "",
                                imageCrop: { ...DEFAULT_IMAGE_CROP },
                                themeId: "standard",
                                isVisible: true
                            });
                        }
                    }}
                    style={{
                        color: accentColor
                    }}
                    title={matchedEntry ? "點擊查看劇情資訊" : isGM ? "點擊新增此關鍵詞設定" : undefined}
                    className="font-extrabold transition-all duration-150 cursor-pointer hover:brightness-125"
                >
                    {displayLabel}
                </span>
            );

            lastIndex = regex.lastIndex;
        }

        if (lastIndex < text.length) {
            parts.push(<span key={`txt-${lastIndex}`}>{text.substring(lastIndex)}</span>);
        }

        return parts;
    };

    const visibleQuests = isGM ? quests : quests.filter(q => q.isVisible);
    const visibleKeywords = isGM ? keywords : keywords.filter(k => k.isVisible !== false);

    const categorySelectOptions: StorySelectOption[] = categories.map(c => ({
        value: c.id,
        label: c.name
    }));

    const statusSelectOptions: StorySelectOption[] = Object.entries(STATUS_CONFIG).map(([k, v]) => ({
        value: k,
        label: v.label,
        dotColor: v.dotColor
    }));

    return (
        <div className="relative px-1">
            <style>{`
                .keyword-scrollbar::-webkit-scrollbar {
                    height: 5px;
                }
                .keyword-scrollbar::-webkit-scrollbar-track {
                    background: rgba(0, 0, 0, 0.25);
                    border-radius: 9999px;
                }
                .keyword-scrollbar::-webkit-scrollbar-thumb {
                    background: rgba(156, 129, 216, 0.45);
                    border-radius: 9999px;
                }
                .keyword-scrollbar::-webkit-scrollbar-thumb:hover {
                    background: rgba(156, 129, 216, 0.85);
                }
            `}</style>
            <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleLocalImageUpload}
            />

            {/* Top Navigation and Action Bar */}
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => {
                            playClickSound();
                            setViewMode("quests");
                        }}
                        className={`text-sm font-bold px-2.5 py-1 rounded-full transition-colors outline-none ${
                            viewMode === "quests"
                                ? "bg-panel-active text-white shadow-sm"
                                : "text-gray-400 hover:text-white"
                        }`}
                    >
                        還記得...
                    </button>
                    <button
                        onClick={() => {
                            playClickSound();
                            setViewMode("compendium");
                        }}
                        className={`flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full transition-colors outline-none ${
                            viewMode === "compendium"
                                ? "bg-panel-active text-white shadow-sm"
                                : "text-gray-400 hover:text-white bg-panel-inactive/60"
                        }`}
                    >
                        <FaCompass className="w-3 h-3" /> 情報圖鑑
                    </button>
                </div>

                <div className="flex items-center gap-1.5">
                    {isGM && (
                        <>
                            <button
                                onClick={() => {
                                    playClickSound();
                                    setEditingKeyword(null);
                                    setKeywordForm({});
                                    setKeywordModalOpen(true);
                                }}
                                title="管理劇情關鍵詞庫"
                                className="p-1.5 text-amber-400 hover:text-white bg-panel-inactive rounded-full transition-colors outline-none"
                            >
                                <FaBookBookmark className="w-3.5 h-3.5" />
                            </button>
                            <button
                                onClick={() => {
                                    setCategoryForm(categories.map(c => ({ ...c, themeId: c.themeId || "panel" })));
                                    setCategoryModalOpen(true);
                                    playClickSound();
                                }}
                                title="管理任務分類與外觀"
                                className="p-1.5 text-gray-400 hover:text-white bg-panel-inactive rounded-full transition-colors outline-none"
                            >
                                <FaGear className="w-3.5 h-3.5" />
                            </button>
                        </>
                    )}
                    {viewMode === "quests" && (
                        <button
                            onClick={() => openEditModal()}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-panel-inactive hover:bg-panel-active text-white rounded-full transition-colors shadow-sm outline-none"
                        >
                            <FaCirclePlus className="w-3.5 h-3.5" /> 新增任務
                        </button>
                    )}
                </div>
            </div>

            {/* Lore Compendium View Mode */}
            {viewMode === "compendium" && (
                <div className="flex flex-col gap-2.5 pb-6">
                    {visibleKeywords.length === 0 ? (
                        <p className="text-xs font-bold text-gray-500 text-center py-10">
                            目前尚無已公開的情報詞條
                        </p>
                    ) : (
                        <div className="grid grid-cols-1 gap-2.5">
                            {visibleKeywords.map(item => {
                                const kwTheme = LEGACY_THEMES[item.themeId || "standard"] || LEGACY_THEMES.standard;
                                return (
                                    <div
                                        key={item.id}
                                        onClick={() => openKeywordCard(item, false)}
                                        style={{
                                            backgroundColor: kwTheme.bg,
                                            color: kwTheme.text,
                                            borderColor: kwTheme.border || "rgba(255, 255, 255, 0.12)"
                                        }}
                                        className="group relative flex items-center gap-3 p-3 rounded-xl border shadow-sm cursor-pointer transition-all hover:brightness-105 font-serif"
                                    >
                                        {item.imageUrl && (
                                            <div className="w-12 h-12 shrink-0 flex items-center justify-center">
                                                <img
                                                    src={item.imageUrl}
                                                    alt={item.keyword}
                                                    draggable={false}
                                                    className="max-w-full max-h-full w-auto h-auto object-contain select-none"
                                                />
                                            </div>
                                        )}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-baseline gap-2">
                                                <h4 className="font-bold text-[17px] shrink-0">
                                                    {item.keyword}
                                                </h4>
                                                {item.subtitle && (
                                                    <span className="text-xs opacity-75 truncate">
                                                        {item.subtitle}
                                                    </span>
                                                )}
                                                {isGM && item.isVisible === false && (
                                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/30 text-white font-sans font-bold shrink-0">
                                                        隱藏
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-sm opacity-85 line-clamp-1 mt-0.5">
                                                {item.description}
                                            </p>
                                        </div>

                                        {isGM && (
                                            <div
                                                onClick={(e) => e.stopPropagation()}
                                                className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity bg-panel-base/90 text-gray-200 px-1.5 py-1 rounded-full shadow-md shrink-0 font-sans"
                                            >
                                                <button
                                                    onClick={() => {
                                                        playClickSound();
                                                        broadcastKeyword(item.id);
                                                    }}
                                                    title="推送情報卡至所有玩家畫面"
                                                    className="p-1 text-amber-400 hover:text-white outline-none"
                                                >
                                                    <FaTowerBroadcast className="w-3.5 h-3.5" />
                                                </button>
                                                <button
                                                    onClick={() => {
                                                        playClickSound();
                                                        saveKeywords(
                                                            keywords.map(k =>
                                                                k.id === item.id
                                                                    ? { ...k, isVisible: k.isVisible === false ? true : false }
                                                                    : k
                                                            )
                                                        );
                                                    }}
                                                    title={item.isVisible === false ? "對玩家隱藏中" : "對玩家公開中"}
                                                    className={`p-1 outline-none ${
                                                        item.isVisible === false
                                                            ? "text-gray-400 hover:text-white"
                                                            : "text-panel-active"
                                                    }`}
                                                >
                                                    {item.isVisible === false ? (
                                                        <FaEyeSlash className="w-3.5 h-3.5" />
                                                    ) : (
                                                        <FaEye className="w-3.5 h-3.5" />
                                                    )}
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Quests List View Mode */}
            {viewMode === "quests" &&
                categories
                    .filter(c => isGM || c.isVisible !== false)
                    .map(cat => {
                        const rawList = visibleQuests.filter(q => q.categoryId === cat.id);
                        const list = [...rawList].sort((a, b) => {
                            const aDone = a.status === "completed" || a.status === "failed" ? 1 : 0;
                            const bDone = b.status === "completed" || b.status === "failed" ? 1 : 0;
                            return aDone - bDone;
                        });

                        const themeKey = cat.themeId || "panel";
                        const themeObj = LEGACY_THEMES[themeKey] || LEGACY_THEMES.panel;
                        const isCustomTheme = themeKey !== "panel";
                        const accentColor = themeObj.accent || "#c084fc";
                        const headerColor = themeObj.headerColor || "#9c81d8";
                        const isCollapsed = collapsedCategories[cat.id] ?? false;

                        return (
                            <div key={cat.id} className="mb-5">
                                <div
                                    onClick={() => {
                                        playClickSound();
                                        setCollapsedCategories(prev => ({
                                            ...prev,
                                            [cat.id]: !prev[cat.id]
                                        }));
                                    }}
                                    className="flex items-center justify-between border-b border-panel-inactive pb-1 mb-2 cursor-pointer select-none group/cat"
                                >
                                    <div className="flex items-center gap-2">
                                        <h4
                                            className="text-base font-bold px-1"
                                            style={{ color: headerColor }}
                                        >
                                            {cat.name}
                                        </h4>
                                        <span className="text-xs font-bold text-gray-500">
                                            {list.length}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        {isGM && (
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    saveCategoriesProxy(
                                                        categories.map(c =>
                                                            c.id === cat.id
                                                                ? { ...c, isVisible: c.isVisible === false ? true : false }
                                                                : c
                                                        )
                                                    );
                                                }}
                                                className={`p-1.5 outline-none rounded-full transition-colors ${
                                                    cat.isVisible === false
                                                        ? "text-gray-500 hover:text-white"
                                                        : "text-panel-active hover:text-white"
                                                }`}
                                                title={cat.isVisible === false ? "此分類對玩家隱藏" : "此分類公開"}
                                            >
                                                {cat.isVisible === false ? (
                                                    <FaEyeSlash className="w-4 h-4" />
                                                ) : (
                                                    <FaEye className="w-4 h-4" />
                                                )}
                                            </button>
                                        )}
                                        <span className="p-1 text-gray-500 group-hover/cat:text-gray-300">
                                            {isCollapsed ? (
                                                <FaCaretDown className="w-3.5 h-3.5" />
                                            ) : (
                                                <FaCaretUp className="w-3.5 h-3.5" />
                                            )}
                                        </span>
                                    </div>
                                </div>

                                {!isCollapsed && (
                                    <>
                                        {list.length === 0 && (
                                            <p className="text-xs font-bold text-gray-500 px-1">無任務</p>
                                        )}
                                        <div className="flex flex-col gap-2.5">
                                            {list.map((quest, qIdx) => {
                                                const isExpanded = expandedQuests[quest.id];
                                                const statusKey: QuestStatus = quest.status || "none";
                                                const statusInfo = STATUS_CONFIG[statusKey];
                                                const isResolved = statusKey === "completed" || statusKey === "failed";
                                                const hasUnreadUpdate = !isGM && Boolean(unreadQuestIds[quest.id]);

                                                return (
                                                    <div
                                                        key={quest.id}
                                                        onClick={() => {
                                                            if (hasUnreadUpdate) {
                                                                clearUnreadQuest(quest.id);
                                                            }
                                                        }}
                                                        style={{
                                                            backgroundColor: themeObj.bg,
                                                            color: themeObj.text,
                                                            borderColor: themeObj.border || "rgba(255, 255, 255, 0.08)"
                                                        }}
                                                        className={`relative p-3.5 rounded-xl border transition-all shadow-sm group hover:brightness-105 ${
                                                            isCustomTheme ? "font-serif" : ""
                                                        } ${isResolved ? "opacity-60 hover:opacity-90" : ""}`}
                                                    >
                                                        <div className="flex items-start">
                                                            <div className="flex-1 min-w-0">
                                                                <div className="flex items-start justify-between gap-2">
                                                                    <div className="flex items-center gap-2 flex-wrap min-w-0 pr-1">
                                                                        {hasUnreadUpdate && (
                                                                            <span
                                                                                title="任務有新更新"
                                                                                className="w-2.5 h-2.5 rounded-full bg-amber-400 shadow-[0_0_8px_#fbbf24] animate-pulse shrink-0"
                                                                            />
                                                                        )}
                                                                        {statusKey !== "none" && (
                                                                            <span
                                                                                className={`text-[11px] font-sans font-bold px-2 py-0.5 rounded-full border shrink-0 ${statusInfo.badgeClass}`}
                                                                            >
                                                                                {statusInfo.label}
                                                                            </span>
                                                                        )}
                                                                        <h5
                                                                            className={`font-bold text-[18px] leading-snug break-words ${
                                                                                statusKey === "failed" ? "line-through" : ""
                                                                            }`}
                                                                        >
                                                                            {renderFormattedText(quest.title, accentColor)}
                                                                        </h5>
                                                                    </div>

                                                                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 pointer-events-none group-hover:pointer-events-auto transition-opacity bg-panel-base/90 text-gray-200 px-1.5 py-0.5 rounded-full shadow-md shrink-0 font-sans">
                                                                        {qIdx > 0 && (
                                                                            <button
                                                                                onClick={() => handleMoveQuest(cat.id, quest.id, "up")}
                                                                                title="上移任務"
                                                                                className="p-1 text-gray-400 hover:text-white outline-none"
                                                                            >
                                                                                <FaCaretUp className="w-3.5 h-3.5" />
                                                                            </button>
                                                                        )}
                                                                        {qIdx < list.length - 1 && (
                                                                            <button
                                                                                onClick={() => handleMoveQuest(cat.id, quest.id, "down")}
                                                                                title="下移任務"
                                                                                className="p-1 text-gray-400 hover:text-white outline-none"
                                                                            >
                                                                                <FaCaretDown className="w-3.5 h-3.5" />
                                                                            </button>
                                                                        )}
                                                                        {isGM && (
                                                                            <button
                                                                                onClick={() => {
                                                                                    playClickSound();
                                                                                    saveSingleQuest({
                                                                                        ...quest,
                                                                                        isVisible: !quest.isVisible
                                                                                    });
                                                                                }}
                                                                                title={quest.isVisible ? "對玩家公開中" : "對玩家隱藏中"}
                                                                                className={`p-1 outline-none ${
                                                                                    quest.isVisible
                                                                                        ? "text-panel-active"
                                                                                        : "text-gray-400 hover:text-white"
                                                                                }`}
                                                                            >
                                                                                {quest.isVisible ? (
                                                                                    <FaEye className="w-3.5 h-3.5" />
                                                                                ) : (
                                                                                    <FaEyeSlash className="w-3.5 h-3.5" />
                                                                                )}
                                                                            </button>
                                                                        )}
                                                                        <button
                                                                            onClick={() => openEditModal(quest)}
                                                                            title="編輯任務"
                                                                            className="p-1 text-gray-400 hover:text-white outline-none"
                                                                        >
                                                                            <FaPencil className="w-3 h-3" />
                                                                        </button>
                                                                        <button
                                                                            onClick={() =>
                                                                                confirmDeleteId === quest.id
                                                                                    ? handleDelete(quest.id)
                                                                                    : setConfirmDeleteId(quest.id)
                                                                            }
                                                                            onMouseLeave={() => setConfirmDeleteId(null)}
                                                                            title="刪除任務"
                                                                            className={`p-1 outline-none ${
                                                                                confirmDeleteId === quest.id
                                                                                    ? "text-red-500"
                                                                                    : "text-gray-400 hover:text-red-500"
                                                                            }`}
                                                                        >
                                                                            {confirmDeleteId === quest.id ? (
                                                                                <FaXmark className="w-3.5 h-3.5" />
                                                                            ) : (
                                                                                <FaTrash className="w-3 h-3" />
                                                                            )}
                                                                        </button>
                                                                    </div>
                                                                </div>

                                                                {quest.description && (
                                                                    <div
                                                                        onClick={() => {
                                                                            if (hasUnreadUpdate) {
                                                                                clearUnreadQuest(quest.id);
                                                                            }
                                                                            setExpandedQuests(p => ({
                                                                                ...p,
                                                                                [quest.id]: !p[quest.id]
                                                                            }));
                                                                        }}
                                                                        className={`mt-1.5 text-[17px] opacity-90 cursor-pointer whitespace-pre-wrap break-words leading-relaxed transition-all ${
                                                                            isExpanded ? "" : "line-clamp-2"
                                                                        }`}
                                                                    >
                                                                        {renderFormattedText(quest.description, accentColor)}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </>
                                )}
                            </div>
                        );
                    })}

            {/* Centered Lore Reader Floating Modal */}
            {activeKeywordModal && (() => {
                const modalTheme = LEGACY_THEMES[activeKeywordModal.themeId || "standard"] || LEGACY_THEMES.standard;
                const modalAccent = modalTheme.accent || "#b45309";
                return (
                    <div
                        onClick={() => {
                            setActiveKeywordModal(null);
                            setKeywordHistory([]);
                        }}
                        className="fixed inset-0 z-[250] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4 animate-in fade-in duration-200"
                    >
                        <div
                            onClick={(e) => e.stopPropagation()}
                            style={{
                                backgroundColor: modalTheme.bg,
                                color: modalTheme.text,
                                borderColor: modalTheme.border || "rgba(255, 255, 255, 0.15)"
                            }}
                            className="w-full max-w-[390px] max-h-[84vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden font-serif animate-in zoom-in-95 duration-200"
                        >
                            <AdaptiveItemDetailHeader
                                imageUrl={activeKeywordModal.imageUrl}
                                imageLayout={activeKeywordModal.imageLayout || "auto"}
                                title={activeKeywordModal.keyword}
                                titleClassName="tracking-wide"
                                badges={
                                    activeKeywordModal.subtitle ? (
                                        <span className="inline-block text-xs font-bold opacity-75">
                                            {activeKeywordModal.subtitle}
                                        </span>
                                    ) : undefined
                                }
                                leftAction={
                                    keywordHistory.length > 0 ? (
                                        <button
                                            onClick={handleBackKeyword}
                                            title="返回上一頁"
                                            className="p-1.5 rounded-full bg-black/10 hover:bg-black/20 outline-none shrink-0 transition-colors"
                                        >
                                            <FaArrowLeft className="w-3.5 h-3.5" />
                                        </button>
                                    ) : undefined
                                }
                                extraActions={
                                    isGM ? (
                                        <button
                                            onClick={() => {
                                                playClickSound();
                                                broadcastKeyword(activeKeywordModal.id);
                                            }}
                                            title="推送此情報卡給所有玩家"
                                            className="p-1.5 opacity-70 hover:opacity-100 outline-none"
                                        >
                                            <FaTowerBroadcast className="w-4 h-4" />
                                        </button>
                                    ) : undefined
                                }
                                onInspectImage={
                                    activeKeywordModal.imageUrl
                                        ? () =>
                                              openGlobalImageViewer(
                                                  activeKeywordModal.imageUrl!,
                                                  activeKeywordModal.keyword
                                              )
                                        : undefined
                                }
                                onClose={() => {
                                    setActiveKeywordModal(null);
                                    setKeywordHistory([]);
                                }}
                            />
                            <div className="p-5 overflow-y-auto editor-scrollbar flex-1">
                                <div className="text-[16px] leading-relaxed whitespace-pre-wrap break-words opacity-95">
                                    {activeKeywordModal.description
                                        ? renderFormattedText(activeKeywordModal.description, modalAccent, {
                                              insideModal: true
                                          })
                                        : "尚無詳細劇情紀錄。"}
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Full-Panel Category and Theme Management Editor */}
            {categoryModalOpen && (
                <div className="fixed inset-0 z-[160] flex flex-col p-3.5 bg-panel-base text-white box-border overflow-hidden animate-in fade-in duration-150">
                    <div className="flex items-center justify-between mb-3 shrink-0">
                        <h3 className="text-base font-bold text-white">管理任務分類與外觀</h3>
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setCategoryModalOpen(false);
                            }}
                            className="p-1 text-gray-400 hover:text-white outline-none"
                        >
                            <FaXmark className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar flex flex-col gap-3 pr-0.5 pb-2">
                        {categoryForm.map((cat, idx) => (
                            <div
                                key={cat.id}
                                className="flex flex-col gap-2 p-3 rounded-xl bg-panel-content/75 border border-panel-inactive/70"
                            >
                                <div className="flex items-center gap-1.5">
                                    <input
                                        value={cat.name}
                                        onChange={(e) => {
                                            const nc = [...categoryForm];
                                            nc[idx] = { ...nc[idx], name: e.target.value };
                                            setCategoryForm(nc);
                                        }}
                                        placeholder="分類名稱"
                                        className="flex-1 min-w-0 bg-panel-base text-white text-xs font-bold rounded-lg px-2.5 py-2 outline-none border border-transparent focus:border-panel-active"
                                    />
                                    {idx > 0 && (
                                        <button
                                            type="button"
                                            onClick={() => handleMoveCategory(idx, "up")}
                                            className="p-1.5 text-gray-400 hover:text-white outline-none"
                                            title="上移分類"
                                        >
                                            <FaCaretUp className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                    {idx < categoryForm.length - 1 && (
                                        <button
                                            type="button"
                                            onClick={() => handleMoveCategory(idx, "down")}
                                            className="p-1.5 text-gray-400 hover:text-white outline-none"
                                            title="下移分類"
                                        >
                                            <FaCaretDown className="w-3.5 h-3.5" />
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setCategoryForm(categoryForm.filter(c => c.id !== cat.id))
                                        }
                                        className="p-1.5 text-gray-500 hover:text-rose-400 outline-none"
                                        title="刪除分類"
                                    >
                                        <FaTrash className="w-3.5 h-3.5" />
                                    </button>
                                </div>

                                <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-bold text-gray-400 ml-0.5">外觀風格</span>
                                    <ThemeSwatchPicker
                                        value={cat.themeId || "panel"}
                                        defaultThemeId="panel"
                                        onChange={(themeId) => {
                                            const nc = [...categoryForm];
                                            nc[idx] = { ...nc[idx], themeId };
                                            setCategoryForm(nc);
                                        }}
                                    />
                                </div>
                            </div>
                        ))}

                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setCategoryForm([
                                    ...categoryForm,
                                    {
                                        id: Date.now().toString(36),
                                        name: "新分類",
                                        isVisible: true,
                                        themeId: "panel"
                                    }
                                ]);
                            }}
                            className="text-xs text-[#bb99ff] font-bold py-2.5 border border-dashed border-panel-inactive rounded-xl hover:border-panel-active outline-none transition-colors"
                        >
                            + 新增分類
                        </button>
                    </div>

                    <div className="flex gap-2 pt-3 border-t border-panel-inactive/60 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setCategoryModalOpen(false);
                            }}
                            className="flex-1 py-2 rounded-xl text-sm font-bold border border-gray-500 text-gray-300 hover:text-white outline-none transition-colors"
                        >
                            取消
                        </button>
                        <button
                            type="button"
                            onClick={handleSaveCategories}
                            className="flex-1 py-2 rounded-xl text-sm font-bold bg-panel-active text-white outline-none hover:opacity-90 transition-opacity"
                        >
                            儲存設定
                        </button>
                    </div>
                </div>
            )}

            {/* Full-Panel DM Keyword Library Page & Dedicated Full-Panel Keyword Editor */}
            {keywordModalOpen && (() => {
                const isEditingKeywordForm =
                    editingKeyword !== null || keywordForm.keyword !== undefined;

                if (isEditingKeywordForm) {
                    return (
                        <div className="fixed inset-0 z-[170] flex flex-col p-3.5 bg-panel-base text-white box-border overflow-hidden animate-in fade-in duration-150">
                            <div className="flex items-center justify-between mb-2.5 shrink-0">
                                <h3 className="text-base font-bold text-white">
                                    {editingKeyword ? "編輯劇情關鍵詞" : "新增劇情關鍵詞"}
                                </h3>
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setEditingKeyword(null);
                                        setKeywordForm({});
                                    }}
                                    className="p-1 text-gray-400 hover:text-white outline-none"
                                >
                                    <FaXmark className="w-4 h-4" />
                                </button>
                            </div>

                            {/* Two-Tab Switcher matching SplashScreen layout */}
                            <div className="flex bg-panel-content p-1 rounded-2xl mb-3 shadow-inner shrink-0">
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setKeywordEditTab("basic");
                                    }}
                                    className={`flex-1 py-1.5 text-xs font-bold rounded-xl transition-all outline-none border ${
                                        keywordEditTab === "basic"
                                            ? "bg-panel-inactive text-[#bb99ff] shadow-sm border-white/10"
                                            : "text-gray-400 hover:text-gray-200 border-transparent"
                                    }`}
                                >
                                    基本資訊
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setKeywordEditTab("image");
                                    }}
                                    className={`flex-1 py-1.5 text-xs font-bold rounded-xl transition-all outline-none border ${
                                        keywordEditTab === "image"
                                            ? "bg-panel-inactive text-[#bb99ff] shadow-sm border-white/10"
                                            : "text-gray-400 hover:text-gray-200 border-transparent"
                                    }`}
                                >
                                    詞條圖片
                                </button>
                            </div>

                            {keywordEditTab === "basic" && (
                                <div className="flex-1 min-h-0 flex flex-col gap-2.5 mb-3 overflow-hidden">
                                    <div className="grid grid-cols-[1.25fr_1fr] gap-2 shrink-0">
                                        <div className="flex flex-col gap-1">
                                            <span className="text-[11px] font-bold text-gray-400 ml-1">
                                                關鍵詞名稱
                                            </span>
                                            <input
                                                autoFocus
                                                type="text"
                                                value={keywordForm.keyword || ""}
                                                onChange={(e) =>
                                                    setKeywordForm({
                                                        ...keywordForm,
                                                        keyword: e.target.value
                                                    })
                                                }
                                                placeholder="例如：黑蜘蛛"
                                                className="w-full bg-panel-content text-white text-sm font-bold rounded-xl px-3 py-2 outline-none border border-panel-inactive/60 focus:border-panel-active shadow-inner"
                                            />
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <span className="text-[11px] font-bold text-gray-400 ml-1">
                                                副標題
                                            </span>
                                            <input
                                                type="text"
                                                value={keywordForm.subtitle || ""}
                                                onChange={(e) =>
                                                    setKeywordForm({
                                                        ...keywordForm,
                                                        subtitle: e.target.value
                                                    })
                                                }
                                                placeholder="頭銜或分類"
                                                className="w-full bg-panel-content text-gray-200 text-xs font-bold rounded-xl px-3 py-2.5 outline-none border border-panel-inactive/60 focus:border-panel-active shadow-inner"
                                            />
                                        </div>
                                    </div>

                                    <div className="flex flex-col gap-1 shrink-0">
                                        <span className="text-[11px] font-bold text-gray-400 ml-1">
                                            情報卡風格
                                        </span>
                                        <ThemeSwatchPicker
                                            value={keywordForm.themeId || "standard"}
                                            defaultThemeId="standard"
                                            onChange={(themeId) =>
                                                setKeywordForm({ ...keywordForm, themeId })
                                            }
                                        />
                                    </div>

                                    <button
                                        type="button"
                                        onClick={() => {
                                            playClickSound();
                                            setKeywordForm(prev => ({
                                                ...prev,
                                                isVisible: prev.isVisible === false ? true : false
                                            }));
                                        }}
                                        className={`w-full h-9 rounded-xl text-xs font-bold outline-none border flex items-center justify-center gap-1.5 shrink-0 transition-colors ${
                                            keywordForm.isVisible !== false
                                                ? "bg-panel-active/20 border-panel-active text-[#d8b4fe]"
                                                : "bg-panel-content border-panel-inactive/60 text-gray-400 hover:text-white"
                                        }`}
                                    >
                                        {keywordForm.isVisible !== false ? (
                                            <>
                                                <FaEye className="w-3.5 h-3.5" /> 情報圖鑑公開中
                                            </>
                                        ) : (
                                            <>
                                                <FaEyeSlash className="w-3.5 h-3.5" /> 情報圖鑑隱藏中
                                            </>
                                        )}
                                    </button>

                                    <div className="flex-1 min-h-0 flex flex-col gap-1">
                                        <span className="text-[11px] font-bold text-gray-400 ml-1 shrink-0">
                                            背景說明
                                        </span>
                                        <textarea
                                            value={keywordForm.description || ""}
                                            onChange={(e) =>
                                                setKeywordForm({
                                                    ...keywordForm,
                                                    description: e.target.value
                                                })
                                            }
                                            placeholder="輸入背景故事... 支援 [其他關鍵詞] 跳轉"
                                            className="flex-1 min-h-0 w-full bg-panel-content text-gray-200 text-sm rounded-xl p-3 outline-none resize-none overflow-y-auto editor-scrollbar border border-panel-inactive/60 focus:border-panel-active shadow-inner leading-relaxed"
                                        />
                                    </div>
                                </div>
                            )}

                            {keywordEditTab === "image" && (
                                <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar flex flex-col gap-3 mb-3 pr-0.5">
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={handlePickOBRAsset}
                                            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-panel-content hover:bg-panel-inactive text-xs font-bold text-gray-200 outline-none border border-panel-inactive transition-colors"
                                        >
                                            <FaCloudArrowUp className="w-4 h-4 text-panel-active" /> 圖庫選圖
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => fileInputRef.current?.click()}
                                            className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-panel-content hover:bg-panel-inactive text-xs font-bold text-gray-200 outline-none border border-panel-inactive transition-colors"
                                        >
                                            <FaImage className="w-4 h-4 text-amber-400" /> 本機上傳
                                        </button>
                                        {keywordForm.imageUrl && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setKeywordForm({
                                                        ...keywordForm,
                                                        imageUrl: "",
                                                        imageCrop: { ...DEFAULT_IMAGE_CROP }
                                                    })
                                                }
                                                className="px-3 py-2.5 rounded-xl bg-panel-content text-rose-400 hover:text-rose-300 text-xs font-bold outline-none border border-panel-inactive shrink-0"
                                            >
                                                移除
                                            </button>
                                        )}
                                    </div>

                                    {keywordForm.imageUrl ? (
                                        <div className="flex flex-col gap-2">
                                            <div className="w-full h-44 rounded-xl bg-panel-content/80 flex items-center justify-center p-2 overflow-hidden">
                                                <img
                                                    src={keywordForm.imageUrl}
                                                    alt={keywordForm.keyword || "詞條預覽"}
                                                    draggable={false}
                                                    className="max-w-full max-h-full w-auto h-auto object-contain select-none"
                                                />
                                            </div>
                                            <div className="grid grid-cols-3 gap-1 bg-panel-content p-1 rounded-xl">
                                                {(
                                                    [
                                                        { id: "auto", label: "自動判斷" },
                                                        { id: "icon", label: "左側圖示" },
                                                        { id: "banner", label: "完整橫幅" }
                                                    ] as Array<{ id: ItemImageLayout; label: string }>
                                                ).map(opt => (
                                                    <button
                                                        key={opt.id}
                                                        type="button"
                                                        onClick={() => {
                                                            playClickSound();
                                                            setKeywordForm({ ...keywordForm, imageLayout: opt.id });
                                                        }}
                                                        className={`py-1.5 rounded-lg text-[11px] font-bold transition-colors outline-none ${
                                                            (keywordForm.imageLayout || "auto") === opt.id
                                                                ? "bg-panel-active text-white"
                                                                : "text-gray-400 hover:text-white"
                                                        }`}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="w-full h-48 rounded-xl bg-panel-content border border-dashed border-panel-inactive flex flex-col items-center justify-center text-gray-500 text-xs font-bold gap-2">
                                            <FaImage className="w-6 h-6 opacity-40" />
                                            <span>尚未設定詞條配圖</span>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="flex gap-2 pt-3 border-t border-panel-inactive/60 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setEditingKeyword(null);
                                        setKeywordForm({});
                                    }}
                                    className="flex-1 py-2 rounded-xl text-sm font-bold border border-gray-500 text-gray-300 hover:text-white outline-none transition-colors"
                                >
                                    取消
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSaveKeyword}
                                    disabled={!keywordForm.keyword?.trim()}
                                    className="flex-1 py-2 rounded-xl text-sm font-bold bg-panel-active text-white outline-none disabled:opacity-45 hover:opacity-90 transition-opacity"
                                >
                                    儲存詞條
                                </button>
                            </div>
                        </div>
                    );
                }

                return (
                    <div className="fixed inset-0 z-[160] flex flex-col p-3.5 bg-panel-base text-white box-border overflow-hidden animate-in fade-in duration-150">
                        <div className="flex items-center justify-between mb-3 shrink-0">
                            <div className="flex items-center gap-2 relative">
                                <h3 className="font-bold text-white text-base">劇情關鍵詞庫</h3>
                                <div className="relative group/help flex items-center">
                                    <FaCircleQuestion className="w-3.5 h-3.5 text-gray-400 hover:text-white cursor-help transition-colors" />
                                    <div className="absolute left-0 top-6 w-60 p-2.5 rounded-xl bg-panel-content border border-panel-inactive text-[11px] font-bold text-gray-200 shadow-xl opacity-0 pointer-events-none group-hover/help:opacity-100 transition-opacity z-30 leading-relaxed">
                                        在任務或詞條中以 [關鍵詞] 或 [顯示文字|關鍵詞] 包覆即可觸發彈窗。
                                    </div>
                                </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                    type="button"
                                    onClick={startCreateKeyword}
                                    className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold bg-panel-active text-white outline-none hover:brightness-110"
                                >
                                    <FaCirclePlus className="w-3 h-3" /> 新增詞條
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        playClickSound();
                                        setKeywordModalOpen(false);
                                    }}
                                    className="p-1 text-gray-400 hover:text-white outline-none"
                                >
                                    <FaXmark className="w-4 h-4" />
                                </button>
                            </div>
                        </div>

                        <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar flex flex-col gap-2 pr-0.5 pb-2">
                            {keywords.length === 0 ? (
                                <p className="text-xs text-gray-500 text-center py-8 font-bold">
                                    尚無關鍵詞，請點擊右上角新增詞條
                                </p>
                            ) : (
                                keywords.map(item => (
                                    <div
                                        key={item.id}
                                        className="flex items-center justify-between p-2.5 rounded-xl bg-panel-content border border-panel-inactive/70 hover:border-white/20 transition-colors"
                                    >
                                        <div
                                            onClick={() => openKeywordCard(item, false)}
                                            className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer"
                                        >
                                            {item.imageUrl && (
                                                <CroppedImage
                                                    src={item.imageUrl}
                                                    alt={item.keyword}
                                                    crop={item.imageCrop}
                                                    containerClassName="w-9 h-9 rounded-lg shrink-0 border border-white/10"
                                                />
                                            )}
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-baseline gap-2 min-w-0">
                                                    <span className="font-bold text-sm text-amber-400 shrink-0">
                                                        [{item.keyword}]
                                                    </span>
                                                    {item.subtitle && (
                                                        <span className="text-[11px] text-gray-400 truncate min-w-0 flex-1">
                                                            {item.subtitle}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-gray-400 truncate mt-0.5">
                                                    {item.description || "無說明"}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0 ml-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    playClickSound();
                                                    broadcastKeyword(item.id);
                                                }}
                                                className="p-1.5 text-amber-400 hover:text-white outline-none"
                                                title="推送此情報卡至所有玩家畫面"
                                            >
                                                <FaTowerBroadcast className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => startEditKeyword(item)}
                                                className="p-1.5 text-gray-400 hover:text-white outline-none"
                                                title="編輯詞條"
                                            >
                                                <FaPencil className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    confirmDeleteKeywordId === item.id
                                                        ? handleDeleteKeyword(item.id)
                                                        : setConfirmDeleteKeywordId(item.id)
                                                }
                                                onMouseLeave={() => setConfirmDeleteKeywordId(null)}
                                                className={`p-1.5 outline-none ${
                                                    confirmDeleteKeywordId === item.id
                                                        ? "text-rose-500"
                                                        : "text-gray-400 hover:text-rose-400"
                                                }`}
                                                title="刪除詞條"
                                            >
                                                {confirmDeleteKeywordId === item.id ? (
                                                    <FaXmark className="w-3.5 h-3.5" />
                                                ) : (
                                                    <FaTrash className="w-3.5 h-3.5" />
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        <div className="pt-3 border-t border-panel-inactive/60 shrink-0">
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setKeywordModalOpen(false);
                                }}
                                className="w-full py-2 rounded-xl text-sm font-bold bg-panel-inactive text-white hover:bg-panel-active transition-colors outline-none"
                            >
                                返回任務列表
                            </button>
                        </div>
                    </div>
                );
            })()}

            {/* Full-Panel Quest Create and Edit Page */}
            {modalOpen && (
                <div className="fixed inset-0 z-[160] flex flex-col p-3.5 bg-panel-base text-white box-border overflow-hidden animate-in fade-in duration-150">
                    <div className="flex items-center justify-between mb-3 shrink-0">
                        <h3 className="text-base font-bold text-white">
                            {editingQuest ? "編輯任務" : "新增任務"}
                        </h3>
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setModalOpen(false);
                            }}
                            className="p-1 text-gray-400 hover:text-white outline-none"
                        >
                            <FaXmark className="w-4 h-4" />
                        </button>
                    </div>

                    <div className="flex-1 min-h-0 flex flex-col gap-2.5 mb-3 overflow-hidden">
                        <div className="flex flex-col gap-1 shrink-0">
                            <span className="text-[11px] font-bold text-gray-400 ml-1">任務標題</span>
                            <input
                                ref={titleInputRef}
                                autoFocus
                                type="text"
                                value={form.title || ""}
                                onFocus={() => {
                                    activeFieldRef.current = "title";
                                }}
                                onChange={(e) => setForm({ ...form, title: e.target.value })}
                                placeholder={isGM ? "輸入任務名稱，可用 [關鍵詞] 包覆" : "輸入任務名稱"}
                                className="w-full bg-panel-content text-white text-sm font-bold rounded-xl px-3 py-2 outline-none border border-panel-inactive/60 focus:border-panel-active shadow-inner"
                            />
                        </div>

                        <div className="flex-1 min-h-0 flex flex-col gap-1">
                            <span className="text-[11px] font-bold text-gray-400 ml-1 shrink-0">任務說明</span>
                            <textarea
                                ref={descTextareaRef}
                                value={form.description || ""}
                                onFocus={() => {
                                    activeFieldRef.current = "description";
                                }}
                                onChange={(e) => setForm({ ...form, description: e.target.value })}
                                placeholder={
                                    isGM
                                        ? "記錄任務目標與線索... 可輸入 [關鍵詞] 標記劇情詞條"
                                        : "記錄任務目標與線索..."
                                }
                                className="flex-1 min-h-0 w-full bg-panel-content text-gray-200 text-sm rounded-xl p-3 outline-none border border-panel-inactive/60 focus:border-panel-active resize-none overflow-y-auto editor-scrollbar shadow-inner leading-relaxed"
                            />
                        </div>

                        {isGM && keywords.length > 0 && (
                            <div className="flex flex-col gap-1 shrink-0">
                                <span className="text-[11px] font-bold text-gray-400 ml-1">
                                    點擊插入關鍵詞至游標位置
                                </span>
                                <div
                                    ref={marqueeRef}
                                    onMouseEnter={() => {
                                        isMarqueePausedRef.current = true;
                                    }}
                                    onMouseLeave={() => {
                                        isMarqueePausedRef.current = false;
                                    }}
                                    className="flex items-center gap-1.5 overflow-x-auto keyword-scrollbar pt-0.5 pb-1.5"
                                >
                                    {keywords.map(kw => (
                                        <button
                                            key={kw.id}
                                            type="button"
                                            onMouseDown={(e) => e.preventDefault()}
                                            onClick={() => handleInsertSnippetAtCursor(`[${kw.keyword}]`)}
                                            className="px-2.5 py-0.5 rounded-full bg-panel-content hover:bg-panel-active/30 text-amber-400 border border-amber-500/30 text-[11px] font-bold shrink-0 outline-none transition-colors"
                                        >
                                            +[{kw.keyword}]
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        <div className="grid grid-cols-2 gap-2 shrink-0">
                            <div className="flex flex-col gap-1">
                                <span className="text-[11px] font-bold text-gray-400 ml-1">任務分類</span>
                                <StorySelect
                                    value={form.categoryId || categories[0]?.id || ""}
                                    options={categorySelectOptions}
                                    minMenuWidth={150}
                                    onChange={(val) => setForm({ ...form, categoryId: val })}
                                />
                            </div>
                            <div className="flex flex-col gap-1">
                                <span className="text-[11px] font-bold text-gray-400 ml-1">任務狀態</span>
                                <StorySelect
                                    value={form.status || "none"}
                                    options={statusSelectOptions}
                                    minMenuWidth={135}
                                    alignRight={true}
                                    onChange={(val) => setForm({ ...form, status: val as QuestStatus })}
                                />
                            </div>
                        </div>

                        {isGM && (
                            <button
                                type="button"
                                onClick={() => {
                                    playClickSound();
                                    setForm({ ...form, isVisible: !form.isVisible });
                                }}
                                className={`flex items-center justify-center gap-1.5 w-full h-10 rounded-xl text-xs font-bold outline-none border shrink-0 transition-colors ${
                                    form.isVisible
                                        ? "bg-panel-active/20 border-panel-active text-[#d8b4fe]"
                                        : "bg-panel-content border-panel-inactive/60 text-gray-400 hover:text-white"
                                }`}
                            >
                                {form.isVisible ? (
                                    <>
                                        <FaEye className="w-3.5 h-3.5" /> 所有人可見
                                    </>
                                ) : (
                                    <>
                                        <FaEyeSlash className="w-3.5 h-3.5" /> 隱藏任務
                                    </>
                                )}
                            </button>
                        )}
                    </div>

                    <div className="flex gap-2 pt-3 border-t border-panel-inactive/60 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                playClickSound();
                                setModalOpen(false);
                            }}
                            className="flex-1 py-2 rounded-xl text-sm font-bold border border-gray-500 text-gray-300 hover:text-white outline-none transition-colors"
                        >
                            取消
                        </button>
                        <button
                            type="button"
                            onClick={handleSaveQuest}
                            disabled={!form.title?.trim()}
                            className="flex-1 py-2 rounded-xl text-sm font-bold bg-panel-active text-white outline-none disabled:opacity-45 hover:opacity-90 transition-opacity"
                        >
                            儲存
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}