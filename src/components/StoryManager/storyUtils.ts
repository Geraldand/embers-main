import { LootSource, Shop } from "./types";
import { getRandomScenarioText } from "./constants";

export const ACTIVE_SHOP_STORAGE_KEY = "eu.armindo.embers/active-shop-id";
export const ACTIVE_LOOT_STORAGE_KEY = "eu.armindo.embers/active-loot-id";
export const LOOT_SEEN_MAP_PREFIX = "eu.armindo.embers/loot-seen-reveal/";
export const ACTIVE_LEGACY_STORAGE_KEY = "eu.armindo.embers/active-legacy-id";
export const ACTIVE_LEGACY_EDIT_KEY = "eu.armindo.embers/active-legacy-edit";

// Compress uploaded image into lightweight WebP data URL
export function compressImageFile(file: File, maxDimension = 720, quality = 0.8): Promise<string> {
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

// Compress uploaded item image strictly under byte limit so token metadata stays under 16KB
export function compressImageUnderLimit(
    file: File,
    maxBytes = 10000,
    startDimension = 420
): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            const img = new Image();
            img.onload = () => {
                let dim = startDimension;
                let quality = 0.78;
                const canvas = document.createElement("canvas");
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    reject(new Error("Canvas context unavailable"));
                    return;
                }

                const encoder = new TextEncoder();
                let bestResult = "";
                for (let attempt = 0; attempt < 10; attempt++) {
                    let { width, height } = img;
                    if (width > dim || height > dim) {
                        if (width > height) {
                            height = Math.max(1, Math.round((height * dim) / width));
                            width = dim;
                        } else {
                            width = Math.max(1, Math.round((width * dim) / height));
                            height = dim;
                        }
                    }
                    canvas.width = width;
                    canvas.height = height;
                    ctx.clearRect(0, 0, width, height);
                    ctx.drawImage(img, 0, 0, width, height);
                    const dataUrl = canvas.toDataURL("image/webp", quality);
                    bestResult = dataUrl;

                    if (encoder.encode(dataUrl).length <= maxBytes) {
                        resolve(dataUrl);
                        return;
                    }
                    if (quality > 0.35) {
                        quality = Number((quality - 0.14).toFixed(2));
                    } else {
                        dim = Math.max(96, Math.round(dim * 0.75));
                    }
                }
                resolve(bestResult);
            };
            img.onerror = reject;
            img.src = e.target?.result as string;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });
}

export function getLootSeenTimestamp(sourceId: string): number {
    try {
        const raw = localStorage.getItem(`${LOOT_SEEN_MAP_PREFIX}${sourceId}`);
        return raw ? Number(raw) || 0 : 0;
    } catch {
        return 0;
    }
}

export function markLootRevealsSeen(sourceId: string): void {
    try {
        localStorage.setItem(`${LOOT_SEEN_MAP_PREFIX}${sourceId}`, String(Date.now()));
    } catch {
        // Ignore storage errors
    }
}

export function pickShopScenarioSentence(shop?: Shop | null): string {
    if (!shop) return "正在四處張望...";
    if (shop.customScenarios && shop.customScenarios.length > 0) {
        const valid = shop.customScenarios.filter(s => s.trim() !== "");
        if (valid.length > 0) {
            return valid[Math.floor(Math.random() * valid.length)];
        }
    }
    return getRandomScenarioText("shop", shop.scenarioKey || "tavern");
}

export function pickLootScenarioSentence(source?: LootSource | null): string {
    if (!source) return "正在搜尋周遭線索...";
    if (source.customScenarios && source.customScenarios.length > 0) {
        const valid = source.customScenarios.filter(s => s.trim() !== "");
        if (valid.length > 0) {
            return valid[Math.floor(Math.random() * valid.length)];
        }
    }
    return getRandomScenarioText("loot", source.scenarioKey || "corpse");
}
