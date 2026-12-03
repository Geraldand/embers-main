// src/effects/cone.ts
import { Layer, Metadata } from "@owlbear-rodeo/sdk";
import { EffectVisualOptions, buildEffectImage, getEffect, registerEffect } from "./effects";

import { ConeProperties } from "../types/cone";
import { log_error } from "../logging";

export async function cone(
    coneInfo: ConeProperties,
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
    const effect = getEffect(coneInfo.name);
    if (effect == undefined) {
        log_error(`Could not find effect "${coneInfo.name}"`);
        return;
    }

    const distance = coneInfo.size;
    const rotation = coneInfo.rotation;
    const position = {
        x: coneInfo.source.x,
        y: coneInfo.source.y
    };
    let customAnchor = { x: 0.0, y: 0.5 };
    if (effect && effect.basename && effect.basename.includes("BMid")) {
        customAnchor = { x: 0.5, y: 1.0 };
    }
    const result = buildEffectImage(
        coneInfo.name,
        effect,
        distance,
        customAnchor,
        position,
        rotation,
        variant,
        undefined,
        coneInfo.disableHit,
        coneInfo.attachedTo,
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

    await registerEffect([image.build()], effectDuration, spellCaster, {
        ...visualOpts,
        dpi: coneInfo.dpi
    });
}