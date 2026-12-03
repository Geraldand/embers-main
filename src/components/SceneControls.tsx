// src/components/SceneControls.tsx
import { useCallback, useEffect, useMemo, useState } from "react";
import OBR, { Item, Player } from "@owlbear-rodeo/sdk";
import {
    FaArrowPointer,
    FaEye,
    FaEyeSlash,
    FaLink,
    FaLinkSlash,
    FaTrash,
    FaWandMagicSparkles,
    FaXmark
} from "react-icons/fa6";
import { ASSET_LOCATION } from "../config";
import { destroySpell, getSpell } from "../effects/spells";
import { effectMetadataKey, spellMetadataKey } from "../effects/effects";
import { MessageType } from "../types/messageListener";
import { Spell } from "../types/spells";
import { useOBR } from "../react-obr/providers";
import { playClickSound } from "../utils";

function ActiveSpellThumb({ spell }: { spell?: Spell }) {
    const [failed, setFailed] = useState(false);

    const src = useMemo(() => {
        if (!spell) return null;
        if (spell.thumbnail) {
            return /^https?:\/\//i.test(spell.thumbnail)
                ? spell.thumbnail
                : `${ASSET_LOCATION}/${spell.thumbnail}`;
        }
        return null;
    }, [spell]);

    if (!src || failed) {
        return (
            <div className="w-8 h-8 rounded-lg bg-panel-base border border-white/10 flex items-center justify-center shrink-0">
                <FaWandMagicSparkles className="w-3.5 h-3.5 text-[#bb99ff]" />
            </div>
        );
    }

    return (
        <img
            src={src}
            alt=""
            onError={() => setFailed(true)}
            className="w-8 h-8 rounded-lg object-cover bg-black/40 border border-white/10 shrink-0"
        />
    );
}

function ActiveSpellCard({
    spellID,
    item,
    casterId,
    casterName,
    isGM
}: {
    spellID?: string;
    item: Item;
    casterId: string;
    casterName: string;
    isGM: boolean;
}) {
    const [attachedToName, setAttachedToName] = useState<string | null>(null);
    const spell = useMemo(() => (spellID ? getSpell(spellID, isGM) : undefined), [spellID, isGM]);

    useEffect(() => {
        if (!item.attachedTo) {
            setAttachedToName(null);
            return;
        }
        OBR.scene.items.getItems([item.attachedTo]).then(found => {
            const first = found[0];
            setAttachedToName((first as any)?.text?.plainText || first?.name || null);
        });
    }, [item.attachedTo]);

    const handleSelect = () => {
        playClickSound();
        OBR.player.select([item.id], false);
    };

    const handleToggleVisibility = () => {
        playClickSound();
        OBR.scene.items.updateItems([item.id], drafts => {
            for (const draft of drafts) {
                draft.visible = !draft.visible;
            }
        });
    };

    const handleToggleDisableHit = () => {
        playClickSound();
        OBR.scene.items.updateItems([item.id], drafts => {
            for (const draft of drafts) {
                draft.disableHit = !draft.disableHit;
            }
        });
    };

    const handleDelete = () => {
        playClickSound();
        if (spellID && spell?.onDestroyBlueprints && spell.onDestroyBlueprints.length > 0) {
            destroySpell(spellID, casterId, [item], isGM);
        }
        OBR.scene.items.deleteItems([item.id]);
    };

    const displayName = spell?.name || spellID?.replace(/^\$\./, "") || item.name || "持續型法術";

    return (
        <div
            className={`flex items-center justify-between gap-2 p-2.5 rounded-xl bg-panel-content border border-white/5 hover:border-panel-active/50 transition-colors ${
                !item.visible ? "opacity-55" : ""
            }`}
        >
            <div onClick={handleSelect} className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                <ActiveSpellThumb spell={spell} />
                <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white truncate">{displayName}</div>
                    <div className="text-[10px] text-gray-400 truncate mt-0.5">
                        {attachedToName ? `附掛於 ${attachedToName}` : `施法者 ${casterName}`}
                    </div>
                </div>
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
                <button
                    type="button"
                    onClick={handleSelect}
                    title="在地圖選取此特效"
                    className="p-1.5 rounded-lg text-gray-300 hover:text-white hover:bg-white/10 outline-none"
                >
                    <FaArrowPointer className="w-3 h-3" />
                </button>
                <button
                    type="button"
                    onClick={handleToggleDisableHit}
                    title={item.disableHit ? "目前鎖定穿透，點擊改為可點選" : "目前可點選，點擊鎖定穿透"}
                    className={`p-1.5 rounded-lg hover:bg-white/10 outline-none ${
                        item.disableHit ? "text-gray-500 hover:text-gray-200" : "text-sky-300"
                    }`}
                >
                    {item.disableHit ? <FaLinkSlash className="w-3 h-3" /> : <FaLink className="w-3 h-3" />}
                </button>
                <button
                    type="button"
                    onClick={handleToggleVisibility}
                    title={item.visible ? "隱藏特效" : "顯示特效"}
                    className={`p-1.5 rounded-lg hover:bg-white/10 outline-none ${
                        item.visible ? "text-[#bb99ff]" : "text-gray-500"
                    }`}
                >
                    {item.visible ? <FaEye className="w-3 h-3" /> : <FaEyeSlash className="w-3 h-3" />}
                </button>
                <button
                    type="button"
                    onClick={handleDelete}
                    title="移除此持續法術"
                    className="p-1.5 rounded-lg text-gray-400 hover:text-rose-400 hover:bg-white/10 outline-none"
                >
                    <FaTrash className="w-3 h-3" />
                </button>
            </div>
        </div>
    );
}

export default function SceneControls() {
    const obr = useOBR();
    const [party, setParty] = useState<Player[]>([]);
    const [player, setPlayer] = useState<Player | null>(null);
    const [globalSpellItems, setGlobalSpellItems] = useState<Item[]>([]);
    const [confirmClearAll, setConfirmClearAll] = useState(false);

    const isGM = obr.player?.role === "GM";

    const filterSpellItems = useCallback((items: Item[]) => {
        return items.filter(
            item =>
                item.metadata[effectMetadataKey] != undefined ||
                item.metadata[spellMetadataKey] != undefined
        );
    }, []);

    useEffect(() => {
        if (!obr.ready || !obr.sceneReady || !isGM) {
            setParty([]);
            return;
        }
        setParty(obr.party);
    }, [obr.ready, obr.sceneReady, obr.party, isGM]);

    useEffect(() => {
        if (!obr.ready || !obr.sceneReady) {
            setPlayer(null);
            return;
        }
        setPlayer(obr.player);
    }, [obr.ready, obr.sceneReady, obr.player]);

    useEffect(() => {
        if (!obr.ready || !obr.sceneReady) return;

        let timeoutId: number;
        const unmountGlobal = OBR.scene.items.onChange(items => {
            clearTimeout(timeoutId);
            timeoutId = window.setTimeout(() => {
                setGlobalSpellItems(filterSpellItems(items));
            }, 250);
        });

        OBR.scene.items.getItems().then(items => {
            setGlobalSpellItems(filterSpellItems(items));
        });

        return () => {
            clearTimeout(timeoutId);
            unmountGlobal();
        };
    }, [obr.ready, obr.sceneReady, filterSpellItems]);

    const groupedEffects = useMemo(() => {
        const knownPlayers = [player, ...party].filter((p): p is Player => p != null);
        const knownMap = new Map(knownPlayers.map(p => [p.id, p]));
        const buckets = new Map<string, { casterId: string; casterName: string; items: Item[] }>();

        for (const item of globalSpellItems) {
            const spellData = item.metadata[spellMetadataKey] as MessageType["spellData"] | undefined;
            const casterId = spellData?.caster || "__other__";
            const knownPlayer = knownMap.get(casterId);

            if (!isGM && player && casterId !== player.id) {
                continue;
            }

            const key = knownPlayer ? knownPlayer.id : "__other__";
            const name = knownPlayer ? knownPlayer.name : "場景其他特效";
            if (!buckets.has(key)) {
                buckets.set(key, { casterId: key, casterName: name, items: [] });
            }
            buckets.get(key)!.items.push(item);
        }

        return Array.from(buckets.values());
    }, [globalSpellItems, player, party, isGM]);

    const visibleItems = useMemo(
        () => groupedEffects.flatMap(g => g.items),
        [groupedEffects]
    );

    const handleClearAll = () => {
        playClickSound();
        if (!confirmClearAll) {
            setConfirmClearAll(true);
            return;
        }
        const ids = visibleItems.map(i => i.id);
        if (ids.length > 0) {
            OBR.scene.items.deleteItems(ids);
        }
        setConfirmClearAll(false);
    };

    if (!player) {
        return (
            <div className="py-10 text-center text-xs font-bold text-gray-500">
                請先開啟一個地圖場景。
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-3 px-1 pb-6 text-white font-sans select-none">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-panel-inactive">
                <div className="flex items-center gap-2 min-w-0">
                    <FaWandMagicSparkles className="w-4 h-4 text-[#bb99ff] shrink-0" />
                    <h3 className="text-sm font-black text-white truncate">運行中法術</h3>
                    <span className="text-[11px] font-mono font-bold text-gray-400">
                        {visibleItems.length}
                    </span>
                </div>

                {visibleItems.length > 0 && (
                    <button
                        type="button"
                        onClick={handleClearAll}
                        onMouseLeave={() => setConfirmClearAll(false)}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black transition-colors outline-none shrink-0 ${
                            confirmClearAll
                                ? "bg-rose-600 text-white"
                                : "bg-panel-content hover:bg-panel-inactive text-gray-300 hover:text-rose-300 border border-white/10"
                        }`}
                    >
                        {confirmClearAll ? (
                            <>
                                <FaXmark className="w-3 h-3" /> 確認清除
                            </>
                        ) : (
                            <>
                                <FaTrash className="w-2.5 h-2.5" /> 清除全部
                            </>
                        )}
                    </button>
                )}
            </div>

            {visibleItems.length === 0 ? (
                <div className="py-10 px-4 rounded-2xl border border-dashed border-panel-inactive bg-panel-content/40 text-center flex flex-col items-center gap-2">
                    <FaWandMagicSparkles className="w-6 h-6 text-[#bb99ff] opacity-50" />
                    <p className="text-xs font-bold text-gray-300">目前沒有常駐運行中的法術</p>
                    <p className="text-[11px] text-gray-400 leading-relaxed max-w-[230px]">
                        施放持續型光環、牆體或召喚物後，皆會自動列於此處供快速隱藏、選取或一鍵移除。
                    </p>
                </div>
            ) : (
                <div className="flex flex-col gap-3.5">
                    {groupedEffects.map(group => (
                        <div key={group.casterId} className="flex flex-col gap-2">
                            <div className="flex items-center justify-between px-0.5">
                                <span className="text-xs font-black text-gray-300">{group.casterName}</span>
                                <span className="text-[10px] font-mono font-bold text-gray-500">
                                    {group.items.length} 項
                                </span>
                            </div>
                            <div className="flex flex-col gap-2">
                                {group.items.map(item => {
                                    const spellData = item.metadata[spellMetadataKey] as
                                        | MessageType["spellData"]
                                        | undefined;
                                    return (
                                        <ActiveSpellCard
                                            key={item.id}
                                            spellID={spellData?.name}
                                            item={item}
                                            casterId={group.casterId}
                                            casterName={group.casterName}
                                            isGM={isGM}
                                        />
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}