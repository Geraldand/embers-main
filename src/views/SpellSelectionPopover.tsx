// src/views/SpellSelectionPopover.tsx
import { useEffect, useMemo, useState } from "react";
import OBR from "@owlbear-rodeo/sdk";
import {
    FaClockRotateLeft,
    FaMagnifyingGlass,
    FaWandMagicSparkles,
    FaXmark
} from "react-icons/fa6";
import { APP_KEY } from "../config";
import { constants } from "../constants";
import { LOCAL_STORAGE_KEYS, getSettingsValue } from "../components/Settings/settings";
import { getSpell, spellIDs } from "../effects/spellCatalog";
import { resolveSpellThumbnailUrl } from "../effects/thumbnailUtils";
import { selectSpellForCast } from "../effects/spellSelectionBridge";
import { useOBR } from "../react-obr/providers";
import { playClickSound, safeJsonParse } from "../utils";

export const spellPopoverId = constants.SPELL_POPOVER_ID;
export const mostRecentEffectsMetadataKey = `${APP_KEY}/most-recent-effects`;

interface PopoverSpellItem {
    id: string;
    name: string;
    thumbnailUrl: string | null;
    isCustom: boolean;
    isRecent: boolean;
}

function PopoverThumb({ url }: { url: string | null }) {
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        setFailed(false);
    }, [url]);

    if (!url || failed) {
        return (
            <div className="w-8 h-8 rounded-lg bg-panel-base border border-white/10 flex items-center justify-center shrink-0">
                <FaWandMagicSparkles className="w-3.5 h-3.5 text-[#bb99ff]/85" />
            </div>
        );
    }

    return (
        <img
            src={url}
            alt=""
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className="w-8 h-8 rounded-lg object-cover bg-black/40 border border-white/10 shrink-0"
        />
    );
}

async function getMostRecentSpells(): Promise<string[]> {
    const metadata = await OBR.player.getMetadata();
    const list = metadata?.[mostRecentEffectsMetadataKey];
    if (!Array.isArray(list)) return [];
    return list.filter((item): item is string => typeof item === "string");
}

async function pickSpellAndClose(spellId: string) {
    playClickSound();
    const maxRecent = Math.max(
        1,
        Number(getSettingsValue(LOCAL_STORAGE_KEYS.MOST_RECENT_SPELLS_LIST_SIZE)) || 10
    );
    const recent = (await getMostRecentSpells()).filter(id => id !== spellId);
    recent.unshift(spellId);
    if (recent.length > maxRecent) {
        recent.length = maxRecent;
    }

    await OBR.player.setMetadata({
        [mostRecentEffectsMetadataKey]: recent,
        [`${APP_KEY}/spell-parameters`]: {}
    });
    selectSpellForCast(spellId);
    await OBR.popover.close(spellPopoverId);
}

export default function SpellSelectionPopover() {
    const obr = useOBR();
    const [search, setSearch] = useState("");
    const [filterTab, setFilterTab] = useState<"all" | "custom">("all");
    const [recentIds, setRecentIds] = useState<string[]>([]);
    const [allIds, setAllIds] = useState<string[]>([]);

    const isGM = obr.player?.role === "GM";

    useEffect(() => {
        if (!obr.ready || !obr.sceneReady) return;

        Promise.all([OBR.scene.getMetadata(), getMostRecentSpells()]).then(([meta, recent]) => {
            const sceneCustom = Array.isArray(meta[constants.SPELL_LIST_METADATA_KEY])
                ? (meta[constants.SPELL_LIST_METADATA_KEY] as string[])
                : [];
            const localCustom = isGM
                ? safeJsonParse<string[]>(localStorage.getItem(constants.SPELL_LIST_METADATA_KEY), [])
                : [];
            const customIds = Array.from(new Set([...localCustom, ...sceneCustom])).map(id =>
                id.startsWith("$.") ? id : `$.${id}`
            );

            setRecentIds(recent);
            setAllIds(Array.from(new Set([...customIds, ...spellIDs])));
        });
    }, [obr.ready, obr.sceneReady, isGM]);

    const resolvedItems = useMemo(() => {
        const recentSet = new Set(recentIds);
        const list: PopoverSpellItem[] = [];

        for (const id of allIds) {
            const sp = getSpell(id, isGM);
            if (!sp) continue;
            list.push({
                id,
                name: sp.name || id.replace(/^\$\./, ""),
                thumbnailUrl: resolveSpellThumbnailUrl(sp.thumbnail, sp.blueprints),
                isCustom: id.startsWith("$."),
                isRecent: recentSet.has(id)
            });
        }

        return list.sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
    }, [allIds, recentIds, isGM]);

    const filteredItems = useMemo(() => {
        const kw = search.trim().toLowerCase().replaceAll("_", " ");
        return resolvedItems.filter(item => {
            if (filterTab === "custom" && !item.isCustom) return false;
            if (!kw) return true;
            const hayName = item.name.toLowerCase();
            const hayId = item.id.toLowerCase().replaceAll("_", " ").replaceAll(".", " ");
            return hayName.includes(kw) || hayId.includes(kw);
        });
    }, [resolvedItems, filterTab, search]);

    const recentDisplayItems = useMemo(() => {
        if (search.trim() !== "") return [];
        const byId = new Map(filteredItems.map(item => [item.id, item]));
        return recentIds
            .map(id => byId.get(id))
            .filter((item): item is PopoverSpellItem => Boolean(item))
            .slice(0, 5);
    }, [filteredItems, recentIds, search]);

    const otherDisplayItems = useMemo(() => {
        if (recentDisplayItems.length === 0) return filteredItems;
        const shown = new Set(recentDisplayItems.map(item => item.id));
        return filteredItems.filter(item => !shown.has(item.id));
    }, [filteredItems, recentDisplayItems]);

    if (!obr.ready) {
        return null;
    }

    const firstVisible = recentDisplayItems[0] || otherDisplayItems[0];

    return (
        <div
            onKeyDown={e => {
                if (e.code === "Escape") {
                    OBR.popover.close(spellPopoverId);
                } else if (e.code === "Enter" && firstVisible) {
                    pickSpellAndClose(firstVisible.id);
                }
            }}
            className="w-screen h-screen flex flex-col bg-panel-content text-white font-sans rounded-2xl border border-panel-inactive shadow-2xl overflow-hidden select-none"
        >
            {/* Header & Search */}
            <div className="p-3 pb-2 border-b border-panel-inactive flex flex-col gap-2 shrink-0 bg-panel-base/50">
                <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-black text-white">
                        <FaWandMagicSparkles className="w-3.5 h-3.5 text-[#bb99ff]" />
                        快選法術
                    </span>
                    <div className="flex items-center gap-1">
                        <div className="flex bg-panel-base p-0.5 rounded-lg border border-panel-inactive/70">
                            <button
                                type="button"
                                onClick={() => setFilterTab("all")}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold outline-none ${
                                    filterTab === "all"
                                        ? "bg-panel-active text-white"
                                        : "text-gray-400 hover:text-white"
                                }`}
                            >
                                全部
                            </button>
                            <button
                                type="button"
                                onClick={() => setFilterTab("custom")}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold outline-none ${
                                    filterTab === "custom"
                                        ? "bg-panel-active text-white"
                                        : "text-gray-400 hover:text-white"
                                }`}
                            >
                                自訂
                            </button>
                        </div>
                        <button
                            type="button"
                            onClick={() => OBR.popover.close(spellPopoverId)}
                            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 outline-none"
                        >
                            <FaXmark className="w-3.5 h-3.5" />
                        </button>
                    </div>
                </div>

                <div className="flex items-center rounded-xl bg-panel-base border border-panel-inactive focus-within:border-panel-active px-2.5 py-1.5">
                    <FaMagnifyingGlass className="w-3 h-3 text-gray-400 mr-2 shrink-0" />
                    <input
                        autoFocus
                        type="text"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="搜尋法術名稱或代碼，按 Enter 選取..."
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
            </div>

            {/* Results List */}
            <div className="flex-1 min-h-0 overflow-y-auto editor-scrollbar p-2 flex flex-col gap-2">
                {recentDisplayItems.length > 0 && (
                    <div className="flex flex-col gap-1">
                        <span className="flex items-center gap-1 px-1.5 text-[10px] font-black text-gray-400">
                            <FaClockRotateLeft className="w-2.5 h-2.5 text-[#bb99ff]" />
                            最近使用
                        </span>
                        <div className="flex flex-col gap-1">
                            {recentDisplayItems.map(item => (
                                <button
                                    key={`recent-${item.id}`}
                                    type="button"
                                    onClick={() => pickSpellAndClose(item.id)}
                                    className="w-full flex items-center justify-between gap-2 p-1.5 rounded-xl bg-panel-base/80 hover:bg-panel-active/25 border border-white/5 hover:border-panel-active/60 text-left transition-colors outline-none"
                                >
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                        <PopoverThumb url={item.thumbnailUrl} />
                                        <div className="min-w-0 flex-1">
                                            <div className="text-xs font-bold text-white truncate">
                                                {item.name}
                                            </div>
                                            {item.isCustom && (
                                                <div className="text-[10px] font-mono text-gray-400 truncate">
                                                    {item.id}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    {item.isCustom && (
                                        <span className="px-1.5 py-0.5 rounded bg-panel-active/25 text-[10px] font-bold text-[#d8b4fe] shrink-0">
                                            自訂
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {otherDisplayItems.length > 0 && (
                    <div className="flex flex-col gap-1">
                        {recentDisplayItems.length > 0 && (
                            <span className="px-1.5 pt-1 text-[10px] font-black text-gray-400">
                                全部法術
                            </span>
                        )}
                        <div className="divide-y divide-white/5">
                            {otherDisplayItems.map(item => (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => pickSpellAndClose(item.id)}
                                    className="w-full flex items-center justify-between gap-2 p-1.5 hover:bg-white/5 text-left transition-colors outline-none rounded-lg"
                                >
                                    <div className="flex items-center gap-2 min-w-0 flex-1">
                                        <PopoverThumb url={item.thumbnailUrl} />
                                        <div className="min-w-0 flex-1">
                                            <div className="text-xs font-bold text-gray-100 truncate">
                                                {item.name}
                                            </div>
                                            {item.isCustom && (
                                                <div className="text-[10px] font-mono text-gray-400 truncate">
                                                    {item.id}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    {item.isCustom && (
                                        <span className="px-1.5 py-0.5 rounded bg-panel-active/20 text-[10px] font-bold text-[#d8b4fe] shrink-0">
                                            自訂
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {recentDisplayItems.length === 0 && otherDisplayItems.length === 0 && (
                    <div className="py-12 text-center text-xs font-bold text-gray-500">
                        找不到符合條件的法術
                    </div>
                )}
            </div>
        </div>
    );
}