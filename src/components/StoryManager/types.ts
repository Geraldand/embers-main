// src/components/StoryManager/types.ts

export type QuestStatus = "none" | "active" | "important" | "completed" | "failed";

export interface ImageCrop {
    x: number;
    y: number;
    scale: number;
}

export interface QuestCategory {
    id: string;
    name: string;
    isVisible?: boolean;
    themeId?: string;
}

export interface Quest {
    id: string;
    title: string;
    description: string;
    categoryId: string;
    isVisible: boolean;
    isCompleted: boolean;
    status?: QuestStatus;
    revealedSecrets?: string[];
    markerStyle?: "checkbox" | "none";
    createdAt: number;
}

export interface KeywordItem {
    id: string;
    keyword: string;
    subtitle?: string;
    description: string;
    imageUrl?: string;
    imageCrop?: ImageCrop;
    imageLayout?: ItemImageLayout;
    themeId?: string;
    isVisible?: boolean;
    revealedSecrets?: string[];
    createdAt: number;
}

export interface Recap {
    id: string;
    title: string;
    content: string;
    sessionDate?: string;
    location?: string;
    themeId?: string;
    backgroundImageUrl?: string;
    imageCrop?: ImageCrop;
    createdAt: number;
}

export type ItemImageLayout = "auto" | "icon" | "banner";

export interface StatusRollEffect {
    target: string;
    flatBonus?: number;
    bonusDice?: string;
    rollMode?: "advantage" | "disadvantage" | "none";
}

export interface StatusMechanicalEffects {
    rollEffects?: StatusRollEffect[];
    acMod?: number;
    speedMod?: number;
    tempHp?: number;
}

export interface GrantedStatusConfig {
    name: string;
    duration: number;
    unit: "round" | "minute";
    tone?: "buff" | "debuff" | "neutral";
    description?: string;
    effects?: StatusMechanicalEffects;
}

export interface ShopItem {
    id: string;
    name: string;
    description: string;
    imageUrl?: string;
    imageCrop?: ImageCrop;
    imageLayout?: ItemImageLayout;
    weight: number;
    cost: number;
    rarity: string;
    category: string;
    quantity: number;
    isVisible?: boolean;
    isAttuned?: boolean;
    // Mark item as an intangible service
    isService?: boolean;
    // Highlight item as shop signature or daily special
    isFeatured?: boolean;
    // Optional timed buff/status automatically granted to buyer's character token
    grantedStatus?: GrantedStatusConfig;
}

export interface ShopkeeperDialogue {
    idle?: string[];
    buy?: string[];
    sell?: string[];
    broke?: string[];
}

export interface Shop {
    id: string;
    name: string;
    description: string;
    scenarioKey?: string;
    customScenarios?: string[];
    shopkeeperName?: string;
    shopkeeperAvatarUrl?: string;
    shopkeeperDialogue?: ShopkeeperDialogue;
    themeId?: string;
    backgroundImageUrl?: string;
    imageCrop?: ImageCrop;
    items: ShopItem[];
    boughtItems?: ShopItem[];
    isVisible: boolean;
    priceMultiplier: number;
    buybackMultiplier?: number;
    createdAt: number;
}

export interface LogEntry {
    id: string;
    time: number;
    message: string;
}

export interface LootMapPin {
    id: string;
    name: string;
    // Normalized coordinates from 0 to 100 on the map image
    x: number;
    y: number;
    iconKey?: string;
    color?: string;
    note?: string;
    // Circular fog reveal radius in percentage of the shorter map edge
    revealRadius?: number;
    isRevealed: boolean;
    revealedAt?: number;
}

export interface LootItem extends ShopItem {
    subCategory?: string;
    pinId?: string;
    isInfinite?: boolean;
    isRevealed?: boolean;
    isCurrency?: boolean;
}

export interface LootSource {
    id: string;
    name: string;
    description: string;
    scenarioKey?: string;
    customScenarios?: string[];
    themeId?: string;
    backgroundImageUrl?: string;
    imageCrop?: ImageCrop;
    mapImageUrl?: string;
    mapFogEnabled?: boolean;
    mapPins?: LootMapPin[];
    subCategories?: string[];
    hiddenSubCategories?: string[];
    items: LootItem[];
    isVisible: boolean;
    createdAt: number;
}

export interface LegacyAttachment {
    url: string;
    crop?: ImageCrop;
    caption?: string;
}

export interface LegacyItem {
    id: string;
    name: string;
    description: string;
    themeId?: string;
    backgroundImageUrl?: string;
    imageCrop?: ImageCrop;
    sealType?: string;
    signer?: string;
    attachments?: Record<string, LegacyAttachment>;
    decipheredCiphers?: string[];
    partyNotes?: string;
    isVisible: boolean;
    revealedSecrets: string[];
    createdAt: number;
}