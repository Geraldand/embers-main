import { ASSET_LOCATION } from "../config";
import { EffectBlueprint } from "../types/blueprint";

export function resolveSpellThumbnailUrl(
    thumbnail?: string,
    blueprints?: EffectBlueprint[]
): string | null {
    if (thumbnail) {
        if (/^https?:\/\//i.test(thumbnail) || thumbnail.startsWith("data:")) {
            return thumbnail;
        }
        return `${ASSET_LOCATION}/${thumbnail.replace(/^\/+/, "")}`;
    }
    if (Array.isArray(blueprints)) {
        const customImg = blueprints.find(
            bp => bp.customAsset?.url && bp.customAsset.mime !== "video/webm"
        );
        if (customImg?.customAsset?.url) return customImg.customAsset.url;
    }
    return null;
}
