import { Layer, Vector2 } from "@owlbear-rodeo/sdk";
import {
    CustomEffectAsset,
    EffectColorConfig,
    EffectMotionConfig,
    EffectPatternConfig,
    SoundTrackItem,
    TokenImpactAction
} from "./effects";
import { AOEEffectMessage } from "./aoe";
import { ConeMessage } from "./cone";
import { ProjectileMessage } from "./projectile";

export interface EffectInstruction {
    type: "effect" | "action";
    id?: string;
    delay?: number;
    duration?: number;
    loops?: number;
    layer?: Layer;
    zIndex?: number;
    metadata?: Record<string, unknown>;
    effectProperties?: AOEEffectMessage | ConeMessage | ProjectileMessage;
    arguments?: unknown[];
    for?: "ALL" | "CASTER" | "GM";
    instructions?: EffectInstruction[];
    sound?: string;
    volume?: number;
    forceVariant?: number;
    customAsset?: CustomEffectAsset;
    offsetX?: number;
    offsetY?: number;
    rotationOffset?: number;
    flipX?: boolean;
    flipY?: boolean;
    scaleX?: number;
    scaleY?: number;
    color?: EffectColorConfig;
    motion?: EffectMotionConfig;
    pattern?: EffectPatternConfig;
    pathSource?: Vector2;
    pathDestination?: Vector2;
    tokenAction?: TokenImpactAction;
    axialOffsetX?: number;
    axialOffsetY?: number;
    pathRatio?: number;
    soundDelay?: number;
    soundPerInstance?: boolean;
    chainTargets?: Vector2[];
    spawnOnAllTargets?: boolean;
    sounds?: SoundTrackItem[];
}

export interface InteractionData {
    count: number;
    ids: string[];
}

export interface MessageType {
    castId?: string;
    instructions: EffectInstruction[];
    interactions?: InteractionData;
    spellData?: {
        name: string;
        caster: string;
    };
}