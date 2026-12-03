// src/config.ts
export const REVERSE_DOMAIN = "eu.armindo";
export const APP_KEY = `${REVERSE_DOMAIN}.embers`;

function resolveAbsoluteAssetLocation(): string {
    const raw = (import.meta.env.VITE_ASSET_LOCATION ?? "").trim();
    if (!raw) {
        return `${window.location.origin}/Library`;
    }
    if (/^https?:\/\//i.test(raw)) {
        return raw.replace(/\/+$/, "");
    }
    return new URL(raw, window.location.origin).toString().replace(/\/+$/, "");
}

export const ASSET_LOCATION = resolveAbsoluteAssetLocation();