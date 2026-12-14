// src/components/StoryManager/store.ts
import OBR from "@owlbear-rodeo/sdk";
import { useState, useEffect } from "react";
import { Quest, QuestCategory, Recap, Shop, LootSource, LegacyItem, LogEntry, KeywordItem } from "./types";
import {
    idbGet,
    idbSet,
    loadWithLegacyMigration,
    notifyStoryIdbChanged,
    subscribeStoryIdbChanges
} from "./storyIdb";
import {
    STORY_SYNC_CHANNEL,
    createChunkedReceiver,
    sendCompressedBroadcast
} from "./storySyncCodec";

const GM_STORAGE_KEY = "eu.armindo.embers/story-data";
const PLAYER_STORAGE_KEY = "eu.armindo.embers/story-data-player";
const VERSION_STORAGE_PREFIX = "eu.armindo.embers/story-version-local/";
const TX_LOCK_KEY = "eu.armindo.embers/story-recent-txs";
const META_VERSION_KEY = "eu.armindo.embers/story-version";
const SHOP_EVENT_CHANNEL = "com.yourname.character-sheet-extension/shop-events";
const MAX_LOGS = 20;
const MAX_TRACKED_TXS = 60;

const processedTransactions = new Set<string>();

function cloneStorySnapshot<T>(value: T): T {
    try {
        if (typeof structuredClone === "function") {
            return structuredClone(value);
        }
    } catch {
        // Fall through to JSON clone
    }
    return JSON.parse(JSON.stringify(value));
}

const sendCompressedSync = (payload: any, options: { destination: "ALL" | "REMOTE" | "LOCAL" }) =>
    sendCompressedBroadcast(STORY_SYNC_CHANNEL, payload, options);

interface StoryData {
    questCategories: QuestCategory[];
    quests: Quest[];
    keywords: KeywordItem[];
    recaps: Recap[];
    shops: Shop[];
    loots: LootSource[];
    legacies: LegacyItem[];
    logs: LogEntry[];
}

const defaultData: StoryData = {
    questCategories: [
        { id: "main", name: "主線任務", isVisible: true, themeId: "panel" },
        { id: "side", name: "支線任務", isVisible: true, themeId: "panel" },
        { id: "rumor", name: "傳聞與趣事", isVisible: true, themeId: "panel" }
    ],
    quests: [],
    keywords: [],
    recaps: [],
    shops: [],
    loots: [],
    legacies: [],
    logs: []
};

export type StoryInitMode = "background" | "ui";

class StoryStore {
    data: StoryData = { ...defaultData };
    isGM = false;
    listeners: (() => void)[] = [];
    currentVersion = 0;
    unread: Record<number, boolean> = { 0: false, 1: false, 2: false, 3: false };
    unreadQuestIds: Record<string, boolean> = {};

    private initializedMode: StoryInitMode | null = null;
    private initPromise: Promise<void> | null = null;
    private publishTimer: number | null = null;
    private syncCheckTimer: number | null = null;
    private txQueue: Promise<void> = Promise.resolve();
    private persistQueue: Promise<void> = Promise.resolve();
    private cleanupFns: (() => void)[] = [];

    private getStorageKey = (): string => {
        return this.isGM
            ? `${GM_STORAGE_KEY}/${OBR.room.id}`
            : `${PLAYER_STORAGE_KEY}/${OBR.room.id}`;
    };

    private getVersionStorageKey = (): string => {
        return `${VERSION_STORAGE_PREFIX}${this.isGM ? "gm" : "player"}/${OBR.room.id}`;
    };

    private readSavedVersion = (): number => {
        try {
            const raw = localStorage.getItem(this.getVersionStorageKey());
            return raw ? Number(raw) || 0 : 0;
        } catch {
            return 0;
        }
    };

    private writeSavedVersion = (version: number) => {
        try {
            localStorage.setItem(this.getVersionStorageKey(), String(version));
        } catch {
            // Ignore quota errors
        }
    };

    private applyLoadedData = (parsed: any) => {
        this.data = { ...defaultData, ...parsed };
        if (!this.data.questCategories || this.data.questCategories.length === 0) {
            this.data.questCategories = defaultData.questCategories;
        }
        this.data.questCategories = this.data.questCategories.map(c => ({
            ...c,
            isVisible: c.isVisible ?? true,
            themeId: c.themeId || "panel"
        }));
        this.data.keywords = (this.data.keywords || []).map(k => ({
            ...k,
            isVisible: k.isVisible ?? true,
            revealedSecrets: k.revealedSecrets || []
        }));
        this.data.logs = (this.data.logs || []).slice(0, MAX_LOGS);
    };

    // Serialize IndexedDB writes so rapid edits never overwrite each other out of order
    private persistCurrentData = (version: number): Promise<void> => {
        const key = this.getStorageKey();
        const snapshot: StoryData = cloneStorySnapshot(this.data);
        this.writeSavedVersion(version);
        this.persistQueue = this.persistQueue
            .then(async () => {
                await idbSet(key, snapshot);
                notifyStoryIdbChanged(key, version);
            })
            .catch(err => {
                console.error("Failed to persist story data to IndexedDB", err);
            });
        return this.persistQueue;
    };

    // Reload latest state from IndexedDB after pending local writes complete
    private reloadFromStorage = async () => {
        await this.persistQueue;
        const saved = await idbGet<StoryData>(this.getStorageKey());
        if (!saved) return;
        this.applyLoadedData(saved);
        const storedVersion = this.readSavedVersion();
        if (storedVersion > this.currentVersion) {
            this.currentVersion = storedVersion;
        }
    };

    private reloadGMDataFromStorage = async () => {
        if (!this.isGM) return;
        await this.reloadFromStorage();
    };

    // Bounded multi-ID transaction deduplication across concurrent players and multiple GM frames
    private claimTransaction = (txId?: string): boolean => {
        if (!txId) return true;
        if (processedTransactions.has(txId)) return false;

        const storageKey = `${TX_LOCK_KEY}/${OBR.room.id}`;
        let recentIds: string[] = [];
        try {
            const raw = localStorage.getItem(storageKey);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) recentIds = parsed;
            }
        } catch {
            recentIds = [];
        }

        if (recentIds.includes(txId)) {
            processedTransactions.add(txId);
            return false;
        }

        processedTransactions.add(txId);
        recentIds.push(txId);
        if (recentIds.length > MAX_TRACKED_TXS) {
            const trimmed = recentIds.splice(0, recentIds.length - MAX_TRACKED_TXS);
            trimmed.forEach(old => processedTransactions.delete(old));
        }
        try {
            localStorage.setItem(storageKey, JSON.stringify(recentIds));
        } catch {
            // Ignore quota errors
        }
        return true;
    };

    // Filter out hidden items and limit logs before syncing to players
    getPlayerSyncData = (): StoryData => {
        return {
            questCategories: this.data.questCategories,
            quests: this.data.quests.filter(q => q.isVisible !== false),
            keywords: (this.data.keywords || []).filter(k => k.isVisible !== false),
            recaps: this.data.recaps,
            shops: this.data.shops
                .filter(s => s.isVisible !== false)
                .map(s => ({
                    ...s,
                    items: s.items.filter(i => i.isVisible !== false),
                    boughtItems: (s.boughtItems || []).filter(i => i.isVisible !== false)
                })),
            loots: this.data.loots.filter(l => l.isVisible !== false),
            legacies: this.data.legacies.filter(l => l.isVisible !== false),
            logs: (this.data.logs || []).slice(0, MAX_LOGS)
        };
    };

    saveSingleQuest = (quest: Quest) => {
        if (this.isGM) {
            const exists = this.data.quests.find(q => q.id === quest.id);
            this.saveQuests(
                exists
                    ? this.data.quests.map(q => (q.id === quest.id ? quest : q))
                    : [...this.data.quests, quest]
            );
        } else {
            sendCompressedSync({ type: "PLAYER_SAVE_QUEST", quest }, { destination: "REMOTE" });
        }
    };

    deleteSingleQuest = (questId: string) => {
        if (this.isGM) {
            this.saveQuests(this.data.quests.filter(q => q.id !== questId));
        } else {
            sendCompressedSync({ type: "PLAYER_DELETE_QUEST", questId }, { destination: "REMOTE" });
        }
    };

    reorderQuests = (newQuests: Quest[]) => {
        if (this.isGM) {
            this.saveQuests(newQuests);
        } else {
            sendCompressedSync({ type: "PLAYER_REORDER_QUESTS", quests: newQuests }, { destination: "REMOTE" });
        }
    };

    saveCategoriesProxy = (cats: QuestCategory[]) => {
        if (this.isGM) {
            this.saveQuestCategories(cats);
        } else {
            sendCompressedSync({ type: "PLAYER_SAVE_CATEGORIES", cats }, { destination: "REMOTE" });
        }
    };

    dispose = () => {
        if (this.publishTimer) {
            window.clearTimeout(this.publishTimer);
            this.publishTimer = null;
        }
        if (this.syncCheckTimer) {
            window.clearTimeout(this.syncCheckTimer);
            this.syncCheckTimer = null;
        }
        for (const fn of this.cleanupFns) {
            try {
                fn();
            } catch {
                // Ignore cleanup errors
            }
        }
        this.cleanupFns = [];
        this.initializedMode = null;
        this.initPromise = null;
    };

    ensureReady = (mode: StoryInitMode = "ui"): Promise<void> => {
        if (this.initializedMode === mode || (this.initializedMode === "background" && mode === "ui")) {
            return this.initPromise ?? Promise.resolve();
        }
        if (this.initPromise && this.initializedMode === mode) {
            return this.initPromise;
        }
        return this.init({ roleMode: mode });
    };

    init = async (options?: { roleMode?: StoryInitMode }) => {
        const mode: StoryInitMode = options?.roleMode ?? "ui";

        // Prevent redundant duplicate re-initialization in the same iframe
        if (this.initializedMode === mode && this.initPromise) {
            return this.initPromise;
        }
        if (this.initializedMode && this.initializedMode !== mode) {
            this.dispose();
        }

        const runInit = async () => {
            if (!OBR.isReady) {
                await new Promise<void>(resolve => {
                    OBR.onReady(() => resolve());
                });
            }

            const [role, roomMeta] = await Promise.all([
                OBR.player.getRole(),
                OBR.room.getMetadata().catch(() => ({} as Record<string, unknown>))
            ]);
            this.isGM = role === "GM";

            const storageKey = this.getStorageKey();
            const saved = await loadWithLegacyMigration<StoryData>(storageKey);
            const localVer = this.readSavedVersion();
            const roomVer = Number(roomMeta?.[META_VERSION_KEY]) || 0;

            if (saved) {
                this.applyLoadedData(saved);
                this.currentVersion = localVer || roomVer || 0;
                this.notify();
            }

            // Always listen for cross-iframe IndexedDB updates via BroadcastChannel (zero network cost)
            const unsubIdb = subscribeStoryIdbChanges(storageKey, async () => {
                await this.reloadFromStorage();
                this.notify();
            });
            this.cleanupFns.push(unsubIdb);

            const decodeStorySync = createChunkedReceiver();

            // UI iframes stay lean: read from IndexedDB + BroadcastChannel and listen only for UI events
            if (mode === "ui") {
                const unsubUiEvents = OBR.broadcast.onMessage(STORY_SYNC_CHANNEL, msg => {
                    const payload = decodeStorySync<any>(msg.data);
                    if (!payload) return;
                    if (payload.type === "FORCE_OPEN_LEGACY") {
                        window.dispatchEvent(
                            new CustomEvent("force-open-legacy", {
                                detail: payload.legacy?.id || payload.legacyId
                            })
                        );
                    } else if (payload.type === "FORCE_OPEN_KEYWORD") {
                        window.dispatchEvent(
                            new CustomEvent("force-open-keyword", { detail: payload.keyword })
                        );
                    } else if (payload.type === "GIFT_RECEIVED") {
                        window.dispatchEvent(new CustomEvent("gift-received", { detail: payload }));
                    } else if (payload.type === "UPDATE_LEGACY_NOTES") {
                        window.dispatchEvent(
                            new CustomEvent("legacy-notes-updated", {
                                detail: { legacyId: payload.legacyId, notes: payload.notes }
                            })
                        );
                    } else if (payload.type === "SYNC_FULL_STATE" && !this.isGM) {
                        // Track unread badges in the active popover when remote GM pushes fresh data
                        if (payload.version && payload.version > this.currentVersion && this.currentVersion !== 0) {
                            this.computeUnreadDiffs(payload.data);
                            this.notify();
                        }
                    }
                });
                this.cleanupFns.push(unsubUiEvents);

                // Only request sync from UI if player has no local data at all yet
                if (!this.isGM && (!saved || (roomVer > 0 && roomVer > this.currentVersion))) {
                    sendCompressedSync({ type: "REQUEST_SYNC" }, { destination: "REMOTE" }).catch(() => {});
                }
                return;
            }

            // Authoritative BACKGROUND mode (runs once in background.html even when popover is closed)
            const unsubRoomMeta = OBR.room.onMetadataChange(meta => {
                const newVersion = Number(meta[META_VERSION_KEY]) || 0;
                if (!this.isGM && newVersion > this.currentVersion) {
                    if (this.syncCheckTimer) window.clearTimeout(this.syncCheckTimer);
                    this.syncCheckTimer = window.setTimeout(() => {
                        if (newVersion > this.currentVersion) {
                            sendCompressedSync({ type: "REQUEST_SYNC" }, { destination: "REMOTE" }).catch(() => {});
                        }
                    }, 900);
                }
            });
            this.cleanupFns.push(unsubRoomMeta);

            const unsubSync = OBR.broadcast.onMessage(STORY_SYNC_CHANNEL, async msg => {
                const payload = decodeStorySync<any>(msg.data);
                if (!payload || typeof payload.type !== "string") return;

                if (payload.type === "REQUEST_SHOPS") {
                    if (!this.isGM) return;
                    await this.reloadGMDataFromStorage();
                    const visibleShops = this.data.shops.filter(s => s.isVisible !== false);
                    sendCompressedSync(
                        {
                            type: "SYNC_SHOPS",
                            shops: visibleShops
                        },
                        { destination: "REMOTE" }
                    ).catch(() => {});
                    return;
                }

                if (payload.type === "REQUEST_SYNC" && this.isGM) {
                    await this.reloadGMDataFromStorage();
                    if (!this.currentVersion) this.currentVersion = Date.now();
                    sendCompressedSync(
                        {
                            type: "SYNC_FULL_STATE",
                            version: this.currentVersion,
                            data: this.getPlayerSyncData(),
                            targetConnectionId: msg.connectionId
                        },
                        { destination: "REMOTE" }
                    ).catch(() => {});
                } else if (payload.type === "SYNC_FULL_STATE" && !this.isGM) {
                    const myConnectionId = await OBR.player.getConnectionId();
                    if (
                        payload.targetConnectionId &&
                        payload.targetConnectionId !== "ALL" &&
                        payload.targetConnectionId !== myConnectionId
                    ) {
                        return;
                    }
                    if (payload.version && payload.version < this.currentVersion) return;

                    if (this.currentVersion !== 0) {
                        this.computeUnreadDiffs(payload.data);
                    }
                    this.applyLoadedData({ ...payload.data, keywords: payload.data?.keywords || [] });
                    this.currentVersion = payload.version || Date.now();
                    await this.persistCurrentData(this.currentVersion);
                    this.notify();
                } else if (payload.type === "FORCE_OPEN_LEGACY" && !this.isGM) {
                    const myId = await OBR.player.getId();
                    const targets = Array.isArray(payload.targets) ? payload.targets : ["ALL"];
                    if (targets.includes("ALL") || targets.includes(myId)) {
                        if (payload.legacy) {
                            try {
                                localStorage.setItem(
                                    "eu.armindo.embers/current-broadcast-legacy",
                                    JSON.stringify(payload.legacy)
                                );
                            } catch {
                                // Ignore storage errors
                            }
                        }
                        OBR.modal
                            .open({
                                id: "eu.armindo.embers/legacy-reader",
                                url: payload.legacy?.id
                                    ? `/?view=legacy-reader&legacyId=${encodeURIComponent(payload.legacy.id)}`
                                    : "/?view=legacy-reader",
                                width: 500,
                                height: 650
                            })
                            .catch(() => {});
                    }
                } else if (payload.type === "GIFT_RECEIVED") {
                    if (this.isGM && payload.logMessage) {
                        await this.reloadGMDataFromStorage();
                        this.recordLogInternal(payload.logMessage);
                        this.publishData();
                    }
                } else if (payload.type === "UPDATE_LEGACY_NOTES") {
                    if (this.isGM) {
                        await this.reloadGMDataFromStorage();
                        this.data.legacies = this.data.legacies.map(l =>
                            l.id === payload.legacyId ? { ...l, partyNotes: payload.notes } : l
                        );
                        this.publishData();
                    } else {
                        this.data.legacies = this.data.legacies.map(l =>
                            l.id === payload.legacyId ? { ...l, partyNotes: payload.notes } : l
                        );
                        await this.persistCurrentData(Date.now());
                        this.notify();
                    }
                } else if (payload.type === "TOGGLE_QUEST" && this.isGM) {
                    await this.reloadGMDataFromStorage();
                    this.saveQuests(
                        this.data.quests.map(q =>
                            q.id === payload.questId ? { ...q, isCompleted: !q.isCompleted } : q
                        )
                    );
                } else if (payload.type === "PLAYER_SAVE_QUEST" && this.isGM) {
                    await this.reloadGMDataFromStorage();
                    const incomingQuest = payload.quest;
                    const exists = this.data.quests.find(q => q.id === incomingQuest.id);
                    this.saveQuests(
                        exists
                            ? this.data.quests.map(q => (q.id === incomingQuest.id ? incomingQuest : q))
                            : [...this.data.quests, incomingQuest]
                    );
                } else if (payload.type === "PLAYER_DELETE_QUEST" && this.isGM) {
                    await this.reloadGMDataFromStorage();
                    this.saveQuests(this.data.quests.filter(q => q.id !== payload.questId));
                } else if (payload.type === "PLAYER_REORDER_QUESTS" && this.isGM) {
                    await this.reloadGMDataFromStorage();
                    if (Array.isArray(payload.quests)) {
                        const hiddenQuests = this.data.quests.filter(q => q.isVisible === false);
                        const reorderedIds = new Set(payload.quests.map((q: Quest) => q.id));
                        const remainingHidden = hiddenQuests.filter(q => !reorderedIds.has(q.id));
                        this.saveQuests([...payload.quests, ...remainingHidden]);
                    }
                } else if (payload.type === "PLAYER_SAVE_CATEGORIES" && this.isGM) {
                    await this.reloadGMDataFromStorage();
                    this.saveQuestCategories(payload.cats);
                }
            });
            this.cleanupFns.push(unsubSync);

            const unsubShop = OBR.broadcast.onMessage(SHOP_EVENT_CHANNEL, msg => {
                const data = msg.data as any;
                if (!data || !this.isGM) return;

                if (
                    data.type !== "PURCHASE_REQUEST" &&
                    data.type !== "LOOT_REQUEST" &&
                    data.type !== "SELL_REQUEST"
                ) {
                    return;
                }

                // Enqueue every transaction sequentially to prevent concurrent stock race conditions
                this.txQueue = this.txQueue
                    .then(async () => {
                        if (!this.claimTransaction(data.transactionId)) return;
                        await this.reloadGMDataFromStorage();

                        const sender = (await OBR.party.getPlayers()).find(
                            p => p.connectionId === msg.connectionId
                        );
                        const playerName = sender ? sender.name : "某人";
                        const reqQty = Math.floor(Number(data.quantity) || 0);

                        if (reqQty <= 0) return;

                        if (data.type === "PURCHASE_REQUEST") {
                            const shop = this.data.shops.find(s => s.id === data.shopId);
                            let isBoughtItem = Boolean(data.isBoughtItem);
                            let item = isBoughtItem
                                ? shop?.boughtItems?.find(i => i.id === data.item.id)
                                : shop?.items.find(i => i.id === data.item.id);

                            if (!item && shop?.boughtItems) {
                                item = shop.boughtItems.find(i => i.id === data.item.id);
                                if (item) isBoughtItem = true;
                            }

                            if (shop && item && item.quantity >= reqQty) {
                                const safePriceMult = Math.max(0, Number(shop.priceMultiplier) || 1);
                                const finalUnitCost = isBoughtItem
                                    ? Math.max(0, Number(item.cost.toFixed(2)))
                                    : Number((Math.max(0, Number(item.cost) || 0) * safePriceMult).toFixed(2));
                                let newShop: Shop;
                                if (isBoughtItem) {
                                    const newQuantity = item.quantity - reqQty;
                                    const newBoughtItems =
                                        newQuantity > 0
                                            ? shop.boughtItems!.map(i =>
                                                  i.id === item!.id ? { ...i, quantity: newQuantity } : i
                                              )
                                            : shop.boughtItems!.filter(i => i.id !== item!.id);
                                    newShop = { ...shop, boughtItems: newBoughtItems };
                                } else {
                                    newShop = {
                                        ...shop,
                                        items: shop.items.map(i =>
                                            i.id === item!.id
                                                ? { ...i, quantity: i.quantity - reqQty }
                                                : i
                                        )
                                    };
                                }

                                const purchasedItemPayload = {
                                    ...item,
                                    cost: finalUnitCost,
                                    quantity: reqQty
                                };

                                this.data.shops = this.data.shops.map(s => (s.id === shop.id ? newShop : s));
                                this.recordLogInternal(
                                    `${playerName} 在 ${shop.name} 購買了 ${reqQty} 個 ${item.name}，單價 ${finalUnitCost.toFixed(2)} GP`
                                );
                                this.unread[1] = true;
                                this.publishData();

                                await OBR.broadcast.sendMessage(
                                    SHOP_EVENT_CHANNEL,
                                    {
                                        type: "PURCHASE_RESPONSE",
                                        success: true,
                                        transactionId: data.transactionId,
                                        targetConnectionId: msg.connectionId,
                                        message: `購買成功！共花費 ${(finalUnitCost * reqQty).toFixed(2)} GP`,
                                        itemName: item.name,
                                        shopName: shop.name,
                                        item: item.isService ? undefined : purchasedItemPayload,
                                        serviceItem: item.isService ? purchasedItemPayload : undefined,
                                        grantedStatus: item.grantedStatus
                                            ? {
                                                  ...item.grantedStatus,
                                                  source: `商店：${shop.name}`
                                              }
                                            : undefined,
                                        quantity: reqQty,
                                        cost: finalUnitCost,
                                        targetTokenId: data.targetTokenId
                                    },
                                    { destination: "ALL" }
                                );
                            } else {
                                await OBR.broadcast.sendMessage(
                                    SHOP_EVENT_CHANNEL,
                                    {
                                        type: "PURCHASE_RESPONSE",
                                        success: false,
                                        transactionId: data.transactionId,
                                        targetConnectionId: msg.connectionId,
                                        message: "庫存不足或商店不存在！"
                                    },
                                    { destination: "ALL" }
                                );
                            }
                        } else if (data.type === "LOOT_REQUEST") {
                            const source = this.data.loots.find(s => s.id === data.sourceId);
                            const item = source?.items.find(i => i.id === data.item.id);
                            if (source && item && (item.isInfinite || item.quantity >= reqQty)) {
                                const newSource = {
                                    ...source,
                                    items: source.items.map(i =>
                                        i.id === item.id && !i.isInfinite
                                            ? { ...i, quantity: i.quantity - reqQty }
                                            : i
                                    )
                                };

                                this.data.loots = this.data.loots.map(s =>
                                    s.id === source.id ? newSource : s
                                );
                                this.recordLogInternal(`${playerName} 拾取了 ${reqQty} 個 ${item.name}`);
                                this.unread[2] = true;
                                this.publishData();

                                await OBR.broadcast.sendMessage(
                                    SHOP_EVENT_CHANNEL,
                                    {
                                        type: "LOOT_RESPONSE",
                                        success: true,
                                        transactionId: data.transactionId,
                                        targetConnectionId: msg.connectionId,
                                        message: `已拾取 ${item.name} x${reqQty}`,
                                        item: item.isCurrency ? undefined : item,
                                        currencyItem: item.isCurrency ? item : undefined,
                                        quantity: reqQty,
                                        targetTokenId: data.targetTokenId,
                                        sourceId: data.sourceId
                                    },
                                    { destination: "ALL" }
                                );
                            } else {
                                await OBR.broadcast.sendMessage(
                                    SHOP_EVENT_CHANNEL,
                                    {
                                        type: "LOOT_RESPONSE",
                                        success: false,
                                        transactionId: data.transactionId,
                                        targetConnectionId: msg.connectionId,
                                        message: "戰利品已被拿完或不存在！"
                                    },
                                    { destination: "ALL" }
                                );
                            }
                        } else if (data.type === "SELL_REQUEST") {
                            const shop = this.data.shops.find(s => s.id === data.shopId);
                            if (shop) {
                                const buybackMult = Math.min(1, Math.max(0, shop.buybackMultiplier ?? 1));
                                if (buybackMult <= 0) {
                                    await OBR.broadcast.sendMessage(
                                        SHOP_EVENT_CHANNEL,
                                        {
                                            type: "SELL_RESPONSE",
                                            success: false,
                                            transactionId: data.transactionId,
                                            targetConnectionId: msg.connectionId,
                                            message: "本店目前不收購物品！"
                                        },
                                        { destination: "ALL" }
                                    );
                                    return;
                                }

                                const baseItemCost = Math.max(0, Number(data.item.cost) || 0);
                                const unitRevenue = Number((baseItemCost * buybackMult).toFixed(2));

                                const bought = shop.boughtItems ? [...shop.boughtItems] : [];
                                const existingIndex = bought.findIndex(
                                    i => i.name === data.item.name && Number(i.cost) === unitRevenue
                                );
                                if (existingIndex !== -1) {
                                    bought[existingIndex] = {
                                        ...bought[existingIndex],
                                        quantity: bought[existingIndex].quantity + reqQty
                                    };
                                } else {
                                    bought.push({
                                        ...data.item,
                                        cost: unitRevenue,
                                        quantity: reqQty,
                                        id: Math.random().toString(36).substring(2, 9),
                                        isVisible: true
                                    });
                                }

                                const newShop = { ...shop, boughtItems: bought };

                                this.data.shops = this.data.shops.map(s => (s.id === shop.id ? newShop : s));
                                this.recordLogInternal(
                                    `${playerName} 販售了 ${reqQty} 個 ${data.item.name} 給 ${shop.name}，單價 ${unitRevenue.toFixed(2)} GP`
                                );
                                this.unread[1] = true;
                                this.publishData();

                                await OBR.broadcast.sendMessage(
                                    SHOP_EVENT_CHANNEL,
                                    {
                                        type: "SELL_RESPONSE",
                                        success: true,
                                        transactionId: data.transactionId,
                                        targetConnectionId: msg.connectionId,
                                        targetTokenId: data.targetTokenId,
                                        itemId: data.item.id,
                                        itemName: data.item.name,
                                        quantity: reqQty,
                                        revenue: unitRevenue
                                    },
                                    { destination: "ALL" }
                                );
                            }
                        }
                    })
                    .catch(err => {
                        console.error("Failed to process shop transaction", err);
                    });
            });
            this.cleanupFns.push(unsubShop);

            // Sync only when genuinely stale — NEVER flood full-state LZString compression on every startup
            if (this.isGM) {
                if (!roomVer && saved) {
                    const initialVer = this.currentVersion || Date.now();
                    this.currentVersion = initialVer;
                    this.writeSavedVersion(initialVer);
                    OBR.room.setMetadata({ [META_VERSION_KEY]: initialVer }).catch(() => {});
                }
            } else {
                if (!saved || (roomVer > 0 && roomVer > this.currentVersion)) {
                    await sendCompressedSync({ type: "REQUEST_SYNC" }, { destination: "REMOTE" }).catch(
                        () => {}
                    );
                }
            }
        };

        this.initializedMode = mode;
        this.initPromise = runInit();
        return this.initPromise;
    };

    private computeUnreadDiffs = (incoming: StoryData) => {
        const checkUnread = (oldArr: any[], newArr: any[]) => {
            const oldMap = new Map((oldArr || []).map(i => [i.id, i]));
            for (const newItem of newArr || []) {
                if (newItem.isVisible === false) continue;
                const oldItem = oldMap.get(newItem.id);
                if (!oldItem || JSON.stringify(oldItem) !== JSON.stringify(newItem)) return true;
            }
            return false;
        };

        const oldQuestMap = new Map((this.data.quests || []).map(q => [q.id, q]));
        for (const newQuest of incoming?.quests || []) {
            if (newQuest.isVisible === false) continue;
            const oldQuest = oldQuestMap.get(newQuest.id);
            if (!oldQuest || JSON.stringify(oldQuest) !== JSON.stringify(newQuest)) {
                this.unread[0] = true;
                this.unreadQuestIds[newQuest.id] = true;
            }
        }

        if (checkUnread(this.data.shops, incoming?.shops)) this.unread[1] = true;
        if (checkUnread(this.data.loots, incoming?.loots)) this.unread[2] = true;
        if (checkUnread(this.data.legacies, incoming?.legacies)) this.unread[3] = true;
    };

    private recordLogInternal = (message: string) => {
        const newLog: LogEntry = { id: Math.random().toString(), time: Date.now(), message };
        this.data.logs = [newLog, ...(this.data.logs || [])].slice(0, MAX_LOGS);
    };

    publishData = () => {
        if (!this.isGM) return;
        this.currentVersion = Date.now();
        this.persistCurrentData(this.currentVersion);
        this.notify();

        if (this.publishTimer) {
            window.clearTimeout(this.publishTimer);
        }

        this.publishTimer = window.setTimeout(async () => {
            this.publishTimer = null;
            await this.reloadGMDataFromStorage();
            await OBR.room.setMetadata({ [META_VERSION_KEY]: this.currentVersion }).catch(() => {});
            await sendCompressedSync(
                {
                    type: "SYNC_FULL_STATE",
                    version: this.currentVersion,
                    data: this.getPlayerSyncData(),
                    targetConnectionId: "ALL"
                },
                { destination: "REMOTE" }
            ).catch(() => {});
        }, 280);
    };

    broadcastLegacy = (legacyId: string, targetPlayerIds: string[] = ["ALL"]) => {
        if (!this.isGM) return;
        const legacy = this.data.legacies.find(l => l.id === legacyId);
        if (legacy) {
            sendCompressedSync(
                {
                    type: "FORCE_OPEN_LEGACY",
                    legacy,
                    targets: targetPlayerIds
                },
                { destination: "REMOTE" }
            ).catch(() => {});
        }
    };

    broadcastKeyword = (keywordId: string) => {
        if (!this.isGM) return;
        const kw = this.data.keywords.find(k => k.id === keywordId);
        if (kw) {
            sendCompressedSync(
                {
                    type: "FORCE_OPEN_KEYWORD",
                    keyword: kw
                },
                { destination: "ALL" }
            ).catch(() => {});
        }
    };

    updateLegacyLive = (legacy: LegacyItem) => {
        if (!this.isGM) return;
        this.saveLegacies(this.data.legacies.map(l => (l.id === legacy.id ? legacy : l)));
        sendCompressedSync({ type: "UPDATE_LEGACY_CONTENT", legacy }, { destination: "ALL" }).catch(() => {});
    };

    updateLegacyNotes = (legacyId: string, notes: string) => {
        if (this.isGM) {
            this.saveLegacies(
                this.data.legacies.map(l => (l.id === legacyId ? { ...l, partyNotes: notes } : l))
            );
        } else {
            this.data.legacies = this.data.legacies.map(l =>
                l.id === legacyId ? { ...l, partyNotes: notes } : l
            );
            this.persistCurrentData(Date.now());
            this.notify();
        }
        sendCompressedSync({ type: "UPDATE_LEGACY_NOTES", legacyId, notes }, { destination: "REMOTE" }).catch(
            () => {}
        );
    };

    toggleQuestCompletion = (questId: string) => {
        if (this.isGM) {
            this.saveQuests(
                this.data.quests.map(q => (q.id === questId ? { ...q, isCompleted: !q.isCompleted } : q))
            );
        } else {
            sendCompressedSync({ type: "TOGGLE_QUEST", questId }, { destination: "REMOTE" }).catch(() => {});
        }
    };

    saveQuestCategories = (newCats: QuestCategory[]) => {
        if (!this.isGM) return;
        this.data.questCategories = newCats;
        this.publishData();
    };
    saveQuests = (newQuests: Quest[]) => {
        if (!this.isGM) return;
        this.data.quests = newQuests;
        this.publishData();
    };
    saveKeywords = (newKeywords: KeywordItem[]) => {
        if (!this.isGM) return;
        this.data.keywords = newKeywords;
        this.publishData();
    };
    saveRecaps = (newRecaps: Recap[]) => {
        if (!this.isGM) return;
        this.data.recaps = newRecaps;
        this.publishData();
    };
    saveShops = (newShops: Shop[]) => {
        if (!this.isGM) return;
        this.data.shops = newShops;
        this.publishData();
    };
    saveLoots = (newLoots: LootSource[]) => {
        if (!this.isGM) return;
        this.data.loots = newLoots;
        this.publishData();
    };
    saveLegacies = (newLegacies: LegacyItem[]) => {
        if (!this.isGM) return;
        this.data.legacies = newLegacies;
        this.publishData();
    };

    importData = (jsonData: any) => {
        if (!this.isGM || !jsonData) return;
        if (jsonData.quests && jsonData.recaps && jsonData.shops) {
            this.data = {
                questCategories: jsonData.questCategories || defaultData.questCategories,
                quests: jsonData.quests || [],
                keywords: jsonData.keywords || [],
                recaps: jsonData.recaps || [],
                shops: jsonData.shops || [],
                loots: jsonData.loots || [],
                legacies: jsonData.legacies || [],
                logs: (jsonData.logs || []).slice(0, MAX_LOGS)
            };
            this.publishData();
        }
    };

    addLog = (message: string) => {
        if (!this.isGM) return;
        this.recordLogInternal(message);
        this.publishData();
    };

    clearUnread = (idx: number) => {
        this.unread[idx] = false;
        this.notify();
    };
    clearUnreadQuest = (questId: string) => {
        if (this.unreadQuestIds[questId]) {
            delete this.unreadQuestIds[questId];
            this.notify();
        }
    };
    subscribe = (fn: () => void) => {
        this.listeners.push(fn);
        return () => {
            this.listeners = this.listeners.filter(l => l !== fn);
        };
    };
    notify = () => this.listeners.forEach(fn => fn());
}

export const storyStore = new StoryStore();

export function useStoryData() {
    const [categories, setCategories] = useState(storyStore.data.questCategories);
    const [quests, setQuests] = useState(storyStore.data.quests);
    const [keywords, setKeywords] = useState(storyStore.data.keywords);
    const [recaps, setRecaps] = useState(storyStore.data.recaps);
    const [shops, setShops] = useState(storyStore.data.shops);
    const [loots, setLoots] = useState(storyStore.data.loots);
    const [legacies, setLegacies] = useState(storyStore.data.legacies);
    const [logs, setLogs] = useState(storyStore.data.logs);
    const [isGM, setIsGM] = useState(storyStore.isGM);
    const [unread, setUnread] = useState(storyStore.unread);
    const [unreadQuestIds, setUnreadQuestIds] = useState(storyStore.unreadQuestIds);

    useEffect(() => {
        const updateState = () => {
            setCategories(storyStore.data.questCategories);
            setQuests(storyStore.data.quests);
            setKeywords(storyStore.data.keywords);
            setRecaps(storyStore.data.recaps);
            setShops(storyStore.data.shops);
            setLoots(storyStore.data.loots);
            setLegacies(storyStore.data.legacies);
            setLogs(storyStore.data.logs);
            setIsGM(storyStore.isGM);
            setUnread({ ...storyStore.unread });
            setUnreadQuestIds({ ...storyStore.unreadQuestIds });
        };
        const unsub = storyStore.subscribe(updateState);
        storyStore.ensureReady("ui").then(updateState).catch(() => {});
        updateState();
        return unsub;
    }, []);

    return {
        categories,
        quests,
        keywords,
        recaps,
        shops,
        loots,
        legacies,
        logs,
        isGM,
        unread,
        unreadQuestIds,
        saveQuestCategories: storyStore.saveQuestCategories,
        saveQuests: storyStore.saveQuests,
        saveKeywords: storyStore.saveKeywords,
        saveRecaps: storyStore.saveRecaps,
        saveShops: storyStore.saveShops,
        saveLoots: storyStore.saveLoots,
        saveLegacies: storyStore.saveLegacies,
        importData: storyStore.importData,
        broadcastLegacy: storyStore.broadcastLegacy,
        broadcastKeyword: storyStore.broadcastKeyword,
        updateLegacyLive: storyStore.updateLegacyLive,
        updateLegacyNotes: storyStore.updateLegacyNotes,
        toggleQuestCompletion: storyStore.toggleQuestCompletion,
        saveSingleQuest: storyStore.saveSingleQuest,
        deleteSingleQuest: storyStore.deleteSingleQuest,
        reorderQuests: storyStore.reorderQuests,
        saveCategoriesProxy: storyStore.saveCategoriesProxy,
        addLog: storyStore.addLog,
        clearUnread: storyStore.clearUnread,
        clearUnreadQuest: storyStore.clearUnreadQuest,
        getFullData: () => storyStore.data
    };
}
