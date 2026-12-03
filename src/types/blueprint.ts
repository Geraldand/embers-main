import { Layer, Metadata, Vector2 } from "@owlbear-rodeo/sdk";
import {
    CustomEffectAsset,
    EffectColorConfig,
    EffectMotionConfig,
    EffectPatternConfig,
    SoundTrackItem,
    TokenActionType
} from "./effects";
export type BlueprintValueUnresolved = string | BlueprintFunction;
export type BlueprintValue<T> = T | BlueprintValueUnresolved;
export type BlueprintType = "effect" | "spell" | "action";

export interface BlueprintFunction {
    name: string;
    arguments: BlueprintValue<unknown>[];
}

export interface ProjectileBlueprint {
    copies: BlueprintValue<number>;
    source: BlueprintValue<Vector2>;
    destination: BlueprintValue<Vector2>;
    sourceId?: BlueprintValue<string>;
    destinationId?: BlueprintValue<string>;
}

export interface AOEEffectBlueprint {
    source: BlueprintValue<Vector2>;
    size: BlueprintValue<number>;
    rotation?: BlueprintValue<number>;
    // Optional vector endpoints to orient directional AOE or impact effects
    aimFrom?: BlueprintValue<Vector2>;
    aimTo?: BlueprintValue<Vector2>;
    randomRotation?: BlueprintValue<boolean>;
}

export interface ConeBlueprint {
    source: BlueprintValue<Vector2>;
    rotation?: BlueprintValue<number>;
    destination?: BlueprintValue<Vector2>;
    size: BlueprintValue<number>;
    randomRotation?: BlueprintValue<boolean>;
}

export interface TokenImpactBlueprint {
    type: TokenActionType;
    distance?: number;
    casterId?: BlueprintValue<string>;
    targetId?: BlueprintValue<string>;
    casterPos?: BlueprintValue<Vector2>;
    targetPos?: BlueprintValue<Vector2>;
}

export type PossibleTarget = "CASTER" | "GM" | "ALL";

export interface EffectBlueprint {
    type: BlueprintType;
    id: BlueprintValue<string>;
    delay?: BlueprintValue<number>;
    duration?: BlueprintValue<number>;
    loops?: BlueprintValue<number>;
    for?: BlueprintValue<PossibleTarget>;
    attachedTo?: BlueprintValue<string>;
    disableHit?: BlueprintValue<boolean>;
    metadata?: BlueprintValue<Metadata>;
    layer?: BlueprintValue<Layer>;
    zIndex?: BlueprintValue<number>;
    effectProperties?: ProjectileBlueprint | AOEEffectBlueprint | ConeBlueprint;
    blueprints?: EffectBlueprint[];
    arguments?: BlueprintValue<unknown>[];
    disabled?: BlueprintValue<boolean>;
    forceVariant?: BlueprintValue<number>;
    sound?: BlueprintValue<string>;
    volume?: BlueprintValue<number>;
    customAsset?: CustomEffectAsset;
    offsetX?: BlueprintValue<number>;
    offsetY?: BlueprintValue<number>;
    rotationOffset?: BlueprintValue<number>;
    flipX?: BlueprintValue<boolean>;
    flipY?: BlueprintValue<boolean>;
    scaleX?: BlueprintValue<number>;
    scaleY?: BlueprintValue<number>;
    color?: EffectColorConfig;
    motion?: EffectMotionConfig;
    pattern?: EffectPatternConfig;
    // Reference endpoints used by motion flight or line march patterns
    pathSource?: BlueprintValue<Vector2>;
    pathDestination?: BlueprintValue<Vector2>;
    tokenAction?: TokenImpactBlueprint;
    // Axial offset along the cast direction in grid squares
    axialOffsetX?: BlueprintValue<number>;
    axialOffsetY?: BlueprintValue<number>;
    // Ratio along caster-to-target segment, 0.5 is midpoint
    pathRatio?: BlueprintValue<number>;
    // Independent delay for sound effect in milliseconds
    soundDelay?: BlueprintValue<number>;
    soundPerInstance?: BlueprintValue<boolean>;
    // Multi-target positions used by chain bounce, target fork, and all-target AOE
    chainTargets?: BlueprintValue<Vector2[]>;
    spawnOnAllTargets?: BlueprintValue<boolean>;
    sounds?: SoundTrackItem[];
}

export interface ErrorOr<T> {
    error?: string;
    value?: T;
}

export type Variables = Record<string, unknown>;

export type BlueprintFunctionResolveArgs = (argument: BlueprintValue<unknown>) => ErrorOr<unknown>;
export type BlueprintFunctionBuiltin = (resolve: BlueprintFunctionResolveArgs, ...args: BlueprintValue<unknown>[]) => ErrorOr<unknown>;
export interface BlueprintFunctionDescription {
    minArgs?: number;
    maxArgs?: number;
    description?: string;
    returnType?: string;
    argumentType?: string;
}

export type BlueprintActionBuiltin = (...args: unknown[]) => Promise<void>;
export interface BlueprintActionDescription {
    minArgs?: number;
    maxArgs?: number;
    description?: string;
    argumentType?: string;
    requiresItemInteraction?: boolean;
    itemIDsFromArgs?: (args: unknown[] | undefined) => string[];
}