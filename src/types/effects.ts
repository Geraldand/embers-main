export type EffectType = "CIRCLE" | "CONE" | "TARGET" | "WALL";

export type RotationMode = "fixed" | "caster_to_target" | "target_to_caster" | "random";

export type AnchorPointMode =
    | "caster"
    | "target"
    | "all_targets"
    | "midpoint"
    | "path_ratio"
    | "caster_to_target"
    | "target_to_caster";

export type MotionMode = "none" | "linear" | "arc" | "boomerang" | "orbit";

export type ScaleMode = "none" | "pop_in" | "shrink_out" | "pulse" | "expand" | "custom_ramp";

export type PatternMode =
    | "single"
    | "radial_burst"
    | "rain_zone"
    | "line_march"
    | "chain_bounce"
    | "target_fork";

export type TriggerAnchor = "start" | "mid" | "end";

export type TokenActionType =
    | "none"
    | "shake_target"
    | "knockback_target"
    | "pull_target"
    | "blink_caster"
    | "flash_target";

export interface EffectColorConfig {
    // Hue shift in degrees from 0 to 360
    hue?: number;
    // Saturation multiplier, 1 is normal
    saturation?: number;
    // Brightness multiplier, 1 is normal
    brightness?: number;
    // Contrast multiplier, 1 is normal
    contrast?: number;
    // Hex tint color such as #ff5500
    tintColor?: string;
    // Tint mix ratio from 0 to 1
    tintStrength?: number;
    // Opacity from 0.1 to 1
    opacity?: number;
    // Invert RGB channels
    invert?: boolean;
    // Fade-in duration in milliseconds
    fadeInMs?: number;
    // Fade-out duration in milliseconds
    fadeOutMs?: number;
}

export interface EffectMotionConfig {
    mode?: MotionMode;
    // Arc peak height in grid squares for arc or boomerang mode
    arcHeight?: number;
    // Orbit radius in grid squares
    orbitRadius?: number;
    // Number of orbit turns during playback
    orbitTurns?: number;
    // Continuous spin speed in degrees per second
    spinSpeed?: number;
    // Scale animation curve
    scaleMode?: ScaleMode;
    // Start and end scale factors for custom ramp
    startScale?: number;
    endScale?: number;
    // Micro vibration amplitude in grid squares
    shakeIntensity?: number;
    // Auto orient image along flight tangent
    orientToPath?: boolean;
    // Reverse motion path direction
    reverse?: boolean;
    // Motion easing function name
    easing?: "LINEAR" | "EASE_IN" | "EASE_OUT" | "EASE_IN_OUT";
}

export interface EffectPatternConfig {
    mode?: PatternMode;
    // Total spawned instances for burst, rain, or line march
    count?: number;
    // Radius in grid squares for radial burst or rain zone
    radius?: number;
    // Delay in milliseconds between spawned instances
    staggerMs?: number;
    // Random scatter jitter radius in grid squares
    scatterRadius?: number;
    // Starting angle in degrees for radial burst
    startAngleDeg?: number;
    // Angular span in degrees, 360 for full circle or smaller for fan arc
    spreadAngleDeg?: number;
    // Direction of radial sequence
    clockwise?: boolean;
    // Number of repeated waves
    waves?: number;
    // Delay in milliseconds between waves
    waveDelayMs?: number;
    // Random scale variation bounds
    minScale?: number;
    maxScale?: number;
}

export interface TokenImpactAction {
    type: TokenActionType;
    // Knockback or pull distance in grid squares
    distance?: number;
    // Target or caster token IDs resolved at cast time
    casterId?: string;
    targetId?: string;
    casterPos?: { x: number; y: number };
    targetPos?: { x: number; y: number };
}
export interface SoundTrackItem {
    id?: string;
    url: string;
    delay?: number;
    volume?: number;
    perInstance?: boolean;
}
export interface CustomEffectAsset {
    url: string;
    mime: "video/webm" | "image/webp" | "image/png" | "image/gif" | "image/jpeg";
    effectType: EffectType;
    width: number;
    height: number;
    duration: number;
    anchorX?: number;
    anchorY?: number;
    paddingRatio?: number;
}

export interface EffectVariant {
    name: string[];
    duration: number[];
    size: [number, number];
}

export interface Effect {
    basename: string;
    type: EffectType;
    thumbnail: string;
    dpi: number;
    variants: {
        [key: string]: EffectVariant;
    };
}

export interface Effects {
    [key: string]: Effects | Effect;
}

export interface BaseEffectMessage {
    disableHit?: boolean;
    attachedTo?: string;
}

export interface BaseEffectProperties {
    name: string;
    dpi: number;
    disableHit?: boolean;
    attachedTo?: string;
}