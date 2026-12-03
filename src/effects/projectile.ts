// src/effects/projectile.ts
import { Image, Layer, Metadata, Vector2 } from "@owlbear-rodeo/sdk";
import {
    EffectVisualOptions,
    buildEffectImage,
    getDistance,
    getEffect,
    getEffectURL,
    getRotation,
    getVariantName,
    registerEffect,
    spellMetadataKey,
    urlVariant
} from "./effects";

import { ProjectileProperties } from "../types/projectile";
import { log_error } from "../logging";

export function precomputeProjectileAssets(projectileInfo: ProjectileProperties, variant?: number) {
    const assets: string[] = [];

    const effect = getEffect(projectileInfo.name);
    if (effect == undefined) {
        log_error(`Could not find effect "${projectileInfo.name}"`);
        return assets;
    }

    const distance = getDistance(projectileInfo.source, projectileInfo.destination);

    const effectVariantName = getVariantName(projectileInfo.name, distance / 30);
    if (effectVariantName == undefined) {
        log_error(`Could not find adequate variant for effect "${projectileInfo.name}"`);
        return assets;
    }

    const copies = projectileInfo.copies ?? 1;

    for (let i = 0; i < copies; i++) {
        const url = getEffectURL(
            projectileInfo.name,
            effectVariantName,
            i % effect.variants[effectVariantName].name.length
        );
        if (url == undefined) {
            log_error(`Could not find URL for effect "${projectileInfo.name}" (selected variant: ${effectVariantName})`);
            continue;
        }
        assets.push(urlVariant(url, variant));
    }

    return assets;
}

export function getProjectilePose(source: Vector2, destination: Vector2, dpi: number) {
    const distance = getDistance(source, destination) / (dpi || 200);
    const rotation = getRotation(source, destination);
    const position = {
        x: source.x,
        y: source.y
    };
    return { distance, rotation, position };
}

export async function projectile(
    projectileInfo: ProjectileProperties,
    duration?: number,
    loops?: number,
    metadata?: Metadata,
    layer?: Layer,
    zIndex?: number,
    variant?: number,
    spellName?: string,
    spellCaster?: string,
    visualOpts?: EffectVisualOptions
) {
    const effect = getEffect(projectileInfo.name);
    if (effect == undefined) {
        log_error(`Could not find effect "${projectileInfo.name}"`);
        return;
    }

    const { distance, rotation, position } = getProjectilePose(
        projectileInfo.source,
        projectileInfo.destination,
        projectileInfo.dpi
    );
    const finalRotation = rotation + (visualOpts?.rotationOffset ?? 0);

    let realDuration = 0;
    const images: Image[] = [];
    const copies = projectileInfo.copies ?? 1;

    for (let i = 0; i < copies; i++) {
        const result = buildEffectImage(
            projectileInfo.name,
            effect,
            distance,
            effect.type === "TARGET" ? { x: 0.5, y: 0.5 } : { x: 0, y: 0.5 },
            position,
            finalRotation,
            variant,
            i,
            projectileInfo.disableHit,
            projectileInfo.attachedTo,
            duration,
            loops,
            metadata,
            layer,
            zIndex,
            spellName,
            spellCaster,
            visualOpts
        );
        if (result == undefined) {
            return;
        }
        const { image, effectDuration } = result;
        if (realDuration == -1 || effectDuration == -1) {
            realDuration = -1;
        } else {
            realDuration = Math.max(realDuration, effectDuration);
        }

        const builtImage = image.build();
        if (projectileInfo.sourceId || projectileInfo.destinationId) {
            builtImage.metadata[spellMetadataKey] = {
                ...(builtImage.metadata[spellMetadataKey] ?? {}),
                sourceId: projectileInfo.sourceId,
                destinationId: projectileInfo.destinationId
            };
        }
        images.push(builtImage);
    }

    if (images.length > 0) {
        await registerEffect(images, realDuration, spellCaster, {
            ...visualOpts,
            pathSource: visualOpts?.pathSource ?? projectileInfo.source,
            pathDestination: visualOpts?.pathDestination ?? projectileInfo.destination,
            dpi: projectileInfo.dpi
        });
    }
}