// src/components/StoryManager/constants.ts

export const SHOP_SCENARIOS: Record<string, string[]> = {
    tavern: [
        "正在擦拭木桌上的酒漬，打量牆上的今日酒單...",
        "正在聽著鄰桌冒險者的低語，順手轉動手邊的木杯...",
        "正在深吸一口壁爐與烤肉混雜的暖香...",
        "正在拉緊斗篷兜帽，留意門口剛走進來的客人...",
        "正在盤算今晚住宿與補給該留多少旅費...",
        "正在敲了敲桌面，示意櫃檯留意這邊...",
        "正在看著壁爐跳動的火光，短暫放鬆緊繃的肩膀...",
        "正在掂量腰間錢袋，盤點還能點上幾輪麥酒..."
    ],
    supplies: [
        "正在檢查麻繩的結實度與扣環是否牢靠...",
        "正在清點旅行口糧與火把，確認足夠應付長途跋涉...",
        "正在拍掉帆布背包的灰塵，試著背上感受負重...",
        "正在敲了敲鐵壺與防風提燈，確認沒有滲漏...",
        "正在對照隨身清單，逐一核對缺漏的日用物資...",
        "正在聞著新製皮囊的油脂氣味，挑選耐用的水袋...",
        "正在把玩櫃檯旁的打火匣與小鐵釘...",
        "正在估算這批補給會讓行囊多出幾磅重量..."
    ],
    blacksmith: [
        "正在迎著爐火熱浪，端詳架上剛開鋒的兵刃...",
        "正在輕彈刀刃聽聲辨鐵，試探武器重心與手感...",
        "正在用手帕掩住煤煙，聽著風箱規律的鼓動聲...",
        "正在檢視護甲扣帶與鉚釘，確認穿戴後的靈活度...",
        "正在看著通紅的鐵坯淬火冒出陣陣白煙...",
        "正在活動手腕試揮陳列架旁的武器...",
        "正在細看盾面上的鍛打紋路與邊緣厚度...",
        "正在與鐵匠比劃著裝備尺寸與修補細節..."
    ],
    alchemy: [
        "正在分辨空氣中苦澀藥草與硫磺交織的氣味...",
        "正在舉起玻璃瓶對著光線，觀察藥水的色澤與沉澱...",
        "正在揉碎一片風乾葉片，確認草藥的新鮮程度...",
        "正在小心避開桌上冒泡的坩堝與冒煙試管...",
        "正在辨認藥瓶標籤上潦草的手寫效用說明...",
        "正在清點急救繃帶與解毒劑的備用庫存...",
        "正在看著架上整齊排列的各色粉末與根莖...",
        "正在輕晃藥水瓶，確認瓶塞蠟封是否完好..."
    ],
    magic: [
        "正在感受店內空氣微微發麻的奧術餘波...",
        "正在注視貨架上無風自轉的水晶與浮空飾物...",
        "正在小心翼翼地端詳符文卷軸上隱約流轉的微光...",
        "正在屏住呼吸，生怕觸動櫃檯周圍的防護結界...",
        "正在撫過羊皮紙表面，感受附魔墨水散發的微溫...",
        "正在細讀法器旁註記的同調條件與使用限制...",
        "正在打量角落裡散發異樣氣息的奇物收藏...",
        "正在確認這件魔法物品是否值得掏空錢袋..."
    ],
    craft: [
        "正在用手感受布料與鞣製皮革的柔韌彈性...",
        "正在端詳衣物針腳與飾品上的細緻雕花...",
        "正在對著銅鏡比劃披風與皮靴的合身度...",
        "正在聽著店內剪刀裁布與針線穿梭的沙沙聲...",
        "正在撫過打磨光滑的木件與黃銅配件...",
        "正在挑選適合長途行軍又兼顧體面的行頭...",
        "正在聞著新皮革與蜂蠟保養油的淡淡氣味...",
        "正在請工匠幫忙調整腰帶與護腕的鬆緊..."
    ],
    books: [
        "正在輕拂古籍封面的厚重灰塵，辨認泛黃書名...",
        "正在用手指沿著陳舊羊皮地圖上的路線細看...",
        "正在深吸著舊紙張、墨水與木書架特有的氣息...",
        "正在翻閱壓在玻璃櫃下的古老信箋與手抄本...",
        "正在透過放大鏡檢視古董器物上的模糊銘文...",
        "正在打量直通天花板的高聳書架與捲軸筒...",
        "正在確認書頁邊角是否留有前任主人的批註...",
        "正在安靜的店內仔細挑選值得帶走的文獻..."
    ],
    market: [
        "正在喧鬧的叫賣聲中穿梭，細看攤位上的貨物...",
        "正在一手護著腰包，一手翻看地攤上的小玩意...",
        "正在與攤販來回試探價格，觀察對方的表情變化...",
        "正在被鄰攤飄來的異域香料與烘烤氣味吸引...",
        "正在陽光下檢查這件商品有沒有被藏起來的瑕疵...",
        "正在撥開人群，擠到貨架前看清剛擺出的新貨...",
        "正在聽著周圍此起彼落的算帳與還價聲...",
        "正在貨比三家，盤算哪個攤位的出價更划算..."
    ],
    blackmarket: [
        "正在留意陰暗巷口的動靜，確認沒有多餘的視線...",
        "正在低聲詢問布簾後方那些沒有標價的特殊貨品...",
        "正在盯著天平指針微微晃動，提防店主在秤上動手腳...",
        "正在端詳來路不明的舊飾品與磨去徽記的裝備...",
        "正在把玩準備典當的戰利品，估算能換回多少金幣...",
        "正在聽著鐵門後方傳來的低沉交談與鎖鏈聲...",
        "正在檢查這筆見不得光的交易是否暗藏風險...",
        "正在不動聲色地確認角落守衛的站位與武器..."
    ],
    temple: [
        "正在穿過彩繪玻璃灑落的光束，放慢腳步...",
        "正在深吸空氣中令人心安的檀香與蜂蠟氣息...",
        "正在安靜聆聽殿堂深處傳來的低緩祈禱聲...",
        "正在凝視神像與聖壇，整理連日征戰後的思緒...",
        "正在看著奉獻箱，盤算應該捐出多少善款以示敬意...",
        "正在向祭司詢問聖水、祝福與解除詛咒的事宜...",
        "正在輕撫石柱上歷經歲月磨損的神聖浮雕...",
        "正在檢視身上的傷勢與消耗，尋求神殿的庇護..."
    ]
};

export const SHOP_SCENARIO_LABELS: Record<string, string> = {
    tavern: "酒館與客棧",
    supplies: "雜貨與冒險補給",
    blacksmith: "鐵匠與軍械鋪",
    alchemy: "煉金與藥草房",
    magic: "奧術與魔法商店",
    craft: "工匠與裁縫坊",
    books: "書商與古董行",
    market: "露天市集與行商",
    blackmarket: "黑市與當鋪",
    temple: "神殿與治療院"
};

export const LOOT_SCENARIOS: Record<string, string[]> = {
    corpse: [
        "正在翻找敗敵衣物內的暗袋與腰間錢袋...",
        "正在取下對方隨身佩戴的徽記、飾物與短刃...",
        "正在擦拭染血的信件與零碎筆記，試圖辨認字跡...",
        "正在清點靴筒與行囊夾層裡藏著的零散硬幣...",
        "正在檢查對方武器與防具是否還堪使用...",
        "正在解開繫在腰帶上的藥水袋與補給小包...",
        "正在快速確認周圍安全，順手收起有價值的隨身物...",
        "正在檢視這名對手身上是否留有雇主或組織線索..."
    ],
    chest: [
        "正在仔細檢查鎖孔與箱蓋接縫，確認沒有殘留機關...",
        "正在緩緩掀開沉重箱蓋，掃視裡面疊放的物品...",
        "正在敲擊箱底與側壁，測試是否藏有雙層暗格...",
        "正在撥開緩衝用的絨布與乾草，清點底層財寶...",
        "正在拿起箱內精緻的小盒，聽著裡面物品碰撞的聲響...",
        "正在逐一清點裝滿硬幣與珠寶的舊皮袋...",
        "正在確認箱內物品的重量，盤算由誰來背負...",
        "正在留意箱蓋內側是否刻著提示或紋章..."
    ],
    dungeon: [
        "正在舉起火把照亮潮濕石壁，搜尋磚縫間的異常...",
        "正在撥開積滿厚塵的瓦礫堆，翻看下方壓著的物件...",
        "正在檢視廊道角落遺留的舊裝備與冒險者殘骸...",
        "正在輕叩空心石板與浮雕，尋找隱藏機關與暗門...",
        "正在屏氣凝神地排查房間每個死角...",
        "正在清理石台表面的青苔，看清底下露出的器物...",
        "正在踩過碎石與斷木，留意地上反光的細小物件...",
        "正在從生鏽的鐵架與舊木箱中篩選尚可帶走的物資..."
    ],
    interior: [
        "正在拉開書桌與衣櫃的抽屜，仔細翻查夾層...",
        "正在翻閱桌上攤開的帳本、書信與零散草稿...",
        "正在移開牆上畫框與書架書籍，尋找背後暗格...",
        "正在拍開床墊與軟墊，摸索是否藏有私房財物...",
        "正在檢視壁爐灰燼與廢紙簍中尚未燒盡的殘頁...",
        "正在輕手輕腳地翻看室內陳設，避免留下明顯痕跡...",
        "正在打開梳妝台與保險小盒，清點裡面的貴重物品...",
        "正在打量房間佈置，推敲原主人的習慣與秘密..."
    ],
    wilderness: [
        "正在翻看廢棄營地熄滅的營火與散落行囊...",
        "正在撥開灌木與落葉堆，搜尋半掩埋的物件...",
        "正在檢查遺棄在路旁的貨車與破舊補給箱...",
        "正在沿著泥地足跡與拖痕，拾起沿途掉落的物資...",
        "正在翻查樹洞與岩縫，看看有沒有被藏起的包裹...",
        "正在拍掉沾滿泥土的皮袋，清點裡面尚未腐壞的補給...",
        "正在檢視營帳支架下方壓著的器具與地圖...",
        "正在警戒四周風吹草動，迅速收拾可帶走的物品..."
    ],
    cave: [
        "正在舉著微弱光源，在潮濕鐘乳石與骨堆間翻找...",
        "正在從怪物築巢用的碎木與毛皮間挑出閃亮物件...",
        "正在清理巢穴角落堆積的舊裝備與遇難者行囊...",
        "正在小心地收集洞穴岩壁旁罕見的礦石與結晶...",
        "正在忍著洞內刺鼻氣味，快速清點藏在深處的財物...",
        "正在撥開黏膩的殘渣，撈出未受侵蝕的金屬器物...",
        "正在確認岩洞深處沒有其他異動，順手收起戰利品...",
        "正在檢視這頭魔物留下的牙爪、鱗片與珍稀素材..."
    ],
    wreck: [
        "正在傾斜濕滑的木質甲板上穩住身形，翻找貨箱...",
        "正在撬開佈滿藤壺與水草的防水密封木桶...",
        "正在從積水的船艙抽屜裡撈出尚能辨識的文件筒...",
        "正在清除淤泥與貝殼，撿起卡在縫隙裡的硬幣與飾物...",
        "正在檢查破損儀表與艙房死角殘留的航海器具...",
        "正在確認箱內防潮油布是否護住了裡面的珍貴貨物...",
        "正在用長鉤打撈沉在暗處反光的金屬盒子...",
        "正在從泡水的殘骸中挑選耐蝕且值錢的遺留物..."
    ],
    battlefield: [
        "正在斷矛、箭矢與破損盾牌堆中尋找完好的兵刃...",
        "正在搜查泥血交雜的戰壕，翻找遺落的軍餉與補給...",
        "正在檢查傾倒物資車與軍醫帳篷裡殘留的藥品...",
        "正在從倒下的戰馬馬鞍袋中取出旅途裝備...",
        "正在拾起散落泥地的軍官徽章與殘破旗幟飾件...",
        "正在檢視箭袋與彈藥箱，補充消耗掉的遠程彈藥...",
        "正在翻找指揮桌殘骸下壓著的戰報與行軍地圖...",
        "正在這片寂靜戰場上迅速清點還能派上用場的物資..."
    ],
    arcane_room: [
        "正在小心繞過地上尚未失效的法陣刻紋，檢視實驗台...",
        "正在收起架上封存完好的魔法藥水、水晶與法術材料...",
        "正在翻閱工作台上寫滿符文推導的研究手稿...",
        "正在端詳玻璃器皿裡散發幽光的奇異標本與核心...",
        "正在試探書桌上的符文鎖盒，確認開啟方式...",
        "正在將附魔工具與殘留魔力的飾物仔細包妥...",
        "正在留意室內魔力流動的變化，謹慎取走架上藏品...",
        "正在從廢棄煉金殘渣中挑出依然具有價值的導魔晶體..."
    ],
    altar: [
        "正在凝視刻滿古怪禱文的石壇，謹慎取下供奉的器物...",
        "正在搜查祭台底座與神龕後方鏤空的隱藏夾層...",
        "正在揭開覆蓋聖物的舊織錦，檢視底下的儀式法器...",
        "正在吹開厚重蠟油與香灰，細看石板縫隙間的銘文...",
        "正在評估這件禁忌遺物是否帶著未知的詛咒或魔力...",
        "正在清點祭壇旁奉獻盤與陪葬陶罐裡的古老硬幣...",
        "正在用厚布包裹剛取下的儀式匕首與聖徽...",
        "正在壓低呼吸聲，將祭壇周圍的關鍵線索收入行囊..."
    ]
};

export const LOOT_SCENARIO_LABELS: Record<string, string> = {
    corpse: "敗敵搜身",
    chest: "寶箱與上鎖容器",
    dungeon: "地下城與古老遺跡",
    interior: "居所書房與室內探索",
    wilderness: "野外營地與荒野拾遺",
    cave: "洞穴與怪物巢穴",
    wreck: "沉船與水域殘骸",
    battlefield: "戰場遺址與軍營物資",
    arcane_room: "魔法密室與實驗室",
    altar: "祭壇與禁忌之地"
};

// Map legacy scenario keys to the 10 streamlined categories
const LEGACY_SHOP_KEY_MAP: Record<string, string> = {
    inn: "tavern",
    grocery: "supplies",
    armory: "blacksmith",
    scrolls: "magic",
    herbalist: "alchemy",
    thief_guild: "blackmarket",
    pawnshop: "blackmarket",
    stable: "market",
    map_shop: "books"
};

const LEGACY_LOOT_KEY_MAP: Record<string, string> = {
    humanoid: "corpse",
    beast: "cave",
    giant: "corpse",
    monster: "cave",
    aberration: "arcane_room",
    celestial: "altar",
    fiend: "altar",
    elemental: "arcane_room",
    fey: "wilderness",
    dragon: "cave",
    plant: "wilderness",
    ooze: "dungeon",
    construct: "arcane_room",
    undead: "dungeon",
    bandit_camp: "wilderness",
    wizard_study: "arcane_room",
    dungeon_guardroom: "dungeon",
    goblin_throne: "cave",
    lord_safe: "chest",
    evil_altar: "altar",
    ancient_tomb: "dungeon",
    temple_donation: "chest",
    plague_village: "interior",
    dragon_ruins: "battlefield",
    abandoned_mine: "cave",
    elven_tomb: "dungeon",
    sewer_hub: "dungeon",
    mage_dump: "arcane_room",
    castle_dungeon: "dungeon",
    airship_wreck: "wreck",
    pirate_ship: "wreck",
    royal_carriage: "chest",
    sunken_temple: "wreck",
    ice_cave: "cave",
    monster_nest: "cave",
    volcano_fortress: "dungeon",
    acid_swamp: "wilderness",
    meteor_crater: "wilderness",
    underdark_crystal: "cave"
};

export function resolveScenarioKey(type: "shop" | "loot", rawKey?: string): string {
    if (!rawKey) return type === "shop" ? "tavern" : "corpse";
    if (type === "shop") {
        if (SHOP_SCENARIOS[rawKey]) return rawKey;
        return LEGACY_SHOP_KEY_MAP[rawKey] || "tavern";
    }
    if (LOOT_SCENARIOS[rawKey]) return rawKey;
    return LEGACY_LOOT_KEY_MAP[rawKey] || "corpse";
}

export function getRandomScenarioText(type: "shop" | "loot", categoryKey: string): string {
    const resolved = resolveScenarioKey(type, categoryKey);
    const source = type === "shop" ? SHOP_SCENARIOS : LOOT_SCENARIOS;
    const list = source[resolved] || ["正在四處張望..."];
    return list[Math.floor(Math.random() * list.length)];
}

export const DEFAULT_SHOPKEEPER_DIALOGUE = {
    idle: [
        "隨便看看，架上擺的都是上等貨色。",
        "剛進了一批新貨，有看上眼的儘管開口。",
        "旅途辛苦了吧？補齊物資再上路比較穩妥。",
        "有什麼想出手的戰利品，也能拿來給我估個價。"
    ],
    buy: [
        "好眼光，這件東西交給你準沒錯！",
        "承蒙惠顧，祝你旅途順遂。",
        "銀貨兩訖，有需要隨時再來光顧。"
    ],
    sell: [
        "成色還不錯，這價錢我收下了。",
        "這批貨我留著轉手，金幣點清楚囉。",
        "以後打到好東西記得先拿來給我看。"
    ],
    broke: [
        "抱歉啊，你手上的金幣好像還差一點。",
        "小本經營概不賒帳，湊齊金幣再來吧。",
        "要不先賣幾件用不上的舊裝備湊湊錢？"
    ]
};

export const LOOT_PIN_ICONS = [
    { id: "chest", label: "寶箱" },
    { id: "skull", label: "屍骸" },
    { id: "door", label: "密室" },
    { id: "book", label: "書房" },
    { id: "gem", label: "秘寶" },
    { id: "camp", label: "營地" },
    { id: "star", label: "關鍵" },
    { id: "pin", label: "地點" }
] as const;

export const LOOT_PIN_COLORS = [
    { id: "#bb99ff", label: "奧術紫" },
    { id: "#fbbf24", label: "寶藏金" },
    { id: "#34d399", label: "探索翠" },
    { id: "#38bdf8", label: "秘境藍" },
    { id: "#fb7185", label: "危險紅" },
    { id: "#fb923c", label: "餘燼橘" },
    { id: "#2dd4bf", label: "碧玉青" },
    { id: "#f472b6", label: "緋櫻粉" },
    { id: "#a3e635", label: "森靈綠" },
    { id: "#f8fafc", label: "聖潔白" }
] as const;
export const LOOT_PIN_REVEAL_RADII = [
    { value: 9, label: "極小" },
    { value: 14, label: "小" },
    { value: 22, label: "中" },
    { value: 32, label: "大" }
] as const;
export const LEGACY_THEMES: Record<string, { bg: string; text: string; border?: string; accent?: string; headerColor?: string; label: string }> = {
    panel: { bg: "#2d3143", text: "#f3f4f6", border: "rgba(255, 255, 255, 0.08)", accent: "#c084fc", headerColor: "#9c81d8", label: "預設深色面板" },
    standard: { bg: "#f4e4bc", text: "#3e2723", border: "rgba(141, 110, 99, 0.25)", accent: "#b45309", headerColor: "#fcd34d", label: "標準紙張" },
    private: { bg: "#dcb26b", text: "#4a0404", border: "rgba(127, 29, 29, 0.22)", accent: "#991b1b", headerColor: "#fbbf24", label: "私人與機密書信" },
    official: { bg: "#f5f5f0", text: "#001f4d", border: "rgba(30, 64, 175, 0.18)", accent: "#2563eb", headerColor: "#93c5fd", label: "官方與商務文獻" },
    academic: { bg: "#5c4033", text: "#e8c396", border: "rgba(245, 158, 11, 0.2)", accent: "#fbbf24", headerColor: "#fdba74", label: "學術與探險日誌" },
    history: { bg: "#c2b280", text: "#1a1a1a", border: "rgba(75, 85, 99, 0.22)", accent: "#9a3412", headerColor: "#fde047", label: "歷史文獻與古籍" },
    folklore: { bg: "#e6e6e6", text: "#2b2b2b", border: "rgba(82, 82, 91, 0.18)", accent: "#7c3aed", headerColor: "#d8b4fe", label: "民間傳說與日常雜項" },
    supernatural: { bg: "#e0f7fa", text: "#006064", border: "rgba(0, 172, 193, 0.22)", accent: "#0284c7", headerColor: "#67e8f9", label: "超自然與超常規載體" },
    blood: { bg: "#2a0808", text: "#ffb3b3", border: "rgba(239, 68, 68, 0.22)", accent: "#f87171", headerColor: "#fca5a5", label: "染血秘卷" },
    poison: { bg: "#1a2f1c", text: "#b3ffb3", border: "rgba(74, 222, 128, 0.2)", accent: "#4ade80", headerColor: "#86efac", label: "淬毒密函" },
    ocean: { bg: "#0f2027", text: "#88d8b0", border: "rgba(56, 189, 248, 0.2)", accent: "#38bdf8", headerColor: "#7dd3fc", label: "深海殘篇" },
    arcane: { bg: "#1e1b4b", text: "#e0e7ff", border: "rgba(168, 85, 247, 0.22)", accent: "#c084fc", headerColor: "#d8b4fe", label: "奧術星輝" },
    gilded: { bg: "#271c19", text: "#fef08a", border: "rgba(250, 204, 21, 0.22)", accent: "#facc15", headerColor: "#fde047", label: "皇家金箔" },
    ember: { bg: "#3b170c", text: "#fed7aa", border: "rgba(251, 146, 60, 0.22)", accent: "#fb923c", headerColor: "#fdba74", label: "餘燼焦土" },
    frost: { bg: "#172554", text: "#dbeafe", border: "rgba(96, 165, 250, 0.22)", accent: "#60a5fa", headerColor: "#93c5fd", label: "極地冰霜" },
    nature: { bg: "#14291e", text: "#dcfce7", border: "rgba(34, 197, 94, 0.2)", accent: "#4ade80", headerColor: "#86efac", label: "翠林古卷" },
    shadow: { bg: "#18181b", text: "#d4d4d8", border: "rgba(161, 161, 170, 0.18)", accent: "#f472b6", headerColor: "#e4e4e7", label: "幽影秘錄" },
    vellum: { bg: "#fbf7ec", text: "#2c1e16", border: "rgba(120, 85, 58, 0.22)", accent: "#9a3412", headerColor: "#fbbf24", label: "象牙羊皮紙" },
    letterpress: { bg: "#f7f1e3", text: "#222222", border: "rgba(68, 64, 60, 0.2)", accent: "#b91c1c", headerColor: "#fca5a5", label: "活版印刷書頁" },
    gilded_letter: { bg: "#f9f3e5", text: "#3b2314", border: "rgba(180, 83, 9, 0.25)", accent: "#b45309", headerColor: "#fcd34d", label: "燙金信箋" },
    herbarium: { bg: "#e8ece2", text: "#1f3326", border: "rgba(21, 128, 61, 0.22)", accent: "#15803d", headerColor: "#86efac", label: "植物標本手札" },
    blueprint: { bg: "#16324f", text: "#e0f2fe", border: "rgba(56, 189, 248, 0.25)", accent: "#38bdf8", headerColor: "#7dd3fc", label: "航海建築藍圖" },
    burnt_scroll: { bg: "#3a2618", text: "#f5e6cc", border: "rgba(251, 146, 60, 0.25)", accent: "#fb923c", headerColor: "#fdba74", label: "火燎殘卷" },
    wax_tablet: { bg: "#6e3b2b", text: "#fde68a", border: "rgba(253, 230, 138, 0.22)", accent: "#fbbf24", headerColor: "#fef08a", label: "古典泥版銘文" },
    star_chart: { bg: "#111827", text: "#dbeafe", border: "rgba(129, 140, 248, 0.25)", accent: "#818cf8", headerColor: "#a5b4fc", label: "星象觀測手稿" }
};