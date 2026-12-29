import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
import { RECIPE_IMAGES } from "./recipeImages";
import { COMBO_IMAGES } from "./comboImages";
import { foodGlyph } from "./foodIcons";

const FIELDS = actionFields<typeof Actions>();

// Sizes are absolute logical px matching the preview mockups; wider phones
// (e.g. 430pt) stretch card widths only, never font/element sizes.
const sc = (n: number) => n;

type State = ApiResponse<typeof api, "getState">;
type Meal = NonNullable<State["today"]>["meals"][number];
type Settings = State["settings"];
type MealType = "breakfast" | "lunch" | "dinner" | "snack";
type Tab = "home" | "week" | "draw" | "library" | "mine";
type Food = State["foods"][number];
type Combo = State["combos"][number];
type ComboItem = Combo["items"][number];
type Recipe = State["recipes"][number];
type RemovedRecipe = State["removedRecipes"][number];
type RemovedCombo = State["removedCombos"][number];
type FoodPref = State["foods"][number]["preference"];
type WeightRecord = State["weight"]["records"][number];
type WeekDay = NonNullable<State["week"]>["days"][number];
type Appearance = State["appearance"];
const APPEARANCE_LABEL: Record<Appearance, string> = {
  aurora: "极光",
  cream: "暖奶油",
  plain: "纯净白",
};
const PREF_LABEL: Record<FoodPref, string> = {
  normal: "一般",
  love: "爱吃",
  dislike: "不爱吃",
  unavailable: "买不到",
};

const MEAL_LABEL: Record<MealType, string> = {
  breakfast: "早餐",
  lunch: "午餐",
  dinner: "晚餐",
  snack: "加餐",
};
const MEAL_TIME: Record<MealType, string> = {
  breakfast: "07:30",
  lunch: "12:00",
  dinner: "18:30",
  snack: "15:30",
};
/** 抽一顿默认餐次按本地时间匹配：5:00–10:30 早餐、10:30–15:00 午餐、15:00–21:00 晚餐、其余加餐。 */
function mealTypeByTime(now = new Date()): MealType {
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes >= 5 * 60 && minutes < 10 * 60 + 30) return "breakfast";
  if (minutes >= 10 * 60 + 30 && minutes < 15 * 60) return "lunch";
  if (minutes >= 15 * 60 && minutes < 21 * 60) return "dinner";
  return "snack";
}
/** 食材只分四区：主食 / 蛋白质 / 蔬菜 / 坚果（奶类饮品进蛋白质、
 * 水果进蔬菜、橄榄油进坚果）。服务端已归并，这里再兜底旧数据。 */
const CATEGORIES = ["主食", "蛋白质", "蔬菜", "坚果"];
const LEGACY_ZONE: Record<string, string> = {
  "水果": "蔬菜",
  "奶类饮品": "蛋白质",
  "坚果油脂": "坚果",
};
function zoneOf(category: string): string {
  return LEGACY_ZONE[category] ?? category;
}
/** Four low-saturation zone tints for food tiles and tags. */
const CATEGORY_STYLE: Record<string, { bg: string; ink: string }> = {
  "主食": { bg: "#f6ecd7", ink: "#a07c3f" },
  "蛋白质": { bg: "#f7e3dc", ink: "#b06a55" },
  "蔬菜": { bg: "#e2efe0", ink: "#5c7a5e" },
  "坚果": { bg: "#efe6da", ink: "#8a6d4f" },
};
/** 同区替换时仍分清果蔬、奶饮与肉蛋：苹果优先换水果，不换西兰花。 */
const FRUIT_NAMES = new Set([
  "苹果", "香蕉", "橙子", "蓝莓", "草莓", "猕猴桃",
  "梨", "葡萄", "西瓜", "火龙果", "柚子", "牛油果", "柠檬",
]);
function subRoleOf(name: string): string {
  if (FRUIT_NAMES.has(name)) return "fruit";
  if (["豆浆", "牛奶", "酸奶", "奶酪", "蛋白粉", "燕麦奶"].some((n) => name.includes(n))) return "dairy";
  return "";
}
/** 区内小类（参考用户截图）：四区不变，区里再细分。
 * 主食 米饭/薯芋/玉米/面条/面点/杂豆；蛋白质 禽畜肉/鱼类/虾贝/蛋奶/豆制品/水煮豆；
 * 蔬菜 叶菜/瓜类/茄果/花叶菜/根茎/鲜菌/豆菜/水果（水果并入蔬菜区）；坚果不细分。 */
const SUBGROUPS: Record<string, string[]> = {
  "主食": ["米饭", "薯芋", "玉米", "面条", "面点", "杂豆", "其他"],
  "蛋白质": ["禽畜肉", "鱼类", "虾贝", "蛋奶", "豆制品", "水煮豆", "其他"],
  "蔬菜": ["叶菜", "瓜类", "茄果", "花叶菜", "根茎", "鲜菌", "豆菜", "水果", "其他"],
  "坚果": ["坚果", "其他"],
};
const FOOD_SUBGROUP: Record<string, string> = {
  // 主食
  "糙米饭": "米饭", "白米饭": "米饭", "藜麦饭": "米饭", "燕麦片（干）": "米饭",
  "小米粥": "米饭", "杂粮粥": "米饭",
  "红薯": "薯芋", "紫薯": "薯芋", "土豆": "薯芋", "芋头": "薯芋", "山药": "薯芋", "南瓜": "薯芋",
  "玉米": "玉米",
  "荞麦面（熟）": "面条",
  "全麦面包": "面点", "全麦馒头": "面点",
  "鹰嘴豆（熟）": "杂豆", "红豆（熟）": "杂豆", "绿豆（熟）": "杂豆",
  "莲藕": "薯芋", "粉丝（干）": "面条", "饺子皮": "面点",
  // 蛋白质
  "鸡胸肉": "禽畜肉", "鸡腿肉（去皮）": "禽畜肉", "鸭胸肉（去皮）": "禽畜肉",
  "瘦牛肉": "禽畜肉", "牛里脊": "禽畜肉", "瘦猪肉": "禽畜肉", "猪里脊": "禽畜肉", "羊肉（瘦）": "禽畜肉",
  "三文鱼": "鱼类", "鳕鱼": "鱼类", "鲈鱼": "鱼类", "草鱼": "鱼类", "鲫鱼": "鱼类",
  "金枪鱼（水浸）": "鱼类", "带鱼": "鱼类",
  "虾仁": "虾贝", "扇贝": "虾贝", "蛤蜊肉": "虾贝",
  "鸡蛋": "蛋奶", "牛奶": "蛋奶", "低脂牛奶": "蛋奶", "无糖酸奶": "蛋奶",
  "希腊酸奶（无糖）": "蛋奶", "奶酪": "蛋奶", "蛋白粉（乳清）": "蛋奶", "燕麦奶（无糖）": "蛋奶",
  "千张（豆皮）": "豆制品", "老豆腐": "豆制品", "嫩豆腐": "豆制品", "北豆腐": "豆制品", "南豆腐": "豆制品", "豆干": "豆制品",
  "腐竹（干）": "豆制品", "天贝": "豆制品", "豆浆（无糖）": "豆制品",
  "毛豆": "水煮豆", "黑豆（熟）": "水煮豆", "扁豆（熟）": "水煮豆",
  "火腿": "禽畜肉", "猪肝": "禽畜肉", "鸡翅": "禽畜肉", "猪排骨": "禽畜肉", "牛腩": "禽畜肉",
  "龙利鱼": "鱼类",
  "鱿鱼": "虾贝", "海蜇": "虾贝", "蛏子": "虾贝", "虾滑": "虾贝", "虾米（干）": "虾贝",
  "香干": "豆制品",
  // 蔬菜
  "菠菜": "叶菜", "生菜": "叶菜", "白菜": "叶菜", "油菜": "叶菜", "空心菜": "叶菜",
  "黄瓜": "瓜类", "冬瓜": "瓜类",
  "番茄": "茄果", "彩椒": "茄果", "茄子": "茄果", "圣女果": "茄果",
  "西兰花": "花叶菜", "包菜": "花叶菜",
  "胡萝卜": "根茎", "芹菜": "根茎", "芦笋": "根茎",
  "菌菇（香菇鲜）": "鲜菌", "金针菇": "鲜菌", "木耳（水发）": "鲜菌", "海带（鲜）": "鲜菌",
  "豆芽": "豆菜", "四季豆": "豆菜", "荷兰豆": "豆菜",
  "苹果": "水果", "香蕉": "水果", "橙子": "水果", "蓝莓": "水果", "草莓": "水果",
  "猕猴桃": "水果", "梨": "水果", "葡萄": "水果", "西瓜": "水果", "火龙果": "水果",
  "柚子": "水果", "牛油果": "水果", "柠檬": "水果",
  "油麦菜": "叶菜", "菜心": "叶菜", "芥蓝": "叶菜", "香椿": "叶菜",
  "西葫芦": "瓜类", "丝瓜": "瓜类", "苦瓜": "瓜类",
  "青椒": "茄果",
  "花菜": "花叶菜", "娃娃菜": "花叶菜",
  "莴笋": "根茎", "白萝卜": "根茎", "洋葱": "根茎", "百合": "根茎",
  "虫草花": "鲜菌", "口蘑": "鲜菌", "平菇": "鲜菌", "杏鲍菇": "鲜菌",
  "紫菜（干）": "鲜菌", "银耳（干）": "鲜菌",
  "豆苗": "豆菜", "豆角": "豆菜",
  // 坚果
  "核桃": "坚果", "杏仁": "坚果", "腰果": "坚果", "花生": "坚果", "南瓜籽": "坚果",
  "葵花籽": "坚果", "奇亚籽": "坚果", "亚麻籽": "坚果", "橄榄油": "坚果", "枸杞（干）": "坚果",
};
/** 小类归属：默认食材按表，自定义食材按名字关键词落小类，落不准进「其他」。 */
function subgroupOf(food: { name: string; category: string }): string {
  const zone = zoneOf(food.category);
  const known = FOOD_SUBGROUP[food.name];
  if (known && (SUBGROUPS[zone] ?? []).includes(known)) return known;
  const n = food.name;
  const has = (...keys: string[]) => keys.some((k) => n.includes(k));
  if (zone === "主食") {
    if (has("玉米")) return "玉米";
    if (has("面包", "馒头", "花卷", "吐司", "煎饼", "卷饼")) return "面点";
    if (has("面", "米粉", "粉丝")) return "面条";
    if (has("薯", "土豆", "山药", "芋", "南瓜")) return "薯芋";
    if (has("豆")) return "杂豆";
    if (has("饭", "粥", "燕麦", "米")) return "米饭";
  } else if (zone === "蛋白质") {
    if (has("虾", "贝", "蟹", "鱿", "蚝", "蛤", "蛏", "海蜇")) return "虾贝";
    if (has("鱼")) return "鱼类";
    if (has("鸡蛋", "蛋", "牛奶", "酸奶", "奶酪", "蛋白粉", "燕麦奶", "奶")) return "蛋奶";
    if (has("豆腐", "豆干", "豆浆", "千张", "腐竹", "天贝", "纳豆", "豆皮")) return "豆制品";
    if (has("豆")) return "水煮豆";
    if (has("鸡", "鸭", "牛", "猪", "羊", "兔", "肉")) return "禽畜肉";
  } else if (zone === "蔬菜") {
    if (FRUIT_NAMES.has(n) || has("桃", "橙", "橘", "柚", "莓", "葡萄", "香蕉", "火龙果", "猕猴桃", "牛油果", "芒果", "菠萝", "樱桃", "柠檬", "荔枝", "龙眼", "杨梅", "石榴", "木瓜", "芭乐")) return "水果";
    if (has("黄瓜", "冬瓜", "苦瓜", "丝瓜", "西葫芦")) return "瓜类";
    if (has("菌", "菇", "木耳", "海带")) return "鲜菌";
    if (has("豆芽", "四季豆", "荷兰豆", "豆角", "豆苗")) return "豆菜";
    if (has("西兰花", "花菜", "包菜", "甘蓝", "娃娃菜", "卷心菜")) return "花叶菜";
    if (has("番茄", "茄", "椒", "圣女果")) return "茄果";
    if (has("萝卜", "芹菜", "芦笋", "莲藕", "莴笋")) return "根茎";
    if (has("菜", "菠菜", "生菜")) return "叶菜";
  } else if (zone === "坚果") {
    return "坚果";
  }
  return "其他";
}
/** 营养口径（2026-12-27 数据核查统一）：主食熟重、肉鱼虾生重、豆制品
 * 成品重、坚果去壳、干货干重。只给默认食材标注，自定义食材口径由用户定。 */
function basisOf(food: Food): string | null {
  if (!food.isDefault) return null;
  const n = food.name;
  if (n.includes("（干）")) return "干重";
  if (n.includes("（水发）")) return "水发重";
  if (n.includes("（鲜）")) return "鲜重";
  const zone = zoneOf(food.category);
  const sub = subgroupOf(food);
  if (zone === "主食") return "熟重";
  if (zone === "蛋白质") {
    if (sub === "禽畜肉" || sub === "鱼类" || sub === "虾贝") return "生重";
    if (sub === "水煮豆") return "熟重";
    return "成品重";
  }
  if (zone === "坚果") {
    if (n === "橄榄油") return "成品重";
    if (n === "奇亚籽" || n === "亚麻籽") return "干重";
    return "去壳可食部";
  }
  return "可食部";
}
type FoodGroup = { zone: string; total: number; subgroups: { name: string; foods: Food[] }[] };
/** 按四区 → 小类分组，区与小类都按固定顺序，空组不显示。 */
function groupFoods(foods: Food[]): FoodGroup[] {
  return CATEGORIES.map((zone) => {
    const inZone = foods.filter((f) => zoneOf(f.category) === zone);
    return {
      zone,
      total: inZone.length,
      subgroups: (SUBGROUPS[zone] ?? [])
        .map((name) => ({ name, foods: inZone.filter((f) => subgroupOf(f) === name) }))
        .filter((g) => g.foods.length > 0),
    };
  }).filter((g) => g.total > 0);
}

/** Library nutrition is stored per serving; the rich library/detail views show per 100g. */
function per100(food: Food, value: number): number {
  return food.grams > 0 ? (value / food.grams) * 100 : 0;
}

function fmt1(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

type NutritionTag = { label: string; bg: string; ink: string };

/** One nutrition tag per food, judged from real per-100g values. */
function nutritionTag(food: Food): NutritionTag | null {
  const protein = per100(food, food.protein);
  const fiber = per100(food, food.fiber);
  const kcal = per100(food, food.kcal);
  if (food.category === "蛋白质" && protein >= 10) {
    return { label: "高蛋白", bg: "#f7e3dc", ink: "#b06a55" };
  }
  if (food.category === "主食" && fiber >= 1.5) {
    return { label: "高纤维", bg: "#f6ecd7", ink: "#a07c3f" };
  }
  if (kcal <= 60) {
    return { label: "低热量", bg: "#e2efe0", ink: "#5c7a5e" };
  }
  if (fiber >= 3) {
    return { label: "高纤维", bg: "#f6ecd7", ink: "#a07c3f" };
  }
  return null;
}
const ALL_TAGS = ["辣", "海鲜", "牛肉", "猪肉", "乳制品", "坚果", "鸡蛋", "麸质"];
const GOAL_TIERS = [1200, 1400, 1600, 1800, 2000];
const PREFERENCE_LABEL: Record<Settings["preference"], string> = {
  balanced: "均衡",
  highProtein: "高蛋白",
  lowCarb: "低碳",
};
const PAIRING_LABEL: Record<Settings["pairingMode"], string> = {
  science: "科学搭配",
  leftover: "余量优先",
};
const PAIRING_NOTE =
  "余量优先：买多的食材优先排进下一顿 / 第二天，尽量不浪费，仍守热量、蛋白、纤维底线。科学搭配则完全按营养依据推荐。";
const WEEK_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const MEAL_SHORT: Record<MealType, string> = {
  breakfast: "早",
  lunch: "午",
  dinner: "晚",
  snack: "加",
};
/** 一周行里主蛋白名的简称，长名收短才排得下三餐。 */
const SHORT_FOOD_NAME: Record<string, string> = {
  "无糖豆浆": "豆浆",
  "豆浆（无糖）": "豆浆",
  "希腊酸奶": "酸奶",
  "希腊酸奶（无糖）": "酸奶",
  "无糖酸奶": "酸奶",
  "低脂牛奶": "牛奶",
  "去皮鸡腿": "鸡腿",
  "鸡腿肉（去皮）": "鸡腿",
  "鸭胸肉（去皮）": "鸭胸",
  "蛋白粉（乳清）": "蛋白粉",
  "菌菇（香菇鲜）": "菌菇",
  "燕麦奶（无糖）": "燕麦奶",
  "金枪鱼（水浸）": "金枪鱼",
};
/** 食材简称：去掉括号里的口径说明，长名收短。 */
function shortItemName(name: string): string {
  return SHORT_FOOD_NAME[name] ?? name.replace(/（[^）]*）/g, "").trim();
}

/** 主食在菜名里可能出现的写法（燕麦片→燕麦、糙米饭→糙米、全麦馒头→馒头）。 */
function stapleVariants(name: string): string[] {
  const short = shortItemName(name);
  const variants = [name, short];
  if (short.endsWith("片") || short.endsWith("饭")) variants.push(short.slice(0, -1));
  if (short.includes("馒头")) variants.push("馒头");
  if (short.includes("面包")) variants.push("面包");
  if (short.startsWith("全麦")) variants.push("全麦");
  if (short === "土豆") variants.push("土豆泥");
  if (short === "莲藕") variants.push("藕片", "藕丁");
  return [...new Set(variants)].filter((v) => v.length >= 2).sort((a, b) => b.length - a.length);
}

/** 菜名里已经带了主食（如「红薯蒸蛋配豆浆」配红薯）时把主食去掉，避免「+ 红薯」重复；
 * 三明治/拌面/炒饭这类主食形态词也去掉，菜名只留菜本身（生菜牛肉蛋炒饭→生菜牛肉蛋，
 * 木耳炒山药→木耳，不留半截「炒」）。 */
function dishNameWithoutStaple(name: string, stapleName: string | null): string {
  const original = name.trim();
  let dish = original.replace(/[炒拌烩焖盖]饭$/, "");
  if (stapleName) {
    for (const variant of stapleVariants(stapleName)) dish = dish.split(variant).join("");
    if (stapleName.includes("面包")) dish = dish.split("三明治").join("");
    if (stapleName.includes("面")) dish = dish.split("拌面").join("");
    if (stapleName.includes("粥")) dish = dish.split("粥").join("");
    if (stapleName.includes("饭")) dish = dish.split("饭").join("");
  }
  dish = dish.replace(/^[配和与、·\s]+/, "").replace(/[配拌和与、·\s]+$/, "").trim();
  if (!/[炒拌]$/.test(original) && /[炒拌]$/.test(dish) && dish.length > 2) dish = dish.slice(0, -1);
  return dish;
}

/**
 * 餐单显示名：从套餐库抽/加入的餐单（带 comboName）按套餐显示
 * 三种菜名（碳水 + 肉蛋白成品菜 + 做法蔬菜，早餐瓜果）；
 * 旧餐单/手动拼的没有套餐名，退回食材名拼。
 */
function mealPairingText(
  meal: { mealType: string; comboName?: string; items: { name: string }[] },
  combos: Combo[] = [],
  recipes: Recipe[] = [],
): string {
  if (meal.comboName) {
    const combo = combos.find((c) => c.name === meal.comboName && c.mealType === meal.mealType);
    // 客户自己上传的显示原菜名（三样菜名），不带星期餐次前缀。
    if (combo && !combo.isPreset) {
      return cleanComboDisplayName(combo.name)
        .split("+")
        .map((p) => p.trim())
        .filter(Boolean)
        .join(" + ");
    }
    if (combo) return comboPairingLabel(combo, recipes);
    return cleanComboDisplayName(meal.comboName)
      .split("+")
      .map((p) => p.trim())
      .filter(Boolean)
      .join(" + ");
  }
  return meal.items.map((i) => i.name).join(" · ");
}

/**
 * 抽一顿明细（2026-12-27 用户定）：按三种菜名三行显示，不拆食材——
 * 主食一行、蛋白成品菜一行（菜里食材与补的肉都算这一行）、另配
 * 蔬果一行；一个菜就够/加餐只有一行。热量按组汇总，锁按组锁。
 */
function mealDishRows(
  meal: Meal,
  combos: Combo[] = [],
  recipes: Recipe[] = [],
): { name: string; slot: string; items: Meal["items"] }[] {
  const parts = mealPairingText(meal, combos, recipes).split(" + ").filter(Boolean);
  const type = meal.mealType as MealType;
  if (parts.length <= 1 || type === "snack") {
    return [{ name: parts[0] ?? meal.comboName ?? "", slot: type === "snack" ? "加餐" : "", items: meal.items }];
  }
  const combo = meal.comboName
    ? combos.find((c) => c.name === meal.comboName && c.mealType === meal.mealType) ?? null
    : null;
  const recipe = combo ? recipeForCombo(recipes, combo) : null;
  const dishNames = new Set((recipe?.dishItems ?? []).map((i) => i.name));
  let stapleItems: Meal["items"];
  let sideItems: Meal["items"];
  if (type === "breakfast") {
    stapleItems = meal.items.filter((i) => zoneOf(i.category) === "主食");
    sideItems = meal.items.filter((i) => zoneOf(i.category) === "蔬菜");
  } else {
    const stapleCandidates = meal.items.filter((i) => zoneOf(i.category) === "主食");
    const stapleItem =
      stapleCandidates.filter((i) => !dishNames.has(i.name)).sort((a, b) => b.grams - a.grams)[0] ??
      stapleCandidates.sort((a, b) => b.grams - a.grams)[0] ??
      null;
    stapleItems = stapleItem ? [stapleItem] : [];
    const vegItems = meal.items.filter((i) => zoneOf(i.category) === "蔬菜" && i !== stapleItem);
    const sideItem =
      vegItems.filter((i) => !dishNames.has(i.name)).at(-1) ?? vegItems.at(-1) ?? null;
    sideItems = sideItem ? [sideItem] : [];
  }
  const dishItems = meal.items.filter((i) => !stapleItems.includes(i) && !sideItems.includes(i));
  const groups = [
    { slot: "主食", items: stapleItems },
    { slot: "蛋白", items: dishItems },
    { slot: "蔬果", items: sideItems },
  ].filter((g) => g.items.length > 0);
  return groups.map((g, i) => ({ name: parts[i] ?? g.slot, slot: g.slot, items: g.items }));
}

/**
 * 套餐统一显示（2026-12-28 用户定，预览 qty3）：所有显示套餐
 * 的地方同一格式——菜和量一行，菜名粗体、量小字灰色跟在菜名
 * 后（煮玉米1根 + 煮鸡蛋1个 + 水果黄瓜1根、糙米饭60g +
 * 凉拌鸡丝160g + 清炒绿豆芽250g），不重复显示第二遍。
 * 量用个/根/半个/g 等真实单位：原文写了个数就照原文，没写
 * 的按克数；整样食物（鸡蛋/玉米/黄瓜/土豆/鸡腿）克数正好
 * 对得上个数时也写个数。联动处与我的套餐逐字一致：餐单先
 * 对回当前套餐再取显示段，套餐改成「煮鸡蛋1个」，前面就
 * 不能光显示「鸡蛋」或旧量。
 */
type DisplayPart = { name: string; qty: string };
type QtyItem = { name: string; label?: string; qty?: string; grams: number };

function formatCountQty(n: number, unit: string): string {
  if (n === 0.5) return `半${unit}`;
  if (Number.isInteger(n)) return `${n}${unit}`;
  const whole = Math.floor(n);
  if (n - whole === 0.5 && whole >= 1) return `${whole}${unit}半`;
  return `${n}${unit}`;
}

/** 一样食物的具体量：存了原文个数就用原文；整样食物克数对得
 * 上个数时写个数（鸡蛋50g=1个、玉米150g=1根、土豆90g=半个、
 * 去皮鸡腿130g=1根）；成品菜（番茄炒鸡蛋）不拆个数，写克数。 */
function qtyTextForItem(item: QtyItem, displayName = ""): string {
  if (item.qty) return item.qty;
  const label = item.label ?? "";
  const whole = (pattern: RegExp): boolean =>
    pattern.test(label) || pattern.test(displayName) || label === "";
  const rules: { ok: boolean; unitGrams: number; unit: string }[] = [
    {
      ok: item.name === "鸡蛋" && whole(/^(煮鸡蛋|水煮蛋|蒸蛋|煮蛋|鸡蛋)$/),
      unitGrams: 50,
      unit: "个",
    },
    {
      ok: item.name === "玉米" && whole(/^(煮玉米|蒸玉米|玉米)$/),
      unitGrams: 150,
      unit: "根",
    },
    {
      ok: item.name === "黄瓜" && whole(/^(水果黄瓜|黄瓜)$/),
      unitGrams: 150,
      unit: "根",
    },
    {
      ok: item.name === "土豆" && whole(/^(蒸土豆|煮土豆|土豆)$/),
      unitGrams: 180,
      unit: "个",
    },
    {
      ok:
        (item.name === "红薯" || item.name === "紫薯") &&
        whole(/^(蒸红薯|蒸紫薯|红薯|紫薯)$/),
      unitGrams: 150,
      unit: "个",
    },
    {
      ok: item.name === "鸡腿肉（去皮）" && whole(/^(去皮鸡腿|鸡腿)$/),
      unitGrams: 130,
      unit: "根",
    },
  ];
  for (const rule of rules) {
    if (!rule.ok) continue;
    const count = item.grams / rule.unitGrams;
    if (count >= 0.5 && Math.abs(count * 2 - Math.round(count * 2)) < 0.01) {
      return formatCountQty(Math.round(count * 2) / 2, rule.unit);
    }
  }
  return `${Math.round(item.grams)}g`;
}

function itemDisplayPart(item: QtyItem, name?: string): DisplayPart {
  const displayName = name ?? item.label ?? shortItemName(item.name);
  return { name: displayName, qty: qtyTextForItem(item, displayName) };
}

/** 一套套餐的显示段：客户上传的逐样写原菜名+量（套餐名里的
 * 菜名段与食材对得上时用套餐名段，逐字一致；替换/划掉后对
 * 不上的段不用旧名）；系统套餐/食谱收藏按主食+蛋白成品菜+
 * 蔬果三段写，量为段内具体量。 */
function comboDisplayParts(combo: Combo, recipes: Recipe[] = []): DisplayPart[] {
  const active = combo.items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.state === "normal");
  if (active.length === 0) return [{ name: cleanComboDisplayName(combo.name), qty: "" }];
  const displayName = cleanComboDisplayName(combo.name);
  const customerStyle =
    !combo.isPreset &&
    (displayName.includes("+") || active.some(({ item }) => item.label));
  if (customerStyle || combo.mealType === "snack") {
    const nameParts = displayName.includes("+")
      ? displayName.split("+").map((p) => p.trim()).filter(Boolean)
      : [];
    return active.map(({ item, index }) => {
      const part = nameParts[index];
      const short = shortItemName(item.name);
      const corresponds =
        part !== undefined &&
        (part === item.label ||
          part === short ||
          (item.label !== undefined && item.label.includes(part)) ||
          part.includes(short));
      return itemDisplayPart(item, corresponds ? part : undefined);
    });
  }
  const pseudo: Meal = {
    mealType: combo.mealType as MealType,
    comboName: combo.name,
    comboId: combo.id,
    items: active.map(({ item }) => ({
      foodId: item.foodId ?? 0,
      name: item.name,
      ...(item.label ? { label: item.label } : {}),
      ...(item.qty ? { qty: item.qty } : {}),
      category: item.category,
      emoji: "",
      grams: item.grams,
      kcal: item.kcal,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
      fiber: item.fiber,
    })),
    kcal: combo.kcal,
    protein: combo.protein,
    carbs: 0,
    fat: 0,
    fiber: 0,
  };
  return mealDishRows(pseudo, [combo], recipes).map((row) => ({
    name: row.name,
    qty:
      row.items.length === 1 && row.items[0]
        ? qtyTextForItem(row.items[0], row.name)
        : `${Math.round(row.items.reduce((sum, i) => sum + i.grams, 0))}g`,
  }));
}

/** 一餐的显示段：先对回当前我的套餐，显示与套餐卡逐字一致；
 * 对不上（手动加的餐、食谱餐）按餐单本身的菜名+量写。 */
function mealDisplayParts(
  meal: Meal,
  combos: Combo[] = [],
  recipes: Recipe[] = [],
): DisplayPart[] {
  const combo =
    (meal.comboId !== undefined
      ? combos.find((c) => c.id === meal.comboId)
      : undefined) ??
    (meal.comboName
      ? combos.find((c) => c.name === meal.comboName && c.mealType === meal.mealType)
      : undefined);
  if (combo) return comboDisplayParts(combo, recipes);
  if (!meal.comboName || meal.items.some((i) => i.label)) {
    return meal.items.map((item) => itemDisplayPart(item));
  }
  return mealDishRows(meal, combos, recipes).map((row) => ({
    name: row.name,
    qty:
      row.items.length === 1 && row.items[0]
        ? qtyTextForItem(row.items[0], row.name)
        : `${Math.round(row.items.reduce((sum, i) => sum + i.grams, 0))}g`,
  }));
}

function partsText(parts: DisplayPart[]): string {
  return parts.map((p) => `${p.name}${p.qty}`).join(" + ");
}

function mealPartsText(meal: Meal, combos: Combo[] = [], recipes: Recipe[] = []): string {
  return partsText(mealDisplayParts(meal, combos, recipes));
}

function comboPartsText(combo: Combo, recipes: Recipe[] = []): string {
  return partsText(comboDisplayParts(combo, recipes));
}

/** 菜+量一行：菜名继承粗细，量小字灰色紧跟，加号灰色分隔。 */
function ComboLine({
  parts,
  className = "",
}: {
  parts: DisplayPart[];
  className?: string;
}) {
  return (
    <span className={className}>
      {parts.map((part, i) => (
        <span key={`${part.name}-${i}`} className="whitespace-nowrap">
          {i > 0 && (
            <span className="font-normal" style={{ color: "#a1a1a6" }}>
              {" + "}
            </span>
          )}
          <span>{part.name}</span>
          {part.qty && (
            <span
              className="font-normal tabular-nums"
              style={{ color: "#a1a1a6", fontSize: "0.72em" }}
            >
              {part.qty}
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

function todayInfo(): { date: string; weekdayIndex: number; label: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const weekdayIndex = (now.getDay() + 6) % 7;
  const weekNames = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];
  return {
    date: `${y}-${m}-${d}`,
    weekdayIndex,
    label: `${now.getMonth() + 1}月${now.getDate()}日 · ${weekNames[weekdayIndex] ?? ""}`,
  };
}

function mealTotals(meals: Meal[], foods: Food[] = []): { kcal: number; protein: number; carbs: number; fat: number; fiber: number } {
  // Meals drawn before fiber was stored carry fiber 0; recompute those from
  // the library (per-serving fiber scaled by the item's grams).
  const fiberOf = (meal: Meal): number =>
    meal.fiber > 0
      ? meal.fiber
      : meal.items.reduce((a, item) => {
          const food = foods.find((f) => f.id === item.foodId) ?? foods.find((f) => f.name === item.name);
          return a + (food && food.grams > 0 ? (food.fiber * item.grams) / food.grams : 0);
        }, 0);
  return {
    kcal: meals.reduce((a, m) => a + m.kcal, 0),
    protein: Math.round(meals.reduce((a, m) => a + m.protein, 0) * 10) / 10,
    carbs: Math.round(meals.reduce((a, m) => a + m.carbs, 0) * 10) / 10,
    fat: Math.round(meals.reduce((a, m) => a + m.fat, 0) * 10) / 10,
    fiber: Math.round(meals.reduce((a, m) => a + fiberOf(m), 0) * 10) / 10,
  };
}

function fmt(n: number): string {
  return n.toLocaleString("en-US");
}

// ---------- weight helpers ----------
function dateKeyOf(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function addDaysKey(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00`);
  d.setDate(d.getDate() + days);
  return dateKeyOf(d);
}

function fmtKg(n: number): string {
  return (Math.round(n * 10) / 10).toFixed(1);
}

function signedKg(n: number): string {
  const r = Math.round(n * 10) / 10;
  if (r === 0) return "0.0";
  return `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(1)}`;
}

function weightDateLabel(key: string, todayKey: string): string {
  const d = new Date(`${key}T00:00:00`);
  const base = `${d.getMonth() + 1}月${d.getDate()}日`;
  const withYear = d.getFullYear() === new Date(`${todayKey}T00:00:00`).getFullYear() ? base : `${d.getFullYear()}年${base}`;
  if (key === todayKey) return `今天 · ${base}`;
  if (key === addDaysKey(todayKey, -1)) return `昨天 · ${base}`;
  return withYear;
}

function mondayKeyOf(key: string): string {
  const d = new Date(`${key}T00:00:00`);
  return addDaysKey(key, -((d.getDay() + 6) % 7));
}

function weekdayIndexOf(key: string): number {
  return (new Date(`${key}T00:00:00`).getDay() + 6) % 7;
}

function dateLabelOf(key: string): string {
  const d = new Date(`${key}T00:00:00`);
  const weekNames = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"];
  return `${d.getMonth() + 1}月${d.getDate()}日 · ${weekNames[weekdayIndexOf(key)] ?? ""}`;
}

function weightSummary(records: WeightRecord[], goalKg: number | null) {
  const first = records[0] ?? null;
  const current = records[records.length - 1] ?? null;
  let delta: number | null = null;
  let deltaLabel = "较上周";
  if (current) {
    // 「较上周」只认 5–10 天前的记录作基线，太久远的不能冒充上周
    const windowStart = addDaysKey(current.date, -10);
    const windowEnd = addDaysKey(current.date, -5);
    const baseline =
      records
        .filter((r) => r.date >= windowStart && r.date <= windowEnd)
        .sort(
          (a, b) =>
            Math.abs(new Date(`${a.date}T00:00:00`).getTime() - new Date(`${addDaysKey(current.date, -7)}T00:00:00`).getTime()) -
            Math.abs(new Date(`${b.date}T00:00:00`).getTime() - new Date(`${addDaysKey(current.date, -7)}T00:00:00`).getTime()),
        )[0] ?? null;
    if (baseline && baseline.id !== current.id) {
      delta = current.weightKg - baseline.weightKg;
    } else if (first && records.length > 1) {
      delta = current.weightKg - first.weightKg;
      deltaLabel = "较首次";
    }
  }
  return {
    first,
    current,
    delta,
    deltaLabel,
    goalDiff: current && goalKg !== null ? current.weightKg - goalKg : null,
    lost: current && first ? first.weightKg - current.weightKg : null,
  };
}

// ---------- week export images (poster + shopping list) ----------
// Two canvas-rendered PNGs matching the approved final1/final2 previews:
// 图1 一周海报 (every meal with all ingredients and grams, no day singled
// out as today), 图2 买菜清单 (one image, two sections together: 按类买齐
// week-merged by category, then 按天备菜 each day's items grouped by category).
type ShoppingItem = { name: string; grams: number; category: string };
type WeekExportData = {
  days: WeekDay[];
  mondayKey: string;
  settings: Settings;
  shopping: ShoppingItem[];
  checked: string[];
  recipes: Recipe[];
  combos: Combo[];
};

const EXPORT_W = 1080;
const EXPORT_PAD = 56;
const EXPORT_INK = "#1d1d1f";
const EXPORT_DIM = "#86868b";
const EXPORT_GREY = "#6e6e73";
const EXPORT_CARD = "#f5f5f7";
const EXPORT_GOLD = "#a07c3f";
const EXPORT_CREAM = "#fbf3e2";

function exportFont(weight: number, size: number): string {
  return `${weight} ${size}px -apple-system, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif`;
}

function exportRoundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Wrap "食材170g · 食材130g" keeping each ingredient whole when it fits. */
function exportWrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const part of text.split(" · ")) {
    const candidate = line ? `${line} · ${part}` : part;
    if (ctx.measureText(candidate).width <= maxWidth || !line) {
      if (ctx.measureText(candidate).width > maxWidth && !line) {
        // Single ingredient wider than the card: break by character.
        let chunk = "";
        for (const ch of part) {
          if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        line = chunk;
      } else {
        line = candidate;
      }
    } else {
      lines.push(line);
      line = part;
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [text];
}

function exportAurora(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  const blobs: [number, number, number, string][] = [
    [60, -60, 520, "rgba(168,230,224,0.55)"],
    [560, -140, 560, "rgba(205,195,245,0.5)"],
    [1040, -50, 540, "rgba(255,205,190,0.55)"],
  ];
  for (const [x, y, r, color] of blobs) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, Math.min(h, 460));
  }
  const fade = ctx.createLinearGradient(0, 120, 0, 460);
  fade.addColorStop(0, "rgba(255,255,255,0)");
  fade.addColorStop(1, "#ffffff");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 120, w, 340);
}

function exportHeader(
  ctx: CanvasRenderingContext2D,
  title: string,
  sub: string,
  chips: string[],
  right?: { text: string; color: string },
): number {
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = EXPORT_INK;
  ctx.font = exportFont(700, 68);
  ctx.fillText(title, EXPORT_PAD, 122);
  if (right) {
    ctx.textAlign = "right";
    ctx.fillStyle = right.color;
    ctx.font = exportFont(500, 30);
    ctx.fillText(right.text, EXPORT_W - EXPORT_PAD, 96);
    ctx.textAlign = "left";
  }
  ctx.fillStyle = EXPORT_GREY;
  ctx.font = exportFont(400, 32);
  ctx.fillText(sub, EXPORT_PAD, 174);
  let x = EXPORT_PAD;
  const y = 202;
  ctx.font = exportFont(400, 28);
  for (const chip of chips) {
    const w = ctx.measureText(chip).width + 52;
    if (x + w > EXPORT_W - EXPORT_PAD) break;
    exportRoundRect(ctx, x, y, w, 56, 28);
    ctx.fillStyle = "rgba(255,255,255,0.66)";
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.14)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = EXPORT_INK;
    ctx.fillText(chip, x + 26, y + 38);
    x += w + 16;
  }
  return y + 56;
}

function exportRangeLabel(mondayKey: string): string {
  const start = new Date(`${mondayKey}T00:00:00`);
  const end = new Date(`${addDaysKey(mondayKey, 6)}T00:00:00`);
  const fmtDate = (d: Date, withYear: boolean) =>
    `${withYear ? `${d.getFullYear()}年` : ""}${d.getMonth() + 1}月${d.getDate()}日`;
  const crossYear = start.getFullYear() !== end.getFullYear();
  return `${fmtDate(start, crossYear)} – ${fmtDate(end, crossYear)}`;
}

function exportMealLines(ctx: CanvasRenderingContext2D, meal: Meal, maxWidth: number): string[] {
  // 海报每餐只显示一遍：菜+量一行（与套餐卡逐字一致），
  // 不再标题下重复一遍食材克数。
  ctx.font = exportFont(400, 27);
  void meal;
  void maxWidth;
  return [];
}

function buildWeekPoster(data: WeekExportData): HTMLCanvasElement {
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) throw new Error("canvas unavailable");
  const cardW = (EXPORT_W - EXPORT_PAD * 2 - 24) / 2;
  const innerW = cardW - 64;
  const mealTitleLines = (meal: Meal): string[] => {
    measure.font = exportFont(600, 34);
    return exportWrap(measure, mealPartsText(meal, data.combos, data.recipes), innerW);
  };
  const mealBlockH = (meal: Meal) =>
    66 + mealTitleLines(meal).length * 42 + exportMealLines(measure, meal, innerW).length * 38 + 20;
  const dayCardH = (day: WeekDay) =>
    day.meals.length === 0 ? 220 : 142 + day.meals.reduce((a, m) => a + mealBlockH(m), 0) + 8;
  const cards: (WeekDay | "summary" | null)[] = [...data.days.slice(0, 7), "summary"];
  while (cards.length < 8) cards.splice(cards.length - 1, 0, null);
  const rowHeights: number[] = [];
  for (let r = 0; r < 4; r++) {
    const a = cards[r * 2];
    const b = cards[r * 2 + 1];
    const ha = a && a !== "summary" ? dayCardH(a) : 380;
    const hb = b && b !== "summary" ? dayCardH(b) : 380;
    rowHeights.push(Math.max(ha, hb, 340));
  }
  const headerBottom = 258;
  const cardsTop = headerBottom + 76;
  const height = cardsTop + rowHeights.reduce((a, h) => a + h, 0) + 24 * 3 + 104;

  const canvas = document.createElement("canvas");
  canvas.width = EXPORT_W;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  exportAurora(ctx, EXPORT_W, height);

  const weekAvg = data.days.length > 0 ? Math.round(data.days.reduce((a, d) => a + d.kcal, 0) / data.days.length) : 0;
  const mealCount = data.days.reduce((a, d) => a + d.meals.length, 0);
  const s = data.settings;
  exportHeader(
    ctx,
    "一周减脂餐",
    `${exportRangeLabel(data.mondayKey)} · 日均 ${fmt(weekAvg)} kcal`,
    [
      PREFERENCE_LABEL[s.preference],
      `每日 ${fmt(s.calorieGoal)} kcal`,
      s.mealsPerDay === 2 ? "两餐" : "三餐",
      s.excludeTags.length > 0 ? `忌口${s.excludeTags.map((t) => (t === "辣" ? "不吃辣" : t)).join("、")}` : "忌口无",
      `同一食物 ≤${s.maxRepeat}次`,
    ],
    { text: `共 ${mealCount} 餐`, color: EXPORT_GOLD },
  );
  const mealWords = [...new Set(data.days.flatMap((d) => d.meals.map((m) => MEAL_SHORT[m.mealType as MealType])))];
  ctx.fillStyle = EXPORT_DIM;
  ctx.font = exportFont(400, 30);
  ctx.textAlign = "left";
  ctx.fillText(`每天${mealWords.join("")}具体餐 · 全部食材与克数`, EXPORT_PAD, headerBottom + 52);

  const proteinAvg = data.days.length > 0 ? Math.round(data.days.reduce((a, d) => a + d.protein, 0) / data.days.length) : 0;
  let y = cardsTop;
  for (let r = 0; r < 4; r++) {
    const rowH = rowHeights[r] ?? 340;
    for (let c = 0; c < 2; c++) {
      const card = cards[r * 2 + c];
      const x = EXPORT_PAD + c * (cardW + 24);
      if (!card) {
        exportRoundRect(ctx, x, y, cardW, rowH, 40);
        ctx.fillStyle = EXPORT_CARD;
        ctx.fill();
        continue;
      }
      if (card === "summary") {
        // 本周汇总卡：与七天同尺寸，不突出任何一天。
        exportRoundRect(ctx, x, y, cardW, rowH, 40);
        ctx.fillStyle = EXPORT_CREAM;
        ctx.fill();
        ctx.fillStyle = "#5c4a26";
        ctx.font = exportFont(700, 36);
        ctx.textAlign = "left";
        ctx.fillText("本周汇总", x + 36, y + 66);
        const stats: [string, string][] = [
          ["日均热量", `${fmt(weekAvg)} kcal`],
          ["日均蛋白", `${proteinAvg}g`],
          ["本周餐数", `${mealCount} 餐`],
          ["食材种类", `${data.shopping.length} 种`],
        ];
        stats.forEach(([label, value], i) => {
          const colW = (cardW - 72) / 2;
          const sx = x + 36 + (i % 2) * colW;
          const sy = y + 128 + Math.floor(i / 2) * 142;
          ctx.fillStyle = EXPORT_DIM;
          ctx.font = exportFont(400, 27);
          ctx.fillText(label, sx, sy);
          ctx.fillStyle = EXPORT_INK;
          let size = 42;
          ctx.font = exportFont(700, size);
          while (ctx.measureText(value).width > colW - 14 && size > 28) {
            size -= 2;
            ctx.font = exportFont(700, size);
          }
          ctx.fillText(value, sx, sy + 56);
        });
        ctx.fillStyle = EXPORT_GREY;
        ctx.font = exportFont(400, 27);
        ctx.fillText("买菜清单见下一张图", x + 36, y + rowH - 36);
        continue;
      }
      const dayIndex = r * 2 + c;
      const dateNum = Number(addDaysKey(data.mondayKey, dayIndex).slice(8, 10));
      exportRoundRect(ctx, x, y, cardW, rowH, 40);
      ctx.fillStyle = EXPORT_CARD;
      ctx.fill();
      // 日期圆：七天完全一致，不标今天。
      ctx.beginPath();
      ctx.arc(x + 74, y + 70, 44, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.textAlign = "center";
      ctx.fillStyle = EXPORT_DIM;
      ctx.font = exportFont(500, 24);
      ctx.fillText(String(dateNum), x + 74, y + 62);
      ctx.fillStyle = EXPORT_INK;
      ctx.font = exportFont(700, 32);
      ctx.fillText(card.dayLabel, x + 74, y + 100);
      ctx.textAlign = "right";
      ctx.font = exportFont(700, 48);
      ctx.fillText(fmt(card.kcal), x + cardW - 34, y + 74);
      ctx.fillStyle = EXPORT_DIM;
      ctx.font = exportFont(400, 27);
      ctx.fillText(`蛋白 ${Math.round(card.protein)}g`, x + cardW - 34, y + 112);
      ctx.textAlign = "left";
      let my = y + 142;
      if (card.meals.length === 0) {
        ctx.fillStyle = EXPORT_DIM;
        ctx.font = exportFont(400, 29);
        ctx.fillText("还没有安排", x + 32, my + 40);
      }
      for (const meal of card.meals) {
        ctx.beginPath();
        ctx.arc(x + 54, my + 22, 22, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.textAlign = "center";
        ctx.fillStyle = EXPORT_GREY;
        ctx.font = exportFont(500, 26);
        ctx.fillText(MEAL_SHORT[meal.mealType as MealType], x + 54, my + 32);
        ctx.textAlign = "right";
        ctx.fillStyle = EXPORT_DIM;
        ctx.font = exportFont(400, 27);
        ctx.fillText(`${fmt(meal.kcal)} kcal`, x + cardW - 34, my + 34);
        ctx.textAlign = "left";
        // 每餐标题 = 成品菜名 + 主食，与一周列表同一口径。
        ctx.fillStyle = EXPORT_INK;
        ctx.font = exportFont(600, 34);
        const titleLines = exportWrap(ctx, mealPartsText(meal, data.combos, data.recipes), innerW);
        titleLines.forEach((line, i) => ctx.fillText(line, x + 32, my + 84 + i * 42));
        const lines = exportMealLines(ctx, meal, innerW);
        ctx.fillStyle = "#55555a";
        ctx.font = exportFont(400, 27);
        lines.forEach((line, i) =>
          ctx.fillText(line, x + 32, my + 84 + titleLines.length * 42 + 10 + i * 38),
        );
        my += mealBlockH(meal);
      }
    }
    y += rowH + 24;
  }
  ctx.textAlign = "center";
  ctx.fillStyle = EXPORT_DIM;
  ctx.font = exportFont(400, 26);
  ctx.fillText("营养数字为估算 · 减脂餐小程序 · 一周计划", EXPORT_W / 2, height - 44);
  return canvas;
}

const SHOPPING_GROUPS = ["主食", "蛋白质", "蔬菜", "坚果"] as const;
function shoppingGroupOf(item: ShoppingItem): string {
  const zone = zoneOf(item.category);
  return (SHOPPING_GROUPS as readonly string[]).includes(zone) ? zone : "主食";
}

type ShoppingDay = { dayLabel: string; dateLabel: string; items: ShoppingItem[] };

/** Items grouped by shopping category, heaviest first within each group. */
function groupShopping(items: ShoppingItem[]): { name: string; items: ShoppingItem[] }[] {
  return SHOPPING_GROUPS.map((name) => ({
    name,
    items: items.filter((i) => shoppingGroupOf(i) === name).sort((a, b) => b.grams - a.grams),
  })).filter((g) => g.items.length > 0);
}

/** Each planned day's ingredients merged within the day (按天备菜). */
function shoppingDaysOf(days: WeekDay[], mondayKey: string): ShoppingDay[] {
  return days
    .map((day, dayIndex) => {
      const map = new Map<string, ShoppingItem>();
      for (const meal of day.meals) {
        for (const item of meal.items) {
          const cur = map.get(item.name) ?? { name: item.name, grams: 0, category: item.category };
          cur.grams += item.grams;
          map.set(item.name, cur);
        }
      }
      const date = new Date(`${addDaysKey(mondayKey, dayIndex)}T00:00:00`);
      return {
        dayLabel: day.dayLabel,
        dateLabel: `${date.getMonth() + 1}月${date.getDate()}日`,
        items: [...map.values()],
      };
    })
    .filter((d) => d.items.length > 0);
}

function buildShoppingPoster(data: WeekExportData): HTMLCanvasElement {
  // 同一张图两段一起展示：按类买齐（全周合并）+ 按天备菜（每天按类明细）。
  const groups = groupShopping(data.shopping);
  const days = shoppingDaysOf(data.days, data.mondayKey);
  const measure = document.createElement("canvas").getContext("2d");
  if (!measure) throw new Error("canvas unavailable");
  const innerW = EXPORT_W - EXPORT_PAD * 2 - 76;
  const dayText = (items: ShoppingItem[]) =>
    items
      .map((i) => `${data.checked.includes(i.name) ? "✓" : ""}${i.name}${fmt(Math.round(i.grams))}g`)
      .join(" · ");
  measure.font = exportFont(400, 29);
  const dayCards = days.map((day) => {
    const dayGroups = groupShopping(day.items).map((g) => ({
      name: g.name,
      lines: exportWrap(measure, dayText(g.items), innerW),
    }));
    const h =
      92 + dayGroups.reduce((a, g) => a + 40 + g.lines.length * 42 + 14, 0) + 24;
    return { day, dayGroups, h };
  });
  const headerBottom = 258;
  const sectionTitleH = 92;
  const groupH = (count: number) => 96 + Math.ceil(count / 3) * 106 + 22;
  const catH =
    groups.length > 0
      ? sectionTitleH + groups.reduce((a, g) => a + groupH(g.items.length), 0) + 24 * (groups.length - 1)
      : 0;
  const dayH =
    dayCards.length > 0
      ? sectionTitleH + dayCards.reduce((a, c) => a + c.h, 0) + 24 * (dayCards.length - 1)
      : 0;
  const height =
    headerBottom + 36 + (groups.length > 0 ? catH + 44 + dayH : 220) + 128;

  const canvas = document.createElement("canvas");
  canvas.width = EXPORT_W;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  exportAurora(ctx, EXPORT_W, height);

  const weekAvg = data.days.length > 0 ? Math.round(data.days.reduce((a, d) => a + d.kcal, 0) / data.days.length) : 0;
  const s = data.settings;
  exportHeader(
    ctx,
    "买菜清单",
    `${exportRangeLabel(data.mondayKey)} · 一周减脂餐对应食材`,
    [`日均 ${fmt(weekAvg)} kcal`, s.mealsPerDay === 2 ? "两餐" : "三餐", PREFERENCE_LABEL[s.preference]],
    { text: `共 ${data.shopping.length} 种`, color: EXPORT_GREY },
  );

  const sectionTitle = (y: number, title: string, sub: string) => {
    ctx.textAlign = "left";
    ctx.fillStyle = EXPORT_INK;
    ctx.font = exportFont(700, 42);
    ctx.fillText(title, EXPORT_PAD, y + 52);
    ctx.textAlign = "right";
    ctx.fillStyle = EXPORT_DIM;
    ctx.font = exportFont(400, 28);
    ctx.fillText(sub, EXPORT_W - EXPORT_PAD, y + 50);
    ctx.textAlign = "left";
    return y + sectionTitleH;
  };

  let y = headerBottom + 36;
  if (groups.length === 0) {
    exportRoundRect(ctx, EXPORT_PAD, y, EXPORT_W - EXPORT_PAD * 2, 220, 40);
    ctx.fillStyle = EXPORT_CARD;
    ctx.fill();
    ctx.textAlign = "center";
    ctx.fillStyle = EXPORT_GREY;
    ctx.font = exportFont(400, 32);
    ctx.fillText("本周菜单还没有食材", EXPORT_W / 2, y + 122);
    y += 220;
  } else {
    y = sectionTitle(y, "按类买齐", "全周合并克数，一次买齐");
    for (const group of groups) {
      const h = groupH(group.items.length);
      exportRoundRect(ctx, EXPORT_PAD, y, EXPORT_W - EXPORT_PAD * 2, h, 40);
      ctx.fillStyle = EXPORT_CARD;
      ctx.fill();
      ctx.textAlign = "left";
      ctx.fillStyle = EXPORT_INK;
      ctx.font = exportFont(700, 38);
      ctx.fillText(group.name, EXPORT_PAD + 38, y + 64);
      ctx.textAlign = "right";
      ctx.fillStyle = EXPORT_DIM;
      ctx.font = exportFont(400, 28);
      ctx.fillText(`${group.items.length} 种`, EXPORT_W - EXPORT_PAD - 38, y + 62);
      ctx.textAlign = "left";
      const colW = innerW / 3;
      group.items.forEach((item, i) => {
        const ix = EXPORT_PAD + 38 + (i % 3) * colW;
        const iy = y + 96 + Math.floor(i / 3) * 106;
        const bought = data.checked.includes(item.name);
        ctx.beginPath();
        ctx.arc(ix + 19, iy + 20, 19, 0, Math.PI * 2);
        if (bought) {
          ctx.fillStyle = EXPORT_INK;
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 4;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(ix + 10, iy + 20);
          ctx.lineTo(ix + 17, iy + 27);
          ctx.lineTo(ix + 29, iy + 13);
          ctx.stroke();
        } else {
          ctx.strokeStyle = "#c7c7cc";
          ctx.lineWidth = 2.5;
          ctx.stroke();
        }
        let size = 32;
        ctx.font = exportFont(500, size);
        while (ctx.measureText(item.name).width > colW - 66 && size > 23) {
          size -= 2;
          ctx.font = exportFont(500, size);
        }
        ctx.fillStyle = bought ? EXPORT_DIM : EXPORT_INK;
        ctx.fillText(item.name, ix + 56, iy + 32);
        if (bought) {
          const w = ctx.measureText(item.name).width;
          ctx.strokeStyle = EXPORT_DIM;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(ix + 56, iy + 22);
          ctx.lineTo(ix + 56 + w, iy + 22);
          ctx.stroke();
        }
        ctx.fillStyle = EXPORT_DIM;
        ctx.font = exportFont(400, 28);
        ctx.fillText(`${fmt(Math.round(item.grams))}g`, ix + 56, iy + 74);
      });
      y += h + 24;
    }
    y += 20;
    y = sectionTitle(y, "按天备菜", "每天用多少，按类分好");
    for (const { day, dayGroups, h } of dayCards) {
      exportRoundRect(ctx, EXPORT_PAD, y, EXPORT_W - EXPORT_PAD * 2, h, 40);
      ctx.fillStyle = EXPORT_CARD;
      ctx.fill();
      ctx.textAlign = "left";
      ctx.fillStyle = EXPORT_INK;
      ctx.font = exportFont(700, 38);
      ctx.fillText(day.dayLabel, EXPORT_PAD + 38, y + 64);
      const labelW = ctx.measureText(day.dayLabel).width;
      ctx.fillStyle = EXPORT_DIM;
      ctx.font = exportFont(400, 28);
      ctx.fillText(day.dateLabel, EXPORT_PAD + 38 + labelW + 18, y + 62);
      ctx.textAlign = "right";
      ctx.fillText(`${day.items.length} 种`, EXPORT_W - EXPORT_PAD - 38, y + 62);
      ctx.textAlign = "left";
      let gy = y + 92;
      for (const g of dayGroups) {
        ctx.fillStyle = EXPORT_GOLD;
        ctx.font = exportFont(600, 26);
        ctx.fillText(g.name, EXPORT_PAD + 38, gy + 28);
        ctx.fillStyle = "#3a3a3c";
        ctx.font = exportFont(400, 29);
        g.lines.forEach((line, i) => ctx.fillText(line, EXPORT_PAD + 38, gy + 40 + 34 + i * 42));
        gy += 40 + g.lines.length * 42 + 14;
      }
      y += h + 24;
    }
    y -= 24;
  }
  ctx.textAlign = "center";
  ctx.fillStyle = EXPORT_DIM;
  ctx.font = exportFont(400, 26);
  ctx.fillText("按类为全周合并克数 · 按天为当天用量 · ✓ 为已买", EXPORT_W / 2, height - 82);
  ctx.fillText("营养数字为估算 · 减脂餐小程序 · 一周计划", EXPORT_W / 2, height - 42);
  return canvas;
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("图片生成失败"))), "image/png");
  });
}

// ---------- icons (fine linear, iOS style) ----------
function Icon({ name, size = 20, strokeWidth = 1.6 }: { name: string; size?: number; strokeWidth?: number }) {
  const scaled = sc(size);
  const common = {
    width: scaled,
    height: scaled,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  switch (name) {
    case "home":
      return (<svg {...common}><path d="M4 11.2 12 4l8 7.2" /><path d="M6 9.8V20h12V9.8" /></svg>);
    case "calendar":
      return (<svg {...common}><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 9.8h17M8 3v3.6M16 3v3.6" /><circle cx="8" cy="13.6" r="0.4" fill="currentColor" /><circle cx="12" cy="13.6" r="0.4" fill="currentColor" /><circle cx="16" cy="13.6" r="0.4" fill="currentColor" /><circle cx="8" cy="17" r="0.4" fill="currentColor" /><circle cx="12" cy="17" r="0.4" fill="currentColor" /></svg>);
    case "dice":
      return (<svg {...common}><rect x="3.5" y="3.5" width="17" height="17" rx="4.5" /><circle cx="8.4" cy="8.4" r="1.05" fill="currentColor" stroke="none" /><circle cx="15.6" cy="8.4" r="1.05" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.05" fill="currentColor" stroke="none" /><circle cx="8.4" cy="15.6" r="1.05" fill="currentColor" stroke="none" /><circle cx="15.6" cy="15.6" r="1.05" fill="currentColor" stroke="none" /></svg>);
    case "cloche":
      return (<svg {...common}><path d="M4 17.5a8 8 0 0 1 16 0" /><path d="M2.8 20.2h18.4" /><circle cx="12" cy="7.6" r="1.1" /></svg>);
    case "person":
      return (<svg {...common}><circle cx="12" cy="12" r="8.6" /><circle cx="12" cy="10" r="3" /><path d="M5.8 18.6c1.5-2 3.7-3 6.2-3s4.7 1 6.2 3" /></svg>);
    case "sliders":
      return (<svg {...common}><path d="M4 7h8.4M17.2 7H20M4 12h2.8M11.6 12H20M4 17h11.4M20 17h-.4" /><circle cx="14.8" cy="7" r="2" /><circle cx="9.2" cy="12" r="2" /><circle cx="17.6" cy="17" r="2" /></svg>);
    case "plus":
      return (<svg {...common}><path d="M12 5v14M5 12h14" /></svg>);
    case "search":
      return (<svg {...common}><circle cx="11" cy="11" r="6.5" /><path d="m19.5 19.5-4-4" /></svg>);
    case "trash":
      return (<svg {...common}><path d="M4.5 6.5h15M9.5 6.5v-2h5v2M6.5 6.5l.9 13h9.2l.9-13" /></svg>);
    case "lock":
      return (<svg {...common}><rect x="5.5" y="11" width="13" height="8.5" rx="2.4" /><path d="M8.5 11V8.2a3.5 3.5 0 0 1 7 0V11" /></svg>);
    case "unlock":
      return (<svg {...common}><rect x="5.5" y="11" width="13" height="8.5" rx="2.4" /><path d="M8.5 11V8.2a3.5 3.5 0 0 1 6.8-1.2" /></svg>);
    case "shuffle":
      return (<svg {...common}><path d="M3 6.5h3.6c4.4 0 5.2 11 9.6 11H21M3 17.5h3.6c1.7 0 2.8-1.6 3.9-3.7M13.4 10.2c.9-1.8 1.9-3.7 3.8-3.7H21" /><path d="m17.8 3.6 2.9 2.9-2.9 2.9M17.8 14.6l2.9 2.9-2.9 2.9" /></svg>);
    case "chevron":
      return (<svg {...common}><path d="m9 5 7 7-7 7" /></svg>);
    case "back":
      return (<svg {...common}><path d="m15 5-7 7 7 7" /></svg>);
    case "target":
      return (<svg {...common}><circle cx="12" cy="12" r="8.6" /><circle cx="12" cy="12" r="4.8" /><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" /></svg>);
    case "basket":
      return (<svg {...common}><path d="M5.5 9.5h13l-1.1 9a2 2 0 0 1-2 1.8H8.6a2 2 0 0 1-2-1.8Z" /><path d="M8.5 9.5 12 4l3.5 5.5" /><path d="M9.5 13.5v3M14.5 13.5v3" /></svg>);
    case "flame":
      return (<svg {...common}><path d="M12 3.5c.8 3-2.6 4.6-2.6 7.4a2.7 2.7 0 0 0 5.4 0c0-1-.5-1.9-1.1-2.7 2 1.2 3.3 3.2 3.3 5.6a5 5 0 0 1-10 0c0-4.2 3.8-6.4 5-10.3Z" /></svg>);
    case "info":
      return (<svg {...common}><circle cx="12" cy="12" r="8.6" /><path d="M12 11v5" /><circle cx="12" cy="7.8" r="0.9" fill="currentColor" stroke="none" /></svg>);
    case "palette":
      return (<svg {...common}><path d="M12 4a8 8 0 1 0 0 16c1.2 0 1.8-.9 1.8-1.8 0-.8-.6-1.3-.6-2.1 0-1 .8-1.7 1.9-1.7H17a4.2 4.2 0 0 0 4.2-4.2C21.2 6.9 17 4 12 4Z" /><circle cx="7.6" cy="10" r="1" fill="currentColor" stroke="none" /><circle cx="11" cy="7.4" r="1" fill="currentColor" stroke="none" /><circle cx="15.4" cy="9" r="1" fill="currentColor" stroke="none" /></svg>);
    case "refresh":
      return (<svg {...common}><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M19.8 3.8v3.6h-3.6" /></svg>);
    case "scale":
      return (<svg {...common}><rect x="4" y="4" width="16" height="16" rx="4.5" /><path d="M8.5 10.2a4.2 4.2 0 0 1 7 0" /><path d="m12 10.4 1.9-1.9" /><circle cx="12" cy="10.4" r="0.7" fill="currentColor" stroke="none" /></svg>);
    case "utensils":
      return (<svg {...common}><path d="M6.5 3.5v6M4.2 3.5v3.2a2.3 2.3 0 0 0 4.6 0V3.5M6.5 9.5V20.5" /><path d="M17.5 3.5c1.8 1.8 2.2 5 .8 7.4-.5.9-1.3 1.4-2.3 1.4v8.2" /><path d="M16 3.5v8.8" /></svg>);
    case "ban":
      return (<svg {...common}><circle cx="12" cy="12" r="8.6" /><path d="m6 6 12 12" /></svg>);
    case "repeat":
      return (<svg {...common}><path d="m16.5 4.5 3 3-3 3" /><path d="M19.5 7.5H8a4 4 0 0 0-4 4v.5" /><path d="m7.5 19.5-3-3 3-3" /><path d="M4.5 16.5H16a4 4 0 0 0 4-4v-.5" /></svg>);
    case "bookmark":
      return (<svg {...common}><path d="M6.5 3.8h11V20.5L12 16.2l-5.5 4.3Z" /></svg>);
    case "flag":
      return (<svg {...common}><path d="M7 21V3.5" /><path d="M7 4.2c3-1.8 6 1.2 10-.4v7c-4 1.6-7-1.4-10 .4" /><path d="M4.5 21h12" /></svg>);
    case "pencil":
      return (<svg {...common}><path d="m14.8 5.2 4 4L9 19l-4.6 1.1L5.5 15.5Z" /><path d="m13.4 6.6 4 4" /></svg>);
    case "image":
      return (<svg {...common}><rect x="3.5" y="5" width="17" height="14" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m4.5 17.5 4.8-4.8 3.2 3.2 3-3 4 4" /></svg>);
    case "mic":
      return (<svg {...common}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></svg>);
    case "check":
      return (<svg {...common}><path d="m4.5 12.5 5 5L19.5 7" /></svg>);
    case "download":
      return (<svg {...common}><path d="M12 4v10.5M8.2 11.2 12 15l3.8-3.8" /><path d="M4.5 17.5v1.2A1.8 1.8 0 0 0 6.3 20.5h11.4a1.8 1.8 0 0 0 1.8-1.8v-1.2" /></svg>);
    case "share":
      return (<svg {...common}><path d="M12 15V3.5M8.2 6.8 12 3l3.8 3.8" /><path d="M6.5 10.5H5a1.8 1.8 0 0 0-1.8 1.8v6.4A1.8 1.8 0 0 0 5 20.5h14a1.8 1.8 0 0 0 1.8-1.8v-6.4a1.8 1.8 0 0 0-1.8-1.8h-1.5" /></svg>);
    case "gear":
      return (<svg {...common}><path d="M19.4 10.5 21.5 10.8v2.4l-2.1.3-1.1 2.7 1.3 1.7-1.7 1.7-1.7-1.3-2.7 1.1-.3 2.1h-2.4l-.3-2.1-2.7-1.1-1.7 1.3-1.7-1.7 1.3-1.7-1.1-2.7-2.1-.3v-2.4l2.1-.3 1.1-2.7-1.3-1.7 1.7-1.7 1.7 1.3 2.7-1.1.3-2.1h2.4l.3 2.1 2.7 1.1 1.7-1.3 1.7 1.7-1.3 1.7Z" /><circle cx="12" cy="12" r="3.2" /></svg>);
    case "help":
      return (<svg {...common}><path d="M20 11.8a7.6 7.6 0 0 1-11.2 6.7L4 20l1.6-4.4A7.6 7.6 0 1 1 20 11.8Z" /><path d="M12 15.2c-1.9-1.2-3-2.3-3-3.6 0-.9.7-1.6 1.6-1.6.6 0 1.1.3 1.4.8.3-.5.8-.8 1.4-.8.9 0 1.6.7 1.6 1.6 0 1.3-1.1 2.4-3 3.6Z" /></svg>);
    case "book":
      return (<svg {...common}><path d="M12 6.2C10.3 4.7 7.7 4.2 4 4.6v14c3.7-.4 6.3.1 8 1.6 1.7-1.5 4.3-2 8-1.6v-14c-3.7-.4-6.3.1-8 1.6Z" /><path d="M12 6.2v14" /></svg>);
    default:
      return null;
  }
}

// ---------- small UI pieces ----------
function PageHeader({
  title,
  sub,
  action,
  compact = false,
}: {
  title: string;
  sub: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <header className={`flex items-start justify-between gap-3 ${compact ? "pt-[2px]" : "pt-[10px]"}`}>
      <div className="min-w-0">
        <h1 className={`text-[28px] font-bold tracking-tight ${compact ? "leading-[1.1]" : "leading-[1.15]"}`}>{title}</h1>
        <p className={compact ? "mt-[1px] text-[12.5px] leading-[1.2]" : "mt-[2px] text-[13px]"} style={{ color: "var(--dim)" }}>{sub}</p>
      </div>
      {action}
    </header>
  );
}

/** Smooth height collapse: grid-rows 0fr -> 1fr, chevron rotates via caller. */
function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div className={`collapse-grid ${open ? "open" : ""}`} aria-hidden={!open}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}

function FoldChevron({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden
      className="shrink-0 transition-transform duration-300"
      style={{ color: "#c7c7cc", transform: open ? "rotate(-90deg)" : "rotate(90deg)" }}
    >
      <Icon name="chevron" size={15} />
    </span>
  );
}

function GlassRoundButton({ label, icon, onClick }: { label: string; icon: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="glass flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full"
      style={{ minHeight: 40 }}
    >
      <Icon name={icon} size={20} />
    </button>
  );
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  compact = false,
  disabled = false,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  ariaLabel: string;
  compact?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex rounded-full p-[3px]"
      style={{ background: "rgba(120,120,128,0.14)" }}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={opt.label}
            disabled={disabled}
            onClick={() => onChange(opt.value)}
            className={`min-w-0 flex-1 truncate whitespace-nowrap rounded-full transition-all disabled:opacity-60 ${compact ? "px-0 text-[11px]" : "px-2 text-[14px]"}`}
            style={{
              minHeight: 30,
              background: active ? "#ffffff" : "transparent",
              color: active ? "var(--ink)" : "#6e6e73",
              fontWeight: active ? 600 : 400,
              boxShadow: active ? "0 2px 8px rgba(0,0,0,0.10), 0 0 0 0.5px rgba(0,0,0,0.04)" : "none",
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
  ariaLabel,
  className = "px-4",
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full text-[14px] tabular-nums transition-colors ${className}`}
      style={{
        minHeight: 36,
        background: active ? "var(--ink)" : "rgba(120,120,128,0.12)",
        color: active ? "#ffffff" : "#3a3a3c",
        fontWeight: active ? 600 : 400,
      }}
    >
      {children}
    </button>
  );
}

function Ring({ pct, size = 84, stroke = 4, color = "var(--ink)", track = "rgba(0,0,0,0.08)", children }: {
  pct: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  children?: ReactNode;
}) {
  size = sc(size);
  stroke = sc(stroke);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.min(1, Math.max(0, pct));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${clamped * c} ${c}`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">{children}</div>
    </div>
  );
}

/** Pale rounded-square tile: every named food gets its own glyph (exact,
 *  keyword-matched, or generated from its name — see foodIcons.tsx); the
 *  category glyph below is only for nameless meal tiles. */
function CategoryTile({ category: rawCategory, name, size = 44 }: { category: string; name?: string; size?: number }) {
  const category = zoneOf(rawCategory);
  const style = CATEGORY_STYLE[category] ?? { bg: "var(--tile)", ink: "var(--tile-ink)" };
  const iconSize = Math.round(size * 0.58);
  const common = {
    width: iconSize,
    height: iconSize,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  let inner: ReactNode = foodGlyph(name);
  if (!inner) {
    switch (category) {
      case "主食":
        inner = (<><path d="M4 12.5h16a8 8 0 0 1-16 0Z" /><path d="M8.5 8.5c0-1.4 1-1.6 1-3M13 8.5c0-1.4 1-1.6 1-3" /></>);
        break;
      case "蛋白质":
        inner = (<><path d="M12 3.8c3.2 0 5.8 4.4 5.8 8.7a5.8 5.8 0 0 1-11.6 0C6.2 8.2 8.8 3.8 12 3.8Z" /><circle cx="12" cy="14" r="2.4" /></>);
        break;
      case "蔬菜":
        inner = (<><path d="M19.5 4.5C13 4.8 6.8 8 5.2 14.6c-.5 2-.2 4 .3 5.2 1.2.5 3.2.8 5.2.3C17.3 18.5 20.2 11 19.5 4.5Z" /><path d="M5.5 19.5C8.5 14 13 9.5 18 6.5" /></>);
        break;
      case "坚果":
        inner = (<><path d="M12 3.6c3.4 2.8 5.4 6.6 5.4 10.2a5.4 5.4 0 0 1-10.8 0C6.6 10.2 8.6 6.4 12 3.6Z" /><path d="M12 8v9" /></>);
        break;
      default:
        inner = (<circle cx="12" cy="12" r="7.5" />);
    }
  }
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.32,
        background: style.bg,
        color: style.ink,
      }}
    >
      <svg {...common}>{inner}</svg>
    </span>
  );
}

/** Same pale rounded-square + fine linear glyph as the library zone
 *  tiles, for non-food icons; tint keys reuse the four zone colors. */
function IconTile({ icon, tint, size = 32 }: { icon: string; tint: string; size?: number }) {
  const style = CATEGORY_STYLE[tint] ?? { bg: "var(--tile)", ink: "var(--tile-ink)" };
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center"
      style={{ width: size, height: size, borderRadius: size * 0.32, background: style.bg, color: style.ink }}
    >
      <Icon name={icon} size={Math.round(size * 0.58)} strokeWidth={1.5} />
    </span>
  );
}

const MEAL_TILE_CATEGORY: Record<MealType, string> = {
  breakfast: "主食",
  lunch: "蛋白质",
  dinner: "蔬菜",
  snack: "坚果",
};

/** Meal glyph tile: breakfast bowl / lunch egg / dinner leaf / snack nut. */
function MealTile({ type, size = 28 }: { type: MealType; size?: number }) {
  return <CategoryTile category={MEAL_TILE_CATEGORY[type]} size={size} />;
}

/** 抽一顿大图标按餐次对应（预览定版）：早餐晨光煎蛋咖啡 / 午餐正午餐盘 /
 *  晚餐月亮热碗 / 加餐苹果酸奶，底色随餐次切换。 */
const DRAW_MEAL_STYLE: Record<MealType, { bg: string; ink: string; sun: string }> = {
  breakfast: { bg: "#fdf0d5", ink: "#a8742a", sun: "#f6cf7d" },
  lunch: { bg: "#dff0ea", ink: "#3f7a6a", sun: "#f6cf7d" },
  dinner: { bg: "#e6e6f5", ink: "#5b5f9e", sun: "#f6cf7d" },
  snack: { bg: "#fde3ea", ink: "#b05a74", sun: "#a8c8a2" },
};

function MealDrawIcon({ type, size = 76 }: { type: MealType; size?: number }) {
  const style = DRAW_MEAL_STYLE[type];
  const common = {
    width: Math.round(size * 0.82),
    height: Math.round(size * 0.82),
    viewBox: "0 0 48 48",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  let inner: ReactNode;
  if (type === "breakfast") {
    inner = (
      <>
        <circle cx="15" cy="14" r="5.5" fill={style.sun} />
        <path d="M15 4v3M6.5 6.5l2 2M4 14h3M23.5 6.5l-2 2M26 14h-3" />
        <path d="M10 36.5c-2-3.2 1-6.2 5-6.2 1-2 6-2 8 0 4 0 7 3 5 6.2-1.8 2-5.4 2.8-9 2.8s-7.2-.8-9-2.8Z" fill="#ffffff" />
        <circle cx="19" cy="34.6" r="2.9" fill={style.sun} />
        <path d="M4.5 40.5c4.5 3.2 24.5 3.2 29 0" />
        <path d="M35 24h8v7a4 4 0 0 1-4 4h-1a3 3 0 0 1-3-3Z" fill="#ffffff" />
        <path d="M43 26h1.6a3.2 3.2 0 0 1 0 6.4H43M38.5 20.5c0-1.4 1.2-1.6 1.2-3" />
      </>
    );
  } else if (type === "lunch") {
    inner = (
      <>
        <circle cx="24" cy="13" r="5.5" fill={style.sun} />
        <path d="M24 3.5v3M14.5 5.5l2 2M33.5 5.5l-2 2M12 13h3M33 13h3M15 21l1.8-1.8M33 21l-1.8-1.8" />
        <ellipse cx="24" cy="35" rx="11.5" ry="6.5" fill="#ffffff" />
        <ellipse cx="24" cy="35" rx="6.5" ry="3.4" />
        <path d="M7 26v4M5.2 26v3.4a1.8 1.8 0 0 0 3.6 0V26M7 30.4V42" />
        <path d="M41.5 26c1.4 2.4 1.6 5.4.4 7.8-.4.8-1 1.2-1.9 1.2v7" />
        <path d="M40 26v9" />
      </>
    );
  } else if (type === "dinner") {
    inner = (
      <>
        <path d="M36.5 6.5a8.5 8.5 0 1 0 5 13.6A10 10 0 0 1 36.5 6.5Z" fill={style.sun} />
        <path d="M10 10v6M7 13h6" />
        <path d="M19 24c0-2.4 1.8-2.8 1.8-5.2M27 24c0-2.4 1.8-2.8 1.8-5.2" />
        <path d="M6 29h36" />
        <path d="M10 33.5a14 8.5 0 0 0 28 0Z" fill="#ffffff" />
      </>
    );
  } else {
    inner = (
      <>
        <path d="M15 20c1.4-1.5 3.8-2 5.8-1.2 3 1.3 4.5 4.7 3.9 8.5-.7 4.4-3.4 9-6.2 9-1.2 0-2.1-.6-3.5-.6s-2.3.6-3.5.6c-2.8 0-5.5-4.6-6.2-9-.6-3.8.9-7.2 3.9-8.5 2-.8 4.4-.3 5.8 1.2Z" fill="#ffffff" />
        <path d="M15 20c0-2.6 1.1-4.6 3.2-5.8" />
        <ellipse cx="22.5" cy="13.5" rx="4.4" ry="2.6" transform="rotate(-18 22.5 13.5)" fill={style.sun} />
        <path d="M29 24h14l-1.7 15.2a2.6 2.6 0 0 1-2.6 2.3h-5.4a2.6 2.6 0 0 1-2.6-2.3Z" fill="#ffffff" />
        <path d="M28 24h16M38.5 24l4-10.5" />
        <circle cx="43.5" cy="11.5" r="2.2" fill="#ffffff" />
        <circle cx="36" cy="33" r="2.3" />
      </>
    );
  }
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center transition-colors duration-300"
      style={{ width: size, height: size, borderRadius: size * 0.3, background: style.bg, color: style.ink }}
    >
      <svg {...common}>{inner}</svg>
    </span>
  );
}

/** Unified empty state: pale tile icon, gray copy, one action. */
function EmptyState({
  icon,
  title,
  sub,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
}: {
  icon: string;
  title: string;
  sub: string;
  actionLabel: string;
  onAction: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-[36px] text-center">
      <IconTile
        icon={icon}
        size={76}
        tint={icon === "calendar" ? "蛋白质" : icon === "cloche" ? "主食" : icon === "dice" ? "坚果" : icon === "basket" ? "蔬菜" : "蛋白质"}
      />
      <p className="mt-[18px] text-[16px] font-semibold leading-[1.35]">{title}</p>
      <p className="mt-[6px] max-w-[280px] text-[13px] leading-relaxed" style={{ color: "var(--dim)" }}>
        {sub}
      </p>
      <button
        type="button"
        aria-label={actionLabel}
        onClick={onAction}
        className="mt-[20px] rounded-full bg-[var(--ink)] px-[28px] text-[15px] font-semibold text-white"
        style={{ minHeight: 48, boxShadow: "0 10px 26px rgba(0,0,0,0.16)" }}
      >
        {actionLabel}
      </button>
      {secondaryLabel && onSecondary && (
        <button
          type="button"
          aria-label={secondaryLabel}
          onClick={onSecondary}
          className="mt-[8px] px-4 text-[13px]"
          style={{ color: "var(--dim)", minHeight: 36 }}
        >
          {secondaryLabel}
        </button>
      )}
    </div>
  );
}

/**
 * 套餐为空的唯一引导（用户截图定版）：奶油色餐盖图标 + 一段说明 +
 * 黑色胶囊「上传我的减脂餐」+ 下方灰色文字「导入 / 恢复系统套餐」，
 * 不再叠加添加、去除/恢复、底部上传等重复入口。今日/一周/抽一顿/
 * 冰箱在保留页面框架的前提下只把餐食/推荐区换成这块（紧凑版略小）。
 */
function ComboEmptyGuide({
  onUpload,
  secondaryLabel,
  onSecondary,
  compact = false,
}: {
  onUpload: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center px-2 text-center ${compact ? "py-[22px]" : "pb-[10px] pt-[44px]"}`}
      aria-label="还没有套餐"
    >
      <IconTile icon="cloche" tint="主食" size={compact ? 72 : 88} />
      <p className={`mt-[18px] font-bold leading-[1.3] ${compact ? "text-[18px]" : "text-[21px]"}`}>
        还没有套餐
      </p>
      <p className="mt-[8px] max-w-[320px] text-[14px] leading-relaxed" style={{ color: "var(--dim)" }}>
        {secondaryLabel && onSecondary
          ? "上传你喜欢的减脂餐，或导入系统套餐，今日、一周和抽一顿才会从里面随机组合。"
          : "上传你喜欢的减脂餐，今日、一周和抽一顿才会从里面随机组合。"}
      </p>
      <button
        type="button"
        aria-label="上传我的减脂餐，粘贴文字或传图片识别添加套餐"
        onClick={onUpload}
        className="mt-[24px] flex h-[54px] items-center justify-center rounded-full bg-[var(--ink)] px-[36px] text-[16px] font-semibold text-white"
        style={{ minHeight: 54, boxShadow: "0 10px 26px rgba(0,0,0,0.16)" }}
      >
        上传我的减脂餐
      </button>
      {secondaryLabel && onSecondary && (
        <button
          type="button"
          aria-label={secondaryLabel}
          onClick={onSecondary}
          className="mt-[10px] px-4 text-[14px]"
          style={{ color: "var(--dim)", minHeight: 40 }}
        >
          {secondaryLabel}
        </button>
      )}
    </div>
  );
}

const SWIPE_DELETE_WIDTH = 76;

/**
 * 左滑露出删除按钮的行（iOS 列表式）：横向拖动跟手，松手吸附开/关；
 * 纵向滚动不拦截（touch-action: pan-y + 方向判定）。行已展开时点按
 * 前景只收起、不触发行内按钮；拖动结束后的 click 一律吞掉。
 * 删除按钮键盘聚焦时自动展开，保证不用手势也能删。
 */
function SwipeDeleteRow({
  open,
  onOpenChange,
  onSwipeStart,
  deleteLabel,
  onDelete,
  deleting = false,
  isLast = false,
  rounded = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSwipeStart: () => void;
  deleteLabel: string;
  onDelete: () => void;
  deleting?: boolean;
  isLast?: boolean;
  /** 套餐卡这类独立圆角卡：容器同圆角、前景白底，滑动时卡形不变。 */
  rounded?: boolean;
  children: ReactNode;
}) {
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const dragOffsetRef = useRef<number | null>(null);
  const start = useRef<{
    x: number;
    y: number;
    base: number;
    axis: "h" | "v" | null;
    pointerId: number;
  } | null>(null);
  const suppressClick = useRef(false);
  const offset = dragOffset ?? (open ? -SWIPE_DELETE_WIDTH : 0);

  const setDrag = (value: number | null) => {
    dragOffsetRef.current = value;
    setDragOffset(value);
  };

  return (
    <div
      className={`relative overflow-hidden ${rounded || isLast ? "" : "hairline-b"}`}
      style={rounded ? { borderRadius: 24 } : undefined}
    >
      <button
        type="button"
        aria-label={deleteLabel}
        disabled={deleting}
        onClick={onDelete}
        onFocus={() => onOpenChange(true)}
        className="absolute inset-y-0 right-0 flex flex-col items-center justify-center gap-[2px] text-[13px] font-semibold text-white disabled:opacity-60"
        style={{ width: SWIPE_DELETE_WIDTH, background: "#ff3b30", minHeight: 0 }}
      >
        <Icon name="trash" size={19} />
        删除
      </button>
      <div
        className={`swipe-fg relative ${dragOffset !== null ? "dragging" : ""}`}
        style={{
          transform: `translateX(${offset}px)`,
          background: rounded ? "#ffffff" : "var(--group)",
          touchAction: "pan-y",
        }}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          suppressClick.current = false;
          start.current = {
            x: e.clientX,
            y: e.clientY,
            base: open ? -SWIPE_DELETE_WIDTH : 0,
            axis: null,
            pointerId: e.pointerId,
          };
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s || e.pointerId !== s.pointerId) return;
          const dx = e.clientX - s.x;
          const dy = e.clientY - s.y;
          if (s.axis === null) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return;
            s.axis = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
            if (s.axis === "h") {
              onSwipeStart();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // capture 不可用时仍靠 move/up 事件跟手
              }
            }
          }
          if (s.axis !== "h") return;
          const raw = s.base + dx;
          const clamped =
            raw > 0
              ? 0
              : raw < -SWIPE_DELETE_WIDTH
                ? Math.max(-SWIPE_DELETE_WIDTH - 28, -SWIPE_DELETE_WIDTH + (raw + SWIPE_DELETE_WIDTH) * 0.35)
                : raw;
          setDrag(clamped);
        }}
        onPointerUp={(e) => {
          const s = start.current;
          start.current = null;
          if (!s || e.pointerId !== s.pointerId) {
            setDrag(null);
            return;
          }
          if (s.axis === "h") {
            suppressClick.current = true;
            onOpenChange((dragOffsetRef.current ?? s.base) < -SWIPE_DELETE_WIDTH / 2);
          } else if (open) {
            // 已展开时点按前景：只收起，不打开详情/不拨开关。
            suppressClick.current = true;
            onOpenChange(false);
          }
          setDrag(null);
        }}
        onPointerCancel={() => {
          start.current = null;
          setDrag(null);
        }}
        onClickCapture={(e) => {
          if (suppressClick.current) {
            suppressClick.current = false;
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Unified bottom sheet for every edit: drag handle, 取消 / 标题 / 保存 header,
 * and an unsaved-changes confirmation before closing (cancel, backdrop, drag).
 */
function Sheet({
  title,
  dirty,
  saving = false,
  saveLabel = "保存",
  leftLabel = "取消",
  rightLabel,
  onRight,
  onSave,
  onClose,
  children,
}: {
  title: string;
  dirty: boolean;
  saving?: boolean;
  saveLabel?: string;
  leftLabel?: string;
  rightLabel?: string;
  onRight?: () => void;
  onSave?: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const [confirmClose, setConfirmClose] = useState(false);
  const [dragY, setDragY] = useState(0);
  const dragStart = useRef<number | null>(null);

  const requestClose = () => {
    if (saving) return;
    if (dirty && !confirmClose) {
      setConfirmClose(true);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/35"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        className="rise-in max-h-[92dvh] w-full max-w-[480px] overflow-y-auto rounded-t-[28px] bg-white px-[20px] pt-[10px] pb-safe"
        style={{
          boxShadow: "0 -12px 40px rgba(0,0,0,0.16)",
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: dragStart.current === null ? "transform 0.2s ease" : "none",
        }}
      >
        <div className="pb-[20px]">
          <div
            aria-hidden
            className="-mx-[20px] flex cursor-grab touch-none justify-center pb-[6px] pt-[2px]"
            onPointerDown={(e) => {
              dragStart.current = e.clientY;
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (dragStart.current !== null) setDragY(Math.max(0, e.clientY - dragStart.current));
            }}
            onPointerUp={() => {
              const shouldClose = dragY > 90;
              dragStart.current = null;
              setDragY(0);
              if (shouldClose) requestClose();
            }}
            onPointerCancel={() => {
              dragStart.current = null;
              setDragY(0);
            }}
          >
            <span className="h-[5px] w-[40px] rounded-full" style={{ background: "#d8d8de" }} />
          </div>
          <div className="mt-[6px] flex items-center">
            <button
              type="button"
              aria-label={leftLabel}
              onClick={requestClose}
              className="w-[56px] text-left text-[15px]"
              style={{ color: "var(--dim)", minHeight: 36 }}
            >
              {leftLabel}
            </button>
            <h2 className="flex-1 text-center text-[16px] font-semibold leading-[1.3]">{title}</h2>
            {onSave ? (
              <button
                type="button"
                aria-label={saveLabel}
                onClick={onSave}
                disabled={saving}
                className="w-[56px] text-right text-[15px] font-semibold disabled:opacity-60"
                style={{ minHeight: 36 }}
              >
                {saveLabel}
              </button>
            ) : rightLabel && onRight ? (
              <button
                type="button"
                aria-label={rightLabel}
                onClick={onRight}
                className="w-[56px] text-right text-[15px]"
                style={{ color: "var(--dim)", minHeight: 36 }}
              >
                {rightLabel}
              </button>
            ) : (
              <span className="w-[56px]" />
            )}
          </div>

          {confirmClose && (
            <div className="mt-[12px] rounded-[16px] px-4 py-3" style={{ background: "rgba(120,120,128,0.10)" }} role="alert">
              <p className="text-[14px] font-medium">还没保存，确定放弃这次修改？</p>
              <div className="mt-[10px] flex gap-[10px]">
                <button
                  type="button"
                  aria-label="继续编辑"
                  onClick={() => setConfirmClose(false)}
                  className="flex-1 rounded-full bg-[var(--ink)] text-[14px] font-semibold text-white"
                  style={{ minHeight: 44 }}
                >
                  继续编辑
                </button>
                <button
                  type="button"
                  aria-label="放弃修改"
                  onClick={onClose}
                  className="flex-1 rounded-full text-[14px] font-semibold"
                  style={{ minHeight: 44, background: "rgba(120,120,128,0.14)" }}
                >
                  放弃
                </button>
              </div>
            </div>
          )}

          {children}
        </div>
      </div>
    </div>
  );
}

/**
 * 一周展开明细里的一餐（2026-12-29 用户定，截图白卡）：
 * 每餐一张白卡——左餐次图标，右上餐名 + 时间、热量、换一换，
 * 下一行完整菜+量（与我的套餐逐字一致）。卡片与列表同宽左右
 * 对齐，不整体右缩进。点卡展开逐样热量明细，换一换不触发。
 */
function MealRow({
  meal,
  combos = [],
  recipes = [],
  onSwap,
  swapping,
  swapLabel,
  swapDisabled = false,
}: {
  meal: Meal;
  combos?: Combo[];
  recipes?: Recipe[];
  onSwap?: () => void;
  swapping?: boolean;
  swapDisabled?: boolean;
  swapLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const type = meal.mealType as MealType;
  return (
    <div
      className="cursor-pointer rounded-[20px] bg-white px-[14px] py-[12px]"
      style={{ boxShadow: "0 1px 6px rgba(31,38,60,0.05)" }}
      onClick={() => setOpen(!open)}
    >
      <div className="flex items-center gap-[12px]">
        <MealTile type={type} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-[8px]">
            {/* 整卡 onClick 切换明细；此按钮保留键盘/读屏入口，点击冒泡到整卡只切换一次。 */}
            <button
              type="button"
              aria-label={`${open ? "收起" : "展开"}${MEAL_LABEL[type]}明细`}
              aria-expanded={open}
              className="flex min-w-0 items-baseline gap-[7px] text-left"
              style={{ minHeight: 24 }}
            >
              <span className="text-[16.5px] font-bold leading-[1.25]">{MEAL_LABEL[type]}</span>
              <span className="text-[12.5px] tabular-nums" style={{ color: "var(--dim)" }}>{MEAL_TIME[type]}</span>
            </button>
            <span className="ml-auto shrink-0 text-right">
              <span className="text-[19px] font-bold leading-none tabular-nums">{fmt(meal.kcal)}</span>
              <span className="ml-[3px] text-[11px] leading-none" style={{ color: "var(--dim)" }}>kcal</span>
            </span>
            {onSwap && (
              <button
                type="button"
                aria-label={swapLabel}
                onClick={(e) => {
                  e.stopPropagation();
                  onSwap();
                }}
                disabled={swapping || swapDisabled}
                className="h-[30px] shrink-0 rounded-full px-[12px] text-[12.5px] font-medium disabled:opacity-50"
                style={{ minHeight: 30, background: "var(--group)" }}
              >
                {swapping ? "换中…" : "换一换"}
              </button>
            )}
          </div>
          <p className="mt-[4px] text-[14px] font-medium leading-[1.45]">
            <ComboLine parts={mealDisplayParts(meal, combos, recipes)} />
          </p>
          {open && (
            <ul className="mt-[10px] space-y-1.5">
              {meal.items.map((item, idx) => (
                <li key={`${item.foodId}-${item.name}-${idx}`} className="flex items-center gap-2 text-[13px]">
                  <CategoryTile category={item.category} name={item.name} size={24} />
                  <ComboLine parts={[itemDisplayPart(item)]} className="font-medium" />
                  <span className="ml-auto tabular-nums" style={{ color: "#3a3a3c" }}>{item.kcal} kcal</span>
                </li>
              ))}
              <li className="pt-1 text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                碳水 {meal.carbs}g · 脂肪 {meal.fat}g · 纤维 {fmt1(meal.fiber)}g
              </li>
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * 今日三餐分组卡里的一餐（2026-12-28 用户定，预览 clean3）：
 * 餐名 + 时间、右边大热量，食物只显示一遍（菜名 + 克数同一行，
 * 见 mealDisplayParts），换一换贴在食物行右侧；不显示每餐蛋白
 * （蛋白汇总只在顶部热量目标卡）；餐与餐之间细分隔线。
 * 整段可点展开/收起逐样热量明细（换一换点按不触发展开）。
 */
function TodayMealRow({
  meal,
  combos = [],
  recipes = [],
  fiber,
  onSwap,
  swapping,
  swapLabel,
  swapDisabled = false,
  onlyOne = false,
  last = false,
}: {
  meal: Meal;
  combos?: Combo[];
  recipes?: Recipe[];
  fiber: number;
  onSwap?: () => void;
  swapping?: boolean;
  swapDisabled?: boolean;
  swapLabel: string;
  /** 这一餐在我的套餐里只有 1 套可换：换一换轻量化为纯文字「仅 1 套」。 */
  onlyOne?: boolean;
  last?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const type = meal.mealType as MealType;
  return (
    <div className={`cursor-pointer ${last ? "" : "hairline-b"}`} onClick={() => setOpen(!open)}>
      <div className="px-[17px] py-[14px] [@media(max-height:820px)]:py-[8px]">
        <div className="flex items-start gap-[10px]">
          {/* 整段 onClick 切换展开；此按钮保留键盘/读屏入口，点击冒泡到整段只切换一次。 */}
          <button
            type="button"
            aria-label={`${open ? "收起" : "展开"}${MEAL_LABEL[type]}明细`}
            aria-expanded={open}
            className="flex min-w-0 flex-1 items-center gap-[8px] text-left"
            style={{ minHeight: 26 }}
          >
            <span className="text-[17px] font-bold leading-[1.25]">{MEAL_LABEL[type]}</span>
            <span className="text-[12.5px] tabular-nums" style={{ color: "var(--dim)" }}>{MEAL_TIME[type]}</span>
          </button>
          <span className="shrink-0 text-right">
            <span className="text-[26px] font-bold leading-none tabular-nums">{fmt(meal.kcal)}</span>
            <span className="ml-[3px] text-[11px] leading-none" style={{ color: "var(--dim)" }}>kcal</span>
          </span>
        </div>
        <div className="mt-[7px] flex items-center gap-[10px]">
          <p className="min-w-0 flex-1 text-[15px] font-semibold leading-[1.4]">
            <ComboLine parts={mealDisplayParts(meal, combos, recipes)} />
          </p>
          {onlyOne ? (
            <span
              aria-label={`${MEAL_LABEL[type]}仅 1 套，添加更多套餐后可换一换`}
              className="w-[64px] shrink-0 text-right text-[13px] leading-[30px]"
              style={{ color: "#a7a7ad" }}
            >
              仅 1 套
            </span>
          ) : (
            onSwap && (
              <button
                type="button"
                aria-label={swapLabel}
                onClick={(e) => {
                  e.stopPropagation();
                  onSwap();
                }}
                disabled={swapping || swapDisabled}
                className="h-[30px] w-[64px] shrink-0 rounded-full bg-white text-[12.5px] font-medium disabled:opacity-50"
                style={{ minHeight: 30, border: "1px solid var(--hairline)" }}
              >
                {swapping ? "换中…" : "换一换"}
              </button>
            )
          )}
        </div>
        {open && (
          <ul className="mt-[12px] space-y-1.5">
            {meal.items.map((item, idx) => (
              <li key={`${item.foodId}-${item.name}-${idx}`} className="flex items-center gap-2 text-[13px]">
                <CategoryTile category={item.category} name={item.name} size={24} />
                <ComboLine parts={[itemDisplayPart(item)]} className="font-medium" />
                <span className="ml-auto tabular-nums" style={{ color: "#3a3a3c" }}>{item.kcal} kcal</span>
              </li>
            ))}
            <li className="pt-1 text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
              蛋白 {meal.protein}g · 碳水 {meal.carbs}g · 脂肪 {meal.fat}g · 纤维 {fmt1(fiber)}g
            </li>
          </ul>
        )}
      </div>
    </div>
  );
}

/** Grouped settings: small title outside the card, explanation note below it. */
function SettingsGroup({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: ReactNode;
}) {
  return (
    <div>
      <p className="mb-[8px] px-[2px] text-[13px]" style={{ color: "var(--dim)" }}>{title}</p>
      <div className="group-card rounded-[24px] p-[16px]">{children}</div>
      <p className="mt-[8px] px-[2px] text-[12px] leading-relaxed" style={{ color: "var(--dim)" }}>{note}</p>
    </div>
  );
}

/** 搭配模式二选一：余量优先（默认开）/ 科学搭配，算法随之切换。 */
function PairingModeControl({
  value,
  onChange,
  bare = false,
}: {
  value: Settings;
  onChange: (next: Settings) => void;
  bare?: boolean;
}) {
  return (
    <div>
      {!bare && (
        <div className="mb-[10px] flex items-center gap-[8px]">
          <span className="text-[14px] font-semibold" style={{ color: "#6e6e73" }}>搭配模式</span>
          <span
            className="rounded-full px-[8px] py-[1px] text-[11px] font-semibold leading-[1.5]"
            style={{ background: "var(--cream)", color: "var(--gold)" }}
          >
            默认开
          </span>
        </div>
      )}
      <Segmented
        ariaLabel="搭配模式"
        value={value.pairingMode}
        onChange={(pairingMode) => onChange({ ...value, pairingMode })}
        options={[
          { value: "science", label: "科学搭配" },
          { value: "leftover", label: "余量优先" },
        ]}
      />
      {!bare && (
        <p className="mt-[10px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
          {PAIRING_NOTE}
        </p>
      )}
    </div>
  );
}

function SettingsControls({
  value,
  onChange,
  compact = false,
}: {
  value: Settings;
  onChange: (next: Settings) => void;
  compact?: boolean;
}) {
  const toggleTag = (tag: string) =>
    onChange({
      ...value,
      excludeTags: value.excludeTags.includes(tag)
        ? value.excludeTags.filter((t) => t !== tag)
        : [...value.excludeTags, tag],
    });
  if (compact) {
    const sectionLabel = "shrink-0 text-[14px] font-semibold";
    const labelStyle = { color: "#6e6e73" } as const;
    return (
      <div className="space-y-[12px]">
        <div className="group-card rounded-[24px] px-[16px] py-[4px]">
          <div className="hairline-b flex items-center gap-3 py-[10px]">
            <span className={`${sectionLabel} w-[64px]`} style={labelStyle}>饮食偏好</span>
            <span className="min-w-0 flex-1">
              <Segmented
                ariaLabel="饮食偏好"
                value={value.preference}
                onChange={(preference) => onChange({ ...value, preference })}
                options={[
                  { value: "balanced", label: "均衡" },
                  { value: "highProtein", label: "高蛋白" },
                  { value: "lowCarb", label: "低碳" },
                ]}
              />
            </span>
          </div>
          <div className="hairline-b py-[10px]">
            <div className="flex items-baseline justify-between gap-3">
              <span className={sectionLabel} style={labelStyle}>每日热量</span>
              <span className="text-[16px] font-bold tabular-nums">{fmt(value.calorieGoal)} kcal</span>
            </div>
            <div className="mt-[10px] grid grid-cols-5 gap-2">
              {GOAL_TIERS.map((tier) => (
                <Chip
                  className="px-0"
                  key={tier}
                  active={value.calorieGoal === tier}
                  ariaLabel={`每日热量 ${tier} 千卡`}
                  onClick={() => onChange({ ...value, calorieGoal: tier })}
                >
                  {tier}
                </Chip>
              ))}
            </div>
            <input
              type="range"
              aria-label="每日热量目标滑杆"
              min={Math.min(1000, value.calorieGoal)}
              max={Math.max(2400, value.calorieGoal)}
              step={50}
              value={value.calorieGoal}
              onChange={(e) => onChange({ ...value, calorieGoal: Number(e.target.value) })}
              className="mt-[4px] w-full"
            />
          </div>
          <div className="hairline-b py-[12px]">
            <PairingModeControl value={value} onChange={onChange} />
          </div>
          <div className="py-[10px]">
            <div className="flex items-baseline justify-between gap-3">
              <span className={sectionLabel} style={labelStyle}>忌口</span>
              <span className="min-w-0 truncate text-[13px]" style={{ color: "var(--dim)" }}>
                {value.excludeTags.length > 0
                  ? value.excludeTags.map((t) => (t === "辣" ? "不吃辣" : t)).join("、")
                  : "无"}
              </span>
            </div>
            <div className="mt-[10px] flex flex-wrap gap-2">
              {ALL_TAGS.map((tag) => (
                <Chip
                  className="px-[14px]"
                  key={tag}
                  active={value.excludeTags.includes(tag)}
                  ariaLabel={`排除${tag}`}
                  onClick={() => toggleTag(tag)}
                >
                  {tag === "辣" ? "不吃辣" : tag}
                </Chip>
              ))}
            </div>
          </div>
        </div>

        <div>
          <p className="mb-[6px] px-[2px] text-[13px]" style={{ color: "var(--dim)" }}>餐数与重复</p>
          <div className="group-card rounded-[24px] px-[16px] py-[12px]">
            <div className="flex items-center gap-3">
              <span className="flex-1 text-[15px]">每天几餐</span>
              <span className="w-[168px] shrink-0">
                <Segmented
                  ariaLabel="每天几餐"
                  value={String(value.mealsPerDay) as "2" | "3"}
                  onChange={(v) => onChange({ ...value, mealsPerDay: v === "2" ? 2 : 3 })}
                  options={[
                    { value: "3", label: "三餐" },
                    { value: "2", label: "两餐" },
                  ]}
                />
              </span>
            </div>
            <div className="hairline-b my-[10px]" />
            <div className="flex items-center gap-3">
              <span className="flex-1 text-[15px]">同一食物一周最多</span>
              <button
                type="button"
                aria-label="减少重复次数上限"
                onClick={() => onChange({ ...value, maxRepeat: Math.max(1, value.maxRepeat - 1) })}
                className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-white text-base"
                style={{ minHeight: 34, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
              >
                −
              </button>
              <span className="min-w-11 text-center text-[15px] font-semibold tabular-nums">{value.maxRepeat} 次</span>
              <button
                type="button"
                aria-label="增加重复次数上限"
                onClick={() => onChange({ ...value, maxRepeat: Math.min(7, value.maxRepeat + 1) })}
                className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-white text-base"
                style={{ minHeight: 34, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
              >
                +
              </button>
            </div>
          </div>
          <p className="mt-[6px] px-[2px] text-[12px] leading-relaxed" style={{ color: "var(--dim)" }}>
            {value.pairingMode === "leftover"
              ? "余量优先时同一食材一周最多放宽到 3 次，先把买多的用完；上限太小又忌口多时可能凑不齐，届时会明确提示缺什么。"
              : "上限太小又忌口多时可能凑不齐，届时会明确提示缺什么。"}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-[16px] [@media(max-height:820px)]:space-y-[9px]">
      <SettingsGroup
        title="饮食偏好"
        note="高蛋白更顶饿，低碳适合晚餐控碳水；不确定就选均衡。"
      >
        <Segmented
          ariaLabel="饮食偏好"
          value={value.preference}
          onChange={(preference) => onChange({ ...value, preference })}
          options={[
            { value: "balanced", label: "均衡" },
            { value: "highProtein", label: "高蛋白" },
            { value: "lowCarb", label: "低碳" },
          ]}
        />
      </SettingsGroup>

      <SettingsGroup
        title="每日热量"
        note="生成时每天总热量会贴近这个数，尽量控制在目标附近。"
      >
        <p className="text-[14px]" style={{ color: "#6e6e73" }}>
          目标
          <span className="ml-[8px] text-[16px] font-bold tabular-nums" style={{ color: "var(--ink)" }}>
            {fmt(value.calorieGoal)} kcal
          </span>
        </p>
        <div className="mt-[12px] grid grid-cols-5 gap-2">
          {GOAL_TIERS.map((tier) => (
            <Chip
              className="px-0"
              key={tier}
              active={value.calorieGoal === tier}
              ariaLabel={`每日热量 ${tier} 千卡`}
              onClick={() => onChange({ ...value, calorieGoal: tier })}
            >
              {tier}
            </Chip>
          ))}
        </div>
        <input
          type="range"
          aria-label="每日热量目标滑杆"
          min={Math.min(1000, value.calorieGoal)}
          max={Math.max(2400, value.calorieGoal)}
          step={50}
          value={value.calorieGoal}
          onChange={(e) => onChange({ ...value, calorieGoal: Number(e.target.value) })}
          className="mt-2 w-full"
        />
      </SettingsGroup>

      <SettingsGroup title="搭配模式" note={PAIRING_NOTE}>
        <PairingModeControl bare value={value} onChange={onChange} />
      </SettingsGroup>

      <SettingsGroup
        title="忌口"
        note="选中的食材不会出现在生成结果里，套餐里的也会避开。"
      >
        <div className="flex flex-wrap gap-2">
          {ALL_TAGS.map((tag) => (
            <Chip
              key={tag}
              active={value.excludeTags.includes(tag)}
              ariaLabel={`排除${tag}`}
              onClick={() => toggleTag(tag)}
            >
              {tag === "辣" ? "不吃辣" : tag}
            </Chip>
          ))}
        </div>
      </SettingsGroup>

      <SettingsGroup
        title="餐数与重复"
        note="上限太小又忌口多时可能凑不齐，届时会明确提示缺什么。"
      >
        <div className="flex items-center gap-3">
          <span className="flex-1 text-[15px]">每天几餐</span>
          <span className="w-[168px] shrink-0">
            <Segmented
              ariaLabel="每天几餐"
              value={String(value.mealsPerDay) as "2" | "3"}
              onChange={(v) => onChange({ ...value, mealsPerDay: v === "2" ? 2 : 3 })}
              options={[
                { value: "3", label: "三餐" },
                { value: "2", label: "两餐" },
              ]}
            />
          </span>
        </div>
        <div className="hairline-b my-[12px]" />
        <div className="flex items-center gap-3">
          <span className="flex-1 text-[15px]">同一食物一周最多</span>
          <button
            type="button"
            aria-label="减少重复次数上限"
            onClick={() => onChange({ ...value, maxRepeat: Math.max(1, value.maxRepeat - 1) })}
            className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-white text-base"
            style={{ minHeight: 34, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
          >
            −
          </button>
          <span className="min-w-11 text-center text-[15px] font-semibold tabular-nums">{value.maxRepeat} 次</span>
          <button
            type="button"
            aria-label="增加重复次数上限"
            onClick={() => onChange({ ...value, maxRepeat: Math.min(7, value.maxRepeat + 1) })}
            className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-white text-base"
            style={{ minHeight: 34, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
          >
            +
          </button>
        </div>
      </SettingsGroup>
    </div>
  );
}

/** 调整热量 bottom sheet: big number, tiers, slider, meals, preference. */
function CalorieSheet({
  initial,
  onClose,
  onSave,
}: {
  initial: Settings;
  onClose: () => void;
  onSave: (settings: Settings) => Promise<boolean>;
}) {
  const [value, setValue] = useState<Settings>(initial);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(value) !== JSON.stringify(initial);

  const submit = async () => {
    if (saving) return;
    if (!dirty) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      if (await onSave(value)) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title="调整热量" dirty={dirty} saving={saving} onSave={() => void submit()} onClose={onClose}>
      <p className="mt-[18px] text-center">
        <span className="text-[44px] font-bold leading-none tabular-nums">{fmt(value.calorieGoal)}</span>
        <span className="ml-[6px] text-[14px]" style={{ color: "var(--dim)" }}>kcal / 天</span>
      </p>
      <div className="mt-[18px] grid grid-cols-5 gap-2">
        {GOAL_TIERS.map((tier) => (
          <Chip
            className="px-0"
            key={tier}
            active={value.calorieGoal === tier}
            ariaLabel={`每日热量 ${tier} 千卡`}
            onClick={() => setValue({ ...value, calorieGoal: tier })}
          >
            {tier}
          </Chip>
        ))}
      </div>
      <input
        type="range"
        aria-label="每日热量目标滑杆"
        min={Math.min(1000, value.calorieGoal)}
        max={Math.max(2400, value.calorieGoal)}
        step={50}
        value={value.calorieGoal}
        onChange={(e) => setValue({ ...value, calorieGoal: Number(e.target.value) })}
        className="mt-[14px] w-full"
      />

      <p className="mb-[8px] mt-[20px] text-[13px]" style={{ color: "var(--dim)" }}>每天几餐</p>
      <Segmented
        ariaLabel="每天几餐"
        value={String(value.mealsPerDay) as "2" | "3"}
        onChange={(v) => setValue({ ...value, mealsPerDay: v === "2" ? 2 : 3 })}
        options={[
          { value: "3", label: "三餐" },
          { value: "2", label: "两餐" },
        ]}
      />

      <p className="mb-[8px] mt-[18px] text-[13px]" style={{ color: "var(--dim)" }}>饮食偏好</p>
      <Segmented
        ariaLabel="饮食偏好"
        value={value.preference}
        onChange={(preference) => setValue({ ...value, preference })}
        options={[
          { value: "balanced", label: "均衡" },
          { value: "highProtein", label: "高蛋白" },
          { value: "lowCarb", label: "低碳" },
        ]}
      />

      <p className="mt-[16px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
        改完点保存，今日三餐和一周计划会按新目标重新安排。
      </p>
      <button
        type="button"
        aria-label="保存并重新安排"
        onClick={() => void submit()}
        disabled={saving}
        className="mt-[16px] w-full rounded-full bg-[var(--ink)] text-[16px] font-semibold text-white disabled:opacity-60"
        style={{ minHeight: 52 }}
      >
        {saving ? "保存中…" : "保存并重新安排"}
      </button>
    </Sheet>
  );
}

/** 外观 bottom sheet: three mini preview cards, live preview behind the sheet. */
function AppearanceSheet({
  current,
  dirty,
  saving,
  onSelect,
  onDone,
  onClose,
}: {
  current: Appearance;
  dirty: boolean;
  saving: boolean;
  onSelect: (appearance: Appearance) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const options: { value: Appearance; preview: string }[] = [
    { value: "aurora", preview: "linear-gradient(120deg, #c9ece6 0%, #e6def6 52%, #f8d9e6 100%)" },
    { value: "cream", preview: "linear-gradient(140deg, #fdf6e6 0%, #f9ecd2 100%)" },
    { value: "plain", preview: "#f5f5f7" },
  ];
  return (
    <Sheet title="外观" dirty={dirty} saving={saving} saveLabel="完成" onSave={onDone} onClose={onClose}>
      <p className="mb-[10px] mt-[16px] text-[13px]" style={{ color: "var(--dim)" }}>选择主题</p>
      <div className="grid grid-cols-3 gap-[10px]" role="radiogroup" aria-label="选择主题">
        {options.map((opt) => {
          const selected = opt.value === current;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`外观${APPEARANCE_LABEL[opt.value]}${selected ? "，当前选中" : ""}`}
              onClick={() => onSelect(opt.value)}
              className="relative rounded-[18px] p-[8px] text-center"
              style={{
                minHeight: 132,
                border: "1px solid rgba(0,0,0,0.08)",
                boxShadow: selected ? "inset 0 0 0 2px var(--ink)" : "none",
                background: "#ffffff",
              }}
            >
              {selected && (
                <span
                  aria-hidden
                  className="absolute right-[6px] top-[6px] z-10 flex h-[22px] w-[22px] items-center justify-center rounded-full text-[12px] font-bold text-white"
                  style={{ background: "var(--ink)" }}
                >
                  ✓
                </span>
              )}
              <span
                aria-hidden
                className="block h-[72px] rounded-[12px]"
                style={{ background: opt.preview, border: opt.value === "plain" ? "1px solid rgba(0,0,0,0.05)" : "none" }}
              />
              <span aria-hidden className="mx-[2px] mt-[10px] block h-[8px] rounded-full" style={{ background: "rgba(120,120,128,0.16)" }} />
              <span aria-hidden className="mx-[2px] mt-[6px] block h-[8px] w-[68%] rounded-full" style={{ background: "rgba(120,120,128,0.16)" }} />
              <span
                className="mt-[10px] block text-[14px] leading-[1.3]"
                style={{ fontWeight: selected ? 700 : 400, color: selected ? "var(--ink)" : "#6e6e73" }}
              >
                {APPEARANCE_LABEL[opt.value]}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-[16px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
        切换后，顶部渐变与强调卡的颜色会随之变化。
        <br />
        当前：{APPEARANCE_LABEL[current]}
      </p>
    </Sheet>
  );
}

type MineSettingKind = "calorie" | "meals" | "preference" | "mode" | "exclude" | "repeat" | "all";

const MINE_SETTING_TITLE: Record<MineSettingKind, string> = {
  calorie: "每日热量目标",
  meals: "餐数",
  preference: "饮食偏好",
  mode: "搭配模式",
  exclude: "忌口",
  repeat: "重复上限",
  all: "生成设置",
};

/** 我的页设置原地底部抽屉编辑，不跳一周页；保存后就地生效并同步一周条件。 */
function MineSettingSheet({
  kind,
  initial,
  onClose,
  onSave,
}: {
  kind: MineSettingKind;
  initial: Settings;
  onClose: () => void;
  onSave: (settings: Settings) => Promise<boolean>;
}) {
  const [value, setValue] = useState<Settings>(initial);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(value) !== JSON.stringify(initial);

  const submit = async () => {
    if (saving) return;
    if (!dirty) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      if (await onSave(value)) onClose();
    } finally {
      setSaving(false);
    }
  };

  const toggleTag = (tag: string) =>
    setValue({
      ...value,
      excludeTags: value.excludeTags.includes(tag)
        ? value.excludeTags.filter((t) => t !== tag)
        : [...value.excludeTags, tag],
    });

  return (
    <Sheet title={MINE_SETTING_TITLE[kind]} dirty={dirty} saving={saving} onSave={() => void submit()} onClose={onClose}>
      <div className="mt-[16px]">
        {kind === "all" && <SettingsControls value={value} onChange={setValue} />}
        {kind === "calorie" && (
          <>
            <p className="text-center">
              <span className="text-[44px] font-bold leading-none tabular-nums">{fmt(value.calorieGoal)}</span>
              <span className="ml-[6px] text-[14px]" style={{ color: "var(--dim)" }}>kcal / 天</span>
            </p>
            <div className="mt-[18px] grid grid-cols-5 gap-2">
              {GOAL_TIERS.map((tier) => (
                <Chip
                  className="px-0"
                  key={tier}
                  active={value.calorieGoal === tier}
                  ariaLabel={`每日热量 ${tier} 千卡`}
                  onClick={() => setValue({ ...value, calorieGoal: tier })}
                >
                  {tier}
                </Chip>
              ))}
            </div>
            <input
              type="range"
              aria-label="每日热量目标滑杆"
              min={Math.min(1000, value.calorieGoal)}
              max={Math.max(2400, value.calorieGoal)}
              step={50}
              value={value.calorieGoal}
              onChange={(e) => setValue({ ...value, calorieGoal: Number(e.target.value) })}
              className="mt-[14px] w-full"
            />
            <p className="mt-[12px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
              生成时每天总热量会贴近这个数，尽量控制在目标附近。
            </p>
          </>
        )}
        {kind === "meals" && (
          <>
            <Segmented
              ariaLabel="每天几餐"
              value={String(value.mealsPerDay) as "2" | "3"}
              onChange={(v) => setValue({ ...value, mealsPerDay: v === "2" ? 2 : 3 })}
              options={[
                { value: "3", label: "三餐" },
                { value: "2", label: "两餐" },
              ]}
            />
            <p className="mt-[12px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
              两餐按午餐、晚餐安排，热量会重新分配到这两顿。
            </p>
          </>
        )}
        {kind === "preference" && (
          <>
            <Segmented
              ariaLabel="饮食偏好"
              value={value.preference}
              onChange={(preference) => setValue({ ...value, preference })}
              options={[
                { value: "balanced", label: "均衡" },
                { value: "highProtein", label: "高蛋白" },
                { value: "lowCarb", label: "低碳" },
              ]}
            />
            <p className="mt-[12px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
              高蛋白更顶饿，低碳适合晚餐控碳水；不确定就选均衡。
            </p>
          </>
        )}
        {kind === "mode" && (
          <>
            <PairingModeControl bare value={value} onChange={setValue} />
            <p className="mt-[12px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
              {PAIRING_NOTE}余量优先默认开，切换后下次生成 / 抽取时生效。
            </p>
          </>
        )}
        {kind === "exclude" && (
          <>
            <div className="flex flex-wrap gap-2">
              {ALL_TAGS.map((tag) => (
                <Chip
                  key={tag}
                  active={value.excludeTags.includes(tag)}
                  ariaLabel={`排除${tag}`}
                  onClick={() => toggleTag(tag)}
                >
                  {tag === "辣" ? "不吃辣" : tag}
                </Chip>
              ))}
            </div>
            <p className="mt-[12px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
              选中的食材不会出现在生成结果里，套餐里的也会避开。
            </p>
          </>
        )}
        {kind === "repeat" && (
          <>
            <div className="flex items-center gap-3">
              <span className="flex-1 text-[15px]">同一食物一周最多</span>
              <button
                type="button"
                aria-label="减少重复次数上限"
                onClick={() => setValue({ ...value, maxRepeat: Math.max(1, value.maxRepeat - 1) })}
                className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full text-base"
                style={{ minHeight: 38, background: "rgba(120,120,128,0.12)" }}
              >
                −
              </button>
              <span className="min-w-11 text-center text-[16px] font-semibold tabular-nums">{value.maxRepeat} 次</span>
              <button
                type="button"
                aria-label="增加重复次数上限"
                onClick={() => setValue({ ...value, maxRepeat: Math.min(7, value.maxRepeat + 1) })}
                className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full text-base"
                style={{ minHeight: 38, background: "rgba(120,120,128,0.12)" }}
              >
                +
              </button>
            </div>
            <p className="mt-[12px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
              上限太小又忌口多时可能凑不齐，届时会明确提示缺什么。
            </p>
          </>
        )}
      </div>
      <button
        type="button"
        aria-label={`保存${MINE_SETTING_TITLE[kind]}`}
        onClick={() => void submit()}
        disabled={saving}
        className="mt-[18px] w-full rounded-full bg-[var(--ink)] text-[16px] font-semibold text-white disabled:opacity-60"
        style={{ minHeight: 52 }}
      >
        {saving ? "保存中…" : "保存"}
      </button>
    </Sheet>
  );
}

type MinePage = "main" | "diet" | "help" | "settings";

/** 我的页子页头：返回 + 大标题，与营养依据/体重页同一套。 */
function MineSubHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <header className="flex items-center gap-[6px] pt-[2px]">
      <button
        type="button"
        aria-label="返回我的"
        onClick={onBack}
        className="-ml-[8px] flex h-[40px] w-[32px] shrink-0 items-center justify-center"
        style={{ minHeight: 40 }}
      >
        <Icon name="back" size={20} />
      </button>
      <h1 className="text-[28px] font-bold leading-[1.1] tracking-tight">{title}</h1>
    </header>
  );
}

/** 之前那种按钮：细线图标 + 标题 + 右侧值/›，行间横线从标题起。 */
function MineRow({
  icon,
  label,
  value,
  last = false,
  disabled = false,
  ariaLabel,
  onClick,
}: {
  icon: string;
  label: string;
  value?: string;
  last?: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      disabled={disabled}
      className="flex w-full items-center gap-[12px] px-[16px] text-left disabled:opacity-60"
      style={{ minHeight: 58 }}
    >
      <Icon name={icon} size={24} strokeWidth={1.5} />
      <span
        className="flex min-w-0 flex-1 items-center gap-[10px] self-stretch"
        style={last ? undefined : { borderBottom: "1px solid var(--hairline)" }}
      >
        <span className="shrink-0 text-[16.5px]">{label}</span>
        {value !== undefined && (
          <span className="min-w-0 flex-1 truncate text-right text-[14px] tabular-nums" style={{ color: "var(--dim)" }}>
            {value}
          </span>
        )}
        <span className={value === undefined ? "ml-auto" : undefined} style={{ color: "#c7c7cc" }}>
          <Icon name="chevron" size={16} />
        </span>
      </span>
    </button>
  );
}

/** 饮食设置：原来平铺在我的页的八项收进这一页，编辑仍走原底部抽屉。 */
function DietSettingsPage({
  settings,
  savingDefault,
  onBack,
  onSetting,
  onRestore,
  onSaveDefault,
}: {
  settings: Settings;
  savingDefault: boolean;
  onBack: () => void;
  onSetting: (kind: MineSettingKind) => void;
  onRestore: () => void;
  onSaveDefault: () => void;
}) {
  const rows: { kind: MineSettingKind; icon: string; label: string; value: string }[] = [
    { kind: "calorie", icon: "flame", label: "每日热量目标", value: `${fmt(settings.calorieGoal)} kcal` },
    { kind: "meals", icon: "utensils", label: "餐数", value: settings.mealsPerDay === 2 ? "两餐" : "三餐" },
    { kind: "preference", icon: "sliders", label: "饮食偏好", value: PREFERENCE_LABEL[settings.preference] },
    { kind: "mode", icon: "shuffle", label: "搭配模式", value: PAIRING_LABEL[settings.pairingMode] },
    {
      kind: "exclude",
      icon: "ban",
      label: "忌口",
      value: settings.excludeTags.length > 0 ? settings.excludeTags.map((t) => (t === "辣" ? "不吃辣" : t)).join(" · ") : "无",
    },
    { kind: "repeat", icon: "repeat", label: "重复上限", value: `同一食物 ≤ ${settings.maxRepeat} 次` },
  ];
  return (
    <div className="rise-in space-y-[14px]">
      <MineSubHeader title="饮食设置" onBack={onBack} />
      <section className="group-card overflow-hidden" style={{ borderRadius: 22 }} aria-label="饮食设置">
        {rows.map((row) => (
          <MineRow
            key={row.kind}
            icon={row.icon}
            label={row.label}
            value={row.value}
            ariaLabel={`${row.label}，当前${row.value}，点按修改`}
            onClick={() => onSetting(row.kind)}
          />
        ))}
        <MineRow icon="refresh" label="恢复默认食物库" ariaLabel="恢复默认食物库" onClick={onRestore} />
        <MineRow
          icon="bookmark"
          label={savingDefault ? "保存中…" : "保存为默认设置"}
          last
          disabled={savingDefault}
          ariaLabel="保存为默认设置，把一周页当前条件保存为默认"
          onClick={onSaveDefault}
        />
      </section>
    </div>
  );
}

const HELP_FAQS: { q: string; a: string }[] = [
  {
    q: "怎么添加我喜欢的减脂餐？",
    a: "去食物库「我的套餐」点右上角 +，粘贴抖音/小红书复制的文字，或传截图识别（一次最多 4 张）。一套或整周食谱表都能拆，识别后确认克数再存入。",
  },
  {
    q: "为什么今日 / 一周没有生成？",
    a: "生成只从「我的套餐」整套原样随机组合，不拼凑、不改克数。套餐为空时不会生成；缺哪一餐就补哪一餐的套餐，补上后会自动排。",
  },
  {
    q: "每餐只有 1 套会怎样？",
    a: "那一餐天天重复同一套，「换一换」会显示「仅 1 套」。再添加几套，就能天天换着吃。",
  },
  {
    q: "冰箱推荐怎么用？",
    a: "食物库「冰箱」里写下或勾选家里有的食材，点「推荐能做的菜」，只从我的套餐里按匹配度推荐，并标出缺什么、缺多少克。",
  },
  {
    q: "热量和克数准吗？",
    a: "热量与营养按食材表和克数估算，仅供日常参考，不构成医疗或营养处方建议。没写克数的食物按一人份估算，可在套餐里改。",
  },
];

/** 帮助与反馈：常见问题展开看，反馈写下来存服务端并列在这里。 */
function HelpPage({
  feedback,
  submitting,
  onBack,
  onSubmit,
  onDelete,
}: {
  feedback: State["feedback"];
  submitting: boolean;
  onBack: () => void;
  onSubmit: (text: string) => Promise<boolean>;
  onDelete: (id: number) => void;
}) {
  const [open, setOpen] = useState(0);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const submit = async () => {
    if (!draft.trim()) {
      setError("先写一句再提交");
      return;
    }
    setError("");
    if (await onSubmit(draft.trim())) setDraft("");
  };
  return (
    <div className="rise-in space-y-[14px]">
      <MineSubHeader title="帮助与反馈" onBack={onBack} />
      <section className="group-card overflow-hidden" style={{ borderRadius: 22 }} aria-label="常见问题">
        {HELP_FAQS.map((item, i) => (
          <div key={item.q}>
            <button
              type="button"
              aria-label={`${item.q}${open === i ? "，收起" : "，展开"}`}
              aria-expanded={open === i}
              onClick={() => setOpen(open === i ? -1 : i)}
              className="flex w-full items-center gap-[12px] px-[16px] text-left"
              style={{ minHeight: 56 }}
            >
              <span
                className="flex min-w-0 flex-1 items-center gap-[10px] self-stretch"
                style={i === HELP_FAQS.length - 1 && open !== i ? undefined : { borderBottom: "1px solid var(--hairline)" }}
              >
                <span className="flex-1 text-[16px]">{item.q}</span>
                <FoldChevron open={open === i} />
              </span>
            </button>
            <Collapse open={open === i}>
              <p
                className="px-[16px] pb-[14px] text-[14px] leading-[1.65]"
                style={{ color: "var(--dim)", borderBottom: i === HELP_FAQS.length - 1 ? undefined : "1px solid var(--hairline)" }}
              >
                {item.a}
              </p>
            </Collapse>
          </div>
        ))}
      </section>

      <section className="group-card px-[16px] py-[14px]" style={{ borderRadius: 22 }} aria-label="写反馈">
        <h2 className="text-[16.5px] font-semibold">写反馈</h2>
        <textarea
          aria-label="反馈内容"
          {...FIELDS.submitFeedback.text}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="哪里不好用、想要什么功能，写在这里"
          rows={4}
          className="mt-[10px] w-full resize-none rounded-[16px] bg-white px-[14px] py-[12px] text-[15px] leading-[1.5]"
        />
        {error && (
          <p className="mt-[6px] text-[13px]" style={{ color: "#c0392b" }}>{error}</p>
        )}
        <button
          type="button"
          aria-label="提交反馈"
          onClick={() => void submit()}
          disabled={submitting}
          className="mt-[10px] w-full rounded-full bg-[var(--ink)] text-[15.5px] font-semibold text-white disabled:opacity-60"
          style={{ minHeight: 48 }}
        >
          {submitting ? "提交中…" : "提交反馈"}
        </button>
      </section>

      {feedback.length > 0 && (
        <section className="group-card overflow-hidden" style={{ borderRadius: 22 }} aria-label="已提交的反馈">
          <h2 className="px-[16px] pb-[2px] pt-[14px] text-[16.5px] font-semibold">已提交的反馈</h2>
          {feedback.map((item, i) => (
            <div
              key={item.id}
              className="flex items-start gap-[10px] px-[16px] py-[12px]"
              style={i === feedback.length - 1 ? undefined : { borderBottom: "1px solid var(--hairline)", marginLeft: 16, paddingLeft: 0 }}
            >
              <div className="min-w-0 flex-1">
                <p className="whitespace-pre-wrap text-[15px] leading-[1.55]">{item.text}</p>
                <p className="mt-[3px] text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                  {new Date(item.createdAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </p>
              </div>
              <button
                type="button"
                aria-label="删除这条反馈"
                onClick={() => onDelete(item.id)}
                className="flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-full"
                style={{ minHeight: 36, color: "var(--dim)", background: "rgba(120,120,128,0.10)" }}
              >
                <Icon name="trash" size={17} strokeWidth={1.5} />
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

/** 设置：外观、饮食设置、体重、食物库与关于，全部是现有真实功能入口。 */
function SettingsPage({
  appearance,
  foodsCount,
  combosCount,
  onBack,
  onAppearance,
  onDiet,
  onWeight,
  onNutrition,
  onRestore,
}: {
  appearance: Appearance;
  foodsCount: number;
  combosCount: number;
  onBack: () => void;
  onAppearance: () => void;
  onDiet: () => void;
  onWeight: () => void;
  onNutrition: () => void;
  onRestore: () => void;
}) {
  return (
    <div className="rise-in space-y-[14px]">
      <MineSubHeader title="设置" onBack={onBack} />
      <section className="group-card overflow-hidden" style={{ borderRadius: 22 }} aria-label="设置">
        <MineRow
          icon="palette"
          label="外观"
          value={APPEARANCE_LABEL[appearance]}
          ariaLabel={`外观，当前${APPEARANCE_LABEL[appearance]}，点按选择主题`}
          onClick={onAppearance}
        />
        <MineRow icon="utensils" label="饮食设置" ariaLabel="饮食设置" onClick={onDiet} />
        <MineRow icon="target" label="体重记录" ariaLabel="体重记录" onClick={onWeight} />
        <MineRow icon="book" label="营养依据" ariaLabel="营养依据" last onClick={onNutrition} />
      </section>
      <section className="group-card overflow-hidden" style={{ borderRadius: 22 }} aria-label="数据">
        <div className="flex items-center gap-[12px] px-[16px]" style={{ minHeight: 58 }}>
          <Icon name="cloche" size={24} strokeWidth={1.5} />
          <span className="flex min-w-0 flex-1 items-center gap-[10px] self-stretch" style={{ borderBottom: "1px solid var(--hairline)" }}>
            <span className="flex-1 text-[16.5px]">我的数据</span>
            <span className="text-[14px] tabular-nums" style={{ color: "var(--dim)" }}>{foodsCount} 种食材 · {combosCount} 套套餐</span>
          </span>
        </div>
        <MineRow icon="refresh" label="恢复默认食物库" ariaLabel="恢复默认食物库" last onClick={onRestore} />
      </section>
      <p className="px-[6px] text-center text-[12px] leading-[1.6]" style={{ color: "var(--dim)" }}>
        减脂餐小程序
        <br />
        热量与营养为常见份量估算，仅供日常参考，不构成医疗或营养处方建议。
      </p>
    </div>
  );
}

// ---------- main app ----------
export function App() {
  const [info, setInfo] = useState(todayInfo);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = todayInfo();
      setInfo((prev) => (prev.date === next.date ? prev : next));
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);
  const queryClient = useQueryClient();
  // 刷新后停留在当前页面：记住 tab 与子页（食物库分段、体重展开、所选日期）。
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const saved = window.localStorage.getItem("app-tab");
      return saved === "week" || saved === "draw" || saved === "library" || saved === "mine" ? saved : "home";
    } catch {
      return "home";
    }
  });
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = (msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2800);
  };

  const state = useQuery({
    queryKey: ["state", info.date],
    queryFn: () => api.getState({ date: info.date, weekdayIndex: info.weekdayIndex }),
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });
  const onError = (e: unknown) => showToast(e instanceof Error ? e.message : "出了点问题，再试一次");

  const [draft, setDraft] = useState<Settings | null>(null);
  useEffect(() => {
    if (state.data && draft === null) setDraft(state.data.settings);
  }, [state.data, draft]);

  const [confirm, setConfirm] = useState<{ title: string; body: string; action: string; run: () => void } | null>(null);
  // 食材库左滑删除：同一时间只展开一行。
  const [openSwipeFoodId, setOpenSwipeFoodId] = useState<number | null>(null);

  const generateWeek = useMutation({
    mutationFn: (settings: Settings) =>
      api.generateWeek({ settings, date: info.date, weekdayIndex: info.weekdayIndex }),
    onSuccess: (r) => {
      invalidate();
      if (r.week) setConditions(false);
      showToast(r.week ? (r.warning ?? "新的一周菜单生成好了") : (r.missing ?? "生成失败"));
    },
    onError,
  });
  const saveSettings = useMutation({
    mutationFn: (settings: Settings) => api.updateSettings(settings),
    onSuccess: () => {
      invalidate();
      showToast("设置已保存，下次生成 / 抽取时生效");
    },
    onError,
  });
  const swapToday = useMutation({
    mutationFn: (mealType: MealType) =>
      api.swapTodayMeal({ mealType, date: info.date, weekdayIndex: info.weekdayIndex }),
    onSuccess: (r) => {
      invalidate();
      if (!r.ok) showToast(r.missing ?? "换餐失败");
    },
    onError,
  });
  const swapWeekMeal = useMutation({
    mutationFn: (args: { dayIndex: number; mealType: MealType }) =>
      api.swapWeekMeal({ ...args, date: info.date, weekdayIndex: info.weekdayIndex }),
    onSuccess: (r) => {
      invalidate();
      if (!r.ok) showToast(r.missing ?? "换餐失败");
    },
    onError,
  });
  const redrawDay = useMutation({
    mutationFn: (dayIndex: number) =>
      api.redrawWeekDay({ dayIndex, date: info.date, weekdayIndex: info.weekdayIndex }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.ok ? "这一天已重新抽好" : (r.missing ?? "重抽失败"));
    },
    onError,
  });
  const toggleFood = useMutation({
    mutationFn: (args: { id: number; enabled: boolean }) => api.toggleFood(args),
    onSuccess: invalidate,
    onError,
  });
  const deleteFood = useMutation({
    mutationFn: (id: number) => api.deleteFood({ id }),
    onSuccess: () => {
      setOpenSwipeFoodId(null);
      invalidate();
      showToast("已从食物库删除");
    },
    onError,
  });
  const restoreDefaults = useMutation({
    mutationFn: () => api.restoreDefaults({ date: info.date, weekdayIndex: info.weekdayIndex }),
    onSuccess: (r) => {
      invalidate();
      showToast(`默认食物库已恢复，共 ${r.count} 种`);
    },
    onError,
  });
  const submitFeedback = useMutation({
    mutationFn: (text: string) => api.submitFeedback({ text }),
    onSuccess: () => {
      invalidate();
      showToast("反馈已提交，谢谢你");
    },
    onError,
  });
  const deleteFeedback = useMutation({
    mutationFn: (id: number) => api.deleteFeedback({ id }),
    onSuccess: () => {
      invalidate();
      showToast("反馈已删除");
    },
    onError,
  });

  const setPreference = useMutation({
    mutationFn: (args: { id: number; preference: FoodPref }) => api.setFoodPreference(args),
    onSuccess: invalidate,
    onError,
  });
  const updateFood = useMutation({
    mutationFn: (args: {
      id: number;
      name: string;
      category: string;
      grams: number;
      kcal: number;
      protein: number;
      carbs: number;
      fat: number;
      fiber: number;
      meals: MealType[];
    }) => api.updateFood(args),
    onSuccess: invalidate,
    onError,
  });
  const addFoodToToday = useMutation({
    mutationFn: (foodId: number) =>
      api.addFoodToToday({ foodId, date: info.date, weekdayIndex: info.weekdayIndex }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
      if (r.ok) {
        setFoodDetailId(null);
        goToday();
        setTab("home");
      }
    },
    onError,
  });
  const replaceFoodInToday = useMutation({
    mutationFn: (args: { fromFoodId: number; toFoodId: number }) =>
      api.replaceFoodInToday({ ...args, date: info.date, weekdayIndex: info.weekdayIndex }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
      if (r.ok) {
        setFoodDetailId(null);
        goToday();
        setTab("home");
      }
    },
    onError,
  });
  const addFoodToCombo = useMutation({
    mutationFn: (args: { foodId: number; comboId: number }) => api.addFoodToCombo(args),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
    },
    onError,
  });
  const createComboFromFood = useMutation({
    mutationFn: (food: Food) =>
      api.saveCombo({
        id: null,
        name: `${food.name}套餐`,
        source: "自创",
        mealType: (food.meals.includes("lunch")
          ? "lunch"
          : food.meals.includes("dinner")
            ? "dinner"
            : food.meals.includes("breakfast")
              ? "breakfast"
              : "snack") as MealType,
        items: [
          {
            foodId: food.id,
            name: food.name,
            category: food.category,
            grams: food.grams,
            kcal: food.kcal,
            protein: food.protein,
            carbs: food.carbs,
            fat: food.fat,
            fiber: food.fiber,
            state: "normal" as const,
          },
        ],
      }),
    onSuccess: (_r, food) => {
      invalidate();
      showToast(`已新建套餐「${food.name}套餐」，再加几样就能整套抽`);
    },
    onError,
  });
  const saveCombo = useMutation({
    mutationFn: (args: { id: number | null; name: string; source: string; mealType: MealType; items: ComboItem[] }) =>
      api.saveCombo(args),
    onSuccess: () => {
      invalidate();
      showToast("套餐已保存到我的池子");
    },
    onError,
  });
  const updateComboItemsMutation = useMutation({
    mutationFn: (args: { id: number | null; name: string; source: string; mealType: MealType; items: ComboItem[] }) =>
      api.saveCombo(args),
    onSuccess: invalidate,
    onError,
  });
  const deleteCombo = useMutation({
    mutationFn: (id: number) => api.deleteCombo({ id }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
    },
    onError,
  });
  // 系统食谱/套餐删除与恢复：删了不回来，可在食谱/套餐页恢复。
  const deleteSystemRecipe = useMutation({
    mutationFn: (recipeId: string) => api.deleteSystemRecipe({ recipeId }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
      if (r.ok) setRecipeDetailId(null);
    },
    onError,
  });
  const removeAllSystemRecipes = useMutation({
    mutationFn: () => api.removeAllSystemRecipes({}),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
    },
    onError,
  });
  const removeAllSystemCombos = useMutation({
    mutationFn: () => api.removeAllSystemCombos({}),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
    },
    onError,
  });
  const restoreSystemRecipe = useMutation({
    mutationFn: (recipeId: string) => api.restoreSystemRecipe({ recipeId }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
    },
    onError,
  });
  const restoreSystemCombo = useMutation({
    mutationFn: (args: { name: string; mealType: MealType }) => api.restoreSystemCombo(args),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
    },
    onError,
  });
  const restoreAllSystemContent = useMutation({
    mutationFn: (scope: "recipes" | "combos") => api.restoreAllSystemContent({ scope }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
    },
    onError,
  });
  const importSystem = useMutation({
    mutationFn: (args: { recipes: boolean; combos: boolean }) =>
      api.importSystemContent({ ...args, date: info.date, weekdayIndex: info.weekdayIndex }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
      if (r.ok) setShowImportSheet(false);
    },
    onError,
  });
  const importCombos = useMutation({
    mutationFn: (combos: { name: string; source: string; mealType: MealType; items: ComboItem[] }[]) =>
      api.importCombos({ combos }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
    },
    onError,
  });
  const applyCombo = useMutation({
    mutationFn: (args: { id: number; target: "today" | "week" }) =>
      api.applyCombo({ ...args, dayIndex: comboDay, date: info.date, weekdayIndex: info.weekdayIndex }),
    onSuccess: (r, args) => {
      invalidate();
      showToast(r.ok ? `已原样${args.target === "today" ? "加入今日" : "放入本周"}（${r.kcal} kcal）` : (r.missing ?? "加入失败"));
      if (r.ok) setTab(args.target === "today" ? "home" : "week");
    },
    onError,
  });
  const applyRecipe = useMutation({
    mutationFn: (args: { recipeId: string; target: "today" | "week" }) =>
      api.applyRecipe({ ...args, dayIndex: comboDay, date: info.date, weekdayIndex: info.weekdayIndex }),
    onSuccess: (r, args) => {
      invalidate();
      showToast(r.ok ? `已原样${args.target === "today" ? "加入今日" : "放入本周"}（${r.kcal} kcal）` : (r.missing ?? "加入失败"));
      if (r.ok) {
        setRecipeDetailId(null);
        setTab(args.target === "today" ? "home" : "week");
      }
    },
    onError,
  });
  const favoriteRecipe = useMutation({
    mutationFn: (recipeId: string) => api.favoriteRecipe({ recipeId }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.message);
    },
    onError,
  });
  const splitCombo = useMutation({
    mutationFn: (id: number) => api.splitComboToPool({ id }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.ok ? `已拆入池子，${r.count} 种食材启用` : "拆入失败");
    },
    onError,
  });
  const setShopping = useMutation({
    mutationFn: (checked: string[]) => api.setShoppingChecked({ checked }),
    onSuccess: invalidate,
    onError,
  });
  const saveWeight = useMutation({
    mutationFn: (args: { id: number | null; date: string; weightKg: number; note: string; overwrite: boolean }) =>
      api.saveWeightRecord({ ...args, today: info.date }),
    onSuccess: invalidate,
    onError,
  });
  const deleteWeight = useMutation({
    mutationFn: (id: number) => api.deleteWeightRecord({ id }),
    onSuccess: () => {
      invalidate();
      showToast("这条体重记录已删除");
    },
    onError,
  });
  const setWeightGoal = useMutation({
    mutationFn: (goalKg: number | null) => api.setWeightGoal({ goalKg }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.goalKg === null ? "目标体重已清除" : `目标体重已设为 ${fmtKg(r.goalKg)} kg`);
    },
    onError,
  });

  // draw state
  const [drawType, setDrawType] = useState<MealType>(() => mealTypeByTime());
  const [drawn, setDrawn] = useState<Meal | null>(null);
  const [drawBudget, setDrawBudget] = useState<number | null>(null);
  const [locked, setLocked] = useState<Set<number>>(new Set());
  const [rolling, setRolling] = useState(false);
  const [rollNames, setRollNames] = useState<string[]>([]);
  const [saveDay, setSaveDay] = useState(info.weekdayIndex);
  const redrawToday = useMutation({
    mutationFn: () => api.redrawToday({ date: info.date, weekdayIndex: info.weekdayIndex }),
    onSuccess: (r) => {
      invalidate();
      showToast(r.ok ? "今日餐单已全部重抽" : (r.missing ?? "重抽失败"));
    },
    onError,
  });
  const redrawingAll = redrawToday.isPending;

  const foods = state.data?.foods ?? [];
  const runDraw = async (mealType: MealType, lockedIds: number[]) => {
    setRolling(true);
    const pool = (state.data?.combos ?? []).filter((c) => c.mealType === mealType);
    const recipePool = (state.data?.recipes ?? []).filter((r) => r.mealType === mealType);
    const timer = window.setInterval(() => {
      setRollNames(
        Array.from({ length: 3 }, () => {
          const c = pool[Math.floor(Math.random() * pool.length)];
          if (c) return comboPartsText(c, state.data?.recipes ?? []);
          const r = recipePool[Math.floor(Math.random() * recipePool.length)];
          return r ? r.name : "…";
        }),
      );
    }, 90);
    try {
      const [result] = await Promise.all([
        api.drawMeal({
          mealType,
          lockedFoodIds: lockedIds,
          avoidFoodIds: drawn && drawn.mealType === mealType ? drawn.items.map((i) => i.foodId) : [],
        }),
        new Promise((resolve) => window.setTimeout(resolve, 850)),
      ]);
      if (result.meal) {
        setDrawn(result.meal);
        setDrawBudget(result.budget);
        setLocked(new Set(lockedIds.filter((id) => result.meal?.items.some((i) => i.foodId === id))));
      } else {
        showToast(result.missing ?? "没抽出来，再试一次");
      }
    } catch (e) {
      onError(e);
    } finally {
      window.clearInterval(timer);
      setRolling(false);
    }
  };

  const saveDrawn = useMutation({
    mutationFn: (target: "today" | "week") =>
      api.saveDrawnMeal({
        meal: drawn as Meal,
        target,
        dayIndex: saveDay,
        date: info.date,
        weekdayIndex: info.weekdayIndex,
      }),
    onSuccess: (r, target) => {
      invalidate();
      showToast(r.ok ? (target === "today" ? "已存入今日餐单" : "已存入本周计划") : (r.missing ?? "保存失败"));
      if (r.ok) setTab(target === "today" ? "home" : "week");
    },
    onError,
  });

  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("全部");
  useEffect(() => {
    setOpenSwipeFoodId(null);
  }, [tab, search, catFilter]);
  const [recentExpanded, setRecentExpanded] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [expandedDay, setExpandedDay] = useState(-1);
  const [conditionsOpen, setConditionsOpen] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("week-conditions-open") === "1";
    } catch {
      return false;
    }
  });
  const setConditions = (open: boolean) => {
    setConditionsOpen(open);
    try {
      window.localStorage.setItem("week-conditions-open", open ? "1" : "0");
    } catch {
      // storage unavailable; fold still works for this session
    }
  };
  const [mineSetting, setMineSetting] = useState<MineSettingKind | null>(null);
  const [libView, setLibView] = useState<"foods" | "recipes" | "combos" | "fridge">(() => {
    try {
      const saved = window.localStorage.getItem("app-lib-view");
      return saved === "combos" || saved === "recipes" ? "combos" : saved === "fridge" ? saved : "foods";
    } catch {
      return "foods";
    }
  });
  const [recipeDetailId, setRecipeDetailId] = useState<string | null>(null);
  const [systemSheet, setSystemSheet] = useState<"recipes" | "combos" | null>(null);
  const [showImportSheet, setShowImportSheet] = useState(false);
  const [foodDetailId, setFoodDetailId] = useState<number | null>(null);
  const [expandedCombo, setExpandedCombo] = useState(-1);
  const [comboDay, setComboDay] = useState(info.weekdayIndex);
  const [showComboSheet, setShowComboSheet] = useState(false);
  const [editingCombo, setEditingCombo] = useState<Combo | null>(null);
  const [showShopping, setShowShopping] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportImages, setExportImages] = useState<
    { kind: "poster" | "shopping"; label: string; filename: string; url: string; blob: Blob }[]
  >([]);
  const [showWeight, setShowWeight] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("app-show-weight") === "1";
    } catch {
      return false;
    }
  });
  const [showNutrition, setShowNutrition] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("app-show-nutrition") === "1";
    } catch {
      return false;
    }
  });
  const [minePage, setMinePage] = useState<MinePage>(() => {
    try {
      const saved = window.localStorage.getItem("app-mine-page");
      return saved === "diet" || saved === "help" || saved === "settings" ? saved : "main";
    } catch {
      return "main";
    }
  });
  const [nutritionPage, setNutritionPage] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem("app-nutrition-page"));
      return saved >= 0 && saved <= 3 ? saved : 0;
    } catch {
      return 0;
    }
  });
  const [weightSheet, setWeightSheet] = useState<
    | { mode: "record" }
    | { mode: "edit"; record: WeightRecord }
    | { mode: "goal" }
    | null
  >(null);
  const [showCalorie, setShowCalorie] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  const [appearanceDraft, setAppearanceDraft] = useState<Appearance | null>(null);
  const setAppearance = useMutation({
    mutationFn: (appearance: Appearance) => api.setAppearance({ appearance }),
    onSuccess: invalidate,
    onError,
  });
  const [fridgeDraft, setFridgeDraft] = useState<string[] | null>(null);
  const setFridge = useMutation({
    mutationFn: (names: string[]) => api.setFridge({ names }),
    onSuccess: invalidate,
    onError: (e: unknown) => {
      setFridgeDraft(null);
      onError(e);
    },
  });
  // home date bar: which week is shown and which date is selected.
  // 同一天内刷新恢复所选日期；跨天打开回到今天，不停在昨天。
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    try {
      const raw = window.localStorage.getItem("app-selected-date");
      if (raw) {
        const saved = JSON.parse(raw) as { date?: string; savedOn?: string };
        if (saved.savedOn === info.date && saved.date && /^\d{4}-\d{2}-\d{2}$/.test(saved.date)) {
          return saved.date;
        }
      }
    } catch {
      // storage unavailable; start on today
    }
    return info.date;
  });
  const [viewMonday, setViewMonday] = useState(() => mondayKeyOf(selectedDate));
  useEffect(() => {
    try {
      window.localStorage.setItem("app-tab", tab);
      window.localStorage.setItem("app-lib-view", libView);
      window.localStorage.setItem("app-show-weight", showWeight ? "1" : "0");
      window.localStorage.setItem("app-show-nutrition", showNutrition ? "1" : "0");
      window.localStorage.setItem("app-mine-page", minePage);
      window.localStorage.setItem("app-nutrition-page", String(nutritionPage));
      window.localStorage.setItem(
        "app-selected-date",
        JSON.stringify({ date: selectedDate, savedOn: info.date }),
      );
    } catch {
      // storage unavailable; page still works for this session
    }
  }, [tab, libView, showWeight, showNutrition, minePage, nutritionPage, selectedDate, info.date]);
  const prevInfoDate = useRef(info.date);
  useEffect(() => {
    if (prevInfoDate.current !== info.date) {
      const prev = prevInfoDate.current;
      prevInfoDate.current = info.date;
      setSelectedDate((cur) => (cur === prev ? info.date : cur));
      setViewMonday((cur) => (cur === mondayKeyOf(prev) ? mondayKeyOf(info.date) : cur));
      // 跨天后存入哪天默认回到今天，不停在昨天的星期。
      setSaveDay(info.weekdayIndex);
      setComboDay(info.weekdayIndex);
    }
  }, [info.date, info.weekdayIndex]);
  // 切页/切分段回到顶部：此前滚动位置带过去，新页标题被切掉一半。
  const prevView = useRef(`${tab}|${libView}|${showWeight}|${showNutrition}|${minePage}`);
  useEffect(() => {
    const view = `${tab}|${libView}|${showWeight}|${showNutrition}|${minePage}`;
    if (prevView.current !== view) {
      prevView.current = view;
      window.scrollTo({ top: 0 });
    }
  }, [tab, libView, showWeight, showNutrition, minePage]);
  const goToday = () => {
    setSelectedDate(info.date);
    setViewMonday(mondayKeyOf(info.date));
  };

  if (state.isPending || !draft) {
    return (
      <div className="aurora flex min-h-screen items-center justify-center">
        <p className="text-[15px]" style={{ color: "var(--dim)" }}>正在准备你的减脂餐…</p>
      </div>
    );
  }
  if (state.error || !state.data) {
    return (
      <div className="aurora flex min-h-screen flex-col items-center justify-center gap-4 px-6">
        <p className="text-center text-[15px] font-semibold">加载失败，检查一下网络再试</p>
        <button
          type="button"
          onClick={() => state.refetch()}
          className="rounded-full bg-[var(--ink)] px-6 py-3 font-semibold text-white"
          style={{ minHeight: 50 }}
        >
          重新加载
        </button>
      </div>
    );
  }

  const data = state.data;
  const appearance = appearanceDraft ?? data.appearance;
  const todayMeals = data.today?.meals ?? [];
  const goal = data.settings.calorieGoal;
  const macroTargets = {
    protein: Math.round((goal * 0.3) / 4),
    carbs: Math.round((goal * 0.45) / 4),
    fat: Math.round((goal * 0.25) / 9),
    fiber: 25,
  };
  const enabledCount = foods.filter((f) => f.enabled).length;
  const weekDays = data.week?.days ?? [];
  const weekAvg = weekDays.length > 0
    ? Math.round(weekDays.reduce((a, d) => a + d.kcal, 0) / weekDays.length)
    : 0;
  const plannedDays = weekDays.filter((d) => d.meals.length > 0).length;
  const isCurrentWeekView = viewMonday === mondayKeyOf(info.date);
  const selectedInCurrentWeek = mondayKeyOf(selectedDate) === mondayKeyOf(info.date);
  const selectedIndex = weekdayIndexOf(selectedDate);
  const isTodaySelected = selectedDate === info.date;
  const selectedMeals: Meal[] = isTodaySelected
    ? todayMeals
    : selectedInCurrentWeek
      ? (weekDays[selectedIndex]?.meals ?? [])
      : [];
  const selectedTotals = mealTotals(selectedMeals, foods);
  const remaining = goal - selectedTotals.kcal;
  const pct = goal > 0 ? selectedTotals.kcal / goal : 0;
  // 按实际排的餐数说（改了餐数设置、下次生成才生效时不先改口）。
  const selectedMealWord =
    selectedMeals.filter((m) => m.mealType !== "snack").length === 2 ? "两餐" : "三餐";
  const selectedTitle = isTodaySelected
    ? `今日${selectedMealWord}`
    : selectedInCurrentWeek
      ? `${WEEK_LABELS[selectedIndex]}${selectedMealWord}`
      : `${dateLabelOf(selectedDate).split(" · ")[0]}${selectedMealWord}`;
  const proteinDays = weekDays.filter((d) => d.protein >= macroTargets.protein * 0.9).length;
  const combos = data.combos;
  const recipes = data.recipes;
  const systemImport = data.systemImport;
  // 客户自己添加的午/晚餐套餐同时是「我的食谱」：食谱页能看到，
  // 生成/冰箱本来就按套餐联动。系统食谱同名时不重复列。
  const customRecipes = combos
    .filter(
      (c) =>
        !c.isPreset &&
        (c.mealType === "lunch" || c.mealType === "dinner") &&
        !recipes.some((r) => r.name === c.name && r.mealType === c.mealType),
    )
    .map((c) => syntheticRecipe(c, foods));
  const openCustomAdd = () => {
    setShowImportSheet(false);
    setEditingCombo(null);
    setShowComboSheet(true);
  };
  const removedRecipes = data.removedRecipes;
  const removedCombos = data.removedCombos;
  // 套餐为空（没上传、系统套餐未导入或已全部删除）时，今日/一周/
  // 抽一顿/冰箱不显示系统内容和食材拼凑、冰箱不推荐，只引导上传
  // 或导入；已有餐单与冰箱食材数据保留，套餐回来后重新安排/推荐。
  const poolEmpty = combos.length === 0;
  // 已抽结果也是联动处：套餐改了按现值显示，套餐删了/改餐次/
  // 食材不可用就清空重抽，不留旧菜名旧量（联动硬规则）。
  const drawnCombo = drawn
    ? ((drawn.comboId !== undefined
        ? combos.find((c) => c.id === drawn.comboId)
        : undefined) ??
      (drawn.comboName
        ? combos.find((c) => c.name === drawn.comboName && c.mealType === drawn.mealType)
        : undefined))
    : undefined;
  const liveDrawn: Meal | null = (() => {
    if (!drawn) return null;
    if (!drawn.comboName && drawn.comboId === undefined) return drawn;
    if (!drawnCombo || drawnCombo.mealType !== drawn.mealType) return null;
    const active = drawnCombo.items.filter((i) => i.state === "normal");
    const usable = active.every((item) => {
      const food =
        (item.foodId !== null ? foods.find((f) => f.id === item.foodId) : undefined) ??
        foods.find((f) => f.name === item.name);
      return food !== undefined && food.enabled;
    });
    if (!usable || active.length === 0) return null;
    return {
      mealType: drawn.mealType,
      comboName: drawnCombo.name,
      comboId: drawnCombo.id,
      items: active.map((item) => ({
        foodId: item.foodId ?? 0,
        name: item.name,
        ...(item.label ? { label: item.label } : {}),
        ...(item.qty ? { qty: item.qty } : {}),
        category: item.category,
        emoji: "",
        grams: item.grams,
        kcal: item.kcal,
        protein: item.protein,
        carbs: item.carbs,
        fat: item.fat,
        fiber: item.fiber,
      })),
      kcal: drawnCombo.kcal,
      protein: drawnCombo.protein,
      carbs: Math.round(active.reduce((a, i) => a + i.carbs, 0)),
      fat: Math.round(active.reduce((a, i) => a + i.fat, 0)),
      fiber: Math.round(active.reduce((a, i) => a + i.fiber, 0) * 10) / 10,
    };
  })();
  // 每餐「只有 1 套」提示（2026-12-28 用户选 B 版）：只读我的套餐
  // 当前数据，按与换一换相同的生成池口径数可参与换餐的套餐——
  // 这一餐有客户自己的套餐就只数客户套餐，系统套餐只补客户缺的
  // 餐次；食材已删/停用、标了不爱吃买不到、忌口或系统套餐缺样
  // 的不算。恰好 1 套时该餐「换一换」轻量化为「仅 1 套」，三餐
  // 下方出薄暖奶油提示卡引导添加；2 套以上自动恢复且提示消失。
  const swappableComboCount = (mealType: MealType): number => {
    const mealCombos = combos.filter((c) => c.mealType === mealType);
    const customerCombos = mealCombos.filter((c) => !c.isPreset);
    const source = customerCombos.length > 0 ? customerCombos : mealCombos;
    return source.filter((combo) => {
      if (combo.isPreset && comboMissingSlots(combo, foods, recipes).length > 0) return false;
      const active = combo.items.filter((i) => i.state === "normal");
      if (active.length === 0) return false;
      return active.every((item) => {
        const food =
          (item.foodId !== null ? foods.find((f) => f.id === item.foodId) : undefined) ??
          foods.find((f) => f.name === item.name);
        return (
          food !== undefined &&
          food.enabled &&
          food.preference !== "dislike" &&
          food.preference !== "unavailable" &&
          !food.tags.some((t) => data.settings.excludeTags.includes(t))
        );
      });
    }).length;
  };
  const showSingleSetHint =
    !poolEmpty &&
    selectedMeals.length > 0 &&
    selectedMeals.some((meal) => swappableComboCount(meal.mealType as MealType) === 1);
  // 前面页面保留框架、只空餐食：套餐为空时热量卡按 0 已安排显示，
  // 旧餐单数据保留但不展示，套餐回来后按套餐重新安排。
  const displayTotals = poolEmpty
    ? { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
    : selectedTotals;
  const emptyGuide = (opts?: { compact?: boolean }) => (
    <ComboEmptyGuide
      onUpload={openCustomAdd}
      secondaryLabel={
        !systemImport.combos
          ? "导入系统套餐"
          : removedCombos.length > 0
            ? "恢复系统套餐"
            : undefined
      }
      onSecondary={
        !systemImport.combos
          ? () => setShowImportSheet(true)
          : removedCombos.length > 0
            ? () => {
                setLibView("combos");
                setTab("library");
                setSystemSheet("combos");
              }
            : undefined
      }
      compact={opts?.compact}
    />
  );
  const fridgeNames = fridgeDraft ?? data.fridge;
  const changeFridge = (names: string[]) => {
    setFridgeDraft(names);
    setFridge.mutate(names);
  };
  const weight = weightSummary(data.weight.records, data.weight.goalKg);
  const shopping = (() => {
    const map = new Map<string, { name: string; grams: number; category: string }>();
    for (const day of weekDays) {
      for (const meal of day.meals) {
        for (const item of meal.items) {
          const cur = map.get(item.name) ?? { name: item.name, grams: 0, category: item.category };
          cur.grams += item.grams;
          map.set(item.name, cur);
        }
      }
    }
    return [...map.values()].sort((a, b) => a.category.localeCompare(b.category, "zh") || b.grams - a.grams);
  })();
  // 买菜清单同一处两段一起展示：按类买齐（全周合并）+ 按天备菜（每天按类）。
  const shoppingGroups = groupShopping(shopping);
  const shoppingDays = shoppingDaysOf(weekDays, addDaysKey(info.date, -info.weekdayIndex));
  const shoppingRow = (item: ShoppingItem, key: string, last: boolean, scope: string) => {
    const bought = data.shoppingChecked.includes(item.name);
    return (
      <button
        key={key}
        type="button"
        role="checkbox"
        aria-checked={bought}
        disabled={setShopping.isPending}
        aria-label={`${scope}${item.name} ${Math.round(item.grams)}克${bought ? "，已买" : "，未买"}`}
        onClick={() =>
          setShopping.mutate(
            bought
              ? data.shoppingChecked.filter((n) => n !== item.name)
              : [...data.shoppingChecked, item.name],
          )
        }
        className={`flex w-full items-center gap-3 px-4 py-[10px] text-left ${last ? "" : "hairline-b"}`}
        style={{ minHeight: 50, opacity: bought ? 0.45 : 1 }}
      >
        <span
          aria-hidden
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[13px] text-white"
          style={{ background: bought ? "var(--ink)" : "transparent", border: bought ? "none" : "1.5px solid #c7c7cc" }}
        >
          {bought ? "✓" : ""}
        </span>
        <span className="flex-1 text-[15px]" style={{ textDecoration: bought ? "line-through" : "none" }}>
          {item.name}
        </span>
        <span className="text-[15px] font-semibold tabular-nums">{fmt(item.grams)}g</span>
      </button>
    );
  };
  // 一周导出：图1海报全信息 + 图2买菜清单，生成后可保存/分享。
  const closeExport = () => {
    setShowExport(false);
    setExportImages((prev) => {
      prev.forEach((img) => URL.revokeObjectURL(img.url));
      return [];
    });
  };
  const openExport = async () => {
    if (weekDays.length === 0 || exportBusy) return;
    setShowExport(true);
    setExportBusy(true);
    try {
      const exportData: WeekExportData = {
        days: weekDays,
        mondayKey: addDaysKey(info.date, -info.weekdayIndex),
        settings: data.settings,
        shopping,
        checked: data.shoppingChecked,
        recipes,
        combos,
      };
      const range = exportRangeLabel(exportData.mondayKey).replaceAll(" ", "");
      const [posterBlob, shoppingBlob] = await Promise.all([
        canvasToPng(buildWeekPoster(exportData)),
        canvasToPng(buildShoppingPoster(exportData)),
      ]);
      setExportImages((prev) => {
        prev.forEach((img) => URL.revokeObjectURL(img.url));
        return [
          {
            kind: "poster" as const,
            label: "图1 · 一周海报",
            filename: `一周减脂餐-${range}.png`,
            url: URL.createObjectURL(posterBlob),
            blob: posterBlob,
          },
          {
            kind: "shopping" as const,
            label: "图2 · 本周买菜清单",
            filename: `买菜清单-${range}.png`,
            url: URL.createObjectURL(shoppingBlob),
            blob: shoppingBlob,
          },
        ];
      });
    } catch {
      showToast("图片生成失败，再试一次");
      setShowExport(false);
    } finally {
      setExportBusy(false);
    }
  };
  const saveExportImages = async (images: typeof exportImages) => {
    if (images.length === 0) return;
    const files = images.map((img) => new File([img.blob], img.filename, { type: "image/png" }));
    if (typeof navigator !== "undefined" && navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files, title: "一周减脂餐" });
        return;
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return;
        // fall through to download
      }
    }
    for (const img of images) {
      const a = document.createElement("a");
      a.href = img.url;
      a.download = img.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      await new Promise((r) => window.setTimeout(r, 400));
    }
    showToast(images.length > 1 ? "两张图已保存" : "图片已保存");
  };

  const foodDetail = foodDetailId !== null ? foods.find((f) => f.id === foodDetailId) ?? null : null;
  const recipeDetailCombo =
    recipeDetailId !== null && recipeDetailId.startsWith("combo-")
      ? combos.find((c) => c.id === Number(recipeDetailId.slice(6))) ?? null
      : null;
  const recipeDetail =
    recipeDetailId !== null
      ? recipes.find((r) => r.id === recipeDetailId) ??
        (recipeDetailCombo ? syntheticRecipe(recipeDetailCombo, foods) : null)
      : null;
  // 439 道食谱已全部拼成套餐，同名同餐次套餐即这道菜的套餐。
  const recipeInCombos = (recipe: Recipe) =>
    combos.some((c) => c.name === recipe.name && c.mealType === recipe.mealType);

  const updateComboItems = (combo: Combo, items: ComboItem[]) =>
    updateComboItemsMutation.mutate({ id: combo.id, name: combo.name, source: combo.source, mealType: combo.mealType as MealType, items });

  const replaceComboItem = (combo: Combo, index: number) => {
    const item = combo.items[index];
    if (!item) return;
    const kcalPer100 = item.grams > 0 ? (item.kcal / item.grams) * 100 : 100;
    const candidates = foods
      .filter(
        (f) =>
          zoneOf(f.category) === zoneOf(item.category) &&
          f.id !== item.foodId &&
          f.enabled &&
          f.preference !== "dislike" &&
          f.preference !== "unavailable" &&
          !combo.items.some((i) => i.foodId === f.id),
      )
      .sort(
        (a, b) =>
          Number(subRoleOf(b.name) === subRoleOf(item.name)) -
            Number(subRoleOf(a.name) === subRoleOf(item.name)) ||
          Math.abs((a.kcal / a.grams) * 100 - kcalPer100) - Math.abs((b.kcal / b.grams) * 100 - kcalPer100),
      );
    const next = candidates[0];
    if (!next) {
      showToast("同类里没有可替换的食材了");
      return;
    }
    const ratio = item.grams / next.grams;
    const replaced: ComboItem = {
      foodId: next.id,
      name: next.name,
      category: next.category,
      grams: item.grams,
      kcal: Math.round(next.kcal * ratio),
      protein: Math.round(next.protein * ratio * 10) / 10,
      carbs: Math.round(next.carbs * ratio * 10) / 10,
      fat: Math.round(next.fat * ratio * 10) / 10,
      fiber: Math.round(next.fiber * ratio * 10) / 10,
      state: "normal",
    };
    updateComboItems(combo, combo.items.map((i, idx) => (idx === index ? replaced : i)));
    showToast(`已换成${next.name}`);
  };

  const filteredFoods = foods.filter(
    (f) =>
      (catFilter === "全部" || zoneOf(f.category) === catFilter) &&
      (search.trim() === "" || f.name.includes(search.trim())),
  );
  const groupedFoods = groupFoods(filteredFoods);
  const renderFoodRow = (food: Food, isLast: boolean) => (
    <SwipeDeleteRow
      key={food.id}
      isLast={isLast}
      open={openSwipeFoodId === food.id}
      onOpenChange={(open) => setOpenSwipeFoodId(open ? food.id : null)}
      onSwipeStart={() => {
        if (openSwipeFoodId !== food.id) setOpenSwipeFoodId(null);
      }}
      deleteLabel={`删除${food.name}`}
      deleting={deleteFood.isPending}
      onDelete={() => deleteFood.mutate(food.id)}
    >
    <div
      className="flex h-[62px] items-center gap-[12px] px-[16px]"
      style={{ opacity: food.enabled ? 1 : 0.5 }}
    >
      <CategoryTile category={food.category} name={food.name} size={40} />
      <button
        type="button"
        aria-label={`${food.name}详情，每100克${Math.round(per100(food, food.kcal))}千卡`}
        onClick={() => setFoodDetailId(food.id)}
        className="min-w-0 flex-1 text-left"
        style={{ minHeight: 44 }}
      >
        <span className="flex min-w-0 items-center gap-[7px]">
          <span className="truncate text-[15.5px] font-semibold leading-[1.25]">{food.name}</span>
          {(() => {
            const tag = nutritionTag(food);
            return tag ? (
              <span
                className="shrink-0 rounded-full px-[8px] py-[2px] text-[11px] font-medium leading-[1.4]"
                style={{ background: tag.bg, color: tag.ink }}
              >
                {tag.label}
              </span>
            ) : null;
          })()}
          {food.preference !== "normal" && (
            <span
              className="shrink-0 rounded-full px-[8px] py-[2px] text-[11px] font-medium leading-[1.4]"
              style={{
                background: food.preference === "love" ? "#eef3ec" : food.preference === "dislike" ? "#fdf0ef" : "rgba(120,120,128,0.14)",
                color: food.preference === "love" ? "#5c6b5e" : food.preference === "dislike" ? "#b42318" : "#6e6e73",
              }}
            >
              {PREF_LABEL[food.preference]}
            </span>
          )}
          {!food.isDefault && (
            <span className="shrink-0 rounded-full px-[8px] py-[2px] text-[11px] font-medium leading-[1.4]" style={{ background: "rgba(120,120,128,0.14)", color: "#6e6e73" }}>
              自定义
            </span>
          )}
        </span>
        <span className="mt-[2px] block truncate text-[12px] leading-[1.3] tabular-nums" style={{ color: "var(--dim)" }}>
          每100g · {zoneOf(food.category) === "主食" ? `碳水 ${fmt1(per100(food, food.carbs))}g` : zoneOf(food.category) === "蔬菜" ? `纤维 ${fmt1(per100(food, food.fiber))}g` : zoneOf(food.category) === "坚果" ? `脂肪 ${fmt1(per100(food, food.fat))}g` : `蛋白 ${fmt1(per100(food, food.protein))}g`}
        </span>
      </button>
      <span className="shrink-0 text-right">
        <span className="block text-[16px] font-semibold leading-[1.25] tabular-nums">{fmt(Math.round(per100(food, food.kcal)))}</span>
        <span className="block text-[11px]" style={{ color: "var(--dim)" }}>kcal</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={food.enabled}
        aria-label={`${food.enabled ? "停用" : "启用"}${food.name}`}
        onClick={() => toggleFood.mutate({ id: food.id, enabled: !food.enabled })}
        className="relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors"
        style={{ background: food.enabled ? "var(--ink)" : "rgba(120,120,128,0.28)", minHeight: 31 }}
      >
        <span
          className="absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white transition-all"
          style={{ left: food.enabled ? 22 : 2, boxShadow: "0 2px 6px rgba(0,0,0,0.2)" }}
        />
      </button>
    </div>
    </SwipeDeleteRow>
  );

  // 本周食材多样性 + 最近用过, both from the real week plan.
  const usedFoodIds = new Set<number>();
  for (const day of weekDays) {
    for (const meal of day.meals) {
      for (const item of meal.items) usedFoodIds.add(item.foodId);
    }
  }
  const recentFoods = (() => {
    const seen = new Set<number>();
    const list: Food[] = [];
    // Walk the week backwards so the latest day's foods come first.
    for (let d = weekDays.length - 1; d >= 0; d--) {
      const day = weekDays[d];
      if (!day) continue;
      for (let m = day.meals.length - 1; m >= 0; m--) {
        const meal = day.meals[m];
        if (!meal) continue;
        for (const item of meal.items) {
          if (seen.has(item.foodId)) continue;
          seen.add(item.foodId);
          const food = foods.find((f) => f.id === item.foodId);
          if (food) list.push(food);
        }
      }
    }
    return list;
  })();
  // Protein sources among this week's foods, in six groups: 禽/畜/海鲜/蛋/豆/奶.
  const proteinSourceCount = (() => {
    const groups = new Set<string>();
    for (const food of foods) {
      if (!usedFoodIds.has(food.id)) continue;
      if (food.tags.includes("海鲜")) groups.add("海鲜");
      else if (food.tags.includes("鸡蛋")) groups.add("蛋");
      else if (food.name.includes("鸡") || food.name.includes("鸭")) groups.add("禽");
      else if (food.name.includes("牛") || food.name.includes("猪") || food.name.includes("羊")) groups.add("畜");
      else if (food.name.includes("豆") || food.name === "天贝" || food.name.includes("千张") || food.name.includes("腐竹")) groups.add("豆");
      else if (food.tags.includes("乳制品")) groups.add("奶");
    }
    return groups.size;
  })();
  const categoryCounts = new Map<string, number>();
  for (const food of foods) {
    const zone = zoneOf(food.category);
    categoryCounts.set(zone, (categoryCounts.get(zone) ?? 0) + 1);
  }
  const libraryFiltering = search.trim() !== "" || catFilter !== "全部";

  const redrawSelected = () => {
    if (selectedMeals.length === 0) return;
    if (isTodaySelected) {
      if (!redrawingAll) redrawToday.mutate();
    } else if (selectedInCurrentWeek && !redrawDay.isPending) {
      redrawDay.mutate(selectedIndex);
    }
  };
  const redrawingSelected = isTodaySelected
    ? redrawingAll
    : redrawDay.isPending && redrawDay.variables === selectedIndex;

  const askRestore = () =>
    setConfirm({
      title: "恢复默认食物库？",
      body: "你添加的自定义食物会被清掉，周计划和今日餐单会按默认库重新生成。",
      action: "恢复默认",
      run: () => restoreDefaults.mutate(),
    });

  const navItems: { tab: Tab; label: string; icon: string }[] = [
    { tab: "home", label: "今日", icon: "home" },
    { tab: "week", label: "一周", icon: "calendar" },
    { tab: "draw", label: "抽一顿", icon: "dice" },
    { tab: "library", label: "食物库", icon: "cloche" },
    { tab: "mine", label: "我的", icon: "person" },
  ];

  return (
    <div className={`aurora theme-${appearance} min-h-screen`} style={{ color: "var(--ink)" }}>
      <SafeAreaTopScrim backgroundColor="transparent" />
      <main className="mx-auto w-full px-[20px] pb-[176px]" style={{ maxWidth: 480 }}>
        {tab === "home" && (
          <div className="rise-in space-y-[13px] [@media(max-height:820px)]:space-y-[4px]">
            <PageHeader
              compact
              title="减脂餐"
              sub={dateLabelOf(selectedDate)}
            />
            <section className="glass rounded-[22px] px-[4px] py-[6px] [@media(max-height:820px)]:py-[3px]" aria-label="选择日期">
              <div className="flex items-center">
                <button
                  type="button"
                  aria-label="上一周"
                  onClick={() => {
                    setViewMonday(addDaysKey(viewMonday, -7));
                    setSelectedDate(addDaysKey(selectedDate, -7));
                  }}
                  className="flex h-[44px] w-[26px] shrink-0 items-center justify-center"
                  style={{ color: "var(--dim)", minHeight: 44 }}
                >
                  <Icon name="back" size={16} />
                </button>
                <div className="grid flex-1 grid-cols-7">
                  {["一", "二", "三", "四", "五", "六", "日"].map((label, i) => {
                    const key = addDaysKey(viewMonday, i);
                    const isToday = key === info.date;
                    const isSelected = key === selectedDate;
                    const planned =
                      !poolEmpty &&
                      isCurrentWeekView &&
                      (isToday ? todayMeals.length > 0 : (weekDays[i]?.meals.length ?? 0) > 0);
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-label={`${dateLabelOf(key)}${isToday ? "，今天" : ""}${planned ? "，已安排" : ""}`}
                        aria-pressed={isSelected}
                        onClick={() => setSelectedDate(key)}
                        className="flex flex-col items-center gap-[3px] py-[2px]"
                        style={{ minHeight: 44 }}
                      >
                        <span
                          className="text-[11px] leading-none"
                          style={{ color: isToday ? "var(--ink)" : "var(--dim)", fontWeight: isToday ? 700 : 400 }}
                        >
                          {label}
                        </span>
                        <span
                          className="flex h-[26px] w-[26px] items-center justify-center rounded-full text-[14px] leading-none tabular-nums"
                          style={{
                            background: isToday ? "var(--ink)" : isSelected ? "rgba(120,120,128,0.18)" : "transparent",
                            color: isToday ? "#ffffff" : "var(--ink)",
                            fontWeight: isToday || isSelected ? 700 : 400,
                          }}
                        >
                          {Number(key.slice(8, 10))}
                        </span>
                        <span
                          aria-hidden
                          className="h-[4px] w-[4px] rounded-full"
                          style={{ background: planned ? "#c7c7cc" : "transparent" }}
                        />
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  aria-label="下一周"
                  onClick={() => {
                    setViewMonday(addDaysKey(viewMonday, 7));
                    setSelectedDate(addDaysKey(selectedDate, 7));
                  }}
                  className="flex h-[44px] w-[26px] shrink-0 items-center justify-center"
                  style={{ color: "var(--dim)", minHeight: 44 }}
                >
                  <Icon name="chevron" size={16} />
                </button>
              </div>
            </section>

            <button
              type="button"
              aria-label={`调整热量目标，当前 ${fmt(goal)} 千卡`}
              onClick={() => setShowCalorie(true)}
              className="glass block w-full rounded-[26px] p-[16px] text-left [@media(max-height:820px)]:p-[9px]"
              aria-describedby="calorie-card-hint"
            >
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-[13px] leading-[1.3]" style={{ color: "var(--dim)" }}>
                    {isTodaySelected ? "今日热量目标" : "热量目标"}
                  </span>
                  <span className="mt-[5px] block text-[40px] font-bold leading-none tabular-nums">
                    {fmt(goal)}
                    <span className="ml-[5px] text-[15px] font-medium" style={{ color: "var(--dim)" }}>kcal</span>
                  </span>
                  <span className="mt-[6px] block text-[12.5px] leading-[1.3] tabular-nums" style={{ color: "#6e6e73" }}>
                    已安排 {fmt(displayTotals.kcal)}
                    {!poolEmpty && selectedMeals.length > 0
                      ? remaining > 0
                        ? ` · 还剩 ${fmt(remaining)}`
                        : remaining === 0
                          ? " · 刚好达标"
                          : ` · 超出 ${fmt(-remaining)}`
                      : ""}
                    {data.settings.preference === "highProtein" ? " · 蛋白优先" : data.settings.preference === "lowCarb" ? " · 低碳" : ""}
                  </span>
                </span>
                <Ring pct={poolEmpty ? 0 : pct} size={86} stroke={5}>
                  <span className="text-[18px] font-bold leading-none tabular-nums">{Math.round((poolEmpty ? 0 : pct) * 100)}%</span>
                  <span className="mt-[2px] text-[11px]" style={{ color: "var(--dim)" }}>已安排</span>
                </Ring>
              </span>
              <span className="mt-[12px] grid grid-cols-3 gap-[16px] [@media(max-height:820px)]:mt-[8px]">
                {(
                  [
                    ["蛋白", displayTotals.protein, macroTargets.protein],
                    ["碳水", displayTotals.carbs, macroTargets.carbs],
                    ["膳食纤维", displayTotals.fiber, macroTargets.fiber],
                  ] as const
                ).map(([label, actual, target]) => (
                  <span key={label} className="block">
                    <span className="flex items-baseline gap-[4px] whitespace-nowrap">
                      <span className="text-[12px] leading-[1.3]" style={{ color: "var(--dim)" }}>{label}</span>
                      <span className="text-[14.5px] leading-[1.2] font-bold tabular-nums">{fmt1(actual)}g</span>
                    </span>
                    <span className="mt-[5px] block h-[4px] overflow-hidden rounded-full" style={{ background: "rgba(0,0,0,0.08)" }}>
                      <span
                        className="block h-full rounded-full"
                        style={{ width: `${Math.min(100, (actual / Math.max(1, target)) * 100)}%`, background: "var(--ink)" }}
                      />
                    </span>
                  </span>
                ))}
              </span>
              <span id="calorie-card-hint" className="sr-only">点按打开调整热量</span>
            </button>

            <section aria-label={selectedTitle}>
              <div className="mb-[10px] flex items-center justify-between gap-3 [@media(max-height:820px)]:mb-[6px]">
                <h2 className="text-[17px] font-bold leading-[1.25]">
                  {selectedTitle}
                  {!poolEmpty && selectedMeals.some((m) => m.mealType === "snack") ? " + 加餐" : ""}
                </h2>
                <span className="flex shrink-0 items-baseline gap-[14px]">
                  {!poolEmpty && !isTodaySelected && selectedMeals.length > 0 && (
                    <button
                      type="button"
                      aria-label="回到今天"
                      onClick={goToday}
                      className="text-[12.5px] font-medium"
                      style={{ minHeight: 24 }}
                    >
                      回到今天
                    </button>
                  )}
                  {!poolEmpty && selectedMeals.length > 0 && (
                    <button
                      type="button"
                      aria-label={`全部重抽${selectedTitle}`}
                      onClick={redrawSelected}
                      disabled={redrawingSelected || swapToday.isPending || swapWeekMeal.isPending}
                      className="text-[12.5px] disabled:opacity-50"
                      style={{ color: "var(--dim)", minHeight: 24 }}
                    >
                      {redrawingSelected ? "重抽中…" : "全部重抽"}
                    </button>
                  )}
                </span>
              </div>
              {poolEmpty ? (
                emptyGuide({ compact: true })
              ) : selectedMeals.length > 0 ? (
                <div>
                  <div className="group-card overflow-hidden">
                    {selectedMeals.map((meal, i) => (
                      <TodayMealRow
                        key={meal.mealType}
                        last={i === selectedMeals.length - 1}
                        meal={meal}
                        combos={combos}
                        recipes={recipes}
                        fiber={mealTotals([meal], foods).fiber}
                        swapLabel={`换一换${selectedTitle}${MEAL_LABEL[meal.mealType as MealType]}`}
                        swapping={
                          isTodaySelected
                            ? swapToday.isPending && swapToday.variables === meal.mealType
                            : swapWeekMeal.isPending &&
                              swapWeekMeal.variables?.dayIndex === selectedIndex &&
                              swapWeekMeal.variables?.mealType === meal.mealType
                        }
                        swapDisabled={swapToday.isPending || swapWeekMeal.isPending || redrawingSelected}
                        onlyOne={swappableComboCount(meal.mealType as MealType) === 1}
                        onSwap={() =>
                          isTodaySelected
                            ? swapToday.mutate(meal.mealType as MealType)
                            : swapWeekMeal.mutate({
                                dayIndex: selectedIndex,
                                mealType: meal.mealType as MealType,
                              })
                        }
                      />
                    ))}
                  </div>
                  {showSingleSetHint && (
                    <div
                      className="mt-[12px] flex items-center gap-[12px] rounded-[24px] px-[16px] py-[13px]"
                      style={{
                        background: "linear-gradient(90deg, #fdf3e0 0%, #fbf6e9 55%, #eef3e4 100%)",
                        border: "1px solid #f0e3c6",
                        boxShadow: "0 6px 20px rgba(160,124,63,0.08)",
                      }}
                    >
                      <span
                        aria-hidden
                        className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-white"
                        style={{ color: "#a07c3f", boxShadow: "0 2px 8px rgba(160,124,63,0.12)" }}
                      >
                        <Icon name="cloche" size={24} strokeWidth={1.5} />
                      </span>
                      <p className="min-w-0 flex-1 text-[15.5px] font-semibold leading-[1.35]">
                        再添加几套，就能天天换着吃
                      </p>
                      <button
                        type="button"
                        aria-label="添加套餐，粘贴文字或传图片识别"
                        onClick={openCustomAdd}
                        className="h-[42px] shrink-0 rounded-full bg-[var(--ink)] px-[22px] text-[15px] font-semibold text-white"
                        style={{ minHeight: 42 }}
                      >
                        添加
                      </button>
                    </div>
                  )}
                </div>
              ) : !selectedInCurrentWeek ? (
                <EmptyState
                  icon="calendar"
                  title="这一周还没有计划"
                  sub="周计划只排了本周。翻回本周查看，或去一周页重新生成一份。"
                  actionLabel="回到今天"
                  onAction={goToday}
                  secondaryLabel="去一周计划"
                  onSecondary={() => setTab("week")}
                />
              ) : (
                <EmptyState
                  icon="cloche"
                  title="这一天还没有安排"
                  sub={data.missing ?? "生成一周计划后，这一天的三餐会出现在这里。"}
                  actionLabel="去生成一周"
                  onAction={() => setTab("week")}
                  secondaryLabel={isTodaySelected ? undefined : "回到今天"}
                  onSecondary={isTodaySelected ? undefined : goToday}
                />
              )}
            </section>
          </div>
        )}

        {tab === "week" && (
          <div className="rise-in space-y-[10px]">
            <PageHeader
              compact
              title="一周计划"
              sub={
                poolEmpty
                  ? "上传你喜欢的减脂餐，每周随机组合"
                  : combos.some((c) => !c.isPreset)
                  ? `从你上传的 ${combos.filter((c) => !c.isPreset).length} 套里随机组合`
                  : systemImport.combos || systemImport.recipes
                    ? "按你的条件随机生成"
                    : "先按食材科学搭配，也可上传你喜欢的"
              }
            />
            <div>
              <div className="flex items-center gap-[10px]">
                <button
                  type="button"
                  aria-expanded={conditionsOpen}
                  aria-label={`生成条件：${PREFERENCE_LABEL[draft.preference]}，${fmt(draft.calorieGoal)}千卡，${draft.mealsPerDay === 2 ? "两餐" : "三餐"}，搭配模式${PAIRING_LABEL[draft.pairingMode]}，忌口${draft.excludeTags.length > 0 ? draft.excludeTags.join("、") : "无"}，同一食物一周最多${draft.maxRepeat}次，${conditionsOpen ? "收起" : "展开修改"}`}
                  onClick={() => setConditions(!conditionsOpen)}
                  className="glass flex h-[44px] min-w-0 flex-1 items-center gap-[8px] rounded-full px-[16px] text-left"
                  style={{ minHeight: 44 }}
                >
                  <span className="shrink-0 text-[13.5px] font-semibold">生成条件</span>
                  <span className="min-w-0 flex-1 truncate text-[13px] tabular-nums" style={{ color: "#6e6e73" }}>
                    {PREFERENCE_LABEL[draft.preference]} · {fmt(draft.calorieGoal)} · {draft.mealsPerDay === 2 ? "两餐" : "三餐"}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={poolEmpty ? "套餐为空，随机生成一周不可用，先上传或导入套餐" : "随机生成一周"}
                  onClick={() => generateWeek.mutate(draft)}
                  disabled={generateWeek.isPending || poolEmpty}
                  className="h-[44px] shrink-0 rounded-full bg-[var(--ink)] px-[20px] text-[14.5px] font-semibold text-white disabled:opacity-60"
                  style={{ minHeight: 44, boxShadow: "0 8px 22px rgba(0,0,0,0.16)" }}
                >
                  {generateWeek.isPending ? "生成中…" : "随机生成一周"}
                </button>
              </div>
              <Collapse open={conditionsOpen}>
                <div className="pt-[10px]">
                  <SettingsControls compact value={draft} onChange={setDraft} />
                </div>
              </Collapse>
            </div>

            <section aria-label="本周菜单">
              <div className="mb-[6px] flex items-center gap-[8px]">
                <h2 className="shrink-0 text-[16px] font-bold leading-[1.3]">本周菜单</h2>
                {!poolEmpty && weekDays.length > 0 && (
                  <span className="ml-auto flex shrink-0 items-center gap-[10px]">
                    <span className="text-[12.5px] tabular-nums" style={{ color: "var(--dim)" }}>日均 {fmt(weekAvg)} kcal</span>
                    <button
                      type="button"
                      aria-label="导出一周海报和买菜清单图片"
                      onClick={() => void openExport()}
                      disabled={exportBusy}
                      className="flex min-w-[76px] items-center justify-center rounded-full bg-white px-[22px] text-[13px] font-semibold disabled:opacity-60"
                      style={{ minHeight: 34, height: 34, boxShadow: "0 2px 10px rgba(31,38,60,0.12), inset 0 1px 0 rgba(255,255,255,0.9)" }}
                    >
                      导出
                    </button>
                  </span>
                )}
              </div>
              {poolEmpty ? (
                emptyGuide({ compact: true })
              ) : weekDays.length > 0 ? (
                <div className="group-card overflow-hidden px-[6px] py-[6px]">
                  {weekDays.map((day, dayIndex) => {
                    const expanded = expandedDay === dayIndex;
                    const isToday = dayIndex === info.weekdayIndex;
                    const dateNum = Number(addDaysKey(addDaysKey(info.date, -info.weekdayIndex), dayIndex).slice(8, 10));
                    // 一周收起态每天只一行主要（2026-12-29 用户定，预览 week2）：
                    // 早取套餐第一道、午取套餐中间那道蛋白主菜、晚取第一道，
                    // 菜名与我的套餐逐字一致；点开展开三餐完整菜+量+换一换。
                    const summaryParts = day.meals
                      .map((meal) => {
                        const parts = mealDisplayParts(meal, combos, recipes);
                        const pick =
                          meal.mealType === "lunch"
                            ? parts[Math.floor(parts.length / 2)]
                            : parts[0];
                        return { meal, name: pick?.name ?? "" };
                      })
                      .filter((s) => s.name);
                    const daySummary = summaryParts
                      .map(({ meal, name }) => `${MEAL_SHORT[meal.mealType as MealType]} ${name}`)
                      .join("，");
                    return (
                      <div key={day.dayLabel} className="relative">
                        <button
                          type="button"
                          aria-label={`${expanded ? "收起" : "展开"}${day.dayLabel}菜单${isToday ? "，今天" : ""}${daySummary ? `：${daySummary}` : ""}，共${fmt(day.kcal)}千卡`}
                          aria-expanded={expanded}
                          onClick={() => setExpandedDay(expanded ? -1 : dayIndex)}
                          className="flex h-[54px] w-full items-center gap-[7px] rounded-full px-[6px] text-left min-[420px]:gap-[9px] min-[420px]:px-[7px]"
                          style={{ minHeight: 54, background: "transparent" }}
                        >
                          <span
                            aria-hidden
                            className="relative flex h-[36px] w-[36px] shrink-0 flex-col items-center justify-center rounded-full min-[420px]:h-[40px] min-[420px]:w-[40px]"
                            style={{ background: "#ffffff", color: "var(--ink)" }}
                          >
                            <span
                              className="text-[10.5px] font-medium leading-none tabular-nums"
                              style={{ color: "var(--dim)" }}
                            >
                              {dateNum}
                            </span>
                            <span className="mt-[3px] text-[13px] font-bold leading-none">{day.dayLabel}</span>
                            {isToday && (
                              <span
                                className="absolute right-[1px] top-[1px] h-[7px] w-[7px] rounded-full"
                                style={{ background: "#f59e0b" }}
                              />
                            )}
                          </span>
                          <span
                            className="flex min-w-0 flex-1 items-baseline gap-[6px] text-[12px] leading-[1.35] min-[420px]:text-[13px]"
                            style={{ color: "#6e6e73" }}
                          >
                            <span className="min-w-0 truncate">
                              {summaryParts.map(({ meal, name }, i) => (
                                <span key={meal.mealType} className="whitespace-nowrap">
                                  {i > 0 && (
                                    <span className="mx-[3px]" style={{ color: "#c7c7cc" }}>
                                      ·
                                    </span>
                                  )}
                                  {MEAL_SHORT[meal.mealType as MealType]} {name}
                                </span>
                              ))}
                            </span>
                          </span>
                          <span className="shrink-0 text-[16.5px] font-bold leading-[1.2] tabular-nums min-[420px]:text-[18px]">
                            {fmt(day.kcal)}
                          </span>
                          <span
                            aria-hidden
                            className="shrink-0 transition-transform duration-300"
                            style={{
                              color: "#c7c7cc",
                              transform: expanded ? "rotate(90deg)" : "rotate(0deg)",
                            }}
                          >
                            <Icon name="chevron" size={14} />
                          </span>
                        </button>
                        {dayIndex < weekDays.length - 1 && !expanded && (
                          <span
                            aria-hidden
                            className="absolute bottom-0 left-[55px] right-[14px] min-[420px]:left-[62px]"
                            style={{ borderBottom: "1px solid var(--hairline)" }}
                          />
                        )}
                        <Collapse open={expanded}>
                          <div className="space-y-[8px] pb-[6px] pt-[4px]">
                            {day.meals.map((meal) => (
                              <MealRow
                                key={meal.mealType}
                                meal={meal}
                                combos={combos}
                                recipes={recipes}
                                swapLabel={`换一换${day.dayLabel}${MEAL_LABEL[meal.mealType as MealType]}`}
                                swapping={swapWeekMeal.isPending && swapWeekMeal.variables?.dayIndex === dayIndex && swapWeekMeal.variables?.mealType === meal.mealType}
                                swapDisabled={swapWeekMeal.isPending || redrawDay.isPending}
                                onSwap={() => swapWeekMeal.mutate({ dayIndex, mealType: meal.mealType as MealType })}
                              />
                            ))}
                            <button
                              type="button"
                              aria-label={`重抽${day.dayLabel}整天`}
                              onClick={() => redrawDay.mutate(dayIndex)}
                              disabled={redrawDay.isPending || swapWeekMeal.isPending}
                              className="h-[46px] w-full rounded-[20px] bg-white text-[14.5px] font-semibold disabled:opacity-60"
                              style={{ minHeight: 46, boxShadow: "0 1px 6px rgba(31,38,60,0.05)" }}
                            >
                              {redrawDay.isPending && redrawDay.variables === dayIndex ? "重抽中…" : `重抽${day.dayLabel}整天`}
                            </button>
                          </div>
                        </Collapse>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  icon="calendar"
                  title="还没有周计划"
                  sub={data.missing ?? "按上面的条件随机生成一周，菜单和买菜清单会一起准备好。"}
                  actionLabel={generateWeek.isPending ? "生成中…" : "随机生成一周"}
                  onAction={() => generateWeek.mutate(draft)}
                />
              )}
            </section>

            {!poolEmpty && weekDays.length > 0 && (
              <section className="group-card overflow-hidden" aria-label="本周买菜清单">
                <button
                  type="button"
                  aria-expanded={showShopping}
                  aria-label={`买菜清单，共${shopping.length}种，${showShopping ? "收起" : "展开"}`}
                  onClick={() => setShowShopping(!showShopping)}
                  className="flex w-full items-center gap-[10px] px-[16px] py-[9px] text-left"
                  style={{ minHeight: 56 }}
                >
                  <span aria-hidden className="shrink-0">
                    <Icon name="basket" size={24} strokeWidth={1.5} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-bold leading-[1.3]">买菜清单</span>
                    <span className="block truncate text-[11.5px] leading-[1.35]" style={{ color: "var(--dim)" }}>
                      按类买齐、按天备菜，点一下标记已买
                    </span>
                  </span>
                  <span className="shrink-0 text-[13px] tabular-nums" style={{ color: "var(--dim)" }}>共 {shopping.length} 种</span>
                  <FoldChevron open={showShopping} />
                </button>
                <Collapse open={showShopping}>
                  {shopping.length === 0 ? (
                    <div className="px-[16px] pb-[14px]">
                      <EmptyState
                        icon="basket"
                        title="买菜清单是空的"
                        sub="本周菜单还没有食材，重新生成一周后清单会自动合并克数。"
                        actionLabel={generateWeek.isPending ? "生成中…" : "重新生成一周"}
                        onAction={() => generateWeek.mutate(draft)}
                      />
                    </div>
                  ) : (
                  <div style={{ borderTop: "1px solid var(--hairline)" }}>
                    <p className="px-4 pb-[2px] pt-[14px] text-[15px] font-bold leading-[1.3]">
                      按类买齐
                      <span className="ml-2 text-[11.5px] font-normal" style={{ color: "var(--dim)" }}>全周合并克数，一次买齐</span>
                    </p>
                    {shoppingGroups.map((group) => (
                      <div key={group.name}>
                        <p className="flex items-baseline justify-between px-4 pb-[2px] pt-[10px] text-[12px] font-semibold" style={{ color: "var(--gold)" }}>
                          {group.name}
                          <span className="font-normal tabular-nums" style={{ color: "var(--dim)" }}>{group.items.length} 种</span>
                        </p>
                        {group.items.map((item, i) =>
                          shoppingRow(item, `cat-${item.name}`, i === group.items.length - 1, "全周"),
                        )}
                      </div>
                    ))}
                    <p
                      className="px-4 pb-[2px] pt-[16px] text-[15px] font-bold leading-[1.3]"
                      style={{ borderTop: "1px solid var(--hairline)", marginTop: 8 }}
                    >
                      按天备菜
                      <span className="ml-2 text-[11.5px] font-normal" style={{ color: "var(--dim)" }}>每天用多少，按类分好</span>
                    </p>
                    {shoppingDays.map((day) => (
                      <div key={day.dayLabel}>
                        <p className="flex items-baseline justify-between px-4 pb-[2px] pt-[12px] text-[14px] font-bold leading-[1.3]">
                          <span>
                            {day.dayLabel}
                            <span className="ml-2 text-[11.5px] font-normal" style={{ color: "var(--dim)" }}>{day.dateLabel}</span>
                          </span>
                          <span className="text-[12px] font-normal tabular-nums" style={{ color: "var(--dim)" }}>{day.items.length} 种</span>
                        </p>
                        {groupShopping(day.items).map((group) => (
                          <div key={group.name}>
                            <p className="px-4 pb-[2px] pt-[8px] text-[12px] font-semibold" style={{ color: "var(--gold)" }}>
                              {group.name}
                            </p>
                            {group.items.map((item, i) =>
                              shoppingRow(item, `${day.dayLabel}-${item.name}`, i === group.items.length - 1, day.dayLabel),
                            )}
                          </div>
                        ))}
                      </div>
                    ))}
                    <div className="h-[10px]" />
                  </div>
                  )}
                </Collapse>
              </section>
            )}
          </div>
        )}

        {tab === "library" && (
          <div className="rise-in space-y-[16px]">
            <PageHeader
              title={libView === "recipes" || libView === "combos" ? "食物库" : libView === "fridge" ? "冰箱有什么" : "食物库"}
              sub={
                libView === "recipes"
                  ? systemImport.recipes
                    ? "午餐 · 晚餐食材搭配 · 成品菜实拍图，买菜自动拆食材"
                    : "你的食谱和套餐，只按你的来"
                  : libView === "combos"
                    ? poolEmpty
                      ? "上传你喜欢的减脂餐，每周随机组合"
                      : "一顿就是一套 · 上传喜欢的，每周随机组合"
                    : libView === "fridge"
                      ? poolEmpty
                        ? "上传你喜欢的减脂餐，每周随机组合"
                        : "说一句就行，我来推荐能做的菜"
                      : `${foods.length} 种 · 已启用 ${enabledCount}`
              }
              action={
                libView === "recipes" || libView === "fridge" || (libView === "combos" && poolEmpty) ? undefined : (
                  <GlassRoundButton label={libView === "combos" ? "添加套餐" : "新增食材"} icon="plus" onClick={() => (libView === "combos" ? (setEditingCombo(null), setShowComboSheet(true)) : setShowAdd(true))} />
                )
              }
            />
            <Segmented
              ariaLabel="食材、我的套餐或冰箱推荐"
              value={libView}
              onChange={setLibView}
              options={[
                { value: "foods", label: "食材" },
                { value: "combos", label: "我的套餐" },
                { value: "fridge", label: "冰箱" },
              ]}
            />
            {libView === "recipes" ? (
              <div className="space-y-[16px]">
                {!systemImport.recipes && (
                  <SystemOffCard
                    kind="recipes"
                    systemImport={systemImport}
                    hasCustom={customRecipes.length > 0}
                    onImport={() => setShowImportSheet(true)}
                    onCustomAdd={openCustomAdd}
                  />
                )}
                <RecipeList
                  recipes={recipes}
                  customRecipes={customRecipes}
                  systemImported={systemImport.recipes}
                  removedCount={removedRecipes.length}
                  onOpen={(recipe) => setRecipeDetailId(recipe.id)}
                  onManageSystem={() => setSystemSheet("recipes")}
                />
              </div>
            ) : libView === "fridge" ? (
              // 套餐为空（没上传、系统套餐未导入或已全部删除）时冰箱
              // 不推荐：隐藏的系统食谱数据保留，但不拿来推荐，只显示
              // 与其他页面同一块空状态引导上传或导入/恢复。
              poolEmpty ? (
                emptyGuide()
              ) : (
              <FridgeView
                foods={foods}
                recipes={recipes}
                combos={combos}
                fridgeNames={fridgeNames}
                onChange={changeFridge}
                onOpenCombo={(combo) => {
                  const recipe = recipeForCombo(recipes, combo);
                  setRecipeDetailId(recipe ? recipe.id : `combo-${combo.id}`);
                }}
                onApplyCombo={(id) => applyCombo.mutate({ id, target: "today" })}
                applyBusy={applyCombo.isPending}
              />
              )
            ) : libView === "combos" ? (
              <div className="space-y-[16px]">
                {!poolEmpty && (
                  <p
                    className="rounded-[18px] px-[16px] py-[13px] text-[13.5px]"
                    style={{ background: "var(--cream)", color: "#8a6d3b" }}
                  >
                    食谱入口已隐藏 · 数据保留，随时可恢复
                  </p>
                )}
                {!systemImport.combos && combos.length > 0 && (
                  <SystemOffCard
                    kind="combos"
                    systemImport={systemImport}
                    hasCustom={combos.length > 0}
                    onImport={() => setShowImportSheet(true)}
                    onCustomAdd={openCustomAdd}
                  />
                )}
                <ComboList
                combos={combos}
                emptyGuide={emptyGuide()}
                recipes={recipes}
                systemImported={systemImport.combos}
                removedCount={removedCombos.length}
                onManageSystem={() => setSystemSheet("combos")}
                onOpenRecipe={(combo) => {
                  const recipe = recipeForCombo(recipes, combo);
                  setRecipeDetailId(recipe ? recipe.id : `combo-${combo.id}`);
                }}
                foods={foods}
                expanded={expandedCombo}
                setExpanded={setExpandedCombo}
                comboDay={comboDay}
                setComboDay={setComboDay}
                onUpdateItems={updateComboItems}
                onReplace={replaceComboItem}
                onApply={(id, target) => applyCombo.mutate({ id, target })}
                onSplit={(id) => splitCombo.mutate(id)}
                onEdit={(combo) => { setEditingCombo(combo); setShowComboSheet(true); }}
                onDelete={(combo) =>
                  setConfirm({
                    title: `删除套餐「${combo.name}」？`,
                    body: combo.isPreset
                      ? "这是系统套餐，删了不会再回来，也不再参与抽一顿和一周生成。想找回在套餐页「去除 / 恢复系统套餐」里恢复。已排进一周/今日的会按剩下的套餐重新安排，没有可换的就空着。"
                      : "删除后这套搭配不会再参与抽一顿和一周生成。自建套餐删了不能恢复。",
                    action: "删除",
                    run: () => deleteCombo.mutate(combo.id),
                  })
                }
                onAdd={() => { setEditingCombo(null); setShowComboSheet(true); }}
                busy={updateComboItemsMutation.isPending || applyCombo.isPending || splitCombo.isPending || deleteCombo.isPending}
                />
                {!poolEmpty && (
                <button
                  type="button"
                  aria-label="上传我的减脂餐，粘贴文字或传图片识别添加套餐"
                  onClick={() => { setEditingCombo(null); setShowComboSheet(true); }}
                  className="w-full rounded-[24px] bg-white text-[16px] font-semibold"
                  style={{ minHeight: 56, border: "1px solid rgba(0,0,0,0.06)", boxShadow: "0 8px 28px rgba(31,38,60,0.07)" }}
                >
                  + 上传我的减脂餐
                </button>
                )}
              </div>
            ) : (
              <>
            <div className="glass flex h-[46px] items-center gap-[8px] rounded-full px-[16px]">
              <span style={{ color: "var(--dim)" }}>
                <Icon name="search" size={18} />
              </span>
              <input
                aria-label="搜索食物"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索食物"
                className="h-full w-full min-w-0 flex-1 border-0 bg-transparent text-[15px] outline-none focus:outline-none focus:ring-0"
                style={{ border: "none", outline: "none", boxShadow: "none", WebkitAppearance: "none", appearance: "none" }}
              />
              {search && (
                <button
                  type="button"
                  aria-label="清除搜索内容"
                  onClick={() => setSearch("")}
                  className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full text-[12px]"
                  style={{ background: "rgba(120,120,128,0.22)", color: "#ffffff", minHeight: 24 }}
                >
                  ✕
                </button>
              )}
            </div>
            {!libraryFiltering && (
              <>
                <section
                  className="group-card px-[16px] py-[10px]"
                  aria-label={`本周食材多样性：已用${foods.filter((f) => usedFoodIds.has(f.id)).length}种，共${foods.length}种；蛋白来源${proteinSourceCount}类，共6类（禽、畜、海鲜、蛋、豆、奶）`}
                >
                  {(
                    [
                      ["本周已用", foods.filter((f) => usedFoodIds.has(f.id)).length, "种", foods.length],
                      ["蛋白来源", proteinSourceCount, "类", 6],
                    ] as const
                  ).map(([label, value, unit, total]) => (
                    <div key={label} className="flex items-center gap-[12px] py-[5px]">
                      <span className="w-[104px] shrink-0 whitespace-nowrap text-[14px] leading-[1.3]">
                        {label} <span className="text-[16px] font-bold tabular-nums">{value}</span> {unit}
                      </span>
                      <span className="h-[5px] min-w-0 flex-1 overflow-hidden rounded-full" style={{ background: "rgba(0,0,0,0.08)" }}>
                        <span
                          className="block h-full rounded-full"
                          style={{ width: `${total > 0 ? Math.min(100, (value / total) * 100) : 0}%`, background: "var(--ink)" }}
                        />
                      </span>
                      <span className="w-[54px] shrink-0 whitespace-nowrap text-right text-[13px] tabular-nums" style={{ color: "var(--dim)" }}>
                        {value}/{total}
                      </span>
                    </div>
                  ))}
                </section>

                {recentFoods.length > 0 && (
                  <section aria-label="最近用过">
                    <div className="mb-[8px] flex items-center justify-between">
                      <h2 className="text-[17px] font-bold leading-[1.3]">最近用过</h2>
                      <button
                        type="button"
                        aria-label={recentExpanded ? "收起最近用过" : `查看全部最近用过的${recentFoods.length}种食材`}
                        aria-expanded={recentExpanded}
                        onClick={() => setRecentExpanded(!recentExpanded)}
                        className="text-[13px]"
                        style={{ color: "var(--dim)", minHeight: 28 }}
                      >
                        {recentExpanded ? "收起" : "全部"}
                      </button>
                    </div>
                    <div
                      className={
                        recentExpanded
                          ? "grid grid-cols-6 gap-x-[8px] gap-y-[12px]"
                          : "no-scrollbar -mx-[20px] flex gap-[10px] overflow-x-auto px-[20px] pb-[2px]"
                      }
                    >
                      {(recentExpanded ? recentFoods : recentFoods.slice(0, 12)).map((food) => (
                        <button
                          key={food.id}
                          type="button"
                          aria-label={`${food.name}详情，每100克${Math.round(per100(food, food.kcal))}千卡`}
                          onClick={() => setFoodDetailId(food.id)}
                          className="flex shrink-0 flex-col items-center"
                          style={{ width: recentExpanded ? undefined : 50, minHeight: 68 }}
                        >
                          <CategoryTile category={food.category} name={food.name} size={46} />
                          <span className="mt-[6px] block w-full truncate text-center text-[12px] leading-[1.3]">{food.name}</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}

            <div
              role="tablist"
              aria-label="食物区域"
              className="no-scrollbar -mx-[20px] flex gap-[8px] overflow-x-auto px-[20px] pb-[2px]"
            >
              {["全部", ...CATEGORIES].map((cat) => {
                const active = catFilter === cat;
                const count = cat === "全部" ? foods.length : (categoryCounts.get(cat) ?? 0);
                const label = cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-label={`${cat}，${count}种`}
                    onClick={() => setCatFilter(cat)}
                    className="shrink-0 rounded-full px-[16px] text-[14px] tabular-nums transition-colors"
                    style={{
                      minHeight: 38,
                      background: active ? "var(--ink)" : "rgba(120,120,128,0.10)",
                      color: active ? "#ffffff" : "#3a3a3c",
                      fontWeight: active ? 600 : 400,
                    }}
                  >
                    {label} {count}
                  </button>
                );
              })}
            </div>

            <section aria-label="食物列表" className="space-y-[18px]">
              {filteredFoods.length === 0 ? (
                <EmptyState
                  icon="search"
                  title={search.trim() ? `没有找到「${search.trim()}」` : `${catFilter}里还没有食物`}
                  sub="换个关键词试试，或把这个食物加进你的食物库。"
                  actionLabel="添加自定义食物"
                  onAction={() => setShowAdd(true)}
                  secondaryLabel={search.trim() ? "清除搜索" : "查看全部"}
                  onSecondary={() => {
                    setSearch("");
                    setCatFilter("全部");
                  }}
                />
              ) : (
                groupedFoods.map((group) => (
                  <div key={group.zone} className="space-y-[12px]">
                    {catFilter === "全部" && (
                      <h3 className="flex items-baseline gap-[8px] px-[2px]">
                        <span className="text-[19px] font-bold">{group.zone}</span>
                        <span className="text-[13px] tabular-nums" style={{ color: "var(--dim)" }}>{group.total}种</span>
                      </h3>
                    )}
                    {group.subgroups.map((sub) => (
                      <div key={sub.name}>
                        {!(group.zone === "坚果" && sub.name === "坚果") && (
                          <p className="mb-[6px] flex items-baseline gap-[6px] px-[2px]">
                            <span className="text-[14px] font-semibold" style={{ color: CATEGORY_STYLE[group.zone]?.ink }}>{sub.name}</span>
                            <span className="text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>{sub.foods.length}种</span>
                          </p>
                        )}
                        <div className="group-card overflow-hidden">
                          {sub.foods.map((food, i) => renderFoodRow(food, i === sub.foods.length - 1))}
                        </div>
                      </div>
                    ))}
                  </div>
                ))
              )}
            </section>

            {filteredFoods.length > 0 && (
              <>
                <p className="text-center text-[12px]" style={{ color: "var(--dim)" }}>
                  标签按每100g营养自动生成 · 开关控制是否参与随机 · 左滑可删除<br />营养为估算：主食熟重 · 肉鱼生重 · 坚果去壳 · 干货干重
                </p>
                <button
                  type="button"
                  onClick={() => setShowAdd(true)}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--ink)] h-[50px] text-[16px] font-semibold text-white"
                  style={{ minHeight: 50, boxShadow: "0 10px 26px rgba(0,0,0,0.18)" }}
                >
                  <Icon name="plus" size={18} /> 添加自定义食物
                </button>
                <button
                  type="button"
                  onClick={askRestore}
                  className="w-full py-2 text-center text-[13px]"
                  style={{ color: "var(--dim)", minHeight: 40 }}
                >
                  恢复默认食物库
                </button>
              </>
            )}
              </>
            )}
          </div>
        )}

        {tab === "draw" && (
          <div className="rise-in space-y-[16px]">
            <PageHeader title="抽一顿" sub="不想想吃什么，就交给随机" />
            <Segmented
              ariaLabel="抽哪一餐"
              disabled={rolling}
              value={drawType}
              onChange={(type) => {
                setDrawType(type);
                setDrawn(null);
                setLocked(new Set());
              }}
              options={(Object.keys(MEAL_LABEL) as MealType[]).map((t) => ({ value: t, label: MEAL_LABEL[t] }))}
            />

            <section className="glass rounded-[28px] p-[18px]" aria-live="polite" style={{ minHeight: 220 }}>
              {poolEmpty ? (
                emptyGuide({ compact: true })
              ) : rolling ? (
                <div className="flex h-[184px] flex-col items-center justify-center gap-2.5">
                  {rollNames.map((name, i) => (
                    <p key={i} className="text-[17px] font-semibold" style={{ opacity: 1 - i * 0.28 }}>{name}</p>
                  ))}
                  <p className="mt-2 text-[12px]" style={{ color: "var(--dim)" }}>抽取中…</p>
                </div>
              ) : liveDrawn ? (
                <div className="slot-pop">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-[17px] font-bold leading-[1.3]">{MEAL_LABEL[liveDrawn.mealType as MealType]}就吃这个</h2>
                    <span className="text-[16px] font-bold tabular-nums">
                      {fmt(liveDrawn.kcal)}
                      <span className="ml-1 text-[12px] font-normal tabular-nums" style={{ color: "var(--dim)" }}>
                        / 约 {drawBudget} kcal
                      </span>
                    </span>
                  </div>
                  <ul className="mt-3">
                    {mealDishRows(liveDrawn, combos, recipes).map((row, i, rows) => {
                      const isLocked = row.items.length > 0 && row.items.every((item) => locked.has(item.foodId));
                      const tileItem =
                        row.items.find((item) => zoneOf(item.category) === "蛋白质") ?? row.items[0];
                      const rowKcal = row.items.reduce((a, item) => a + item.kcal, 0);
                      const sub = row.slot;
                      const part = mealDisplayParts(liveDrawn, combos, recipes)[i];
                      const qty =
                        part && part.name === row.name
                          ? part.qty
                          : row.items.length === 1 && row.items[0]
                            ? qtyTextForItem(row.items[0], row.name)
                            : `${Math.round(row.items.reduce((a, item) => a + item.grams, 0))}g`;
                      return (
                        <li
                          key={`${row.name}-${i}`}
                          className={`flex items-center gap-3 py-2.5 ${i === rows.length - 1 ? "" : "hairline-b"}`}
                        >
                          {tileItem && <CategoryTile category={tileItem.category} name={tileItem.name} size={38} />}
                          <span className="min-w-0 flex-1">
                            <ComboLine
                              parts={[{ name: row.name, qty }]}
                              className="block text-[15px] font-semibold leading-snug"
                            />
                            {sub && (
                              <span className="block text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                                {sub}
                              </span>
                            )}
                          </span>
                          <span className="shrink-0 text-[14px] font-semibold tabular-nums">{rowKcal} kcal</span>
                          <button
                            type="button"
                            aria-label={`${isLocked ? "解锁" : "锁定"}${row.name}`}
                            aria-pressed={isLocked}
                            onClick={() =>
                              setLocked((prev) => {
                                const next = new Set(prev);
                                for (const item of row.items) {
                                  if (isLocked) next.delete(item.foodId);
                                  else next.add(item.foodId);
                                }
                                return next;
                              })
                            }
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                            style={{
                              minHeight: 36,
                              background: isLocked ? "var(--ink)" : "rgba(120,120,128,0.12)",
                              color: isLocked ? "#ffffff" : "#6e6e73",
                            }}
                          >
                            <Icon name={isLocked ? "lock" : "unlock"} size={15} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-3 text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                    蛋白 {liveDrawn.protein}g · 碳水 {liveDrawn.carbs}g · 脂肪 {liveDrawn.fat}g
                    {locked.size > 0 ? " · 已锁定的再抽时保留" : " · 点锁可以留住喜欢的那样"}
                  </p>
                </div>
              ) : (
                <div className="flex h-[184px] flex-col items-center justify-center gap-2 text-center">
                  <MealDrawIcon type={drawType} size={76} />
                  <p className="text-[16px] font-semibold">抽一顿{MEAL_LABEL[drawType]}</p>
                  <p className="max-w-[240px] text-[12px] leading-relaxed" style={{ color: "var(--dim)" }}>
                    从套餐库里抽一整套：碳水 + 肉蛋白成品菜 + 蔬菜，早餐瓜果，热量贴合目标
                  </p>
                </div>
              )}
            </section>

            <button
              type="button"
              aria-label={poolEmpty ? "套餐为空，抽一顿不可用，先上传或导入套餐" : undefined}
              onClick={() => runDraw(drawType, [...locked])}
              disabled={rolling || poolEmpty}
              className="w-full rounded-full bg-[var(--ink)] h-[50px] text-[16px] font-semibold text-white disabled:opacity-60"
              style={{ minHeight: 50, boxShadow: "0 10px 26px rgba(0,0,0,0.18)" }}
            >
              {rolling ? "抽取中…" : !poolEmpty && liveDrawn ? "不想吃，再抽一次" : `抽一顿${MEAL_LABEL[drawType]}`}
            </button>

            {!poolEmpty && liveDrawn && !rolling && (
              <section className="group-card p-4" aria-label="保存这顿">
                <p className="text-[14px] font-semibold">把这顿存到哪里？</p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => saveDrawn.mutate("today")}
                    disabled={saveDrawn.isPending}
                    className="rounded-full bg-[var(--ink)] py-3 text-[14px] font-semibold text-white disabled:opacity-60"
                    style={{ minHeight: 46 }}
                  >
                    存入今日{MEAL_LABEL[liveDrawn.mealType as MealType]}
                  </button>
                  <button
                    type="button"
                    onClick={() => saveDrawn.mutate("week")}
                    disabled={saveDrawn.isPending}
                    className="rounded-full bg-white py-3 text-[14px] font-semibold disabled:opacity-60"
                    style={{ minHeight: 46, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
                  >
                    存入本周计划
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {WEEK_LABELS.map((label, i) => (
                    <Chip key={label} active={saveDay === i} ariaLabel={`存到${label}`} onClick={() => setSaveDay(i)}>
                      {label}
                    </Chip>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === "mine" && showWeight && (
          <WeightPage
            records={data.weight.records}
            goalKg={data.weight.goalKg}
            todayKey={info.date}
            onBack={() => setShowWeight(false)}
            onRecord={() => setWeightSheet({ mode: "record" })}
            onEdit={(record) => setWeightSheet({ mode: "edit", record })}
            onSetGoal={() => setWeightSheet({ mode: "goal" })}
          />
        )}

        {tab === "mine" && showNutrition && !showWeight && (
          <NutritionPage
            foods={foods}
            combos={combos}
            recipes={recipes}
            calorieGoal={data.settings.calorieGoal}
            page={nutritionPage}
            onPage={setNutritionPage}
            onBack={() => setShowNutrition(false)}
            onFood={(foodId) => setFoodDetailId(foodId)}
          />
        )}

        {tab === "mine" && !showWeight && !showNutrition && minePage === "diet" && (
          <DietSettingsPage
            settings={data.settings}
            savingDefault={saveSettings.isPending}
            onBack={() => setMinePage("main")}
            onSetting={(kind) => setMineSetting(kind)}
            onRestore={askRestore}
            onSaveDefault={() => saveSettings.mutate(draft)}
          />
        )}

        {tab === "mine" && !showWeight && !showNutrition && minePage === "help" && (
          <HelpPage
            feedback={data.feedback}
            submitting={submitFeedback.isPending}
            onBack={() => setMinePage("main")}
            onSubmit={async (text) => {
              try {
                await submitFeedback.mutateAsync(text);
                return true;
              } catch {
                return false;
              }
            }}
            onDelete={(id) => deleteFeedback.mutate(id)}
          />
        )}

        {tab === "mine" && !showWeight && !showNutrition && minePage === "settings" && (
          <SettingsPage
            appearance={appearance}
            foodsCount={foods.length}
            combosCount={combos.length}
            onBack={() => setMinePage("main")}
            onAppearance={() => setShowAppearance(true)}
            onDiet={() => setMinePage("diet")}
            onWeight={() => setShowWeight(true)}
            onNutrition={() => setShowNutrition(true)}
            onRestore={askRestore}
          />
        )}

        {tab === "mine" && !showWeight && !showNutrition && minePage === "main" && (
          <div className="rise-in space-y-[12px]">
            <header className="flex items-start justify-between gap-3 pt-[2px]">
              <h1 className="text-[32px] font-bold leading-[1.1] tracking-tight">我的</h1>
            </header>

            <section className="flex items-center gap-[14px]" aria-label="个人信息">
              <span className="relative shrink-0">
                <span
                  aria-hidden
                  className="flex h-[62px] w-[62px] items-center justify-center text-[28px] font-semibold"
                  style={{ borderRadius: 20, background: "var(--tile)", color: "var(--tile-ink)" }}
                >
                  M
                </span>
                <span
                  aria-hidden
                  className="absolute -bottom-[4px] -right-[4px] flex h-[24px] w-[24px] items-center justify-center rounded-full text-white"
                  style={{ background: "var(--ink)", border: "2px solid #ffffff" }}
                >
                  <Icon name="pencil" size={12} strokeWidth={2} />
                </span>
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[25px] font-bold leading-[1.2]">
                  你好，
                  {(() => {
                    const h = new Date().getHours();
                    return h >= 5 && h < 11 ? "上午好" : h >= 11 && h < 13 ? "中午好" : h >= 13 && h < 18 ? "下午好" : h >= 18 && h < 23 ? "晚上好" : "夜深了";
                  })()}
                </p>
                <p className="mt-[3px] text-[14px] leading-[1.25] tabular-nums" style={{ color: "var(--dim)" }}>
                  目标 {fmt(goal)} kcal · {data.settings.mealsPerDay === 2 ? "两餐" : "三餐"} · {PREFERENCE_LABEL[data.settings.preference]}
                </p>
              </div>
            </section>

            <section
              className="overflow-hidden rounded-[24px]"
              style={{ boxShadow: "0 10px 30px rgba(160,124,63,0.14)", border: "1px solid rgba(160,124,63,0.14)" }}
              aria-label="本周计划"
            >
              <div
                className="relative overflow-hidden px-[18px] pb-[14px] pt-[14px]"
                style={{ background: "linear-gradient(135deg,#fdf6e3,#f8ecd2)" }}
              >
                <svg aria-hidden className="pointer-events-none absolute -right-[30px] -top-[46px] h-[130px] w-[240px]" viewBox="0 0 240 130" preserveAspectRatio="none">
                  {[14, 30, 46, 62, 78, 94].map((y) => (
                    <path key={y} d={`M-10 ${y} C 60 ${y - 16}, 140 ${y + 16}, 250 ${y - 10}`} fill="none" stroke="rgba(160,124,63,0.28)" strokeWidth="1" />
                  ))}
                </svg>
                <div className="relative flex items-center gap-[8px]">
                  <span className="text-[16.5px] font-bold" style={{ color: "#5c4a26" }}>本周计划</span>
                  <span
                    className="rounded-full px-[9px] py-[1px] text-[12px] font-bold leading-[1.35] tabular-nums text-white"
                    style={{ background: "#6b5636" }}
                  >
                    {plannedDays} / 7
                  </span>
                  <button
                    type="button"
                    aria-label="查看一周计划"
                    onClick={() => setTab("week")}
                    className="ml-auto flex items-center gap-[2px] text-[13.5px] font-medium"
                    style={{ color: "#8a7a5c", minHeight: 24 }}
                  >
                    查看一周
                    <Icon name="chevron" size={14} />
                  </button>
                </div>
                <p className="relative mt-[4px] text-[27px] font-bold leading-[1.25]" style={{ color: "#4a3d22" }}>
                  {plannedDays > 0 ? `${plannedDays} 天已安排` : "还没有安排"}
                </p>
                <p className="relative mt-[3px] text-[13.5px] leading-[1.3] tabular-nums" style={{ color: "#8a7a5c" }}>
                  {weekDays.length > 0
                    ? `日均 ${fmt(weekAvg)} kcal · 蛋白达标 ${proteinDays} 天`
                    : "生成一周菜单后，这里会显示安排进度"}
                </p>
              </div>
              <button
                type="button"
                aria-label={weight.current ? `体重记录，当前 ${fmtKg(weight.current.weightKg)} 公斤，查看体重趋势` : "体重记录，未记录，开始记录体重"}
                onClick={() => setShowWeight(true)}
                className="flex w-full items-center gap-[12px] bg-white px-[18px] text-left"
                style={{ minHeight: 54 }}
              >
                <span style={{ color: "var(--gold)" }}>
                  <Icon name="target" size={22} strokeWidth={1.6} />
                </span>
                <span className="flex-1 text-[16.5px] font-medium">体重记录</span>
                <span className="shrink-0 text-[14px] tabular-nums" style={{ color: "var(--dim)" }}>
                  {weight.current
                    ? `${fmtKg(weight.current.weightKg)} kg · ${
                        weight.goalDiff !== null
                          ? weight.goalDiff > 0
                            ? `距目标 ${fmtKg(weight.goalDiff)}`
                            : "已达目标"
                          : "未设目标"
                      }`
                    : "未记录 · 开始记录"}
                </span>
                <span style={{ color: "#c7c7cc" }}><Icon name="chevron" size={16} /></span>
              </button>
            </section>

            <div className="grid grid-cols-2 gap-[12px]">
              <button
                type="button"
                aria-label={`我的套餐，${combos.length}套，去食物库查看`}
                onClick={() => { setLibView("combos"); setTab("library"); }}
                className="group-card px-[16px] py-[13px] text-left"
                style={{ minHeight: 92, borderRadius: 22 }}
              >
                <span className="flex items-center justify-between">
                  <span className="text-[16.5px] font-bold">我的套餐</span>
                  <span style={{ color: "#c7c7cc" }}><Icon name="chevron" size={16} /></span>
                </span>
                <span className="mt-[12px] flex items-end justify-between">
                  <Icon name="cloche" size={30} strokeWidth={1.4} />
                  <span className="text-[13.5px] tabular-nums" style={{ color: "var(--dim)" }}>{combos.length} 套</span>
                </span>
              </button>
              <button
                type="button"
                aria-label={`外观，当前${APPEARANCE_LABEL[appearance]}，点按选择主题`}
                onClick={() => setShowAppearance(true)}
                className="group-card px-[16px] py-[13px] text-left"
                style={{ minHeight: 92, borderRadius: 22 }}
              >
                <span className="flex items-center justify-between">
                  <span className="text-[16.5px] font-bold">外观</span>
                  <span style={{ color: "#c7c7cc" }}><Icon name="chevron" size={16} /></span>
                </span>
                <span className="mt-[12px] flex items-end justify-between">
                  <span className="flex items-center">
                    <Icon name="palette" size={28} strokeWidth={1.4} />
                    <span aria-hidden className="ml-[10px] flex">
                      <span className="h-[22px] w-[22px] rounded-full" style={{ background: "#1d1d1f", border: "2px solid #f5f5f7" }} />
                      <span className="-ml-[9px] h-[22px] w-[22px] rounded-full" style={{ background: "#a8ddd8", border: "2px solid #f5f5f7" }} />
                      <span className="-ml-[9px] h-[22px] w-[22px] rounded-full" style={{ background: "#f5c6d4", border: "2px solid #f5f5f7" }} />
                    </span>
                  </span>
                  <span className="text-[13.5px]" style={{ color: "var(--dim)" }}>{APPEARANCE_LABEL[appearance]}</span>
                </span>
              </button>
            </div>

            <section className="group-card overflow-hidden" style={{ borderRadius: 22 }} aria-label="饮食设置、帮助与反馈、设置与营养依据">
              <MineRow icon="utensils" label="饮食设置" ariaLabel="饮食设置" onClick={() => setMinePage("diet")} />
              <MineRow icon="help" label="帮助与反馈" ariaLabel="帮助与反馈" onClick={() => setMinePage("help")} />
              <MineRow icon="gear" label="设置" ariaLabel="设置" onClick={() => setMinePage("settings")} />
              <MineRow
                icon="book"
                label="营养依据"
                last
                ariaLabel={`营养依据，${foods.length}种食材、${combos.length}套套餐与搭配算法来源，点按查看`}
                onClick={() => setShowNutrition(true)}
              />
            </section>
          </div>
        )}
      </main>

      {/* bottom nav: small, thin, light-gray glass */}
      <nav aria-label="主导航" className="pb-safe fixed inset-x-0 bottom-0 z-30 flex justify-center px-[28px]">
        <div
          className="mb-[12px] flex w-full items-stretch justify-between rounded-full px-[6px] py-[6px]"
          style={{
            height: 52,
            maxWidth: 430,
            background: "rgba(242,242,247,0.72)",
            WebkitBackdropFilter: "blur(20px) saturate(1.6)",
            backdropFilter: "blur(20px) saturate(1.6)",
            border: "1px solid rgba(255,255,255,0.75)",
            boxShadow: "0 8px 28px rgba(31,38,60,0.13), inset 0 1px 0 rgba(255,255,255,0.85)",
          }}
        >
          {navItems.map((item) => {
            const active = tab === item.tab;
            return (
              <button
                key={item.tab}
                type="button"
                aria-label={item.label}
                aria-current={active ? "page" : undefined}
                onClick={() => { setShowWeight(false); setShowNutrition(false); setMinePage("main"); if (item.tab === "draw" && tab !== "draw") setDrawType(mealTypeByTime()); setTab(item.tab); }}
                className="flex flex-1 items-center justify-center transition-colors"
                style={{
                  minHeight: 40,
                  color: active ? "var(--ink)" : "#8e8e93",
                }}
              >
                <span
                  className="flex flex-col items-center justify-center gap-[2px] rounded-full"
                  style={{
                    width: 54,
                    height: 40,
                    background: active ? "rgba(120,120,128,0.16)" : "transparent",
                  }}
                >
                  <Icon name={item.icon} size={20} strokeWidth={active ? 1.8 : 1.5} />
                  <span className="text-[9.5px] leading-none" style={{ fontWeight: active ? 600 : 400 }}>
                    {item.label}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {showExport && (
        <Sheet
          title="导出一周"
          dirty={false}
          saving={exportBusy}
          saveLabel="保存"
          onSave={() => void saveExportImages(exportImages)}
          onClose={closeExport}
        >
          <div className="space-y-[18px] pb-[6px]">
            <p className="text-[13px] leading-relaxed" style={{ color: "var(--dim)" }}>
              图1是一周海报，早中晚每餐食材克数都在；图2是本周买菜清单，同一张图里按类买齐（全周合并克数）和按天备菜（每天按类明细）一起展示。点右上角「保存」一次保存两张，也可以长按图片保存到相册。
            </p>
            {exportBusy && exportImages.length === 0 ? (
              <p className="py-[36px] text-center text-[14px]" style={{ color: "var(--dim)" }}>正在生成图片…</p>
            ) : (
              exportImages.map((img) => (
                <section key={img.kind} aria-label={img.label}>
                  <div className="mb-[8px] flex items-center justify-between gap-3">
                    <h3 className="text-[15px] font-bold leading-[1.3]">{img.label}</h3>
                    <button
                      type="button"
                      aria-label={`保存${img.label}`}
                      onClick={() => void saveExportImages([img])}
                      className="flex shrink-0 items-center gap-[5px] rounded-full px-[13px] text-[13px] font-semibold"
                      style={{ minHeight: 34, height: 34, background: "rgba(120,120,128,0.12)" }}
                    >
                      <Icon name="share" size={15} strokeWidth={1.7} />
                      保存这张
                    </button>
                  </div>
                  <img
                    src={img.url}
                    alt={img.kind === "poster" ? "一周减脂餐海报预览，含每天早中晚食材与克数" : "本周买菜清单预览，按类买齐与按天备菜同图展示"}
                    className="w-full rounded-[18px]"
                    style={{ boxShadow: "0 8px 28px rgba(31,38,60,0.14)", border: "1px solid rgba(0,0,0,0.06)" }}
                  />
                </section>
              ))
            )}
          </div>
        </Sheet>
      )}

      {toast && (
        <div role="status" className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-6">
          <p
            className="rounded-full px-5 py-2.5 text-center text-[13px] font-medium text-white"
            style={{ background: "rgba(29,29,31,0.92)", boxShadow: "0 10px 24px rgba(0,0,0,0.22)" }}
          >
            {toast}
          </p>
        </div>
      )}

      {confirm && (
        <div
          className="pb-safe fixed inset-0 z-50 flex items-end justify-center bg-black/30 px-4"
          role="dialog"
          aria-modal="true"
          aria-label={confirm.title}
          onClick={(e) => { if (e.target === e.currentTarget) setConfirm(null); }}
        >
          <div className="rise-in mb-8 w-full max-w-[400px] rounded-[24px] bg-white p-5" style={{ boxShadow: "0 20px 50px rgba(0,0,0,0.2)" }}>
            <h2 className="text-[17px] font-bold leading-[1.3]">{confirm.title}</h2>
            <p className="mt-2 text-[14px] leading-relaxed" style={{ color: "#6e6e73" }}>{confirm.body}</p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setConfirm(null)}
                className="rounded-full py-3 font-semibold"
                style={{ minHeight: 50, background: "rgba(120,120,128,0.12)" }}
              >
                先不
              </button>
              <button
                type="button"
                onClick={() => {
                  const run = confirm.run;
                  setConfirm(null);
                  run();
                }}
                className="rounded-full bg-[var(--ink)] py-3 font-semibold text-white"
                style={{ minHeight: 50 }}
              >
                {confirm.action}
              </button>
            </div>
          </div>
        </div>
      )}

      {mineSetting && (
        <MineSettingSheet
          key={mineSetting}
          kind={mineSetting}
          initial={data.settings}
          onClose={() => setMineSetting(null)}
          onSave={async (settings) => {
            try {
              await saveSettings.mutateAsync(settings);
            } catch {
              return false;
            }
            setDraft(settings);
            return true;
          }}
        />
      )}

      {showAppearance && (
        <AppearanceSheet
          current={appearance}
          dirty={appearanceDraft !== null && appearanceDraft !== data.appearance}
          saving={setAppearance.isPending}
          onSelect={setAppearanceDraft}
          onDone={async () => {
            if (appearanceDraft !== null && appearanceDraft !== data.appearance) {
              try {
                await setAppearance.mutateAsync(appearanceDraft);
              } catch {
                return;
              }
            }
            setAppearanceDraft(null);
            setShowAppearance(false);
          }}
          onClose={() => {
            setAppearanceDraft(null);
            setShowAppearance(false);
          }}
        />
      )}

      {showCalorie && (
        <CalorieSheet
          initial={data.settings}
          onClose={() => setShowCalorie(false)}
          onSave={async (settings) => {
            const r = await generateWeek.mutateAsync(settings);
            if (r.week) setDraft(settings);
            return Boolean(r.week);
          }}
        />
      )}

      {recipeDetail && (
        <RecipeDetailSheet
          key={recipeDetail.id}
          recipe={recipeDetail}
          imageOverride={recipeDetailCombo ? comboImageSrc(recipeDetailCombo, recipes) : undefined}
          inCombos={recipeDetailCombo !== null || recipeInCombos(recipeDetail)}
          busy={applyRecipe.isPending || favoriteRecipe.isPending || applyCombo.isPending || deleteSystemRecipe.isPending || deleteCombo.isPending}
          deleteLabel={recipeDetailCombo ? "删除这道我的食谱" : "删除这道系统食谱"}
          onClose={() => setRecipeDetailId(null)}
          onApplyToday={() => {
            if (recipeDetailCombo) {
              setRecipeDetailId(null);
              applyCombo.mutate({ id: recipeDetailCombo.id, target: "today" });
            } else {
              applyRecipe.mutate({ recipeId: recipeDetail.id, target: "today" });
            }
          }}
          onFavorite={recipeDetailCombo ? null : () => favoriteRecipe.mutate(recipeDetail.id)}
          onGoCombos={() => {
            setRecipeDetailId(null);
            setLibView("combos");
            setTab("library");
          }}
          onDelete={
            recipeDetailCombo
              ? () => {
                  const combo = recipeDetailCombo;
                  setRecipeDetailId(null);
                  setConfirm({
                    title: `删除我的食谱「${combo.name}」？`,
                    body: "这是你自己添加的，删了就没了，也不再参与今日、一周和抽一顿。已排进一周/今日的会按剩下的套餐重新安排，没有可换的就空着。",
                    action: "删除",
                    run: () => deleteCombo.mutate(combo.id),
                  });
                }
              : () => {
                  const recipe = recipeDetail;
                  setRecipeDetailId(null);
                  setConfirm({
                    title: `删除系统食谱「${recipe.name}」？`,
                    body: "删了不会再回来，对应系统套餐一起删，也不再参与生成和冰箱推荐。你自己收藏/自建的套餐不动。想找回在食谱页「去除 / 恢复系统食谱」里恢复。已排进一周/今日的会按剩下的套餐重新安排，没有可换的就空着。",
                    action: "删除",
                    run: () => deleteSystemRecipe.mutate(recipe.id),
                  });
                }
          }
        />
      )}

      {showImportSheet && (
        <ImportSystemSheet
          systemImport={systemImport}
          busy={importSystem.isPending}
          onClose={() => setShowImportSheet(false)}
          onImport={(args) => importSystem.mutate(args)}
          onCustomAdd={openCustomAdd}
        />
      )}

      {systemSheet && (
        <SystemContentSheet
          key={systemSheet}
          kind={systemSheet}
          systemCount={
            systemSheet === "recipes"
              ? recipes.length
              : combos.filter((c) => c.isPreset).length
          }
          removed={
            systemSheet === "recipes"
              ? removedRecipes.map((r: RemovedRecipe) => ({
                  key: r.id,
                  name: r.name,
                  mealType: r.mealType,
                }))
              : removedCombos.map((c: RemovedCombo) => ({
                  key: `${c.mealType}:${c.name}`,
                  name: c.name,
                  mealType: c.mealType,
                  sub: c.source,
                }))
          }
          busy={
            removeAllSystemRecipes.isPending ||
            removeAllSystemCombos.isPending ||
            restoreSystemRecipe.isPending ||
            restoreSystemCombo.isPending ||
            restoreAllSystemContent.isPending
          }
          onClose={() => setSystemSheet(null)}
          onRemoveAll={() =>
            systemSheet === "recipes"
              ? removeAllSystemRecipes.mutate()
              : removeAllSystemCombos.mutate()
          }
          onRestoreOne={(item) =>
            systemSheet === "recipes"
              ? restoreSystemRecipe.mutate(item.key)
              : restoreSystemCombo.mutate({ name: item.name, mealType: item.mealType })
          }
          onRestoreAll={() => restoreAllSystemContent.mutate(systemSheet)}
        />
      )}

      {foodDetail && (
        <FoodDetailSheet
          key={foodDetail.id}
          food={foodDetail}
          foods={foods}
          combos={combos}
          recipes={recipes}
          onOpenRecipe={(recipe) => {
            setFoodDetailId(null);
            setRecipeDetailId(recipe.id);
          }}
          busy={
            setPreference.isPending ||
            updateFood.isPending ||
            addFoodToToday.isPending ||
            replaceFoodInToday.isPending ||
            addFoodToCombo.isPending ||
            createComboFromFood.isPending ||
            toggleFood.isPending
          }
          onClose={() => setFoodDetailId(null)}
          onPreference={(preference) => setPreference.mutate({ id: foodDetail.id, preference })}
          onToggle={() => toggleFood.mutate({ id: foodDetail.id, enabled: !foodDetail.enabled })}
          onUpdate={(args) => updateFood.mutateAsync({ id: foodDetail.id, ...args })}
          onAddToToday={() => addFoodToToday.mutate(foodDetail.id)}
          onReplace={(toFoodId) => replaceFoodInToday.mutate({ fromFoodId: foodDetail.id, toFoodId })}
          onAddToCombo={(comboId) => addFoodToCombo.mutate({ foodId: foodDetail.id, comboId })}
          onCreateCombo={() => createComboFromFood.mutate(foodDetail)}
          onNotice={showToast}
          onDelete={() => {
            setFoodDetailId(null);
            setConfirm({
              title: `删除「${foodDetail.name}」？`,
              body: "删除后它不会再出现在随机餐单里，默认食物可以用「恢复默认食物库」找回。",
              action: "删除",
              run: () => deleteFood.mutate(foodDetail.id),
            });
          }}
        />
      )}

      {showComboSheet && (
        <ComboSheet
          foods={foods}
          initial={editingCombo}
          onClose={() => setShowComboSheet(false)}
          onSave={async (args) => {
            await saveCombo.mutateAsync(args);
            setShowComboSheet(false);
          }}
          onImportTable={async (drafts) => {
            const r = await importCombos.mutateAsync(drafts);
            if (r.ok) {
              setShowComboSheet(false);
              setLibView("combos");
              setTab("library");
            }
            return r;
          }}
          onError={onError}
        />
      )}

      {showAdd && (
        <AddFoodSheet
          onClose={() => setShowAdd(false)}
          onDone={(msg) => {
            setShowAdd(false);
            invalidate();
            showToast(msg);
          }}
          onError={onError}
        />
      )}

      {weightSheet && (
        <WeightSheet
          key={weightSheet.mode === "edit" ? `edit-${weightSheet.record.id}` : weightSheet.mode}
          mode={weightSheet.mode}
          record={weightSheet.mode === "edit" ? weightSheet.record : null}
          currentKg={weight.current?.weightKg ?? null}
          goalKg={data.weight.goalKg}
          todayKey={info.date}
          onClose={() => setWeightSheet(null)}
          onSaveRecord={async (args) => {
            const r = await saveWeight.mutateAsync(args);
            if (r.ok) {
              setWeightSheet(null);
              showToast(
                args.id !== null
                  ? "体重记录已更新"
                  : r.overwritten
                    ? "已覆盖这一天的记录"
                    : "体重已记录",
              );
            }
            return r;
          }}
          onDeleteRecord={(id) => {
            setWeightSheet(null);
            deleteWeight.mutate(id);
          }}
          onSaveGoal={async (goalKg) => {
            await setWeightGoal.mutateAsync(goalKg);
            setWeightSheet(null);
          }}
          onError={onError}
        />
      )}
    </div>
  );
}

// ---------- 体重记录 ----------
// ---------- 营养依据（报告全展示四页） ----------
// 数据来自调研报告（《中国居民膳食指南（2022）》+《中国食物成分表》
// 第6版代表值交叉核对）：食材与套餐直接读当前食物库/预置套餐，
// 数值为每100g估算。入口在「我的」。
const FOOD_NOTES: Record<string, string> = {
  "糙米饭": "全谷，纤维高于白米",
  "白米饭": "易得，控量",
  "藜麦饭": "蛋白较高",
  "燕麦片（干）": "可溶纤维 β-葡聚糖",
  "全麦面包": "看配料全麦粉靠前",
  "全麦馒头": "中国常见",
  "荞麦面（熟）": "低 GI 倾向",
  "玉米": "整根饱腹，可食部熟重（不含棒芯）",
  "红薯": "钾与纤维",
  "紫薯": "花青素",
  "土豆": "饱腹指数高，勿油炸",
  "杂粮粥": "豆谷混合多样",
  "鸡胸肉": "低脂高蛋白，按生重称量（熟后约缩水三成）",
  "鸡腿肉（去皮）": "去皮降脂",
  "瘦牛肉": "铁锌 B12",
  "瘦猪肉": "选里脊",
  "羊肉（瘦）": "控频",
  "鸡蛋": "全蛋不弃黄",
  "虾仁": "低脂",
  "三文鱼": "EPA/DHA，每周吃鱼",
  "鳕鱼": "低脂鱼",
  "鲈鱼": "中国常见淡水鱼",
  "金枪鱼（水浸）": "罐头看钠",
  "老豆腐": "钙与植物蛋白，按成品重",
  "嫩豆腐": "水分多，蛋白低于老豆腐，按成品重",
  "豆干": "看钠",
  "腐竹（干）": "按干重称量，泡发后约3倍重；高能量，控量",
  "毛豆": "蛋白 + 纤维",
  "天贝": "发酵大豆",
  "牛奶": "补钙",
  "无糖酸奶": "看配料无糖",
  "希腊酸奶（无糖）": "高蛋白",
  "奶酪": "高能量小份",
  "蛋白粉（乳清）": "补充非必需",
  "燕麦奶（无糖）": "蛋白低",
  "西兰花": "深色蔬菜",
  "菠菜": "叶酸铁，焯水",
  "生菜": "低能量密度",
  "番茄": "番茄红素",
  "胡萝卜": "β-胡萝卜素配油脂",
  "彩椒": "维 C",
  "菌菇（香菇鲜）": "鲜味减盐",
  "油菜": "补钙",
  "冬瓜": "极低能量",
  "茄子": "吸油，蒸烤",
  "四季豆": "须熟透",
  "木耳（水发）": "纤维",
  "海带（鲜）": "碘，甲状腺注意",
  "苹果": "整果非果汁",
  "香蕉": "钾，运动前后",
  "橙子": "维 C",
  "草莓": "低能量",
  "猕猴桃": "维 C 纤维",
  "葡萄": "控量",
  "西瓜": "水分高控量",
  "柚子": "药物相互作用注意",
  "牛油果": "单不饱和脂肪小份",
  "核桃": "去壳称量，大豆坚果总量 25–35g/天内",
  "杏仁": "小份",
  "奇亚籽": "泡发",
  "亚麻籽": "磨碎",
  "橄榄油": "油 25–30g/天",
  "鹰嘴豆（熟）": "蛋白纤维",
  "红豆（熟）": "杂豆",
  "南瓜": "主食不是蔬菜，配了减米饭",
  "包菜": "家常高频，耐放",
  "圣女果": "加餐果蔬，整颗吃",
  "千张（豆皮）": "豆皮卷蔬菜，看钠与脂肪，按成品重",
};

const NUTRITION_SOURCES: { label: string; url: string }[] = [
  {
    label: "《中国居民膳食指南（2022）》核心准则 · 北京市卫健委",
    url: "https://wjw.beijing.gov.cn/xwzx_20031/xwfb/202610/t20261021_4913349.html",
  },
  {
    label: "膳食指南八准则 · 北京市卫健委",
    url: "https://wjw.beijing.gov.cn/bmfw_20143/jkzs/jksh/202205/t20220511_2706911.html",
  },
  {
    label: "食物热量表（《中国食物成分表》第6版代表值）",
    url: "https://ico5.net/chareliang/",
  },
  {
    label: "食材营养表交叉核对（itingyu）",
    url: "https://itingyu.github.io/notes/life/life-kitchen/kitchen-10-nutrition/",
  },
  {
    label: "高蛋白高纤维低能量密度综述（ScienceInsights）",
    url: "https://scienceinsights.org/what-are-the-best-foods-for-weight-loss/",
  },
];

const NUTRITION_RULES: [string, string][] = [
  ["餐盘结构", "固定公式：优质碳水 + 优质蛋白 + 膳食纤维，211（蔬菜:肉:主食=2:1:1）。早餐蛋白15–25g+低GI碳水1份+蔬果100–200g；午餐蛋白1掌心+低GI碳水1拳头+蔬菜2拳头；晚餐易消化蛋白50–100g+少量低纤维碳水+高水分蔬菜200g；加餐选1种。成品菜算蛋白一道菜不拆，另配主食和蔬菜；午晚餐蛋白以肉鱼虾为主，鸡蛋豆腐不能单独当一餐蛋白"],
  ["能量分配", "默认1600kcal按3:4:3（480/640/480），按目标等比缩放主食与蛋白，不砍蔬菜"],
  ["宏量校验", "蛋白20–30%、脂肪20–30%、碳水40–55%、纤维≥25g/天；蛋白下限不足加瘦蛋白/豆奶，不用坚果凑"],
  ["多样性", "每餐3样一天9种、一周≥25种，同食物≤2次（余量优先放宽到3次），蛋白来源≥5类、深色蔬菜≥一半、鱼每周2次"],
  ["血糖负荷", "全谷杂豆薯优先，整果不榨汁，碳水与蛋白/纤维/蔬菜同餐，进食顺序蔬菜→蛋白→主食"],
  ["饱腹感", "低能量密度优先（蔬菜/水果/薯类/豆类/低脂蛋白），坚果10–20g、油25–30g小份，不用来凑热量"],
  ["微量互补", "维C果蔬 + 植物铁（菠菜/豆类）助吸收、胡萝卜素配少量油脂、奶/豆干/油菜补钙、鱼补EPA/DHA与维D"],
  ["约束兜底", "忌口/不爱吃/买不到硬排除、爱吃加权，豆不叠豆、凉拌至多1样、毛豆不作唯一主蛋白，凑不齐明确提示缺类"],
  ["三库定版", "食材库165种、食谱库439道减脂成品菜（只午餐/晚餐食材搭配，汤类、焖菜都在晚餐）全部拼成套餐，加上早餐/加餐共519套（早65·午233·晚206·加15），定版固定。套餐按减脂公式图固定搭配不随机拼凑：早餐蛋白15–25g+低GI碳水1份+瓜果100–200g（不用生菜菠菜），午餐一掌心肉+一拳头碳水+两拳头蔬菜，晚餐易消化肉50–100g+少量碳水+高水分蔬菜200g，加餐选1种；成品菜不拆，无肉菜补一份肉鱼虾顿顿有肉，每套三种菜名显示，第三样蔬菜写做法菜名（清炒白菜、蒜蓉西兰花、水煮生菜、凉拌菠菜）；汤52道、炒饭拌饭22道、一锅焖菜40道一个菜就够，只写菜本身不硬拼；食谱只给菜名、食材搭配与营养，不带做法；任一食材不在库或未启用，整道/整套不推荐"],
  ["避坑校验", "土豆/玉米/南瓜/山药算主食不叠米饭，晚餐不无主食（低碳偏好除外），酱料克数封顶且不作一餐组成，即食鸡胸/蛋白棒/代餐/蛋白粉不替代正餐，蔬菜不全生冷，整套推荐先过这道校验"],
  ["中国适配", "米面馒头粥、豆腐豆浆、淡水鱼与时令菜优先；蒸煮炖凉拌优先，少油炸腌制加工肉，盐≤5g，酱油蚝油计入钠"],
  ["安全边界", "热量不低于基础代谢与医嘱下限；孕妇、未成年、糖尿病/肾病/痛风/甲状腺等特殊人群需专业指导"],
];

/** 默认库只分四区、区内细分：主食23（米饭/薯芋/玉米/面条/面点/杂豆/魔芋）/
 * 蛋白质52（禽畜肉/鱼类/虾贝/蛋奶/豆制品/水煮豆）/
 * 蔬菜70（叶菜/瓜类/茄果/花叶菜/根茎/鲜菌/豆菜/水果）/ 坚果10，共155种。 */

/** 抖音/小红书热门门派（social-nutrition.md 结构提炼）：适合谁、风险在哪，
 * 以及本 App 采纳哪一派。只提炼结构，不抄博主文案。 */
const DIET_SCHOOLS: [string, string, string][] = [
  ["211 餐盘派", "蔬菜2拳/半盘、主食1拳、蛋白1掌", "讨论度最高，不想称重就用它；注意蔬菜别偏少、深色菜占一半"],
  ["万能公式派", "优质碳水+优质蛋白+维生素+膳食纤维", "每餐约350–400kcal的常见搭法，本 App 套餐固定公式就是它的展开版"],
  ["高蛋白派", "鸡胸/虾/鱼/瘦牛/蛋/豆腐，蛋白1.2–1.6g/kg", "保肌肉、饱腹强；别只吃鸡胸，蔬菜水果奶豆不砍，肾脏疾病人群不适用"],
  ["生活化家常派", "日常菜减油减盐、超市选食材、拒绝代餐自虐", "最易长期坚持，与膳食指南一致性最高，本 App 默认这一派"],
  ["懒人一锅蒸/备餐派", "一锅蒸、微波一锅出、一周备餐", "省时省钱；同食材别连吃多天，冷藏不超过3天，蔬菜每天换"],
  ["轻食沙拉派", "鸡胸+西兰花+红薯+圣女果", "清爽但酱料热量高、只吃生冷主食易不足，外卖轻食不宜天天吃"],
];

const DIET_PITFALLS: string[] = [
  "「掉秤神器/刮油/清肠」无科学依据，单一食物代餐、断碳、生酮、只吃沙拉都与指南冲突——算法不采纳",
  "明星极低热量、液断、碳循环不进默认算法：只取博主的搭配结构，不取极端量；生菜三明治这类要补上主食才算一餐",
  "土豆/玉米/南瓜/山药是主食不是蔬菜，配了就自动扣掉米饭，不叠两份主食",
  "沙拉酱、咖喱块、火锅蘸料热量与钠都高：酱料克数封顶，不作一餐的组成部分推荐",
  "即食鸡胸、蛋白棒钠与添加剂偏高，蛋白粉/代餐不能替代正餐结构，午晚餐不整套推荐",
  "一周同食材备餐多样性不足：每餐3样一天9种、一周≥25种，同食材一周≤3次（余量优先上限），蔬菜轮换",
  "晚餐不无主食（你选低碳偏好才放宽），单餐蛋白不叠豆+豆，蔬菜不全是生冷轻食样",
];

/** 20 位博主深挖（2026-12-27 公开核实，均>10万粉）：粉丝量为公开页面/
 * 媒体报道时点值，会变动。只提炼结构不抄文案，极端量不进默认算法。 */
const DOUYIN_BLOGGERS: [string, string, string][] = [
  ["厚皮橙", "723.6万", "中式家常 · 电饭煲一锅、燕麦鸡蛋碗"],
  ["明星营养师修贤", "622万", "生活化高蛋白 · 卤牛腱、大青虾"],
  ["营养师方可", "292万", "外卖/体重管理 · 500kcal外卖公式"],
  ["营养师顾中一", "82.6万", "注册营养师科普 · 均衡餐盘、食物多样性"],
  ["大倩儿（已瘦100斤）", "55.8万", "实用主义家常 · 解馋减脂家常菜"],
  ["牛魔王家的食谱", "43.8万", "一日三餐/卤味 · 卤牛肉卤鸭+蔬菜+粗粮"],
  ["陈笑笑", "29.5万", "低卡复刻 · 脆皮鸡排等低卡解馋菜"],
  ["老默健身（健身餐）", "23.9万", "健身餐 · 番茄炒蛋盖面等家常健身餐"],
  ["YY自律备餐", "13.3万", "一周备餐 · 糙米杂豆饭+白卤鸡腿"],
  ["倩倩轻食日记", "10.6万", "一人食轻食 · 生菜牛肉拌饭、黄瓜虾仁鸡蛋拌饭"],
];
const XIAOHONGSHU_BLOGGERS: [string, string, string][] = [
  ["帕梅拉Pamela Reif", "1200万+", "健身+健康吃 · 高蛋白、燕麦碗"],
  ["尹正", "169万", "焖菜 · 蔬菜+蛋白焖菜、少油、原型食物"],
  ["荣小芸", "165万", "跟练+饮食 · 居家跟练配均衡餐"],
  ["Jo姐-growwithjo", "107万", "低冲击燃脂 · 踏步+均衡饮食"],
  ["Keep", "52万", "热量管理 · 高蛋白、低卡点单"],
  ["地中海饮食法日记", "45万", "地中海 · 鱼+橄榄油+全谷+彩色蔬菜"],
  ["王邦妮", "22万", "女性高蛋白 · 每餐加蛋奶鱼虾"],
  ["五十以上买不起", "16.1万", "平价低卡 · 低价低卡图文餐"],
  ["是春天呐", "13.1万", "极简减脂餐 · 极简摆盘、公式餐"],
  ["油焖蒜", "13.5万", "家常美味 · 爱吃怕胖、家常减油"],
];
const BLOGGER_CONSENSUS: string[] = [
  "结构共识：211（一拳主食、一掌蛋白、两拳菜）；焖、蒸、拌优先于水煮，好吃才坚持得久",
  "食谱库439道成品菜（只午餐/晚餐食材搭配，汤类、焖菜都在晚餐）全部拼成套餐，加上早餐/加餐共519套（早65·午233·晚206·加15，每套固定公式碳水+肉蛋白成品菜+另配蔬菜，211克数，早餐瓜果不用生菜菠菜），食材缺失或未启用的食谱/套餐不推荐",
  "备餐派与余量优先契合：同蛋白可连2天、蔬菜每天换、冷藏不超过3天",
  "警示：明星极低热量/液断/碳循环不进默认算法，只取结构不取极端量",
];

function NutritionPage({
  foods,
  combos,
  recipes,
  calorieGoal,
  page,
  onPage,
  onBack,
  onFood,
}: {
  foods: Food[];
  combos: Combo[];
  recipes: Recipe[];
  calorieGoal: number;
  page: number;
  onPage: (page: number) => void;
  onBack: () => void;
  onFood: (foodId: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [closedGroups, setClosedGroups] = useState<Set<string>>(new Set());
  const touchX = useRef<number | null>(null);
  const touchY = useRef<number | null>(null);
  const presets = combos.filter((c) => c.isPreset);
  const shownCombos = presets.length > 0 ? presets : combos;
  const mealCounts = {
    breakfast: shownCombos.filter((c) => c.mealType === "breakfast").length,
    lunch: shownCombos.filter((c) => c.mealType === "lunch").length,
    dinner: shownCombos.filter((c) => c.mealType === "dinner").length,
    snack: shownCombos.filter((c) => c.mealType === "snack").length,
  };
  const titles = [
    "营养依据",
    `食材库 ${foods.length}种`,
    `减脂套餐 ${shownCombos.length}套`,
    "搭配算法与来源",
  ];
  const subs = [
    "报告全展示 · 1/4 总览与指南",
    "2/4 四区列表 · 点区域展开/收起",
    `3/4 早${mealCounts.breakfast} · 午${mealCounts.lunch} · 晚${mealCounts.dinner} · 加${mealCounts.snack} · 营养由食材表算`,
    "4/4 科学规则 · 不是盲目随机",
  ];
  const q = query.trim();
  const groups = groupFoods(foods.filter((f) => q === "" || f.name.includes(q))).map((g) => ({
    name: g.zone,
    foods: g.subgroups.flatMap((sub) => sub.foods),
    subgroups: g.subgroups,
  }));
  const guide: [string, string, string][] = [
    ["谷类", "200–300g", "全谷杂豆50–150"],
    ["薯类", "50–100g", "土豆红薯玉米"],
    ["蔬菜", "≥300g", "深色占一半"],
    ["水果", "200–350g", "整果不榨汁"],
    ["鱼禽肉蛋", "120–200g", "轮换来源"],
    ["奶", "≥300ml", "或等量奶制品"],
    ["大豆坚果", "25–35g", "总量控制"],
    ["油 / 盐", "25–30g / ≤5g", "酱油计入钠"],
  ];
  const macros: [string, number, string][] = [
    ["蛋白 20–30%", 30, "#2e9e6b"],
    ["脂肪 20–30%", 30, "#c19a5b"],
    ["碳水 40–55%", 55, "#7d9cc4"],
    ["纤维 ≥25g/天", 85, "#3aa88f"],
  ];
  const principles = [
    "高蛋白 · 高纤维 · 低能量密度 · 少加工",
    "蛋白饱腹与食物热效应较高",
    "纤维与水分增加体积，吃饱不超量",
    "中国适配：米面馒头粥、豆腐豆浆、淡水鱼、时令菜",
  ];
  const sectionTitle = "text-[19px] font-bold leading-[1.3]";

  return (
    <div
      className="rise-in space-y-[14px]"
      onTouchStart={(e) => {
        touchX.current = e.touches[0]?.clientX ?? null;
        touchY.current = e.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(e) => {
        const start = touchX.current;
        const startY = touchY.current;
        const end = e.changedTouches[0]?.clientX;
        const endY = e.changedTouches[0]?.clientY;
        touchX.current = null;
        touchY.current = null;
        if (start === null || end === undefined) return;
        const dx = end - start;
        const dy = startY !== null && endY !== undefined ? Math.abs(endY - startY) : 0;
        if (Math.abs(dx) <= 64 || Math.abs(dx) < dy * 1.5) return;
        if (dx < 0 && page < 3) onPage(page + 1);
        if (dx > 0 && page > 0) onPage(page - 1);
      }}
    >
      <header className="flex items-start gap-[6px] pt-[2px]">
        <button
          type="button"
          aria-label="返回我的"
          onClick={onBack}
          className="-ml-[8px] flex h-[40px] w-[32px] shrink-0 items-center justify-center"
          style={{ minHeight: 40 }}
        >
          <Icon name="back" size={20} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className={`whitespace-nowrap font-bold leading-[1.1] tracking-tight ${(titles[page] ?? "").length > 8 ? "text-[24px]" : "text-[28px]"}`}>{titles[page]}</h1>
          <p className="mt-[2px] text-[12.5px] leading-[1.3]" style={{ color: "var(--dim)" }}>
            {subs[page]}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-[2px] pt-[10px]" role="tablist" aria-label="营养依据分页">
          {titles.map((title, i) => (
            <button
              key={title}
              type="button"
              role="tab"
              aria-selected={page === i}
              aria-label={`第${i + 1}页 ${title}`}
              onClick={() => onPage(i)}
              className="flex h-[28px] w-[22px] items-center justify-center"
              style={{ minHeight: 28 }}
            >
              <span
                aria-hidden
                className="block h-[8px] w-[8px] rounded-full"
                style={{ background: page === i ? "var(--ink)" : "rgba(120,120,128,0.35)" }}
              />
            </button>
          ))}
        </div>
      </header>

      {page === 0 && (
        <>
          <section className="grid grid-cols-4 gap-[8px]" aria-label="报告总览">
            {[
              [`${foods.length}`, "种食材"],
              [`${shownCombos.length}`, "套套餐"],
              ["3", "样/餐"],
              ["≥25", "种/周"],
            ].map(([big, small]) => (
              <div key={small} className="group-card px-[12px] py-[12px]">
                <p className="text-[24px] font-bold leading-none tabular-nums">{big}</p>
                <p className="mt-[5px] text-[12px]" style={{ color: "var(--dim)" }}>{small}</p>
              </div>
            ))}
          </section>

          <section aria-label="膳食指南每日量">
            <h2 className={sectionTitle}>膳食指南（2022）每日量</h2>
            <div className="mt-[10px] grid grid-cols-2 gap-[8px]">
              {guide.map(([name, amount, note]) => (
                <div key={name} className="group-card px-[14px] py-[11px]">
                  <p className="text-[13px]" style={{ color: "var(--dim)" }}>{name}</p>
                  <p className="mt-[2px] text-[19px] font-bold leading-[1.25] tabular-nums">{amount}</p>
                  <p className="text-[12px]" style={{ color: "var(--dim)" }}>{note}</p>
                </div>
              ))}
            </div>
          </section>

          <section aria-label="能量与宏量">
            <h2 className={sectionTitle}>能量与宏量（默认{fmt(calorieGoal)} kcal）</h2>
            <div className="group-card mt-[10px] px-[16px] py-[14px]">
              <p className="text-[20px] font-bold tabular-nums">早 : 午 : 晚 ≈ 3 : 4 : 3</p>
              <p className="mt-[3px] text-[13px] tabular-nums" style={{ color: "var(--dim)" }}>
                {fmt(Math.round(calorieGoal * 0.3))} / {fmt(Math.round(calorieGoal * 0.4))} / {fmt(Math.round(calorieGoal * 0.3))} kcal，按目标等比缩放
              </p>
              <div className="mt-[12px] space-y-[9px]">
                {macros.map(([label, pct, color]) => (
                  <div key={label} className="flex items-center gap-[10px]">
                    <span className="w-[104px] shrink-0 text-[13px] tabular-nums">{label}</span>
                    <span className="h-[8px] min-w-0 flex-1 overflow-hidden rounded-full" style={{ background: "rgba(120,120,128,0.16)" }}>
                      <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: color }} />
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section aria-label="减脂选食原则">
            <h2 className={sectionTitle}>减脂选食原则</h2>
            <ul className="group-card mt-[10px] space-y-[9px] px-[16px] py-[14px]">
              {principles.map((text) => (
                <li key={text} className="flex gap-[9px] text-[14.5px] leading-[1.45]">
                  <span aria-hidden className="mt-[8px] h-[6px] w-[6px] shrink-0 rounded-full" style={{ background: "#2e9e6b" }} />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-label="减脂餐六大门派">
            <h2 className={sectionTitle}>减脂餐六大门派</h2>
            <p className="mt-[3px] text-[13px] leading-[1.55]" style={{ color: "var(--dim)" }}>
              抖音/小红书热门搭配的结构提炼，再和膳食指南对齐。本 App 默认生活化均衡（211 结构），高蛋白/低碳可在设置里切换，只改比例、不改安全底线。
            </p>
            <div className="mt-[10px] space-y-[8px]">
              {DIET_SCHOOLS.map(([name, structure, note]) => (
                <div key={name} className="group-card px-[16px] py-[12px]">
                  <p className="text-[16px] font-bold leading-[1.35]">{name}</p>
                  <p className="mt-[2px] text-[13.5px] leading-[1.5]">{structure}</p>
                  <p className="mt-[1px] text-[13px] leading-[1.55]" style={{ color: "var(--dim)" }}>{note}</p>
                </div>
              ))}
            </div>
          </section>

          <section aria-label="20位博主深挖">
            <h2 className={sectionTitle}>20 位博主深挖</h2>
            <p className="mt-[3px] text-[13px] leading-[1.55]" style={{ color: "var(--dim)" }}>
              抖音、小红书各 10 位（均&gt;10万粉，粉丝量为公开时点值，会变动）。只提炼搭配结构，不抄文案。
            </p>
            {([
              ["抖音 10 位", DOUYIN_BLOGGERS],
              ["小红书 10 位", XIAOHONGSHU_BLOGGERS],
            ] as [string, [string, string, string][]][]).map(([title, list]) => (
              <div key={title} className="group-card mt-[10px] px-[16px] py-[6px]">
                <p className="py-[8px] text-[15px] font-bold">{title}</p>
                {list.map(([name, fans, note], i) => (
                  <div
                    key={name}
                    className="flex items-baseline gap-[10px] py-[8px]"
                    style={i === list.length - 1 ? undefined : { borderBottom: "1px solid var(--hairline)" }}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14.5px] font-semibold leading-[1.35]">{name}</span>
                      <span className="block text-[12.5px] leading-[1.45]" style={{ color: "var(--dim)" }}>{note}</span>
                    </span>
                    <span className="shrink-0 text-[13px] tabular-nums" style={{ color: "var(--dim)" }}>{fans}</span>
                  </div>
                ))}
              </div>
            ))}
            <ul className="group-card mt-[10px] space-y-[9px] px-[16px] py-[14px]">
              {BLOGGER_CONSENSUS.map((text) => (
                <li key={text} className="flex gap-[9px] text-[14px] leading-[1.5]">
                  <span aria-hidden className="mt-[8px] h-[6px] w-[6px] shrink-0 rounded-full" style={{ background: "#2e9e6b" }} />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </section>

          <p className="px-[2px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
            数值口径：每100g可食部估算，统一为——主食熟重（燕麦片等干货干重）、肉鱼虾生重去皮、豆制品成品重、坚果去壳、腐竹干重（套餐克数同为干重，泡发后约3倍重）、木耳水发重、海带鲜重；品种部位差异±20%，不作医疗建议。食材详情里标了每种的口径。
          </p>
        </>
      )}

      {page === 1 && (
        <>
          <label className="flex items-center gap-[8px] rounded-full px-[16px]" style={{ background: "rgba(120,120,128,0.12)", minHeight: 44 }}>
            <span style={{ color: "var(--dim)" }}><Icon name="search" size={17} /></span>
            <input
              aria-label="搜索食材"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索食材 · 热量为每100g kcal"
              className="min-w-0 flex-1 bg-transparent text-[14px]"
              style={{ minHeight: 44 }}
            />
            {query !== "" && (
              <button
                type="button"
                aria-label="清除搜索"
                onClick={() => setQuery("")}
                className="shrink-0 text-[13px]"
                style={{ color: "var(--dim)", minHeight: 36 }}
              >
                清除
              </button>
            )}
          </label>
          <p className="px-[2px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
            默认库只分四区、区内细分：主食23（米饭/薯芋/玉米/面条/面点/杂豆/魔芋）· 蛋白质55（禽畜肉/鱼类/虾贝/蛋奶/豆制品/水煮豆）· 蔬菜76（叶菜/瓜类/茄果/花叶菜/根茎/鲜菌/豆菜/水果）· 坚果11，共165种。你增删食材后数量会变。
          </p>
          {groups.length === 0 && (
            <p className="py-[28px] text-center text-[14px]" style={{ color: "var(--dim)" }}>
              没找到「{q}」，换个名字试试
            </p>
          )}
          {groups.map((group) => {
            const open = q !== "" || !closedGroups.has(group.name);
            return (
              <section key={group.name} aria-label={`${group.name} ${group.foods.length}种`}>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-label={`${group.name} ${group.foods.length}种，${open ? "收起" : "展开"}`}
                  onClick={() =>
                    setClosedGroups((prev) => {
                      const next = new Set(prev);
                      if (next.has(group.name)) next.delete(group.name);
                      else next.add(group.name);
                      return next;
                    })
                  }
                  className="flex w-full items-center gap-[8px] text-left"
                  style={{ minHeight: 40 }}
                >
                  <span className="text-[18px] font-bold">{group.name}</span>
                  <span className="text-[14px] tabular-nums" style={{ color: "var(--dim)" }}>{group.foods.length}种</span>
                  <span className="ml-auto"><FoldChevron open={open} /></span>
                </button>
                <Collapse open={open}>
                  <div className="space-y-[10px] pb-[4px] pt-[2px]">
                    {group.subgroups.map((sub) => (
                      <div key={sub.name}>
                        {!(group.name === "坚果" && sub.name === "坚果") && (
                          <p className="mb-[5px] flex items-baseline gap-[6px]">
                            <span className="text-[13px] font-semibold" style={{ color: CATEGORY_STYLE[group.name]?.ink }}>{sub.name}</span>
                            <span className="text-[11.5px] tabular-nums" style={{ color: "var(--dim)" }}>{sub.foods.length}种</span>
                          </p>
                        )}
                        <div className="flex flex-wrap gap-[7px]">
                          {sub.foods.map((food) => (
                            <button
                              key={food.id}
                              type="button"
                              aria-label={`${food.name}，每100克${Math.round(per100(food, food.kcal))}千卡，查看详情`}
                              onClick={() => onFood(food.id)}
                              className="rounded-full px-[12px] text-[13.5px] tabular-nums"
                              style={{
                                minHeight: 34,
                                background: "rgba(120,120,128,0.10)",
                                color: food.enabled ? "var(--ink)" : "var(--dim)",
                                opacity: food.enabled ? 1 : 0.55,
                              }}
                            >
                              {food.name}{" "}
                              <span style={{ color: "var(--dim)" }}>{Math.round(per100(food, food.kcal))}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </Collapse>
              </section>
            );
          })}
          <p className="px-[2px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
            点任意食材看蛋白/碳水/脂肪/纤维、适合餐次与备注；灰色为已停用，不参与生成。
          </p>
        </>
      )}

      {page === 2 && (
        <>
          {(["breakfast", "lunch", "dinner", "snack"] as MealType[]).map((mealType) => {
            const list = shownCombos.filter((c) => c.mealType === mealType);
            if (list.length === 0) return null;
            return (
              <section key={mealType} aria-label={`${MEAL_LABEL[mealType]}套餐`}>
                <h2 className={sectionTitle}>{MEAL_LABEL[mealType]}</h2>
                <div className="mt-[4px]">
                  {list.map((combo) => {
                    const active = combo.items.filter((i) => i.state === "normal");
                    const carbs = active.reduce((a, i) => a + i.carbs, 0);
                    const fat = active.reduce((a, i) => a + i.fat, 0);
                    const fiber = active.reduce((a, i) => a + (i.fiber ?? 0), 0);
                    return (
                      <div
                        key={combo.id}
                        className="flex items-start gap-[12px] py-[11px]"
                        style={{ borderBottom: "1px solid var(--hairline)", contentVisibility: "auto", containIntrinsicSize: "auto 76px" }}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-[16px] font-bold leading-[1.35]">
                            <ComboLine parts={comboDisplayParts(combo, recipes)} />
                          </p>
                          <p className="mt-[1px] text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                            {combo.source} · 碳水 {fmt1(carbs)}g · 脂肪 {fmt1(fat)}g · 纤维 {fmt1(fiber)}g
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-[19px] font-bold leading-[1.2] tabular-nums">{fmt(combo.kcal)}</p>
                          <p className="text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                            kcal · 蛋白{fmt1(combo.protein)}g
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
          <p className="px-[2px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
            热量与营养由食材表按克数计算，为估算；克数口径与食材库一致：主食熟重、肉鱼生重、干货干重。点套餐看食谱搭配；套餐在食物库「我的套餐」里可划掉、替换、缩放后加入餐单，食谱可收藏进我的套餐。
          </p>
        </>
      )}

      {page === 3 && (
        <>
          <section aria-label="热门减脂餐避坑清单">
            <h2 className={sectionTitle}>避坑清单（算法已校验）</h2>
            <ul className="group-card mt-[10px] space-y-[9px] px-[16px] py-[14px]">
              {DIET_PITFALLS.map((text) => (
                <li key={text} className="flex gap-[9px] text-[14px] leading-[1.5]">
                  <span aria-hidden className="mt-[8px] h-[6px] w-[6px] shrink-0 rounded-full" style={{ background: "#c0392b" }} />
                  <span>{text}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="space-y-[8px]" aria-label={`搭配算法${NUTRITION_RULES.length}条规则`}>
            {NUTRITION_RULES.map(([title, body], i) => (
              <div key={title} className="group-card px-[16px] py-[12px]">
                <p className="text-[16px] font-bold leading-[1.35]">
                  <span className="tabular-nums">{i + 1}</span> {title}
                </p>
                <p className="mt-[2px] text-[13.5px] leading-[1.55]" style={{ color: "var(--dim)" }}>{body}</p>
              </div>
            ))}
          </section>
          <section aria-label="来源">
            <h2 className={sectionTitle}>来源</h2>
            <ul className="mt-[8px] space-y-[2px]">
              {NUTRITION_SOURCES.map((source) => (
                <li key={source.url}>
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`打开来源：${source.label}`}
                    className="flex items-center gap-[8px] py-[7px] text-[14px] leading-[1.45]"
                    style={{ minHeight: 40 }}
                  >
                    <span aria-hidden style={{ color: "var(--dim)" }}>·</span>
                    <span className="min-w-0 flex-1">{source.label}</span>
                    <span style={{ color: "#c7c7cc" }}><Icon name="chevron" size={14} /></span>
                  </a>
                </li>
              ))}
            </ul>
            <p className="mt-[6px] px-[2px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
              抖音/小红书部分来自公开内容与媒体转述，只提炼搭配结构、不抄博主文案；与《中国居民膳食指南（2022）》冲突处以指南为准。数值为估算，不替代医疗建议。
            </p>
          </section>
        </>
      )}

      <nav className="flex items-center gap-[10px] pt-[2px]" aria-label="营养依据翻页">
        <button
          type="button"
          aria-label="上一页"
          disabled={page === 0}
          onClick={() => onPage(page - 1)}
          className="flex-1 rounded-full text-[15px] font-semibold disabled:opacity-40"
          style={{ minHeight: 48, background: "rgba(120,120,128,0.12)" }}
        >
          上一页
        </button>
        <span className="shrink-0 text-[13px] tabular-nums" style={{ color: "var(--dim)" }}>
          {page + 1} / 4
        </span>
        {page < 3 ? (
          <button
            type="button"
            aria-label="下一页"
            onClick={() => onPage(page + 1)}
            className="flex-1 rounded-full bg-[var(--ink)] text-[15px] font-semibold text-white"
            style={{ minHeight: 48 }}
          >
            下一页
          </button>
        ) : (
          <button
            type="button"
            aria-label="返回我的"
            onClick={onBack}
            className="flex-1 rounded-full bg-[var(--ink)] text-[15px] font-semibold text-white"
            style={{ minHeight: 48 }}
          >
            返回我的
          </button>
        )}
      </nav>
    </div>
  );
}

function WeightPage({
  records,
  goalKg,
  todayKey,
  onBack,
  onRecord,
  onEdit,
  onSetGoal,
}: {
  records: WeightRecord[];
  goalKg: number | null;
  todayKey: string;
  onBack: () => void;
  onRecord: () => void;
  onEdit: (record: WeightRecord) => void;
  onSetGoal: () => void;
}) {
  const [range, setRange] = useState<"week" | "month" | "all">("month");
  const s = weightSummary(records, goalKg);

  const rangeStart =
    range === "week" ? addDaysKey(todayKey, -6) : range === "month" ? addDaysKey(todayKey, -29) : (s.first?.date ?? todayKey);
  const rangeEnd = range === "all" ? (s.current?.date ?? todayKey) : todayKey;
  const points = records.filter((r) => r.date >= rangeStart && r.date <= rangeEnd);

  // 日历热力点阵：有记录的日子是彩色圆点，点越大体重越高；
  // 较上次下降/持平为绿、上升为橙，今天加一圈描边。
  const calendar = (() => {
    const recordByDate = new Map(records.map((r) => [r.date, r]));
    const monthFirstKey = (key: string) => `${key.slice(0, 7)}-01`;
    const todayMonth = monthFirstKey(todayKey);
    const hasRecordInMonth = (monthKey: string) => records.some((r) => r.date.startsWith(monthKey.slice(0, 7)));
    const latestKey = s.current?.date ?? todayKey;
    const anchorMonth =
      range === "all"
        ? monthFirstKey(latestKey)
        : hasRecordInMonth(todayMonth) || points.length === 0
          ? todayMonth
          : monthFirstKey(points[points.length - 1]?.date ?? todayKey);

    let cells: (string | null)[];
    let label: string;
    if (range === "week") {
      const monday = mondayKeyOf(todayKey);
      cells = Array.from({ length: 7 }, (_, i) => addDaysKey(monday, i));
      const rangeLabel = (key: string) => {
        const d = new Date(`${key}T00:00:00`);
        return `${d.getMonth() + 1}月${d.getDate()}日`;
      };
      label = `${rangeLabel(monday)} — ${rangeLabel(addDaysKey(monday, 6))}`;
    } else {
      const anchor = new Date(`${anchorMonth}T00:00:00`);
      const daysInMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
      const leading = weekdayIndexOf(anchorMonth);
      cells = [
        ...Array.from({ length: leading }, () => null),
        ...Array.from({ length: daysInMonth }, (_, i) => addDaysKey(anchorMonth, i)),
      ];
      label =
        anchor.getFullYear() === new Date(`${todayKey}T00:00:00`).getFullYear()
          ? `${anchor.getMonth() + 1}月`
          : `${anchor.getFullYear()}年${anchor.getMonth() + 1}月`;
    }

    const displayed = cells
      .map((key) => (key ? recordByDate.get(key) : undefined))
      .filter((r): r is WeightRecord => r !== undefined);
    const weights = displayed.map((r) => r.weightKg);
    const minW = weights.length > 0 ? Math.min(...weights) : 0;
    const maxW = weights.length > 0 ? Math.max(...weights) : 0;
    const diameterOf = (kg: number) => (maxW > minW ? 27 + ((kg - minW) / (maxW - minW)) * 15 : 34);
    const colorOf = (record: WeightRecord) => {
      const idx = records.findIndex((r) => r.id === record.id);
      const prev = idx > 0 ? records[idx - 1] : undefined;
      return prev && record.weightKg > prev.weightKg ? "#ee964b" : "#159a7c";
    };
    return { cells, label, recordByDate, displayed, diameterOf, colorOf, legend: displayed.slice(-3) };
  })();

  const recent = [...records].reverse().slice(0, 10);
  const changeOf = (record: WeightRecord): number | null => {
    const idx = records.findIndex((r) => r.id === record.id);
    const prev = idx > 0 ? records[idx - 1] : undefined;
    return prev ? record.weightKg - prev.weightKg : null;
  };

  const goalCard = (
    <button
      type="button"
      aria-label={goalKg !== null ? `目标体重 ${fmtKg(goalKg)} 公斤，点按修改` : "设置目标体重"}
      onClick={onSetGoal}
      className="group-card px-[16px] py-[11px] text-left"
      style={{ minHeight: 78 }}
    >
      <span className="block text-[12.5px] leading-[1.3]" style={{ color: "var(--dim)" }}>目标体重</span>
      <span className="mt-[2px] block text-[24px] font-bold leading-[1.15] tabular-nums">
        {goalKg !== null ? `${fmtKg(goalKg)} kg` : "未设置"}
      </span>
      <span className="mt-[1px] block text-[12.5px] leading-[1.3] tabular-nums" style={{ color: "var(--dim)" }}>
        {goalKg === null
          ? "点按设置"
          : s.goalDiff === null
            ? "记录后看差距"
            : s.goalDiff > 0
              ? `还差 ${fmtKg(s.goalDiff)} kg`
              : "已达目标"}
      </span>
    </button>
  );

  return (
    <div className="rise-in space-y-[10px]">
      <header className="flex items-start gap-[2px] pt-[8px]">
        <button
          type="button"
          aria-label="返回我的"
          onClick={onBack}
          className="-ml-[8px] flex h-[38px] w-[32px] shrink-0 items-center justify-center"
          style={{ minHeight: 38 }}
        >
          <Icon name="back" size={24} strokeWidth={2} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-[28px] font-bold leading-[1.1] tracking-tight">体重</h1>
          <p className="mt-[1px] text-[12.5px]" style={{ color: "var(--dim)" }}>记录每一次变轻</p>
        </div>
        <GlassRoundButton label="设置目标体重" icon="flag" onClick={onSetGoal} />
      </header>

      {!s.current ? (
        <>
          <section className="group-card flex flex-col items-center rounded-[24px] px-[20px] py-[28px]" aria-label="体重空状态">
            <IconTile icon="scale" tint="蔬菜" size={56} />
            <p className="mt-[12px] text-[15px] font-semibold">还没有体重记录</p>
            <p className="mt-[4px] text-center text-[13px] leading-relaxed" style={{ color: "var(--dim)" }}>
              记下今天的体重，趋势会慢慢长出来
            </p>
          </section>
          <div className="grid grid-cols-2 gap-[10px]">
            {goalCard}
            <div className="group-card px-[16px] py-[11px]" style={{ minHeight: 78 }}>
              <span className="block text-[12.5px] leading-[1.3]" style={{ color: "var(--dim)" }}>已减</span>
              <span className="mt-[2px] block text-[24px] font-bold leading-[1.15] tabular-nums">—</span>
              <span className="mt-[1px] block text-[12.5px] leading-[1.3]" style={{ color: "var(--dim)" }}>记录后开始计算</span>
            </div>
          </div>
        </>
      ) : (
        <>
          <section className="group-card rounded-[24px] px-[16px] py-[12px]" aria-label="当前体重">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[12.5px] leading-[1.3]" style={{ color: "var(--dim)" }}>当前体重</p>
              <p className="text-[12.5px] leading-[1.3] tabular-nums" style={{ color: "var(--dim)" }}>
                {weightDateLabel(s.current.date, todayKey)}
              </p>
            </div>
            <div className="mt-[3px] flex items-center justify-between gap-3">
              <p className="flex items-baseline gap-[6px]">
                <span className="text-[44px] font-bold leading-none tabular-nums">{fmtKg(s.current.weightKg)}</span>
                <span className="text-[16px] font-semibold" style={{ color: "var(--dim)" }}>kg</span>
              </p>
              <span className="shrink-0 rounded-full bg-white px-[11px] py-[5px] text-[12.5px] font-semibold tabular-nums">
                已记录 {records.length} 次
              </span>
            </div>
          </section>

          <section className="group-card rounded-[24px] p-[16px]" aria-label="体重趋势">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-[16px] font-bold leading-[1.3]">趋势</h2>
              <div className="w-[150px] shrink-0">
                <Segmented
                  ariaLabel="趋势时间范围"
                  value={range}
                  onChange={setRange}
                  options={[
                    { value: "week", label: "周" },
                    { value: "month", label: "月" },
                    { value: "all", label: "全部" },
                  ]}
                />
              </div>
            </div>
            <div className="mt-[10px] flex items-baseline justify-between gap-3">
              <p className="text-[15px] font-bold leading-[1.25] tabular-nums">{calendar.label}</p>
              <p className="shrink-0 text-[11.5px]" style={{ color: "var(--dim)" }}>点越大 · 体重越高</p>
            </div>
            <div className="mt-[6px] grid grid-cols-7 text-center text-[11px]" style={{ color: "var(--dim)" }} aria-hidden>
              {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
            <div
              className="mt-[2px] grid grid-cols-7"
              role="img"
              aria-label={`体重日历点阵，${calendar.label}共 ${calendar.displayed.length} 条记录，最新 ${fmtKg(s.current.weightKg)} 公斤`}
            >
              {calendar.cells.map((key, i) => {
                if (key === null) return <span key={`blank-${i}`} className="h-[46px]" aria-hidden />;
                const record = calendar.recordByDate.get(key);
                const dateNum = Number(key.slice(8, 10));
                const isToday = key === todayKey;
                if (record) {
                  const d = calendar.diameterOf(record.weightKg);
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-label={`编辑${weightDateLabel(record.date, todayKey)}的记录，${fmtKg(record.weightKg)} 公斤`}
                      onClick={() => onEdit(record)}
                      className="flex h-[46px] items-center justify-center"
                      style={{ minHeight: 46 }}
                    >
                      <span
                        aria-hidden
                        className="flex items-center justify-center rounded-full font-bold tabular-nums text-white"
                        style={{
                          width: d,
                          height: d,
                          fontSize: d >= 36 ? 13 : 12,
                          background: calendar.colorOf(record),
                          boxShadow: isToday ? "0 0 0 2px var(--group), 0 0 0 3.5px var(--ink)" : undefined,
                        }}
                      >
                        {dateNum}
                      </span>
                    </button>
                  );
                }
                if (isToday) {
                  return (
                    <span key={key} className="flex h-[46px] items-center justify-center" aria-hidden>
                      <span
                        className="flex h-[28px] w-[28px] items-center justify-center rounded-full bg-white text-[12px] font-bold tabular-nums"
                        style={{ border: "1.5px solid var(--ink)" }}
                      >
                        {dateNum}
                      </span>
                    </span>
                  );
                }
                return (
                  <span key={key} className="relative h-[46px]" aria-hidden>
                    <span
                      className="absolute left-1/2 top-[13px] h-[5px] w-[5px] -translate-x-1/2 rounded-full"
                      style={{ background: "#d8d8de" }}
                    />
                    <span
                      className="absolute bottom-[5px] left-1/2 -translate-x-1/2 text-[10px] leading-none tabular-nums"
                      style={{ color: key > todayKey ? "#c7c7cc" : "var(--dim)" }}
                    >
                      {dateNum}
                    </span>
                  </span>
                );
              })}
            </div>
            <div className="mt-[8px] flex flex-wrap items-baseline gap-x-[14px] gap-y-[4px] text-[12.5px] font-semibold tabular-nums">
              {calendar.legend.length > 0 ? (
                calendar.legend.map((record) => (
                  <span key={record.id} style={{ color: calendar.colorOf(record) }}>
                    {record.date === todayKey ? "今天" : `${Number(record.date.slice(8, 10))}日`} {fmtKg(record.weightKg)}
                  </span>
                ))
              ) : (
                <span className="font-normal" style={{ color: "var(--dim)" }}>
                  {range === "week" ? "本周还没有记录" : "这段时间还没有记录"}
                </span>
              )}
              {range === "all" && (
                <span className="font-normal" style={{ color: "var(--dim)" }}>共 {records.length} 次</span>
              )}
              {goalKg !== null && (
                <span className="ml-auto" style={{ color: "var(--gold)" }}>目标 {fmtKg(goalKg)}</span>
              )}
            </div>
          </section>

          <div className="grid grid-cols-2 gap-[10px]">
            {goalCard}
            <div className="group-card px-[16px] py-[11px]" style={{ minHeight: 78 }}>
              <span className="block text-[12.5px] leading-[1.3]" style={{ color: "var(--dim)" }}>
                {s.lost !== null && s.lost < 0 ? "较首次" : "已减"}
              </span>
              <span className="mt-[2px] block text-[24px] font-bold leading-[1.15] tabular-nums">
                {s.lost !== null ? `${s.lost < 0 ? "+" : ""}${fmtKg(Math.abs(s.lost))} kg` : "—"}
              </span>
              <span className="mt-[1px] block text-[12.5px] leading-[1.3] tabular-nums" style={{ color: "var(--dim)" }}>
                {s.first ? `从 ${fmtKg(s.first.weightKg)} kg 开始` : "记录后开始计算"}
              </span>
            </div>
          </div>

          <section aria-label="最近记录">
            <h2 className="mb-[7px] text-[16px] font-bold leading-[1.3]">最近记录</h2>
            <div className="group-card">
              {recent.map((record, i) => {
                const change = changeOf(record);
                return (
                  <button
                    key={record.id}
                    type="button"
                    aria-label={`编辑${weightDateLabel(record.date, todayKey)}的记录，${fmtKg(record.weightKg)} 公斤`}
                    onClick={() => onEdit(record)}
                    className={`flex w-full items-center gap-[10px] px-[16px] py-[6px] text-left ${i < recent.length - 1 ? "hairline-b" : ""}`}
                    style={{ minHeight: 50 }}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] leading-[1.3]">{weightDateLabel(record.date, todayKey)}</span>
                      {record.note && (
                        <span className="block truncate text-[12px] leading-[1.3]" style={{ color: "var(--dim)" }}>
                          {record.note}
                        </span>
                      )}
                    </span>
                    <span className="w-[78px] shrink-0 text-right text-[15px] font-semibold tabular-nums">
                      {fmtKg(record.weightKg)} kg
                    </span>
                    <span
                      className="w-[50px] shrink-0 text-right text-[13px] tabular-nums"
                      style={{
                        color:
                          change === null || Math.round(change * 10) === 0
                            ? "var(--dim)"
                            : change < 0
                              ? "#4c8055"
                              : "#b3543f",
                      }}
                    >
                      {change === null ? "—" : signedKg(change)}
                    </span>
                  </button>
                );
              })}
            </div>
            {records.length > recent.length && (
              <p className="mt-[8px] text-center text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                只显示最近 {recent.length} 条，共 {records.length} 条
              </p>
            )}
          </section>
        </>
      )}

      <button
        type="button"
        aria-label="记录体重"
        onClick={onRecord}
        className="sticky bottom-safe-offset-20 z-20 w-full rounded-full bg-[var(--ink)] text-[16px] font-semibold text-white"
        style={{ minHeight: 52, boxShadow: "0 12px 30px rgba(0,0,0,0.22)" }}
      >
        记录体重
      </button>
    </div>
  );
}

function WeightSheet({
  mode,
  record,
  currentKg,
  goalKg,
  todayKey,
  onClose,
  onSaveRecord,
  onDeleteRecord,
  onSaveGoal,
  onError,
}: {
  mode: "record" | "edit" | "goal";
  record: WeightRecord | null;
  currentKg: number | null;
  goalKg: number | null;
  todayKey: string;
  onClose: () => void;
  onSaveRecord: (args: {
    id: number | null;
    date: string;
    weightKg: number;
    note: string;
    overwrite: boolean;
  }) => Promise<{ ok: boolean; overwritten: boolean; conflictWeightKg: number | null; message: string | null }>;
  onDeleteRecord: (id: number) => void;
  onSaveGoal: (goalKg: number | null) => Promise<void>;
  onError: (e: unknown) => void;
}) {
  const initialValue =
    mode === "goal"
      ? goalKg !== null
        ? fmtKg(goalKg)
        : ""
      : record
        ? fmtKg(record.weightKg)
        : currentKg !== null
          ? fmtKg(currentKg)
          : "";
  const initialDate = record?.date ?? todayKey;
  const initialNote = record?.note ?? "";
  const [value, setValue] = useState(initialValue);
  const [date, setDate] = useState(initialDate);
  const [note, setNote] = useState(initialNote);
  const [error, setError] = useState("");
  const [conflictKg, setConflictKg] = useState<number | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);

  const dirty = value !== initialValue || (mode !== "goal" && (date !== initialDate || note !== initialNote));
  const title = mode === "goal" ? "目标体重" : mode === "edit" ? "编辑记录" : "记录体重";

  const requestClose = () => {
    if (saving) return;
    if (dirty && !confirmClose) {
      setConfirmDelete(false);
      setConfirmClose(true);
      return;
    }
    onClose();
  };

  const step = (delta: number) => {
    const parsed = Number(value);
    const base = value.trim() !== "" && Number.isFinite(parsed) ? parsed : 60;
    const next = Math.min(300, Math.max(20, Math.round((base + delta) * 10) / 10));
    setValue(fmtKg(next));
    setError("");
    setConflictKg(null);
  };

  const validate = (): number | null => {
    const v = Number(value);
    if (value.trim() === "" || !Number.isFinite(v)) {
      setError(mode === "goal" ? "先填目标体重，比如 68.0" : "先填体重，比如 72.4");
      return null;
    }
    if (v < 20 || v > 300) {
      setError("体重要在 20–300 kg 之间，检查一下是不是填错了");
      return null;
    }
    if (mode !== "goal") {
      if (!date) {
        setError("选一下日期");
        return null;
      }
      if (date > todayKey) {
        setError("不能记录未来的日期");
        return null;
      }
    }
    setError("");
    return Math.round(v * 10) / 10;
  };

  const submitRecord = async (overwrite: boolean) => {
    const v = validate();
    if (v === null || saving) return;
    setSaving(true);
    try {
      const r = await onSaveRecord({
        id: mode === "edit" && record ? record.id : null,
        date,
        weightKg: v,
        note: note.trim(),
        overwrite,
      });
      if (!r.ok) {
        if (r.conflictWeightKg !== null) setConflictKg(r.conflictWeightKg);
        else setError(r.message ?? "保存失败，再试一次");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败，再试一次");
      onError(e);
    } finally {
      setSaving(false);
    }
  };

  const submitGoal = async () => {
    const v = validate();
    if (v === null || saving) return;
    setSaving(true);
    try {
      await onSaveGoal(v);
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败，再试一次");
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    if (mode === "goal") void submitGoal();
    else void submitRecord(false);
  };

  const bannerBtn =
    "flex-1 rounded-full text-[14px] font-semibold disabled:opacity-60";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/35"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        className="rise-in max-h-[92dvh] w-full max-w-[480px] overflow-y-auto rounded-t-[28px] bg-white px-[20px] pt-[10px] pb-safe"
        style={{ boxShadow: "0 -12px 40px rgba(0,0,0,0.16)" }}
      >
        <div className="pb-[20px]">
          <div aria-hidden className="mx-auto h-[5px] w-[40px] rounded-full" style={{ background: "#d8d8de" }} />
          <div className="mt-[12px] flex items-center">
            <button
              type="button"
              aria-label="取消"
              onClick={requestClose}
              className="w-[56px] text-left text-[15px]"
              style={{ color: "var(--dim)", minHeight: 36 }}
            >
              取消
            </button>
            <h2 className="flex-1 text-center text-[16px] font-semibold leading-[1.3]">{title}</h2>
            <button
              type="button"
              aria-label="保存"
              onClick={submit}
              disabled={saving}
              className="w-[56px] text-right text-[15px] font-semibold disabled:opacity-60"
              style={{ minHeight: 36 }}
            >
              保存
            </button>
          </div>

          <div className="group-card mt-[14px] rounded-[24px] px-[16px] py-[16px]">
            <p className="text-center text-[12px] leading-[1.25]" style={{ color: "var(--dim)" }}>
              {mode === "goal" ? "目标体重" : "体重"}
            </p>
            <div className="mt-[8px] flex items-center justify-between gap-[8px]">
              <button
                type="button"
                aria-label="减少 0.1 公斤"
                onClick={() => step(-0.1)}
                className="shrink-0 rounded-full bg-white px-[16px] text-[15px] font-semibold tabular-nums"
                style={{ minHeight: 40, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
              >
                − 0.1
              </button>
              <span className="flex min-w-0 items-baseline justify-center gap-[6px]">
                <input
                  aria-label={mode === "goal" ? "目标体重（公斤）" : "体重（公斤）"}
                  {...(mode === "goal" ? FIELDS.setWeightGoal.goalKg : FIELDS.saveWeightRecord.weightKg)}
                  type="text"
                  inputMode="decimal"
                  value={value}
                  placeholder="0.0"
                  onChange={(e) => {
                    setValue(e.target.value);
                    setError("");
                    setConflictKg(null);
                  }}
                  className="w-[126px] bg-transparent text-center text-[44px] font-bold leading-none tabular-nums placeholder:text-[#c7c7cc]"
                  style={{ border: "none", outline: "none", boxShadow: "none" }}
                />
                <span className="text-[16px] font-semibold" style={{ color: "var(--dim)" }}>kg</span>
              </span>
              <button
                type="button"
                aria-label="增加 0.1 公斤"
                onClick={() => step(0.1)}
                className="shrink-0 rounded-full bg-white px-[16px] text-[15px] font-semibold tabular-nums"
                style={{ minHeight: 40, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
              >
                + 0.1
              </button>
            </div>
          </div>

          {mode !== "goal" && (
            <div className="group-card mt-[12px] rounded-[24px] px-[16px]">
              <div className="hairline-b flex items-center gap-[10px]" style={{ minHeight: 52 }}>
                <label htmlFor="weight-date" className="w-[56px] shrink-0 text-[15px]">日期</label>
                <input
                  id="weight-date"
                  aria-label="记录日期"
                  type="date"
                  value={date}
                  max={todayKey}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setError("");
                    setConflictKg(null);
                  }}
                  className="min-w-0 flex-1 bg-transparent text-right text-[15px] tabular-nums"
                  style={{ border: "none", outline: "none", boxShadow: "none" }}
                />
                <span style={{ color: "#c7c7cc" }}><Icon name="chevron" size={15} /></span>
              </div>
              <div className="flex items-center gap-[10px]" style={{ minHeight: 52 }}>
                <label htmlFor="weight-note" className="w-[56px] shrink-0 text-[15px]">备注</label>
                <input
                  id="weight-note"
                  aria-label="备注"
                  {...FIELDS.saveWeightRecord.note}
                  value={note}
                  placeholder="添加备注"
                  onChange={(e) => setNote(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent text-right text-[15px] placeholder:text-[#aeaeb2]"
                  style={{ border: "none", outline: "none", boxShadow: "none" }}
                />
                <span style={{ color: "#c7c7cc" }}><Icon name="chevron" size={15} /></span>
              </div>
            </div>
          )}

          <p className="mt-[10px] px-[4px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
            {mode === "goal"
              ? "目标可以随时改，距目标的差距会跟着更新。"
              : "建议晨起空腹、同一时间称重，趋势更准。"}
          </p>

          {error && (
            <p role="alert" className="mt-[12px] rounded-[14px] px-4 py-3 text-[14px] font-medium" style={{ background: "#fdf0ef", color: "#b42318" }}>
              {error}
            </p>
          )}

          {conflictKg !== null && (
            <div className="mt-[12px] rounded-[16px] px-4 py-3" style={{ background: "#fdf6e3" }} role="alert">
              <p className="text-[14px] font-medium tabular-nums" style={{ color: "#7a5c1e" }}>
                {weightDateLabel(date, todayKey)}已经有一条 {fmtKg(conflictKg)} kg 的记录，覆盖它吗？
              </p>
              <div className="mt-[10px] flex gap-[10px]">
                <button
                  type="button"
                  aria-label="覆盖这一天的记录"
                  disabled={saving}
                  onClick={() => void submitRecord(true)}
                  className={`${bannerBtn} bg-[var(--ink)] text-white`}
                  style={{ minHeight: 44 }}
                >
                  覆盖保存
                </button>
                <button
                  type="button"
                  aria-label="不覆盖，改日期"
                  onClick={() => setConflictKg(null)}
                  className={bannerBtn}
                  style={{ minHeight: 44, background: "rgba(120,120,128,0.14)" }}
                >
                  改日期
                </button>
              </div>
            </div>
          )}

          {confirmClose && (
            <div className="mt-[12px] rounded-[16px] px-4 py-3" style={{ background: "rgba(120,120,128,0.10)" }} role="alert">
              <p className="text-[14px] font-medium">还没保存，确定放弃这次修改？</p>
              <div className="mt-[10px] flex gap-[10px]">
                <button
                  type="button"
                  aria-label="继续编辑"
                  onClick={() => setConfirmClose(false)}
                  className={`${bannerBtn} bg-[var(--ink)] text-white`}
                  style={{ minHeight: 44 }}
                >
                  继续编辑
                </button>
                <button
                  type="button"
                  aria-label="放弃修改"
                  onClick={onClose}
                  className={bannerBtn}
                  style={{ minHeight: 44, background: "rgba(120,120,128,0.14)" }}
                >
                  放弃
                </button>
              </div>
            </div>
          )}

          {confirmDelete && record && (
            <div className="mt-[12px] rounded-[16px] px-4 py-3" style={{ background: "#fdf0ef" }} role="alert">
              <p className="text-[14px] font-medium tabular-nums" style={{ color: "#b42318" }}>
                删除{weightDateLabel(record.date, todayKey)}这条 {fmtKg(record.weightKg)} kg 的记录？删了不能恢复。
              </p>
              <div className="mt-[10px] flex gap-[10px]">
                <button
                  type="button"
                  aria-label="取消删除"
                  onClick={() => setConfirmDelete(false)}
                  className={bannerBtn}
                  style={{ minHeight: 44, background: "rgba(120,120,128,0.14)" }}
                >
                  取消
                </button>
                <button
                  type="button"
                  aria-label="确认删除这条记录"
                  onClick={() => onDeleteRecord(record.id)}
                  className={`${bannerBtn} text-white`}
                  style={{ minHeight: 44, background: "#b42318" }}
                >
                  删除
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            aria-label={mode === "goal" ? "保存目标" : "保存记录"}
            onClick={submit}
            disabled={saving}
            className="mt-[16px] w-full rounded-full bg-[var(--ink)] text-[16px] font-semibold text-white disabled:opacity-60"
            style={{ minHeight: 52 }}
          >
            {saving ? "保存中…" : mode === "goal" ? "保存目标" : "保存记录"}
          </button>

          {mode === "edit" && record && !confirmDelete && (
            <button
              type="button"
              aria-label="删除这条记录"
              onClick={() => {
                setConfirmClose(false);
                setConfirmDelete(true);
              }}
              className="mt-[10px] w-full rounded-full text-[15px] font-medium"
              style={{ minHeight: 46, background: "rgba(120,120,128,0.10)", color: "#b42318" }}
            >
              删除这条记录
            </button>
          )}

          {mode === "goal" && goalKg !== null && (
            <button
              type="button"
              aria-label="清除目标体重"
              disabled={saving}
              onClick={() => {
                setSaving(true);
                onSaveGoal(null).catch((e: unknown) => {
                  setError(e instanceof Error ? e.message : "清除失败，再试一次");
                  setSaving(false);
                });
              }}
              className="mt-[10px] w-full rounded-full text-[15px] font-medium disabled:opacity-60"
              style={{ minHeight: 46, background: "rgba(120,120,128,0.10)", color: "#6e6e73" }}
            >
              清除目标体重
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function AddFoodSheet({
  onClose,
  onDone,
  onError,
}: {
  onClose: () => void;
  onDone: (msg: string) => void;
  onError: (e: unknown) => void;
}) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("蛋白质");
  const [grams, setGrams] = useState("100");
  const [kcal, setKcal] = useState("");
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  const [fiber, setFiber] = useState("");
  const [meals, setMeals] = useState<MealType[]>(["lunch", "dinner"]);
  const [tags, setTags] = useState<string[]>([]);
  const [error, setError] = useState("");

  const add = useMutation({
    mutationFn: () =>
      api.addFood({
        name: name.trim(),
        category,
        emoji: name.trim().slice(0, 1) || "食",
        grams: Number(grams),
        kcal: Number(kcal),
        protein: Number(protein || 0),
        carbs: Number(carbs || 0),
        fat: Number(fat || 0),
        fiber: Number(fiber || 0),
        meals,
        tags,
      }),
    onSuccess: () => onDone(`「${name.trim()}」已加入食物库`),
    onError: (e) => setError(e instanceof Error ? e.message : "添加失败，再试一次"),
  });
  void onError;

  const submit = () => {
    if (!name.trim()) return setError("先填食物名称");
    const num = (v: string) => (v.trim() === "" ? NaN : Number(v));
    const g = num(grams);
    if (!Number.isFinite(g) || g <= 0 || g > 2000) return setError("每份克数要填 1–2000 之间的数字");
    const k = num(kcal);
    if (!Number.isFinite(k) || k < 0 || k > 3000) return setError("每份热量要填 0–3000 之间的数字（kcal），不知道可以估个大概");
    for (const [label, v] of [["蛋白质", protein], ["碳水", carbs], ["脂肪", fat], ["纤维", fiber]] as const) {
      const n = v.trim() === "" ? 0 : Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 300) return setError(`${label}要填 0–300 之间的数字，不填按 0 算`);
    }
    if (meals.length === 0) return setError("至少选一个适用餐次");
    setError("");
    add.mutate();
  };

  const inputCls = "w-full rounded-[14px] px-3.5 py-3 text-[15px] tabular-nums";
  const inputStyle = { background: "rgba(120,120,128,0.10)" } as const;

  const numField = (
    label: string,
    value: string,
    set: (v: string) => void,
    placeholder: string,
    field: object,
  ) => (
    <label className="block">
      <span className="mb-1.5 block text-[12px]" style={{ color: "var(--dim)" }}>{label}</span>
      <input
        aria-label={label}
        {...field}
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={(e) => set(e.target.value)}
        className={inputCls}
        style={inputStyle}
      />
    </label>
  );

  const dirty =
    name.trim() !== "" ||
    category !== "蛋白质" ||
    grams !== "100" ||
    kcal !== "" ||
    protein !== "" ||
    carbs !== "" ||
    fat !== "" ||
    fiber !== "" ||
    [...meals].sort().join(",") !== "dinner,lunch" ||
    tags.length > 0;

  return (
    <Sheet title="添加自定义食物" dirty={dirty} saving={add.isPending} onSave={submit} onClose={onClose}>
        <div className="mt-4 space-y-4">
          <div className="flex items-end gap-3">
            <CategoryTile category={category} name={name.trim() || undefined} size={52} />
            <label className="block flex-1">
              <span className="mb-1.5 block text-[12px]" style={{ color: "var(--dim)" }}>食物名称</span>
              <input
                aria-label="食物名称"
                value={name}
                {...FIELDS.addFood.name}
                placeholder="比如：卤鸡腿、魔芋丝"
                onChange={(e) => setName(e.target.value)}
                className={inputCls}
                style={inputStyle}
              />
            </label>
          </div>
          <div>
            <p className="mb-2 text-[12px]" style={{ color: "var(--dim)" }}>区域</p>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((cat) => (
                <Chip key={cat} active={category === cat} ariaLabel={`区域${cat}`} onClick={() => setCategory(cat)}>
                  {cat}
                </Chip>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {numField("每份克数 (g)", grams, setGrams, "100", FIELDS.addFood.grams)}
            {numField("每份热量 (kcal)", kcal, setKcal, "比如 150", FIELDS.addFood.kcal)}
            {numField("蛋白质 (g)", protein, setProtein, "0", FIELDS.addFood.protein)}
            {numField("碳水 (g)", carbs, setCarbs, "0", FIELDS.addFood.carbs)}
            {numField("脂肪 (g)", fat, setFat, "0", FIELDS.addFood.fat)}
            {numField("纤维 (g)", fiber, setFiber, "0", FIELDS.addFood.fiber)}
          </div>
          <div>
            <p className="mb-2 text-[12px]" style={{ color: "var(--dim)" }}>适用餐次</p>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(MEAL_LABEL) as MealType[]).map((type) => (
                <Chip
                  key={type}
                  active={meals.includes(type)}
                  ariaLabel={`适用${MEAL_LABEL[type]}`}
                  onClick={() =>
                    setMeals((prev) => (prev.includes(type) ? prev.filter((m) => m !== type) : [...prev, type]))
                  }
                >
                  {MEAL_LABEL[type]}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-2 text-[12px]" style={{ color: "var(--dim)" }}>标签（忌口筛选时用）</p>
            <div className="flex flex-wrap gap-2">
              {ALL_TAGS.map((tag) => (
                <Chip
                  key={tag}
                  active={tags.includes(tag)}
                  ariaLabel={`标签${tag}`}
                  onClick={() =>
                    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]))
                  }
                >
                  {tag}
                </Chip>
              ))}
            </div>
          </div>
          {error && (
            <p role="alert" className="rounded-[14px] px-4 py-3 text-[14px] font-medium" style={{ background: "#fdf0ef", color: "#b42318" }}>
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={submit}
            disabled={add.isPending}
            className="w-full rounded-full bg-[var(--ink)] h-[50px] text-[16px] font-semibold text-white disabled:opacity-60"
            style={{ minHeight: 50 }}
          >
            {add.isPending ? "添加中…" : "加入食物库"}
          </button>
        </div>
    </Sheet>
  );
}

// ---------- 食谱专区 / 成品菜 ----------
// 食谱库 439 道减脂成品菜，只午餐/晚餐的食材搭配（无早餐/加餐，
// 汤类都在晚餐），不带做法步骤；439 道全部拼成套餐（加早餐/加餐共 519 套）。
// 套餐 = 固定公式一顿（碳水+肉蛋白成品菜+另配蔬菜，211）；食材缺失/未启用整套不推荐。
const RECIPE_TINT: Record<MealType, { bg: string; ink: string }> = {
  breakfast: { bg: "#fdf0d5", ink: "#a8742a" },
  lunch: { bg: "#dff0ea", ink: "#3f7a6a" },
  dinner: { bg: "#e6e6f5", ink: "#5b5f9e" },
  snack: { bg: "#fde3ea", ink: "#b05a74" },
};

function recipeItemLabel(item: ComboItem): string {
  return partsText([itemDisplayPart(item)]);
}

/** 套餐对应的食谱：先按菜名+餐次，再按食材集合匹配；自建套餐无对应返回 null。 */
function recipeForCombo(recipes: Recipe[], combo: Combo): Recipe | null {
  const byName = recipes.find((r) => r.name === combo.name && r.mealType === combo.mealType);
  if (byName) return byName;
  const activeNames = new Set(combo.items.filter((i) => i.state === "normal").map((i) => i.name));
  return (
    recipes.find((r) => {
      if (r.mealType !== combo.mealType) return false;
      const names = [...r.dishItems, ...(r.staple ? [r.staple] : [])].map((i) => i.name);
      return names.length === activeNames.size && names.every((n) => activeNames.has(n));
    }) ?? null
  );
}

/** 自建套餐点开看搭配：只列菜名、食材搭配与营养，不带做法步骤。 */
function syntheticRecipe(combo: Combo, foods: Food[]): Recipe {
  const active = combo.items.filter((i) => i.state === "normal");
  const staple = active.find((i) => zoneOf(i.category) === "主食") ?? null;
  const dishItems = active.filter((i) => i !== staple);
  const sum = (items: ComboItem[], key: "kcal" | "protein" | "carbs" | "fat" | "fiber") =>
    Math.round(items.reduce((a, i) => a + i[key], 0) * 10) / 10;
  return {
    id: `combo-${combo.id}`,
    name: comboPartsText(combo),
    mealType: combo.mealType as MealType,
    tags: [],
    dishItems,
    staple,
    kcal: Math.round(sum(dishItems, "kcal")),
    protein: sum(dishItems, "protein"),
    carbs: sum(dishItems, "carbs"),
    fat: sum(dishItems, "fat"),
    fiber: sum(dishItems, "fiber"),
    totalKcal: Math.round(sum(active, "kcal")),
    totalProtein: sum(active, "protein"),
    unavailableReason: comboUnavailableReason(combo, foods),
  };
}

function RecipeTile({ mealType, size = 60, image, alt = "" }: { mealType: MealType; size?: number; image?: string; alt?: string }) {
  const tint = RECIPE_TINT[mealType];
  if (image) {
    return (
      <img
        src={image}
        alt={alt}
        loading="lazy"
        className="shrink-0 object-cover"
        style={{ width: size, height: size, borderRadius: size * 0.3, background: tint.bg }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center"
      style={{ width: size, height: size, borderRadius: size * 0.34, background: tint.bg, color: tint.ink }}
    >
      <Icon name="cloche" size={Math.round(size * 0.56)} strokeWidth={1.5} />
    </span>
  );
}

/** 成品菜实拍图：439 道每道一张真实成品图（见 recipeImages.ts）。 */
function recipeImage(recipe: Recipe): string | undefined {
  return RECIPE_IMAGES[recipe.id];
}

/** 自动配图根据食物（2026-12-28 用户定）：服务端按套餐食材与
 * 菜名匹配好的图（食谱成品图或早餐加餐实拍图），客户套餐
 * 不再灰色占位。 */
function comboAutoImage(combo: Combo): string | undefined {
  const key = combo.autoImageKey;
  if (!key) return undefined;
  if (key.startsWith("recipe:")) return RECIPE_IMAGES[key.slice("recipe:".length)];
  if (key.startsWith("combo:")) return COMBO_IMAGES[key.slice("combo:".length)];
  return undefined;
}

/** 套餐图：对应食谱成品图优先，其次同名食谱图、系统图，
 * 最后按食物自动配的图。 */
function comboImageSrc(combo: Combo, recipes: Recipe[]): string | undefined {
  const recipe = recipeForCombo(recipes, combo);
  const byName = recipes.find((r) => r.name === combo.name);
  return (
    (recipe ? recipeImage(recipe) : undefined) ??
    (byName ? recipeImage(byName) : undefined) ??
    (combo.imageRecipeId ? RECIPE_IMAGES[combo.imageRecipeId] : undefined) ??
    COMBO_IMAGES[`${combo.mealType}:${combo.name}`] ??
    comboAutoImage(combo)
  );
}

/** 食谱归类去重：每道只归一个主分类，分类计数相加等于食谱总数，不重复出现。
 * 按菜名风格与做法标签判定：川菜（麻婆/干锅/香辣/酸汤）优先，其次炒饭拌饭、
 * 汤类、凉拌、煎烤、蒸菜一锅蒸、炖煲、焖菜，其余归炒菜。汤类都在晚餐。 */
const RECIPE_CATEGORIES = [
  "川菜", "蒸菜一锅蒸", "炒饭拌饭", "炒菜", "汤类", "凉拌", "焖菜", "炖煲", "煎烤",
] as const;
type RecipeCategory = (typeof RECIPE_CATEGORIES)[number];
const RECIPE_CATEGORY_EXCEPTIONS: Record<string, RecipeCategory> = {
  x146: "炖煲", // 酱香鸡蛋是卤烧蛋，不是凉拌
  x160: "煎烤", // 金针菇牛肉卷煎制
  x116: "煎烤", // 孜然土豆鸡胸肉煎制
  x134: "煎烤", // 照烧鸡腿肉煎制收汁
};
function recipeCategory(recipe: Recipe): RecipeCategory {
  const exception = RECIPE_CATEGORY_EXCEPTIONS[recipe.id];
  if (exception) return exception;
  const name = recipe.name;
  if (recipe.tags.includes("川菜") || /麻婆|干锅|香辣|酸汤|麻辣|椒麻|辣椒炒鸡蛋|鱼香|宫保|水煮|藤椒|酸辣|回锅|干煸/.test(name)) return "川菜";
  if (/炒饭|拌饭|饭$/.test(name)) return "炒饭拌饭";
  if (recipe.tags.includes("炖汤") || /汤|羹|粥/.test(name)) return "汤类";
  if (recipe.tags.includes("拌") || /凉拌|沙拉|捞汁|白灼/.test(name)) return "凉拌";
  if (/煎|烤/.test(name)) return "煎烤";
  if (recipe.tags.includes("蒸菜") || name.includes("蒸")) return "蒸菜一锅蒸";
  if (recipe.tags.includes("炖菜") || /炖|煲|卤|烧/.test(name)) return "炖煲";
  if (recipe.tags.includes("焖菜") || recipe.tags.includes("水油焖菜") || name.includes("焖")) return "焖菜";
  return "炒菜";
}

function RecipeList({
  recipes,
  customRecipes,
  systemImported,
  removedCount,
  onOpen,
  onManageSystem,
}: {
  recipes: Recipe[];
  customRecipes: Recipe[];
  systemImported: boolean;
  removedCount: number;
  onOpen: (recipe: Recipe) => void;
  onManageSystem: () => void;
}) {
  const [query, setQuery] = useState("");
  const [mealFilter, setMealFilter] = useState<"all" | MealType>("all");
  const [category, setCategory] = useState<"all" | RecipeCategory>("all");
  const [highProtein, setHighProtein] = useState(false);
  const [shownCount, setShownCount] = useState(40);
  useEffect(() => { setShownCount(40); }, [query, mealFilter, category, highProtein]);
  // 去重：同 id 只留一道，分类计数与列表都按去重后算。
  const deduped = [...new Map(recipes.map((r) => [r.id, r])).values()];
  const categoryCounts = new Map<RecipeCategory, number>();
  for (const r of deduped) {
    const cat = recipeCategory(r);
    categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1);
  }
  // 可用在前、不可用（暂不推荐）沉底，组内保持原顺序（sort 稳定）。
  const visible = deduped
    .filter((r) => {
      if (mealFilter !== "all" && r.mealType !== mealFilter) return false;
      if (category !== "all" && recipeCategory(r) !== category) return false;
      if (highProtein && r.protein < 20) return false;
      const q = query.trim();
      if (q) {
        const hay = [r.name, recipeCategory(r), ...r.tags, ...r.dishItems.map((i) => i.name), r.staple?.name ?? ""].join(" ");
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => Number(a.unavailableReason !== null) - Number(b.unavailableReason !== null));
  const showSystemControls = systemImported || deduped.length > 0;
  return (
    <div className="space-y-4">
      {customRecipes.length > 0 && (
        <section aria-label={`我的食谱，共${customRecipes.length}道`}>
          <h2 className="mb-[10px] px-[2px] text-[17px] font-bold">
            我的食谱 <span className="text-[13px] font-medium tabular-nums" style={{ color: "var(--dim)" }}>{customRecipes.length} 道</span>
          </h2>
          <div className="space-y-3">
            {customRecipes.map((recipe) => (
              <button
                key={recipe.id}
                type="button"
                aria-label={`看搭配 ${recipe.name}，${MEAL_LABEL[recipe.mealType]}，${recipe.kcal}千卡，我添加的食谱`}
                onClick={() => onOpen(recipe)}
                className="group-card flex w-full items-center gap-3 px-4 py-3.5 text-left"
                style={{ minHeight: 76 }}
              >
                <RecipeTile mealType={recipe.mealType} image={recipeImage(recipe)} alt="" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-bold leading-snug">{recipe.name}</span>
                  <span className="mt-0.5 block truncate text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                    我添加的 · {MEAL_LABEL[recipe.mealType]}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-[20px] font-bold leading-none tabular-nums">{fmt(recipe.kcal)}</span>
                  <span className="mt-1 block text-[11px] tabular-nums" style={{ color: "var(--dim)" }}>
                    kcal · 蛋白 {fmt1(recipe.protein)}g
                  </span>
                  <span className="mt-1.5 block text-[13px] font-semibold">看搭配 ›</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {showSystemControls && (
      <>
      <div className="glass flex h-[46px] items-center gap-[8px] rounded-full px-[16px]">
        <span style={{ color: "var(--dim)" }}>
          <Icon name="search" size={18} />
        </span>
        <input
          aria-label="搜索菜名或食材"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜菜名或食材，如虾仁、鸡蛋"
          className="h-full w-full min-w-0 flex-1 border-0 bg-transparent text-[15px] outline-none focus:outline-none focus:ring-0"
          style={{ border: "none", outline: "none", boxShadow: "none", WebkitAppearance: "none", appearance: "none" }}
        />
        {query && (
          <button
            type="button"
            aria-label="清除食谱搜索"
            onClick={() => setQuery("")}
            className="flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-full text-[12px]"
            style={{ background: "rgba(120,120,128,0.22)", color: "#ffffff", minHeight: 24 }}
          >
            ✕
          </button>
        )}
      </div>
      <Segmented
        ariaLabel="按餐次筛选食谱"
        value={mealFilter}
        onChange={setMealFilter}
        options={[
          { value: "all", label: "全部" },
          { value: "lunch", label: "午餐" },
          { value: "dinner", label: "晚餐" },
        ]}
      />
      <div className="flex flex-wrap gap-[8px]" role="group" aria-label="按分类筛选食谱，每道只归一类">
        <Chip
          active={category === "all"}
          ariaLabel={`全部食谱，共${deduped.length}道`}
          onClick={() => setCategory("all")}
          className="px-3.5"
        >
          全部 {deduped.length}
        </Chip>
        {RECIPE_CATEGORIES.map((cat) => (
          <Chip
            key={cat}
            active={category === cat}
            ariaLabel={`筛选${cat}食谱，共${categoryCounts.get(cat) ?? 0}道`}
            onClick={() => setCategory(category === cat ? "all" : cat)}
            className="px-3.5"
          >
            {cat} {categoryCounts.get(cat) ?? 0}
          </Chip>
        ))}
        <Chip
          active={highProtein}
          ariaLabel="只看高蛋白食谱，蛋白质不少于20克"
          onClick={() => setHighProtein(!highProtein)}
          className="px-3.5"
        >
          高蛋白
        </Chip>
      </div>
      <p className="text-[13px] tabular-nums" style={{ color: "var(--dim)" }}>
        {category === "all" ? "全部" : category}共 {visible.length} 道成品菜
        {visible.length !== deduped.length ? ` · 食谱库共 ${deduped.length} 道，每道只归一类不重复` : " · 每道只归一类不重复"}
        {category === "汤类" ? " · 汤类都在晚餐" : category === "焖菜" ? " · 焖菜都在晚餐" : ""}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`去除或恢复系统食谱，已删除${removedCount}道`}
          onClick={onManageSystem}
          className="flex items-center gap-[6px] rounded-full px-[14px] text-[13px] font-medium"
          style={{ minHeight: 36, background: "rgba(120,120,128,0.12)", color: "#3a3a3c" }}
        >
          <Icon name="trash" size={15} />
          去除 / 恢复系统食谱
        </button>
        {removedCount > 0 && (
          <span className="text-[12.5px] tabular-nums" style={{ color: "var(--dim)" }}>
            已删 {removedCount} 道，可恢复
          </span>
        )}
      </div>
      {visible.length === 0 ? (
        deduped.length === 0 ? (
          <EmptyState
            icon="cloche"
            title="系统食谱已全部去除"
            sub="删掉的不会自己回来。想找回，点下面恢复，食谱和对应套餐一起回来。"
            actionLabel="恢复系统食谱"
            onAction={onManageSystem}
          />
        ) : (
          <EmptyState
            icon="cloche"
            title="没有符合的食谱"
            sub="换个关键词或清掉筛选试试。"
            actionLabel="查看全部食谱"
            onAction={() => { setQuery(""); setMealFilter("all"); setCategory("all"); setHighProtein(false); }}
          />
        )
      ) : (
        <div className="space-y-3">
          {visible.slice(0, shownCount).map((recipe) => {
            const unavailable = recipe.unavailableReason;
            return (
              <button
                key={recipe.id}
                type="button"
                aria-label={`看搭配 ${recipe.name}，${MEAL_LABEL[recipe.mealType]}，${recipe.kcal}千卡${unavailable ? `，暂不推荐，${unavailable}` : ""}`}
                onClick={() => onOpen(recipe)}
                className="group-card flex w-full items-center gap-3 px-4 py-3.5 text-left"
                style={{ minHeight: 76, opacity: unavailable ? 0.62 : 1 }}
              >
                <RecipeTile mealType={recipe.mealType} image={recipeImage(recipe)} alt={`${recipe.name}成品菜图`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[16px] font-bold leading-snug">{recipe.name}</span>
                  <span className="mt-0.5 block truncate text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                    {recipeCategory(recipe)} · {MEAL_LABEL[recipe.mealType]}
                  </span>
                  <span className="mt-0.5 text-[12.5px] leading-snug tabular-nums [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden" style={{ color: "#3a3a3c" }}>
                    {recipe.dishItems.map(recipeItemLabel).join(" · ")}
                  </span>
                  {unavailable && (
                    <span className="mt-0.5 block text-[12px] font-medium leading-snug" style={{ color: "#b42318" }}>
                      暂不推荐 · {unavailable}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-[20px] font-bold leading-none tabular-nums">{fmt(recipe.kcal)}</span>
                  <span className="mt-1 block text-[11px] tabular-nums" style={{ color: "var(--dim)" }}>
                    kcal · 蛋白 {fmt1(recipe.protein)}g
                  </span>
                  <span className="mt-1.5 block text-[13px] font-semibold">看搭配 ›</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
      {visible.length > shownCount && (
        <button
          type="button"
          aria-label={`显示更多食谱，还有${visible.length - shownCount}道`}
          onClick={() => setShownCount((n) => n + 40)}
          className="w-full rounded-full text-[15px] font-semibold"
          style={{ minHeight: 50, background: "rgba(120,120,128,0.12)" }}
        >
          显示更多（还有 {visible.length - shownCount} 道）
        </button>
      )}
      <p className="text-[12px] leading-relaxed" style={{ color: "var(--dim)" }}>
        只收午餐、晚餐的食材搭配，汤类、焖菜都在晚餐，不带做法步骤。每道只归一个分类（川菜/蒸菜一锅蒸/炒饭拌饭/炒菜/汤类/凉拌/焖菜/炖煲/煎烤），不重复。任一食材缺失或未启用，该菜不推荐 · 营养为估算，买菜自动拆食材。
      </p>
      </>
      )}
    </div>
  );
}


/** 冰箱推荐（按预览图 fridge2）：一句话描述冰箱有什么 + 常用胶囊点选，
 * 点「推荐能做的菜」只从我的套餐里按匹配度推荐（2026-12-28 用户定：
 * 冰箱只推荐我的套餐，没有就不推荐，系统食谱/系统菜不进冰箱），
 * 卡片标已有/能直接做/缺什么。匹配按食材核心名，米饭类、
 * 鸡腿/鸡腿肉等同物别名互通。recipes 只用来给套餐配图和判缺样，
 * 不作为推荐来源。 */
const FRIDGE_ALIASES: string[][] = [
  ["糙米饭", "白米饭", "藜麦饭", "小米粥", "杂粮粥"],
  ["鸡腿肉", "鸡腿"],
  ["鸭胸肉", "鸭胸"],
  ["菌菇", "香菇"],
  ["千张", "豆皮"],
  ["老豆腐", "北豆腐"],
  ["嫩豆腐", "南豆腐"],
  ["瘦牛肉", "牛里脊"],
  ["瘦猪肉", "猪里脊"],
];
function fridgeCore(name: string): string {
  return name.replace(/（[^）]*）/g, "").trim();
}
/** 预览图常用胶囊：显示名 -> 食材库里的名字。 */
const FRIDGE_COMMON: { label: string; food: string }[] = [
  { label: "鸡蛋", food: "鸡蛋" },
  { label: "番茄", food: "番茄" },
  { label: "鸡胸肉", food: "鸡胸肉" },
  { label: "白菜", food: "白菜" },
  { label: "西兰花", food: "西兰花" },
  { label: "豆腐", food: "老豆腐" },
  { label: "虾仁", food: "虾仁" },
  { label: "牛肉", food: "瘦牛肉" },
  { label: "土豆", food: "土豆" },
  { label: "菠菜", food: "菠菜" },
  { label: "胡萝卜", food: "胡萝卜" },
  { label: "菌菇", food: "菌菇（香菇鲜）" },
];
/** 口头说法 -> 食材库名字，一句话里说「牛肉」「豆腐」也能认。 */
const FRIDGE_SPOKEN: Record<string, string> = {
  牛肉: "瘦牛肉",
  猪肉: "瘦猪肉",
  豆腐: "老豆腐",
  菌菇: "菌菇（香菇鲜）",
  香菇: "菌菇（香菇鲜）",
  鸡腿: "鸡腿肉（去皮）",
  鸭胸: "鸭胸肉（去皮）",
  西红柿: "番茄",
  米饭: "白米饭",
};

/** 从一句话里认食材：按食材名/口头说法在句中找，长名优先、不重叠，
 * 「还有半颗白菜」这类带量词的说法也能认出白菜。返回食材库名字，按出现顺序。 */
function parseFridgeText(text: string, foods: Food[]): string[] {
  const enabled = new Set(foods.filter((f) => f.enabled).map((f) => f.name));
  const candidates: { word: string; food: string }[] = [];
  for (const food of foods) {
    if (!food.enabled) continue;
    const core = fridgeCore(food.name);
    if (core.length >= 2) candidates.push({ word: core, food: food.name });
  }
  for (const [word, food] of Object.entries(FRIDGE_SPOKEN)) {
    if (enabled.has(food)) candidates.push({ word, food });
  }
  const hits: { start: number; end: number; food: string }[] = [];
  for (const { word, food } of candidates) {
    let from = 0;
    for (;;) {
      const start = text.indexOf(word, from);
      if (start < 0) break;
      // 否定说法不算有：「没有鸡蛋」「不吃牛肉」不能认成冰箱里有。
      const before = text.slice(Math.max(0, start - 3), start);
      if (!/(没有|没|无|不吃|不要|别放)$/.test(before)) {
        hits.push({ start, end: start + word.length, food });
      }
      from = start + word.length;
    }
  }
  hits.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const taken: { start: number; end: number }[] = [];
  const picked: { start: number; food: string }[] = [];
  for (const hit of hits) {
    if (taken.some((t) => hit.start < t.end && t.start < hit.end)) continue;
    taken.push(hit);
    if (!picked.some((p) => p.food === hit.food)) picked.push(hit);
  }
  return picked.sort((a, b) => a.start - b.start).map((p) => p.food);
}

function FridgeView({
  foods,
  recipes,
  combos,
  fridgeNames,
  onChange,
  onOpenCombo,
  onApplyCombo,
  applyBusy = false,
}: {
  foods: Food[];
  recipes: Recipe[];
  combos: Combo[];
  fridgeNames: string[];
  onChange: (names: string[]) => void;
  onOpenCombo: (combo: Combo) => void;
  onApplyCombo: (id: number) => void;
  applyBusy?: boolean;
}) {
  const [description, setDescription] = useState(() => fridgeNames.map(fridgeCore).join("、"));
  const [hint, setHint] = useState("");
  const [recommended, setRecommended] = useState(false);
  const [readyOnly, setReadyOnly] = useState(false);
  const [listening, setListening] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);

  const recognized = parseFridgeText(description, foods);
  // 打字/语音说完自动存冰箱清单，切走再回来不丢（此前只点推荐或
  // 胶囊才存）。防抖 700ms，不逐字发请求。
  const recognizedKey = recognized.join("、");
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const fridgeNamesKey = fridgeNames.join("、");
  useEffect(() => {
    if (recognizedKey === fridgeNamesKey) return;
    const timer = window.setTimeout(() => {
      onChangeRef.current(recognizedKey ? recognizedKey.split("、") : []);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [recognizedKey, fridgeNamesKey]);
  const recognizedSet = new Set(recognized);
  const selectedCores = new Set(recognized.map(fridgeCore));
  const hasItem = (itemName: string): boolean => {
    const core = fridgeCore(itemName);
    if (selectedCores.has(core)) return true;
    const group = FRIDGE_ALIASES.find((g) => g.includes(core));
    return group ? group.some((n) => selectedCores.has(n)) : false;
  };

  const toggleCommon = (label: string, food: string) => {
    setHint("");
    let next: string;
    if (recognizedSet.has(food)) {
      // 从一句话里把这个食材的说法去掉（显示名/核心名/口头说法都清）
      const words = [label, fridgeCore(food), ...Object.entries(FRIDGE_SPOKEN).filter(([, f]) => f === food).map(([w]) => w)];
      next = description;
      for (const word of [...new Set(words)].sort((a, b) => b.length - a.length)) {
        next = next.split(word).join("");
      }
      next = next.replace(/[、，,；;]\s*(?=[、，,；;]|$)/g, "").replace(/^[、，,；;\s]+/, "").trim();
    } else {
      const base = description.trim().replace(/[、，,；;]$/, "");
      next = base ? `${base}、${label}` : label;
    }
    setDescription(next);
    onChange(parseFridgeText(next, foods));
  };

  const recommend = () => {
    if (recognized.length === 0) {
      setHint("还没认出食材，说一样冰箱里有的，如鸡蛋、番茄、鸡胸肉");
      setRecommended(false);
      return;
    }
    setHint("");
    onChange(recognized);
    setReadyOnly(false);
    setRecommended(true);
    window.setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  const startVoice = () => {
    type Recognition = {
      lang: string;
      interimResults: boolean;
      onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
      onend: (() => void) | null;
      onerror: (() => void) | null;
      start: () => void;
    };
    const w = window as unknown as {
      SpeechRecognition?: new () => Recognition;
      webkitSpeechRecognition?: new () => Recognition;
    };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setHint("这个浏览器不支持语音输入，打字说一句也行");
      return;
    }
    const rec = new Ctor();
    rec.lang = "zh-CN";
    rec.interimResults = false;
    rec.onresult = (e) => {
      const said = e.results[0]?.[0]?.transcript?.trim() ?? "";
      if (said) {
        setDescription((prev) => (prev.trim() ? `${prev.trim()}、${said}` : said));
        setHint("");
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => {
      setListening(false);
      setHint("没听清，再试一次或打字说一句");
    };
    setListening(true);
    rec.start();
  };

  // 只推荐我的套餐（combos 就是「我的套餐」当前列表）：系统食谱不进冰箱，
  // 我的套餐里没有匹配的就不推荐，不拿系统菜凑。固定公式完整的系统套餐
  // （已导入进我的套餐的）与客户套餐都按冰箱匹配度排，缺的样标克数；
  // 食材不在库/未启用的整套不推。
  const comboScored = combos
    .filter(
      (c) =>
        comboUnavailableReason(c, foods) === null &&
        (!c.isPreset || comboMissingSlots(c, foods, recipes).length === 0),
    )
    .map((combo) => {
      const items = combo.items.filter((i) => i.state === "normal");
      const have = items.filter((i) => hasItem(i.name));
      const missing = items.filter((i) => !hasItem(i.name));
      return { combo, items, have, missing, pct: items.length > 0 ? have.length / items.length : 0 };
    })
    .filter((x) => x.have.length > 0)
    .sort((a, b) => b.pct - a.pct || a.missing.length - b.missing.length || a.combo.kcal - b.combo.kcal);
  const comboDeduped = comboScored.filter(
    (x, idx) => comboScored.findIndex((y) => y.combo.mealType === x.combo.mealType && y.combo.name === x.combo.name) === idx,
  );
  const comboVisible = (readyOnly ? comboDeduped.filter((x) => x.missing.length === 0) : comboDeduped).slice(0, 5);

  return (
    <div>
      <section aria-label="冰箱有什么">
        <div
          className="rounded-[28px] bg-white px-[18px] pb-[14px] pt-[16px]"
          style={{ boxShadow: "0 10px 34px rgba(31,38,60,0.09), inset 0 1px 0 rgba(255,255,255,0.9)" }}
        >
          <textarea
            aria-label="描述冰箱里有什么，一句话就行"
            value={description}
            onChange={(e) => { setDescription(e.target.value); setHint(""); }}
            placeholder="如：鸡蛋、番茄、鸡胸肉，还有半颗白菜"
            rows={2}
            className="w-full resize-none border-0 bg-transparent text-[17px] leading-[1.45] outline-none focus:outline-none"
            style={{ border: "none", outline: "none", boxShadow: "none", WebkitAppearance: "none", appearance: "none" }}
          />
          <div className="mt-[6px] flex items-center justify-between">
            <span className="text-[13px] tabular-nums" style={{ color: "var(--dim)" }} role="status">
              {listening ? "正在听…" : `已识别 ${recognized.length} 样`}
            </span>
            <button
              type="button"
              aria-label="语音说冰箱里有什么"
              onClick={startVoice}
              className="flex h-[38px] w-[38px] items-center justify-center rounded-full"
              style={{ minHeight: 38, background: "rgba(120,120,128,0.10)", color: listening ? "#b42318" : "#3a3a3c" }}
            >
              <Icon name="mic" size={19} strokeWidth={1.7} />
            </button>
          </div>
        </div>
        {hint && (
          <p className="mt-[10px] px-[2px] text-[13px] leading-relaxed" style={{ color: "#b26a1b" }} role="status">
            {hint}
          </p>
        )}

        <p className="mb-[10px] mt-[20px] px-[2px] text-[13px]" style={{ color: "var(--dim)" }}>
          常用 · 点一下加进去
        </p>
        <div className="flex flex-wrap gap-[9px]" role="group" aria-label="常用食材，点按加入或移出冰箱">
          {FRIDGE_COMMON.filter((c) => foods.some((f) => f.name === c.food && f.enabled)).map(({ label, food }) => {
            const active = recognizedSet.has(food);
            return (
              <button
                key={food}
                type="button"
                aria-label={`${label}${active ? "，已在冰箱，点按移出" : "，点按加入冰箱"}`}
                aria-pressed={active}
                onClick={() => toggleCommon(label, food)}
                className="rounded-full text-[15px] transition-colors"
                style={{
                  minHeight: 38,
                  padding: "0 18px",
                  background: active ? "var(--ink)" : "rgba(120,120,128,0.10)",
                  color: active ? "#ffffff" : "#3a3a3c",
                  fontWeight: active ? 600 : 400,
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-label="推荐能做的菜"
          onClick={recommend}
          className="mt-[22px] flex w-full items-center justify-center rounded-full bg-[var(--ink)] text-[17px] font-semibold text-white"
          style={{ minHeight: 56, boxShadow: "0 10px 26px rgba(0,0,0,0.18)" }}
        >
          推荐能做的菜
        </button>
      </section>

      {recommended && (
        <section aria-label="为你推荐" className="mt-[26px]" ref={resultRef}>
          <div className="mb-[14px] flex items-center justify-between px-[2px]">
            <h2 className="text-[19px] font-bold leading-[1.3]">为你推荐</h2>
            <button
              type="button"
              aria-label="只看能直接做的菜"
              aria-pressed={readyOnly}
              onClick={() => setReadyOnly(!readyOnly)}
              className="rounded-full text-[13.5px] transition-colors"
              style={{
                minHeight: 34,
                padding: "0 16px",
                background: readyOnly ? "var(--ink)" : "rgba(120,120,128,0.10)",
                color: readyOnly ? "#ffffff" : "#3a3a3c",
                fontWeight: readyOnly ? 600 : 400,
              }}
            >
              能直接做
            </button>
          </div>
          {comboVisible.length > 0 && (
            <div className="mb-[18px]">
              <h3 className="mb-[10px] px-[2px] text-[15px] font-bold">套餐推荐 · 碳水+蛋白成品菜+蔬菜</h3>
              <div className="space-y-[10px]">
                {comboVisible.map(({ combo, have, missing }) => {
                  const meal = combo.mealType as MealType;
                  const ready = missing.length === 0;
                  const recipe = recipeForCombo(recipes, combo);
                  const parts = comboDisplayParts(combo, recipes);
                  const partsLabel = partsText(parts);
                  return (
                    <section key={combo.id} className="group-card" aria-label={`冰箱推荐套餐 ${partsLabel}`}>
                      <div className="flex gap-3 px-3.5 pt-3">
                        <RecipeTile mealType={meal} size={60} image={comboImageSrc(combo, recipes)} alt={recipe ? `${recipe.name}成品菜图` : `${combo.name}成品图`} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start gap-2">
                            <button
                              type="button"
                              aria-label={`看${partsLabel}搭配，冰箱已有${have.map((i) => fridgeCore(i.name)).join("、")}${ready ? "，能直接做" : `，缺${missing.map((i) => fridgeCore(i.name)).join("、")}`}`}
                              onClick={() => onOpenCombo(combo)}
                              className="flex min-w-0 flex-1 items-center gap-2 text-left"
                              style={{ minHeight: 28 }}
                            >
                              <span className="shrink-0 rounded-full bg-white px-2 py-[2px] text-[11px] font-medium" style={{ color: "var(--dim)" }}>
                                {MEAL_LABEL[meal]}
                              </span>
                              <ComboLine parts={parts} className="min-w-0 text-[14.5px] font-bold leading-snug" />
                            </button>
                            <span className="shrink-0 text-right">
                              <span className="block text-[19px] font-bold leading-none tabular-nums">{fmt(combo.kcal)}</span>
                              <span className="mt-[3px] block text-[11px] tabular-nums" style={{ color: "var(--dim)" }}>
                                kcal · 蛋白 {Math.round(combo.protein)}g
                              </span>
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-[6px] pb-3 pt-2">
                            {ready ? (
                              <span className="rounded-full px-[10px] py-[3px] text-[12px] font-semibold" style={{ background: "#e6f2e4", color: "#3f7a4a" }}>
                                能直接做
                              </span>
                            ) : (
                              missing.map((item) => (
                                <span key={item.name} className="rounded-full px-[10px] py-[3px] text-[12px] font-medium" style={{ background: "#fdf0dd", color: "#b26a1b" }}>
                                  缺{partsText([itemDisplayPart(item)])}
                                </span>
                              ))
                            )}
                            <span className="flex-1" />
                            <button
                              type="button"
                              aria-label={`把${partsLabel}加入今日${MEAL_LABEL[meal]}`}
                              disabled={applyBusy}
                              onClick={() => onApplyCombo(combo.id)}
                              className="rounded-full bg-[var(--ink)] px-4 text-[13px] font-semibold text-white disabled:opacity-40"
                              style={{ minHeight: 34 }}
                            >
                              加入今日
                            </button>
                          </div>
                        </div>
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          )}
          {comboVisible.length === 0 && (
            <div className="group-card px-5 py-6 text-center">
              <p className="text-[15px] font-semibold">
                {readyOnly ? "暂时没有能直接做的套餐" : "我的套餐里暂时没有能用这些食材做的"}
              </p>
              <p className="mt-1.5 text-[13px] leading-relaxed" style={{ color: "var(--dim)" }}>
                {readyOnly
                  ? "关掉「能直接做」，看看缺一样就能做的套餐。"
                  : "冰箱只推荐我的套餐。再加几样冰箱里有的食材试试，或去我的套餐上传新套餐。"}
              </p>
            </div>
          )}
          <p className="mt-[18px] text-center text-[13px]" style={{ color: "var(--dim)" }}>
            缺的食材会标出来，买齐就能做
          </p>
        </section>
      )}
    </div>
  );
}

function RecipeDetailSheet({
  recipe,
  imageOverride,
  inCombos,
  busy,
  onClose,
  onApplyToday,
  onFavorite,
  onGoCombos,
  onDelete,
  deleteLabel = "删除这道系统食谱",
}: {
  recipe: Recipe;
  /** 客户套餐详情按食物自动配的图（无对应食谱图时用）。 */
  imageOverride?: string;
  inCombos: boolean;
  busy: boolean;
  onClose: () => void;
  onApplyToday: () => void;
  onFavorite: (() => void) | null;
  onGoCombos: () => void;
  /** 删除这道食谱（系统食谱或我添加的）；不显示时传 null。 */
  onDelete: (() => void) | null;
  deleteLabel?: string;
}) {
  const unavailable = recipe.unavailableReason;
  const image = recipeImage(recipe) ?? imageOverride;
  return (
    <Sheet title="食谱搭配" leftLabel="关闭" dirty={false} onClose={onClose}>
      {image && (
        <img
          src={image}
          alt={`${recipe.name}成品菜图`}
          className="mt-[10px] w-full object-cover"
          style={{ aspectRatio: "16 / 10", borderRadius: 24, background: "var(--group)" }}
        />
      )}
      <div className="mt-[14px]">
        <h2 className="text-[26px] font-bold leading-[1.2]">{recipe.name}</h2>
        <p className="mt-1 text-[13px] tabular-nums" style={{ color: "var(--dim)" }}>
          {recipeCategory(recipe)} · {MEAL_LABEL[recipe.mealType]}成品菜
        </p>
      </div>

      <div className="group-card mt-[14px] grid grid-cols-4 px-2 py-[14px]" aria-label={`成品菜营养：热量${recipe.kcal}千卡，蛋白质${fmt1(recipe.protein)}克，碳水${fmt1(recipe.carbs)}克，脂肪${fmt1(recipe.fat)}克`}>
        {(
          [
            [`${fmt(recipe.kcal)}`, "热量 kcal"],
            [`${fmt1(recipe.protein)}g`, "蛋白质"],
            [`${fmt1(recipe.carbs)}g`, "碳水"],
            [`${fmt1(recipe.fat)}g`, "脂肪"],
          ] as const
        ).map(([value, label], i) => (
          <div key={label} className="text-center" style={i > 0 ? { borderLeft: "1px solid var(--hairline)" } : undefined}>
            <p className="text-[22px] font-bold leading-none tabular-nums">{value}</p>
            <p className="mt-[5px] text-[12px]" style={{ color: "var(--dim)" }}>{label}</p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
        以上为成品菜本身{recipe.staple ? `；配主食整套约 ${fmt(recipe.totalKcal)} kcal · 蛋白 ${fmt1(recipe.totalProtein)}g` : ""}（估算）
      </p>

      <div className="mt-[18px] flex items-baseline justify-between gap-3">
        <h3 className="text-[17px] font-bold">食材搭配</h3>
        <span className="text-[12px]" style={{ color: "var(--dim)" }}>买菜自动拆食材</span>
      </div>
      <div className="group-card mt-[10px] px-4 py-1">
        {recipe.dishItems.map((item, i) => (
          <div key={`${item.name}-${i}`} className={`flex items-center justify-between py-[10px] ${i === recipe.dishItems.length - 1 && !recipe.staple ? "" : "hairline-b"}`}>
            <ComboLine parts={[itemDisplayPart(item)]} className="text-[15px] font-medium" />
          </div>
        ))}
        {recipe.staple && (
          <div className="flex items-center justify-between py-[10px]">
            <span className="text-[15px] font-semibold">
              主食 · <ComboLine parts={[itemDisplayPart(recipe.staple)]} />
            </span>
          </div>
        )}
      </div>
      {unavailable && (
        <p className="mt-[10px] rounded-[14px] px-4 py-3 text-[13px] font-medium leading-relaxed" style={{ background: "#fdf0ef", color: "#b42318" }}>
          这道暂不推荐：{unavailable}。先在食材库启用，或把食材加回库里，再加入今日/套餐。
        </p>
      )}

      <div className="mt-[16px] flex gap-[12px]">
        {onFavorite ? (
          <button
            type="button"
            aria-label={inCombos ? `${recipe.name}已在我的套餐，查看我的套餐` : `收藏${recipe.name}到我的套餐`}
            disabled={busy || (unavailable !== null && !inCombos)}
            onClick={inCombos ? onGoCombos : onFavorite}
            className="flex-1 rounded-full text-[16px] font-semibold disabled:opacity-50"
            style={{ minHeight: 54, background: "rgba(120,120,128,0.12)" }}
          >
            {inCombos ? "已在我的套餐" : "收藏到我的套餐"}
          </button>
        ) : (
          <button
            type="button"
            aria-label="查看我的套餐"
            onClick={onGoCombos}
            className="flex-1 rounded-full text-[16px] font-semibold"
            style={{ minHeight: 54, background: "rgba(120,120,128,0.12)" }}
          >
            已在我的套餐
          </button>
        )}
        <button
          type="button"
          aria-label={unavailable ? `${recipe.name}暂不推荐，${unavailable}` : `把${recipe.name}${recipe.staple ? "配主食" : ""}加入今日${MEAL_LABEL[recipe.mealType]}`}
          disabled={busy || unavailable !== null}
          onClick={onApplyToday}
          className="flex-1 rounded-full bg-[var(--ink)] text-[16px] font-semibold text-white disabled:opacity-40"
          style={{ minHeight: 54, boxShadow: "0 10px 26px rgba(0,0,0,0.18)" }}
        >
          加入今日
        </button>
      </div>
      <p className="mt-[10px] text-center text-[12px]" style={{ color: "var(--dim)" }}>
        {["汤类", "炒饭拌饭", "焖菜"].includes(recipeCategory(recipe))
          ? "这道一个菜就够，加入今日只放菜本身，不硬拼主食和另配蔬菜"
          : "加入今日按固定公式配齐碳水+肉鱼虾成品菜+另配蔬菜，份量在正常范围内贴合热量目标，买菜清单合并克数"}
      </p>
      {onDelete && (
        <button
          type="button"
          aria-label={`${deleteLabel}：${recipe.name}`}
          disabled={busy}
          onClick={onDelete}
          className="mx-auto mt-[14px] flex items-center gap-[6px] rounded-full px-[16px] text-[13.5px] font-medium disabled:opacity-50"
          style={{ minHeight: 40, background: "#fdf0ef", color: "#b42318" }}
        >
          <Icon name="trash" size={16} />
          {deleteLabel}
        </button>
      )}
    </Sheet>
  );
}


type SystemImportState = State["systemImport"];

/**
 * 系统内容未导入（2026-12-27 用户定，预览 off2 左）：默认没有系统
 * 食谱和套餐，也不进今日/一周/抽一顿；可选择导入，也可自定义
 * 添加。客户已有自己的内容时收成一条紧凑提示，不挡列表。
 */
function SystemOffCard({
  kind,
  systemImport,
  hasCustom,
  onImport,
  onCustomAdd,
}: {
  kind: "recipes" | "combos";
  systemImport: SystemImportState;
  hasCustom: boolean;
  onImport: () => void;
  onCustomAdd: () => void;
}) {
  if (hasCustom) {
    return (
      <section
        className="flex items-center gap-[12px] rounded-[24px] px-[16px] py-[14px]"
        style={{ background: "var(--cream)" }}
        aria-label={kind === "recipes" ? "系统食谱未导入，只用你的食谱" : "系统套餐未导入，只用你的套餐"}
      >
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold leading-snug">
            {kind === "recipes" ? "系统食谱未导入" : "系统套餐未导入"}
          </span>
          <span className="mt-[2px] block text-[12.5px] leading-snug" style={{ color: "#6e6e73" }}>
            今日 · 一周 · 抽一顿只用你添加的
          </span>
        </span>
        <button
          type="button"
          aria-label="导入系统套餐"
          onClick={onImport}
          className="shrink-0 rounded-full bg-[var(--ink)] px-[16px] text-[13.5px] font-semibold text-white"
          style={{ minHeight: 40 }}
        >
          导入系统
        </button>
      </section>
    );
  }
  return (
    <div className="space-y-[16px]">
      <section aria-label="还没有食谱和套餐" className="px-[6px] pt-[18px] text-center">
        <span
          aria-hidden
          className="mx-auto flex h-[92px] w-[92px] items-center justify-center rounded-[28px]"
          style={{ background: "var(--group)", color: "#aeaeb2" }}
        >
          <Icon name="cloche" size={46} strokeWidth={1.4} />
        </span>
        <h2 className="mt-[20px] text-[22px] font-bold leading-[1.25]">
          {kind === "recipes" ? "还没有食谱和套餐" : "还没有套餐"}
        </h2>
        <p className="mx-auto mt-[8px] max-w-[300px] text-[14px] leading-relaxed" style={{ color: "var(--dim)" }}>
          系统套餐默认不带进来
          <br />
          也不会进今日、一周和抽一顿
        </p>
        <button
          type="button"
          aria-label="导入系统套餐"
          onClick={onImport}
          className="mt-[22px] flex h-[54px] w-full items-center justify-center rounded-full bg-[var(--ink)] text-[16.5px] font-semibold text-white"
          style={{ minHeight: 54, boxShadow: "0 10px 26px rgba(0,0,0,0.18)" }}
        >
          导入系统套餐
        </button>
        <div className="mt-[12px] grid grid-cols-2 gap-[12px]">
          <button
            type="button"
            aria-label="自定义添加，粘贴文字或传图片识别"
            onClick={onCustomAdd}
            className="rounded-full text-[15px] font-semibold"
            style={{ minHeight: 50, background: "rgba(120,120,128,0.12)" }}
          >
            自定义添加
          </button>
          <button
            type="button"
            aria-label="粘贴食谱表，整周表格一次导入多套"
            onClick={onCustomAdd}
            className="rounded-full text-[15px] font-semibold"
            style={{ minHeight: 50, background: "rgba(120,120,128,0.12)" }}
          >
            粘贴食谱表
          </button>
        </div>
      </section>

      <section className="rounded-[24px] px-[18px] py-[16px]" style={{ background: "var(--cream)" }} aria-label="不导入也能用">
        <h3 className="text-[16px] font-bold">不导入也能用</h3>
        <p className="mt-[6px] text-[13.5px] leading-relaxed" style={{ color: "#6e6e73" }}>
          今日、一周、抽一顿只用你添加的
          <br />
          还没有添加时，先按食材科学搭配
        </p>
      </section>

      <section aria-label="系统内容">
        <h3 className="mb-[8px] px-[2px] text-[13px] font-semibold" style={{ color: "var(--dim)" }}>
          系统内容
        </h3>
        <div className="group-card px-[18px] py-[4px]">
          {(
            [{ label: "系统套餐", imported: systemImport.combos }] as const
          ).map((row, i) => (
            <button
              key={row.label}
              type="button"
              aria-label={`${row.label}${row.imported ? "已导入" : "未导入"}，点按选择导入`}
              onClick={onImport}
              className={`flex w-full items-center justify-between py-[13px] text-left ${i === 0 ? "hairline-b" : ""}`}
              style={{ minHeight: 48 }}
            >
              <span className="text-[15px]">{row.label}</span>
              <span className="text-[13.5px]" style={{ color: "var(--dim)" }}>
                {row.imported ? "已导入" : "未导入"}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

/**
 * 导入系统内容（预览 off2 右）：想要哪样导哪样，可只导食谱或只导
 * 套餐；不导不影响使用，也可自定义添加（粘贴文字/食谱表）。
 */
function ImportSystemSheet({
  systemImport,
  busy,
  onClose,
  onImport,
  onCustomAdd,
}: {
  systemImport: SystemImportState;
  busy: boolean;
  onClose: () => void;
  onImport: (args: { recipes: boolean; combos: boolean }) => void;
  onCustomAdd: () => void;
}) {
  const [wantCombos, setWantCombos] = useState(!systemImport.combos);
  const canImport = wantCombos && !systemImport.combos;
  const rows = [
    {
      key: "combos" as const,
      label: "系统套餐",
      sub: `${systemImport.comboTotal} 套 · 早 / 午 / 晚 / 加餐`,
      imported: systemImport.combos,
      checked: systemImport.combos || wantCombos,
      toggle: () => setWantCombos((v) => !v),
      tint: "#fbf3e2",
      ink: "#a07c3f",
    },
  ];
  return (
    <Sheet title="导入系统套餐" leftLabel="关闭" dirty={false} onClose={onClose}>
      <p className="mt-[8px] text-[13.5px]" style={{ color: "var(--dim)" }}>
        想要哪样导哪样，不导不影响使用
      </p>
      <div className="mt-[16px] space-y-[12px]">
        {rows.map((row) => (
          <button
            key={row.key}
            type="button"
            role="checkbox"
            aria-checked={row.checked}
            aria-label={`${row.label}，${row.sub}${row.imported ? "，已导入" : row.checked ? "，已选，点按取消" : "，未选，点按选择"}`}
            disabled={busy || row.imported}
            onClick={row.toggle}
            className="group-card flex w-full items-center gap-[14px] px-[16px] py-[16px] text-left disabled:opacity-70"
            style={{ minHeight: 78 }}
          >
            <span
              aria-hidden
              className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[14px]"
              style={{ background: row.tint, color: row.ink }}
            >
              <Icon name="cloche" size={24} strokeWidth={1.5} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[16.5px] font-bold leading-snug">{row.label}</span>
              <span className="mt-[3px] block text-[13px] tabular-nums" style={{ color: "var(--dim)" }}>
                {row.imported ? `已导入 · ${row.sub}` : row.sub}
              </span>
            </span>
            <span
              aria-hidden
              className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px] text-white"
              style={{
                background: row.checked ? "var(--ink)" : "transparent",
                border: row.checked ? "none" : "1.5px solid rgba(120,120,128,0.4)",
              }}
            >
              {row.checked && <Icon name="check" size={17} strokeWidth={2.2} />}
            </span>
          </button>
        ))}
      </div>
      <p className="mt-[14px] text-[13px]" style={{ color: "var(--dim)" }}>
        导入后可随时删除，删了不再自动回来
      </p>
      <button
        type="button"
        aria-label="导入所选系统内容"
        disabled={busy || !canImport}
        onClick={() => onImport({ recipes: false, combos: wantCombos && !systemImport.combos })}
        className="mt-[14px] flex h-[54px] w-full items-center justify-center rounded-full bg-[var(--ink)] text-[16.5px] font-semibold text-white disabled:opacity-40"
        style={{ minHeight: 54, boxShadow: "0 10px 26px rgba(0,0,0,0.18)" }}
      >
        {busy ? "导入中…" : canImport ? "导入所选" : "已全部导入"}
      </button>
      <button
        type="button"
        aria-label="暂不导入系统内容"
        disabled={busy}
        onClick={onClose}
        className="mt-[12px] w-full rounded-full text-[15.5px] font-semibold disabled:opacity-50"
        style={{ minHeight: 50, background: "rgba(120,120,128,0.12)" }}
      >
        暂不导入
      </button>

      <h3 className="mb-[8px] mt-[24px] px-[2px] text-[13px] font-semibold" style={{ color: "var(--dim)" }}>
        自定义添加
      </h3>
      <div className="group-card px-[18px] py-[4px]">
        {(
          [
            { label: "添加我的套餐", sub: "粘贴文字或传图片，自动拆食材" },
            { label: "粘贴食谱表", sub: "整周表格，一次导入多套" },
          ] as const
        ).map((row, i, arr) => (
          <button
            key={row.label}
            type="button"
            aria-label={`${row.label}，${row.sub}`}
            onClick={onCustomAdd}
            className={`flex w-full items-center gap-[10px] py-[13px] text-left ${i === arr.length - 1 ? "" : "hairline-b"}`}
            style={{ minHeight: 56 }}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[15.5px] font-semibold leading-snug">{row.label}</span>
              <span className="mt-[2px] block text-[12.5px]" style={{ color: "var(--dim)" }}>
                {row.sub}
              </span>
            </span>
            <span style={{ color: "#c7c7cc" }}>
              <Icon name="chevron" size={15} />
            </span>
          </button>
        ))}
      </div>

      <section className="mt-[16px] rounded-[24px] px-[18px] py-[16px]" style={{ background: "var(--cream)" }} aria-label="页面联动">
        <h3 className="text-[16px] font-bold">页面联动</h3>
        <p className="mt-[6px] text-[13.5px] leading-relaxed" style={{ color: "#6e6e73" }}>
          导入或添加后，今日 · 一周 · 抽一顿才从里面选
        </p>
      </section>
    </Sheet>
  );
}

/**
 * 去除 / 恢复系统内容（2026-12-27 用户定）：系统食谱、系统套餐
 * 可以单删（食谱详情 / 套餐卡调整里），也可以在这里全部去除；
 * 删了不会再回来，已删的在这里逐条或全部恢复。删食谱连带对应
 * 系统套餐，恢复任一边另一边一起回来；自建/收藏不动。
 */
function SystemContentSheet({
  kind,
  systemCount,
  removed,
  busy,
  onClose,
  onRemoveAll,
  onRestoreOne,
  onRestoreAll,
}: {
  kind: "recipes" | "combos";
  systemCount: number;
  removed: { key: string; name: string; mealType: MealType; sub?: string }[];
  busy: boolean;
  onClose: () => void;
  onRemoveAll: () => void;
  onRestoreOne: (item: { key: string; name: string; mealType: MealType }) => void;
  onRestoreAll: () => void;
}) {
  const [confirmRemoveAll, setConfirmRemoveAll] = useState(false);
  const isRecipes = kind === "recipes";
  const unit = isRecipes ? "道" : "套";
  const label = isRecipes ? "系统食谱" : "系统套餐";
  return (
    <Sheet title={`去除 / 恢复${label}`} leftLabel="关闭" dirty={false} onClose={onClose}>
      <p className="mt-[10px] text-[13.5px] leading-relaxed" style={{ color: "#6e6e73" }}>
        {isRecipes
          ? "单道在食谱详情里删，这里可以全部去除。删了不会再回来，对应系统套餐一起删，也不再参与生成和冰箱推荐；你自己收藏/自建的套餐不动。想找回在下面恢复，食谱和对应套餐一起回来。已排进一周/今日的会按剩下的套餐重新安排，没有可换的就空着。"
          : "单套在套餐卡「调整」里删，这里可以全部去除。删了不会再回来，也不再参与抽一顿和一周生成；你自建/收藏的套餐不动。想找回在下面恢复。已排进一周/今日的会按剩下的套餐重新安排，没有可换的就空着。"}
      </p>
      <p className="mt-[12px] text-[13px] tabular-nums" style={{ color: "var(--dim)" }}>
        当前{label} {systemCount} {unit} · 已删 {removed.length} {unit}
      </p>

      {confirmRemoveAll ? (
        <div className="mt-[12px] rounded-[18px] px-4 py-3.5" style={{ background: "#fdf0ef" }} role="alert">
          <p className="text-[14.5px] font-semibold leading-relaxed" style={{ color: "#b42318" }}>
            确定去除全部 {systemCount} {unit}{label}？
          </p>
          <p className="mt-1 text-[13px] leading-relaxed" style={{ color: "#6e6e73" }}>
            删了不会自己回来{isRecipes ? "，对应系统套餐一起删" : ""}。之后想找回，还能在这里恢复。
          </p>
          <div className="mt-[12px] grid grid-cols-2 gap-2.5">
            <button
              type="button"
              aria-label="先不去除"
              disabled={busy}
              onClick={() => setConfirmRemoveAll(false)}
              className="rounded-full text-[14px] font-semibold disabled:opacity-50"
              style={{ minHeight: 46, background: "rgba(120,120,128,0.14)" }}
            >
              先不
            </button>
            <button
              type="button"
              aria-label={`确定去除全部${label}`}
              disabled={busy}
              onClick={() => {
                setConfirmRemoveAll(false);
                onRemoveAll();
              }}
              className="rounded-full text-[14px] font-semibold text-white disabled:opacity-50"
              style={{ minHeight: 46, background: "#b42318" }}
            >
              确定去除
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          aria-label={`去除全部${label}，共${systemCount}${unit}`}
          disabled={busy || systemCount === 0}
          onClick={() => setConfirmRemoveAll(true)}
          className="mt-[12px] flex w-full items-center justify-center gap-[6px] rounded-full text-[15px] font-semibold disabled:opacity-40"
          style={{ minHeight: 50, background: "#fdf0ef", color: "#b42318" }}
        >
          <Icon name="trash" size={17} />
          {systemCount === 0 ? `${label}已全部去除` : `去除全部${label}（${systemCount} ${unit}）`}
        </button>
      )}

      <div className="mt-[20px] flex items-baseline justify-between gap-3">
        <h3 className="text-[16px] font-bold">已删除的{label}</h3>
        {removed.length > 1 && (
          <button
            type="button"
            aria-label={`恢复全部已删除的${label}，共${removed.length}${unit}`}
            disabled={busy}
            onClick={onRestoreAll}
            className="shrink-0 rounded-full px-[14px] text-[13px] font-semibold disabled:opacity-50"
            style={{ minHeight: 36, background: "rgba(120,120,128,0.12)" }}
          >
            全部恢复
          </button>
        )}
      </div>
      {removed.length === 0 ? (
        <p className="mt-[10px] text-[13.5px]" style={{ color: "var(--dim)" }}>
          还没有删除的{label}。
        </p>
      ) : (
        <div className="group-card mt-[10px] px-4 py-1">
          {removed.map((item, i) => (
            <div
              key={item.key}
              className={`flex items-center gap-3 py-[10px] ${i === removed.length - 1 ? "" : "hairline-b"}`}
              style={{ contentVisibility: "auto", containIntrinsicSize: "auto 52px" }}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-medium leading-snug">{item.name}</span>
                <span className="mt-0.5 block text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                  {MEAL_LABEL[item.mealType]}{item.sub ? ` · ${item.sub}` : ""}
                </span>
              </span>
              <button
                type="button"
                aria-label={`恢复${item.name}`}
                disabled={busy}
                onClick={() => onRestoreOne(item)}
                className="shrink-0 rounded-full bg-white px-[14px] text-[13px] font-semibold disabled:opacity-50"
                style={{ minHeight: 36, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
              >
                恢复
              </button>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}

// ---------- 我的套餐 / 专属池子 ----------
/**
 * 套餐不可用原因（与服务端同一规则）：任一在用食材已不在食材库或
 * 未启用，整套不推荐/不生成，列表显示原因、加入按钮禁用。
 */
function comboUnavailableReason(combo: Combo, foods: Food[]): string | null {
  const problems: string[] = [];
  for (const item of combo.items) {
    if (item.state !== "normal") continue;
    // 客户上传时没匹配上食材库的样不整套判不可用，生成时放下这一样。
    if (item.foodId === null && !foods.some((f) => f.name === item.name)) continue;
    const food =
      (item.foodId !== null ? foods.find((f) => f.id === item.foodId) : undefined) ??
      foods.find((f) => f.name === item.name);
    if (!food) problems.push(`${item.name}已不在食材库`);
    else if (!food.enabled) problems.push(`${item.name}未启用`);
  }
  return problems.length > 0 ? problems.join("、") : null;
}

/** 套餐固定公式（与服务端同一规则）：碳水主食 + 蛋白成品菜 + 蔬菜，
 * 211；午晚餐蛋白须含肉鱼虾，鸡蛋豆腐不能单独当一餐蛋白；加餐选
 * 1 种。返回缺哪样。 */
function isMeatProtein(name: string): boolean {
  if (/鸡蛋|鹌鹑蛋|牛奶|酸奶|豆浆|豆腐|豆干|香干|千张|天贝|毛豆|黑豆|扁豆|奶酪|蛋白粉|火腿|香肠|燕麦奶|椰子水|拿铁/.test(name)) return false;
  return /鸡|鸭|牛|猪|羊|兔|肉|鱼|虾|贝|蟹|鱿|蛤|蚝|蛏|海蜇|排骨|里脊/.test(name);
}
function comboSlotOrder(item: ComboItem): number {
  const zone = zoneOf(item.category);
  return zone === "主食" ? 0 : zone === "蛋白质" ? 1 : zone === "蔬菜" ? 2 : 3;
}
function comboSlotLabel(item: ComboItem, mealType: MealType): string {
  const zone = zoneOf(item.category);
  if (zone === "主食") return "主食";
  if (zone === "蛋白质") return "蛋白";
  if (zone === "蔬菜") return "蔬果";
  return zone;
}
/**
 * 一个菜就够（2026-12-27 用户定）：晚餐汤类、午餐炒饭拌饭烩饭、
 * 一锅焖菜本身就是一顿，只写菜本身，不硬拼主食蔬菜；其他才
 * 三样拼。共 114 道：汤 52、炒饭拌饭 22、焖菜 40。
 */
function isOneDishRecipe(recipe: Recipe | null): boolean {
  if (!recipe) return false;
  const category = recipeCategory(recipe);
  return category === "汤类" || category === "炒饭拌饭" || category === "焖菜";
}

function comboMissingSlots(combo: Combo, foods: Food[], recipes: Recipe[] = []): string[] {
  const active = combo.items.filter((i) => i.state === "normal");
  const meal = combo.mealType as MealType;
  if (meal === "snack") return active.length >= 1 ? [] : ["加餐食物"];
  // 客户自己上传的套餐原样排餐、不补齐（2026-12-28 用户定）：
  // 只看三样齐不齐——主食、蛋白、蔬果都在就不报缺。食谱表里
  // 清炒绿豆芽、水煮生菜本身就是蔬菜样，不能因为菜名里带
  // 豆芽/生菜就误报「还缺另配蔬菜」。
  if (!combo.isPreset) {
    const zoneOfItem = (i: ComboItem) => {
      const food = (i.foodId !== null ? foods.find((f) => f.id === i.foodId) : undefined) ?? foods.find((f) => f.name === i.name);
      return zoneOf(food?.category ?? i.category);
    };
    const missing: string[] = [];
    if (!active.some((i) => zoneOfItem(i) === "主食")) missing.push("主食");
    if (!active.some((i) => zoneOfItem(i) === "蛋白质")) missing.push("蛋白质");
    if (!active.some((i) => zoneOfItem(i) === "蔬菜")) missing.push("蔬菜水果");
    return missing;
  }
  if (isOneDishRecipe(recipeForCombo(recipes, combo))) return active.length >= 1 ? [] : ["菜本身"];
  const zoneOfItem = (i: ComboItem) => {
    const food = (i.foodId !== null ? foods.find((f) => f.id === i.foodId) : undefined) ?? foods.find((f) => f.name === i.name);
    return zoneOf(food?.category ?? i.category);
  };
  const missing: string[] = [];
  if (!active.some((i) => zoneOfItem(i) === "主食")) missing.push("主食");
  if (meal === "lunch" || meal === "dinner") {
    if (!active.some((i) => isMeatProtein(i.name))) missing.push("肉鱼虾");
  } else if (!active.some((i) => zoneOfItem(i) === "蛋白质")) {
    missing.push("蛋白质");
  }
  if (meal === "lunch" || meal === "dinner") {
    // 另配蔬菜：成品菜内部的蔬菜不算，须另有一份蔬菜。
    const recipe = recipeForCombo(recipes, combo);
    const dishNames = new Set((recipe?.dishItems ?? []).map((i) => i.name));
    const sideVeg = active.some(
      (i) =>
        zoneOfItem(i) === "蔬菜" &&
        !dishNames.has(i.name) &&
        ![...dishNames].some((n) => n.includes(i.name) || i.name.includes(n)) &&
        !(recipe === null && combo.name.includes(i.name.replace(/（[^）]*）/g, ""))),
    );
    if (!sideVeg) missing.push("另配蔬菜");
  } else if (!active.some((i) => zoneOfItem(i) === "蔬菜")) {
    missing.push("蔬菜水果");
  }
  return missing;
}

/** 套餐搭配一行（2026-12-27 用户定）：每套固定三种菜名显示——
 * 碳水菜名 + 蛋白菜名 + 蔬菜菜名，如「全麦吐司 + 水煮蛋 + 小番茄」
 * 「糙米饭 + 番茄牛肉鸡蛋 + 油菜」。合并写法（燕麦鸡蛋碗、红薯配
 * 豆浆、番茄鸡蛋荞麦面）拆成三种菜名；成品菜是一道菜不拆食材，
 * 菜里的蔬菜不算另配蔬菜；无肉菜补的肉写进蛋白位「番茄炒蛋配
 * 鸡胸」，顿顿有肉一眼看清。早餐蔬果是瓜果，不用生菜菠菜。
 * 加餐选 1 种，只写本身。食材明细仍在点开的调整区里看。 */
/**
 * 第三样另配蔬菜写做法菜名，不写光食材名（2026-12-27 用户定）：
 * 清炒白菜、蒜蓉西兰花、水煮生菜、凉拌菠菜。少油做法：叶菜清炒/
 * 水煮/凉拌，瓜果凉拌，菌菇清炒。没收录的蔬菜默认清炒。
 */
const SIDE_VEG_DISH: Record<string, string> = {
  白菜: "清炒白菜",
  西兰花: "蒜蓉西兰花",
  生菜: "水煮生菜",
  菠菜: "凉拌菠菜",
  油菜: "清炒油菜",
  包菜: "清炒包菜",
  芹菜: "清炒芹菜",
  黄瓜: "凉拌黄瓜",
  番茄: "凉拌番茄",
  圣女果: "凉拌小番茄",
  冬瓜: "清炒冬瓜",
  丝瓜: "清炒丝瓜",
  苦瓜: "凉拌苦瓜",
  茄子: "蒸茄子",
  彩椒: "清炒彩椒",
  青椒: "清炒青椒",
  胡萝卜: "清炒胡萝卜",
  白萝卜: "清炒白萝卜",
  莲藕: "凉拌藕片",
  木耳: "凉拌木耳",
  香菇: "清炒香菇",
  金针菇: "凉拌金针菇",
  平菇: "清炒平菇",
  杏鲍菇: "清炒杏鲍菇",
  豆芽: "清炒豆芽",
  绿豆芽: "清炒绿豆芽",
  黄豆芽: "清炒黄豆芽",
  芦笋: "清炒芦笋",
  秋葵: "凉拌秋葵",
  韭菜: "清炒韭菜",
  蒜苗: "清炒蒜苗",
  韭菜花: "清炒韭菜花",
  紫甘蓝: "凉拌紫甘蓝",
  上海青: "清炒上海青",
  西兰苔: "蒜蓉西兰苔",
  白玉菇: "清炒白玉菇",
  海鲜菇: "清炒海鲜菇",
  鹿茸菇: "清炒鹿茸菇",
  糯米笋: "清炒糯米笋",
  豌豆尖: "清炒豌豆尖",
  裙带菜: "凉拌裙带菜",
  海带: "凉拌海带",
  紫菜: "紫菜汤",
  豆角: "清炒豆角",
  四季豆: "清炒四季豆",
  荷兰豆: "清炒荷兰豆",
  玉米笋: "清炒玉米笋",
  娃娃菜: "清炒娃娃菜",
  菜花: "清炒菜花",
  花菜: "清炒花菜",
  茼蒿: "凉拌茼蒿",
  空心菜: "清炒空心菜",
  苋菜: "清炒苋菜",
  莴笋: "凉拌莴笋",
  洋葱: "清炒洋葱",
  南瓜: "蒸南瓜",
  西葫芦: "清炒西葫芦",
  口蘑: "清炒口蘑",
  茶树菇: "清炒茶树菇",
  猴头菇: "清炒猴头菇",
  竹笋: "清炒竹笋",
  春笋: "清炒春笋",
  芦蒿: "清炒芦蒿",
  枸杞叶: "清炒枸杞叶",
  红薯叶: "清炒红薯叶",
  香菜: "凉拌香菜",
  泡椒: "泡椒小菜",
  菌菇: "清炒香菇",
  油麦菜: "清炒油麦菜",
  菜心: "清炒菜心",
  豆苗: "清炒豆苗",
  芥蓝: "蒜蓉芥蓝",
  香椿: "凉拌香椿",
  虫草花: "凉拌虫草花",
  银耳: "凉拌银耳",
  百合: "清炒百合",
  // 水果作第三样时写本身，不加做法。
  苹果: "苹果",
  香蕉: "香蕉",
  橙子: "橙子",
  蓝莓: "蓝莓",
  草莓: "草莓",
  猕猴桃: "猕猴桃",
  梨: "梨",
  葡萄: "葡萄",
  西瓜: "西瓜",
  火龙果: "火龙果",
  柚子: "柚子",
  牛油果: "牛油果",
  柠檬: "柠檬",
  菠萝: "菠萝",
};

function sideVegDishName(name: string): string {
  const base = name.replace(/（[^）]*）/g, "").trim();
  return SIDE_VEG_DISH[base] ?? `清炒${base}`;
}

/** 套餐名去掉星期/餐次前缀显示（周一这种识别词不需要）。 */
function cleanComboDisplayName(name: string): string {
  return name
    .replace(
      /^(?:周[一二三四五六日天]|星期[一二三四五六日天]|第[一二三四五六七1-7]天|[Dd]ay\s*[1-7])\s*(?:早餐|午餐|晚餐|加餐)?\s*[·:：]?\s*/,
      "",
    )
    .replace(/^(?:早餐|午餐|晚餐|加餐)\s*[·:：]\s*/, "")
    .trim();
}

function comboPairingLabel(combo: Combo, recipes: Recipe[] = []): string {
  const meal = combo.mealType as MealType;
  // 客户上传的套餐名本身就是三样菜名（糙米饭+凉拌鸡丝+
  // 清炒绿豆芽），原样显示，不再拿套餐名当蛋白菜名拼一遍。
  const displayName = cleanComboDisplayName(combo.name);
  if (!combo.isPreset && displayName.includes("+")) {
    return displayName.split("+").map((p) => p.trim()).filter(Boolean).join(" + ");
  }
  const clean = (name: string): string => {
    let n = name.replace(/（[^）]*）/g, "").trim();
    if (n === "全麦面包" && meal === "breakfast") n = "全麦吐司";
    else if (n === "燕麦片") n = "燕麦";
    else if (n === "圣女果") n = "小番茄";
    else if (n === "鸡蛋" && meal === "breakfast") n = displayName.includes("蒸蛋") ? "蒸蛋" : "水煮蛋";
    else if (n === "无糖酸奶") n = "酸奶";
    else if (n === "低脂牛奶") n = "牛奶";
    else if (n === "鸡胸肉") n = "鸡胸";
    else if (n === "鸡腿肉") n = "鸡腿";
    return n;
  };
  const active = combo.items.filter((i) => i.state === "normal");
  if (active.length === 0 || meal === "snack") return displayName;
  const stapleItem =
    active.filter((i) => zoneOf(i.category) === "主食").sort((a, b) => b.grams - a.grams)[0] ?? null;
  if (meal === "breakfast") {
    // 早餐三种菜名：碳水 + 蛋白 + 瓜果，合并名拆开逐样写菜名。
    // 番茄鸡蛋饼/番茄鸡蛋荞麦面是成品菜，保留菜名作蛋白位，
    // 第三样是另配的瓜果。
    const sideVeg =
      active.find((i) => zoneOf(i.category) === "蔬菜" && !displayName.includes(clean(i.name))) ?? null;
    if ((displayName === "番茄鸡蛋饼" || displayName === "菠菜鸡蛋饼") && stapleItem && sideVeg) {
      return [clean(stapleItem.name), displayName, clean(sideVeg.name)].join(" + ");
    }
    if (displayName === "番茄鸡蛋荞麦面" && stapleItem && sideVeg) {
      return [clean(stapleItem.name), "番茄炒蛋", clean(sideVeg.name)].join(" + ");
    }
    const proteinItem =
      active.filter((i) => zoneOf(i.category) === "蛋白质").sort((a, b) => b.protein - a.protein)[0] ?? null;
    const vegItem =
      active.filter((i) => zoneOf(i.category) === "蔬菜").sort((a, b) => b.grams - a.grams)[0] ?? null;
    // 豆浆/牛奶是这一顿的一部分，标题蛋白位带上，不漏写。
    const drinkItem =
      active.find((i) => /豆浆|牛奶|燕麦奶/.test(i.name) && i !== proteinItem) ?? null;
    const parts = [
      stapleItem ? clean(stapleItem.name) : null,
      proteinItem
        ? clean(proteinItem.name) + (drinkItem ? clean(drinkItem.name) : "")
        : drinkItem
          ? clean(drinkItem.name)
          : null,
      vegItem ? clean(vegItem.name) : null,
    ].filter((p): p is string => p !== null);
    return parts.length > 0 ? parts.join(" + ") : displayName;
  }
  const recipe = recipeForCombo(recipes, combo);
  // 一个菜就够：汤/炒饭/一锅焖菜只写菜本身。
  if (isOneDishRecipe(recipe)) return recipe?.name ?? displayName;
  const dishRaw = (recipe?.name ?? displayName).trim();
  if (!dishRaw) return displayName;
  // 菜名已含主食时去掉主食部分，保证固定三种菜名不重复。
  const dish = dishNameWithoutStaple(dishRaw, stapleItem?.name ?? null) || dishRaw;
  const dishNames = new Set((recipe?.dishItems ?? []).map((i) => i.name));
  // 另配蔬菜是套餐里菜外补的那份（排在最后），菜里的蔬菜不算。
  const sideCandidates = active.filter(
    (i) => zoneOf(i.category) === "蔬菜" && !dishNames.has(i.name) && i.name !== stapleItem?.name,
  );
  const sideVeg =
    sideCandidates.find((i) => !dishRaw.includes(clean(i.name))) ??
    sideCandidates[sideCandidates.length - 1] ??
    null;
  // 无肉成品菜补的肉（不在菜食材里）写进蛋白位，如「番茄炒蛋配鸡胸」。
  const addedMeat =
    recipe !== null && ![...dishNames].some((n) => isMeatProtein(n))
      ? active.find((i) => isMeatProtein(i.name) && !dishNames.has(i.name)) ?? null
      : null;
  const parts: string[] = [];
  if (stapleItem) parts.push(clean(stapleItem.name));
  parts.push(addedMeat ? `${dish}配${clean(addedMeat.name)}` : dish);
  // 第三样蔬菜写做法菜名：清炒白菜/蒜蓉西兰花/水煮生菜/凉拌菠菜。
  if (sideVeg) parts.push(sideVegDishName(sideVeg.name));
  return parts.join(" + ");
}

function ComboList({
  combos,
  emptyGuide,
  foods,
  expanded,
  setExpanded,
  comboDay,
  setComboDay,
  onUpdateItems,
  onReplace,
  onApply,
  onSplit,
  onEdit,
  onDelete,
  onAdd,
  onOpenRecipe,
  recipes,
  systemImported,
  removedCount,
  onManageSystem,
  busy = false,
}: {
  combos: Combo[];
  emptyGuide: ReactNode;
  recipes: Recipe[];
  systemImported: boolean;
  removedCount: number;
  onManageSystem: () => void;
  onOpenRecipe: (combo: Combo) => void;
  foods: Food[];
  expanded: number;
  setExpanded: (id: number) => void;
  comboDay: number;
  setComboDay: (d: number) => void;
  onUpdateItems: (combo: Combo, items: ComboItem[]) => void;
  onReplace: (combo: Combo, index: number) => void;
  onApply: (id: number, target: "today" | "week") => void;
  onSplit: (id: number) => void;
  onEdit: (combo: Combo) => void;
  onDelete: (combo: Combo) => void;
  onAdd: () => void;
  busy?: boolean;
}) {
  const [mealFilter, setMealFilter] = useState<"all" | MealType>("all");
  // 套餐左滑删除：同一时间只展开一张卡，点删除走原确认弹窗。
  const [openSwipeComboId, setOpenSwipeComboId] = useState<number | null>(null);
  const mealOrder: MealType[] = ["breakfast", "lunch", "dinner", "snack"];
  // 可用在前、不可用沉底：不可用 = 食材不在库/未启用，或还缺样不能加入；
  // 组内仍按餐次、id 原顺序。
  const blockedIds = new Set(
    combos
      .filter(
        (c) =>
          comboUnavailableReason(c, foods) !== null ||
          (c.isPreset && comboMissingSlots(c, foods, recipes).length > 0),
      )
      .map((c) => c.id),
  );
  const visible = combos
    .filter((c) => mealFilter === "all" || c.mealType === mealFilter)
    .sort(
      (a, b) =>
        Number(blockedIds.has(a.id)) - Number(blockedIds.has(b.id)) ||
        mealOrder.indexOf(a.mealType as MealType) - mealOrder.indexOf(b.mealType as MealType) ||
        a.id - b.id,
    );
  const filterOptions: { value: "all" | MealType; label: string }[] = [
    { value: "all", label: "全部" },
    { value: "breakfast", label: "早餐" },
    { value: "lunch", label: "午餐" },
    { value: "dinner", label: "晚餐" },
    { value: "snack", label: "加餐" },
  ];
  return (
    <div className="space-y-[10px]">
      {/* ref2：餐次胶囊筛选 + 右侧套数；全部组合都显示、不分页不隐藏，
          439 道食谱全拼套餐 + 早餐/加餐都在，每个筛选下该餐次全部
          套餐都列出来（卡片 content-visibility 跳过屏外渲染保滑动）。 */}
      <div className="flex items-center gap-[6px]" role="tablist" aria-label="按餐次筛选套餐">
        {filterOptions.map((opt) => {
          const active = mealFilter === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={`${opt.label}套餐`}
              onClick={() => setMealFilter(opt.value)}
              className="shrink-0 rounded-full px-[15px] text-[14px]"
              style={{
                minHeight: 36,
                height: 36,
                background: active ? "var(--ink)" : "rgba(120,120,128,0.12)",
                color: active ? "#ffffff" : "#6e6e73",
                fontWeight: active ? 600 : 400,
              }}
            >
              {opt.label}
            </button>
          );
        })}
        <span className="ml-auto shrink-0 text-[13px] tabular-nums" style={{ color: "var(--dim)" }} aria-label={`共${visible.length}套`}>
          {visible.length}套
        </span>
      </div>
      {systemImported && combos.length > 0 && (
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`去除或恢复系统套餐，已删除${removedCount}套`}
          onClick={onManageSystem}
          className="flex items-center gap-[6px] rounded-full px-[14px] text-[13px] font-medium"
          style={{ minHeight: 36, background: "rgba(120,120,128,0.12)", color: "#3a3a3c" }}
        >
          <Icon name="trash" size={15} />
          去除 / 恢复系统套餐
        </button>
        {removedCount > 0 && (
          <span className="text-[12.5px] tabular-nums" style={{ color: "var(--dim)" }}>
            已删 {removedCount} 套，可恢复
          </span>
        )}
      </div>
      )}
      {combos.length === 0 ? (
        emptyGuide
      ) : visible.length === 0 ? (
        <EmptyState
          icon="cloche"
          title={`${MEAL_LABEL[mealFilter as MealType]}还没有套餐`}
          sub="粘贴一段博主食谱文字，拆开挑着要，就能建一套自己的搭配。"
          actionLabel="添加套餐"
          onAction={onAdd}
          secondaryLabel="查看全部套餐"
          onSecondary={() => setMealFilter("all")}
        />
      ) : null}
      <div className="space-y-[10px]">
        {visible.map((combo) => {
          const open = expanded === combo.id;
          const unavailable = comboUnavailableReason(combo, foods);
          const missing = comboMissingSlots(combo, foods, recipes);
          // 客户自己上传的菜缺样不挡：加入/生成都按套餐原样，不补齐。
          const blocked = unavailable !== null || (combo.isPreset && missing.length > 0);
          const meal = combo.mealType as MealType;
          const recipe = recipeForCombo(recipes, combo);
          // 实物图：对应食谱成品图优先；没有对应食谱的客户套餐
          // 按食物自动配图（comboImageSrc）。
          const image = comboImageSrc(combo, recipes);
          // 菜+量一行（预览 qty3）：与今日/一周/抽一顿/冰箱逐字一致。
          const parts = comboDisplayParts(combo, recipes);
          const pairing = partsText(parts);
          return (
            <SwipeDeleteRow
              key={combo.id}
              rounded
              open={openSwipeComboId === combo.id}
              onOpenChange={(open) => setOpenSwipeComboId(open ? combo.id : null)}
              onSwipeStart={() => {
                if (openSwipeComboId !== combo.id) setOpenSwipeComboId(null);
              }}
              deleteLabel={`左滑删除套餐${combo.name}`}
              deleting={busy}
              onDelete={() => {
                setOpenSwipeComboId(null);
                onDelete(combo);
              }}
            >
            <section
              className="bg-white"
              style={{ borderRadius: 24, border: "1px solid rgba(0,0,0,0.05)", boxShadow: "0 8px 28px rgba(31,38,60,0.07)", contentVisibility: "auto", containIntrinsicSize: "auto 102px" }}
              aria-label={`套餐 ${pairing}（${combo.name}）`}
            >
              <div className="flex items-center gap-[12px] p-[14px]">
                {image ? (
                  <img
                    src={image}
                    alt={`${pairing}成品图`}
                    loading="lazy"
                    className="shrink-0 object-cover"
                    style={{ width: 72, height: 72, borderRadius: 16, background: "var(--group)" }}
                  />
                ) : (
                  <span
                    aria-hidden
                    className="flex shrink-0 items-center justify-center"
                    style={{ width: 72, height: 72, borderRadius: 16, background: "var(--group)", color: "var(--dim)" }}
                  >
                    <Icon name="cloche" size={40} strokeWidth={1.5} />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="shrink-0 rounded-full px-[10px] py-[2px] text-[12px] leading-[1.4]"
                      style={{ background: "rgba(120,120,128,0.12)", color: "#6e6e73" }}
                    >
                      {MEAL_LABEL[meal]}
                    </span>
                    <button
                      type="button"
                      aria-label={`${open ? "收起" : "调整"}套餐${pairing}（${combo.name}）`}
                      aria-expanded={open}
                      onClick={() => setExpanded(open ? -1 : combo.id)}
                      className="ml-auto shrink-0 text-[12.5px]"
                      style={{ minHeight: 28, color: "var(--dim)" }}
                    >
                      {open ? "收起" : "调整"}
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label={`看搭配 ${pairing}（${combo.name}）`}
                    onClick={() => onOpenRecipe(combo)}
                    className="mt-[6px] w-full text-left text-[15px] font-bold leading-[1.35]"
                    style={{ minHeight: 24, overflowWrap: "anywhere" }}
                  >
                    <ComboLine parts={parts} />
                  </button>
                  {unavailable && (
                    <p className="mt-[3px] text-[12px] font-medium leading-snug" style={{ color: "#b42318" }}>
                      不可用 · {unavailable}
                    </p>
                  )}
                  {!unavailable && missing.length > 0 && (
                    <p
                      className="mt-[3px] text-[12px] font-medium leading-snug"
                      style={{ color: combo.isPreset ? "#b42318" : "#6e6e73" }}
                    >
                      {combo.isPreset
                        ? `还缺${missing.join("、")}，补齐后才能加入`
                        : `还缺${missing.join("、")}，加入后按套餐原样排餐`}
                    </p>
                  )}
                  <div className="mt-[8px] flex items-center gap-2">
                    <span className="text-[14px] tabular-nums" style={{ color: "var(--dim)" }}>
                      约{fmt(combo.kcal)} kcal
                    </span>
                    <button
                      type="button"
                      aria-label={blocked ? `${pairing}（${combo.name}）暂不能加入今日` : `把${pairing}（${combo.name}）加入今日${MEAL_LABEL[meal]}`}
                      disabled={busy || blocked}
                      onClick={() => onApply(combo.id, "today")}
                      className="ml-auto shrink-0 rounded-full bg-[var(--ink)] px-[16px] text-[14px] font-semibold text-white disabled:opacity-40"
                      style={{ minHeight: 36, height: 36 }}
                    >
                      加入今日
                    </button>
                  </div>
                </div>
              </div>
              {open && (
                <div className="px-3.5 pb-3.5">
                  <ul>
                    {combo.items.map((item, index) => {
                      const off = item.state !== "normal";
                      const itemFood = item.foodId !== null ? foods.find((f) => f.id === item.foodId) : foods.find((f) => f.name === item.name);
                      return (
                        <li key={`${item.name}-${index}`} className="hairline-b flex items-center gap-2.5 py-2.5">
                          <CategoryTile category={item.category} name={item.name} size={34} />
                          <span className="min-w-0 flex-1" style={{ opacity: off ? 0.45 : 1 }}>
                            <span className="block truncate text-[14px] font-semibold leading-snug" style={{ textDecoration: item.state === "removed" ? "line-through" : "none" }}>
                              {comboSlotLabel(item, meal)} · <ComboLine parts={[itemDisplayPart(item)]} />
                              {!off && !itemFood && <span className="ml-1.5 text-[11px] font-medium" style={{ color: "#b42318" }}>已不在食材库</span>}
                              {!off && itemFood && !itemFood.enabled && <span className="ml-1.5 text-[11px] font-medium" style={{ color: "#b42318" }}>未启用</span>}
                              {item.state === "unavailable" && <span className="ml-1.5 text-[11px] font-medium" style={{ color: "#6e6e73" }}>买不到</span>}
                            </span>
                            <span className="block text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                              {item.kcal} kcal · 蛋白 {item.protein}g
                            </span>
                          </span>
                          {off ? (
                            <button
                              type="button"
                              aria-label={`恢复${item.name}`}
                              disabled={busy}
                              onClick={() => onUpdateItems(combo, combo.items.map((i, idx) => (idx === index ? { ...i, state: "normal" as const } : i)))}
                              className="shrink-0 rounded-full bg-white px-3 text-[12px] font-medium disabled:opacity-50"
                              style={{ minHeight: 32, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
                            >
                              恢复
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                aria-label={`划掉${item.name}，不爱吃`}
                                disabled={busy}
                                onClick={() => onUpdateItems(combo, combo.items.map((i, idx) => (idx === index ? { ...i, state: "removed" as const } : i)))}
                                className="shrink-0 rounded-full bg-white px-2.5 text-[12px] disabled:opacity-50"
                                style={{ minHeight: 32, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
                              >
                                划掉
                              </button>
                              <button
                                type="button"
                                aria-label={`${item.name}买不到`}
                                disabled={busy}
                                onClick={() => onUpdateItems(combo, combo.items.map((i, idx) => (idx === index ? { ...i, state: "unavailable" as const } : i)))}
                                className="shrink-0 rounded-full bg-white px-2.5 text-[12px] disabled:opacity-50"
                                style={{ minHeight: 32, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
                              >
                                买不到
                              </button>
                              <button
                                type="button"
                                aria-label={`同类替换${item.name}`}
                                disabled={busy}
                                onClick={() => onReplace(combo, index)}
                                className="shrink-0 rounded-full bg-white px-2.5 text-[12px] disabled:opacity-50"
                                style={{ minHeight: 32, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
                              >
                                替换
                              </button>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  <p className="mt-2.5 text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                    {recipe ? `食谱 · ${recipe.name}` : combo.source} · 当前合计 {fmt(combo.kcal)} kcal · 蛋白 {combo.protein}g（估算，加入时整套原样，买菜清单自动合并克数）
                  </p>
                  {(unavailable || missing.length > 0) && (
                    <p
                      className="mt-2.5 text-[12px] font-medium leading-relaxed"
                      style={{ color: unavailable || combo.isPreset ? "#b42318" : "#6e6e73" }}
                    >
                      {unavailable
                        ? `这套暂不可用：${unavailable}。先在食材库启用，或把这样食材替换/恢复；在此之前不会被推荐或生成。`
                        : combo.isPreset
                          ? `这套还缺${missing.join("、")}：划掉/标买不到后要用同类替换或恢复，按固定公式补齐碳水+蛋白成品菜+蔬菜（午晚餐须含肉鱼虾），才能加入今日/一周、被抽一顿和冰箱推荐。`
                          : `这套还缺${missing.join("、")}：加入今日/一周生成都按套餐原样排餐，不加食材不改克数；想补齐就在这里调整套餐本身。`}
                    </p>
                  )}
                  <div className="mt-3 grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      aria-label={blocked ? `${combo.name}暂不能加入今日` : `把${combo.name}加入今日`}
                      disabled={busy || blocked}
                      onClick={() => onApply(combo.id, "today")}
                      className="rounded-full bg-[var(--ink)] py-2.5 text-[13px] font-semibold text-white disabled:opacity-40"
                      style={{ minHeight: 44 }}
                    >
                      加入今日{MEAL_LABEL[meal]}
                    </button>
                    <button
                      type="button"
                      aria-label={blocked ? `${combo.name}暂不能放入本周` : `把${combo.name}放入本周`}
                      disabled={busy || blocked}
                      onClick={() => onApply(combo.id, "week")}
                      className="rounded-full bg-white py-2.5 text-[13px] font-semibold disabled:opacity-40"
                      style={{ minHeight: 44, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
                    >
                      放入本周{WEEK_LABELS[comboDay]}
                    </button>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {WEEK_LABELS.map((label, i) => (
                      <Chip key={label} active={comboDay === i} ariaLabel={`放入${label}`} onClick={() => setComboDay(i)}>
                        {label}
                      </Chip>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" disabled={busy} aria-label={`拆入池子 ${combo.name}`} onClick={() => onSplit(combo.id)} className="rounded-full px-3.5 text-[12px] font-medium" style={{ minHeight: 36, background: "rgba(120,120,128,0.12)" }}>
                      拆入我的池子
                    </button>
                    <button type="button" aria-label={`编辑套餐${combo.name}`} onClick={() => onEdit(combo)} className="rounded-full px-3.5 text-[12px] font-medium" style={{ minHeight: 36, background: "rgba(120,120,128,0.12)" }}>
                      编辑
                    </button>
                    <button type="button" disabled={busy} aria-label={`删除套餐${combo.name}`} onClick={() => onDelete(combo)} className="rounded-full px-3.5 text-[12px] font-medium" style={{ minHeight: 36, background: "#fdf0ef", color: "#b42318" }}>
                      删除
                    </button>
                  </div>
                </div>
              )}
            </section>
            </SwipeDeleteRow>
          );
        })}
      </div>
      {visible.length > 0 && (
        <p className="pt-0.5 text-center text-[11.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
          点开套餐可加入一周 · 替换食材 · 左滑可删除
        </p>
      )}
    </div>
  );
}

function FoodDetailSheet({
  food,
  foods,
  combos,
  recipes,
  onOpenRecipe,
  busy,
  onClose,
  onPreference,
  onToggle,
  onUpdate,
  onAddToToday,
  onReplace,
  onAddToCombo,
  onCreateCombo,
  onNotice,
  onDelete,
}: {
  food: Food;
  foods: Food[];
  combos: Combo[];
  recipes: Recipe[];
  onOpenRecipe: (recipe: Recipe) => void;
  busy: boolean;
  onClose: () => void;
  onPreference: (p: FoodPref) => void;
  onToggle: () => void;
  onUpdate: (args: {
    name: string;
    category: string;
    grams: number;
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
    fiber: number;
    meals: MealType[];
  }) => Promise<unknown>;
  onAddToToday: () => void;
  onReplace: (toFoodId: number) => void;
  onAddToCombo: (comboId: number) => void;
  onCreateCombo: () => void;
  onNotice: (msg: string) => void;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [showComboPicker, setShowComboPicker] = useState(false);
  const [comboQuery, setComboQuery] = useState("");
  const [name, setName] = useState(food.name);
  const [category, setCategory] = useState(zoneOf(food.category));
  const [grams, setGrams] = useState(String(food.grams));
  const [kcal, setKcal] = useState(String(food.kcal));
  const [protein, setProtein] = useState(String(food.protein));
  const [carbs, setCarbs] = useState(String(food.carbs));
  const [fat, setFat] = useState(String(food.fat));
  const [fiber, setFiber] = useState(String(food.fiber));
  const [error, setError] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const editDirty =
    editing &&
    (name !== food.name ||
      category !== food.category ||
      grams !== String(food.grams) ||
      kcal !== String(food.kcal) ||
      protein !== String(food.protein) ||
      carbs !== String(food.carbs) ||
      fat !== String(food.fat) ||
      fiber !== String(food.fiber));

  const tag = nutritionTag(food);
  const catStyle = CATEGORY_STYLE[zoneOf(food.category)] ?? { bg: "var(--tile)", ink: "var(--tile-ink)" };
  const replacements = foods
    .filter(
      (f) =>
        zoneOf(f.category) === zoneOf(food.category) &&
        f.id !== food.id &&
        f.enabled &&
        f.preference !== "dislike" &&
        f.preference !== "unavailable",
    )
    .sort(
      (a, b) =>
        Number(subRoleOf(b.name) === subRoleOf(food.name)) -
          Number(subRoleOf(a.name) === subRoleOf(food.name)) ||
        Math.abs(per100(a, a.kcal) - per100(food, food.kcal)) -
          Math.abs(per100(b, b.kcal) - per100(food, food.kcal)),
    )
    .slice(0, 3);
  const relatedRecipes = recipes.filter(
    (r) =>
      r.dishItems.some((i) => i.name === food.name) ||
      (r.staple !== null && r.staple.name === food.name),
  );

  const toggleMeal = (type: MealType) => {
    const current = food.meals as MealType[];
    const next = current.includes(type) ? current.filter((m) => m !== type) : [...current, type];
    if (next.length === 0) {
      onNotice("至少留一个适合餐次");
      return;
    }
    void onUpdate({
      name: food.name,
      category: food.category,
      grams: food.grams,
      kcal: food.kcal,
      protein: food.protein,
      carbs: food.carbs,
      fat: food.fat,
      fiber: food.fiber,
      meals: next,
    }).catch(() => undefined);
  };

  const submitEdit = async () => {
    if (!name.trim()) return setError("先填食物名称");
    const num = (v: string) => (v.trim() === "" ? NaN : Number(v));
    const g = num(grams);
    if (!Number.isFinite(g) || g <= 0 || g > 2000) return setError("每份克数要填 1–2000 之间的数字");
    const k = num(kcal);
    if (!Number.isFinite(k) || k < 0 || k > 3000) return setError("每份热量要填 0–3000 之间的数字（kcal）");
    for (const [label, v] of [["蛋白质", protein], ["碳水", carbs], ["脂肪", fat], ["纤维", fiber]] as const) {
      const n = v.trim() === "" ? 0 : Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 300) return setError(`${label}要填 0–300 之间的数字，不填按 0 算`);
    }
    setError("");
    setSavingEdit(true);
    try {
      await onUpdate({
        name: name.trim(),
        category,
        grams: g,
        kcal: k,
        protein: Number(protein || 0),
        carbs: Number(carbs || 0),
        fat: Number(fat || 0),
        fiber: Number(fiber || 0),
        meals: food.meals as MealType[],
      });
      setEditing(false);
      onNotice(`「${name.trim()}」已更新`);
    } catch {
      // mutation onError already toasts the reason
    } finally {
      setSavingEdit(false);
    }
  };

  const inputCls = "w-full rounded-[14px] px-3.5 py-3 text-[15px] tabular-nums";
  const inputStyle = { background: "rgba(120,120,128,0.10)" } as const;
  const numField = (
    label: string,
    value: string,
    set: (v: string) => void,
    field: object,
  ) => (
    <label className="block">
      <span className="mb-1.5 block text-[12px]" style={{ color: "var(--dim)" }}>{label}</span>
      <input
        aria-label={label}
        {...field}
        inputMode="decimal"
        value={value}
        onChange={(e) => set(e.target.value)}
        className={inputCls}
        style={inputStyle}
      />
    </label>
  );

  return (
    <Sheet
      title="食物详情"
      leftLabel="关闭"
      rightLabel={editing ? "收起" : "编辑"}
      onRight={() => setEditing(!editing)}
      dirty={editDirty}
      saving={savingEdit}
      onClose={onClose}
    >
      <div className="mt-[14px] flex items-center gap-[14px]">
        <CategoryTile category={food.category} name={food.name} size={56} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[24px] font-bold leading-[1.25]">{food.name}</h2>
          <div className="mt-[6px] flex flex-wrap gap-[6px]">
            <span
              className="rounded-full px-[10px] py-[3px] text-[12px] font-medium leading-[1.4]"
              style={{ background: catStyle.bg, color: catStyle.ink }}
            >
              {zoneOf(food.category)}{subgroupOf(food) !== zoneOf(food.category) ? ` · ${subgroupOf(food)}` : ""}
            </span>
            {tag && (
              <span
                className="rounded-full px-[10px] py-[3px] text-[12px] font-medium leading-[1.4]"
                style={{ background: tag.bg, color: tag.ink }}
              >
                {tag.label}
              </span>
            )}
            {basisOf(food) && (
              <span
                className="rounded-full px-[10px] py-[3px] text-[12px] font-medium leading-[1.4]"
                style={{ background: "rgba(120,120,128,0.10)", color: "#6e6e73" }}
              >
                每100g · {basisOf(food)}
              </span>
            )}
            {!food.enabled && (
              <span
                className="rounded-full px-[10px] py-[3px] text-[12px] font-medium leading-[1.4]"
                style={{ background: "rgba(120,120,128,0.14)", color: "#6e6e73" }}
              >
                已停用
              </span>
            )}
            {!food.isDefault && (
              <span
                className="rounded-full px-[10px] py-[3px] text-[12px] font-medium leading-[1.4]"
                style={{ background: "rgba(120,120,128,0.14)", color: "#6e6e73" }}
              >
                自定义
              </span>
            )}
          </div>
        </div>
        <span className="shrink-0 text-right">
          <span className="block text-[28px] font-bold leading-none tabular-nums">
            {fmt(Math.round(per100(food, food.kcal)))}
          </span>
          <span className="mt-[4px] block text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
            kcal / 100g
          </span>
        </span>
      </div>

      {FOOD_NOTES[food.name] && (
        <p className="mt-[12px] rounded-[14px] px-[14px] py-[10px] text-[13.5px] leading-relaxed" style={{ background: "rgba(120,120,128,0.08)", color: "#3a3a3c" }}>
          营养备注：{FOOD_NOTES[food.name]}
        </p>
      )}

      {editing ? (
        <div className="mt-[20px] space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-[12px]" style={{ color: "var(--dim)" }}>食物名称</span>
            <input
              aria-label="食物名称"
              {...FIELDS.updateFood.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputCls}
              style={inputStyle}
            />
          </label>
          <div>
            <p className="mb-2 text-[12px]" style={{ color: "var(--dim)" }}>区域</p>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((cat) => (
                <Chip key={cat} active={category === cat} ariaLabel={`区域${cat}`} onClick={() => setCategory(cat)}>
                  {cat}
                </Chip>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {numField("每份克数 (g)", grams, setGrams, FIELDS.updateFood.grams)}
            {numField("每份热量 (kcal)", kcal, setKcal, FIELDS.updateFood.kcal)}
            {numField("蛋白质 (g)", protein, setProtein, FIELDS.updateFood.protein)}
            {numField("碳水 (g)", carbs, setCarbs, FIELDS.updateFood.carbs)}
            {numField("脂肪 (g)", fat, setFat, FIELDS.updateFood.fat)}
            {numField("纤维 (g)", fiber, setFiber, FIELDS.updateFood.fiber)}
          </div>
          {error && (
            <p role="alert" className="rounded-[14px] px-4 py-3 text-[14px] font-medium" style={{ background: "#fdf0ef", color: "#b42318" }}>
              {error}
            </p>
          )}
          <button
            type="button"
            aria-label="保存食物修改"
            onClick={() => void submitEdit()}
            disabled={savingEdit}
            className="w-full rounded-full bg-[var(--ink)] text-[16px] font-semibold text-white disabled:opacity-60"
            style={{ minHeight: 52 }}
          >
            {savingEdit ? "保存中…" : "保存修改"}
          </button>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              aria-label={food.enabled ? `停用${food.name}，不参与随机` : `启用${food.name}，参与随机`}
              aria-pressed={!food.enabled}
              disabled={busy}
              onClick={onToggle}
              className="rounded-full py-3 text-[14px] font-semibold disabled:opacity-60"
              style={{
                minHeight: 50,
                background: food.enabled ? "rgba(120,120,128,0.12)" : "var(--ink)",
                color: food.enabled ? "var(--ink)" : "#ffffff",
              }}
            >
              {food.enabled ? "停用（不参与随机）" : "已停用 · 点按启用"}
            </button>
            <button
              type="button"
              aria-label={`删除${food.name}`}
              onClick={onDelete}
              className="rounded-full py-3 text-[14px] font-semibold"
              style={{ minHeight: 50, background: "#fdf0ef", color: "#b42318" }}
            >
              删除这种食物
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-[18px] grid grid-cols-5 gap-[7px]" aria-label={`每100克营养：热量${Math.round(per100(food, food.kcal))}千卡，蛋白质${fmt1(per100(food, food.protein))}克，碳水${fmt1(per100(food, food.carbs))}克，脂肪${fmt1(per100(food, food.fat))}克，膳食纤维${fmt1(per100(food, food.fiber))}克`}>
            {(
              [
                ["热量", fmt(Math.round(per100(food, food.kcal))), "kcal"],
                ["蛋白质", fmt1(per100(food, food.protein)), "g"],
                ["碳水", fmt1(per100(food, food.carbs)), "g"],
                ["脂肪", fmt1(per100(food, food.fat)), "g"],
                ["膳食纤维", fmt1(per100(food, food.fiber)), "g"],
              ] as const
            ).map(([label, value, unit]) => (
              <div key={label} className="group-card px-[7px] py-[10px]" style={{ borderRadius: 16 }}>
                <p className="whitespace-nowrap text-[11px]" style={{ color: "var(--dim)" }}>{label}</p>
                <p className="mt-[5px] whitespace-nowrap text-[16px] font-bold leading-none tabular-nums">
                  {value}
                  <span className="ml-[3px] text-[12px] font-normal" style={{ color: "var(--dim)" }}>{unit}</span>
                </p>
              </div>
            ))}
          </div>

          <h3 className="mt-[18px] text-[16px] font-bold leading-[1.3]">适合餐次</h3>
          <div className="mt-[10px] flex flex-wrap gap-[8px]">
            {(Object.keys(MEAL_LABEL) as MealType[]).map((type) => {
              const active = food.meals.includes(type);
              return (
                <button
                  key={type}
                  type="button"
                  aria-label={`${MEAL_LABEL[type]}${active ? "，适合，点按取消" : "，不适合，点按设为适合"}`}
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => toggleMeal(type)}
                  className="rounded-full px-[20px] text-[14px] transition-colors disabled:opacity-60"
                  style={{
                    minHeight: 38,
                    background: active ? "var(--ink)" : "rgba(120,120,128,0.10)",
                    color: active ? "#ffffff" : "#6e6e73",
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {MEAL_LABEL[type]}
                </button>
              );
            })}
          </div>

          <div className="mt-[20px] flex items-baseline justify-between gap-3">
            <h3 className="text-[16px] font-bold leading-[1.3]">替换建议</h3>
            <span className="text-[13px]" style={{ color: "var(--dim)" }}>
              同类{zoneOf(food.category)}
            </span>
          </div>
          {replacements.length > 0 ? (
            <div className="group-card mt-[10px]">
              {replacements.map((alt, i) => (
                <div
                  key={alt.id}
                  className={`flex items-center gap-[12px] px-[14px] py-[10px] ${i === replacements.length - 1 ? "" : "hairline-b"}`}
                >
                  <CategoryTile category={alt.category} name={alt.name} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold leading-snug">{alt.name}</span>
                    <span className="mt-[2px] block text-[12.5px] tabular-nums" style={{ color: "var(--dim)" }}>
                      {Math.round(per100(alt, alt.kcal))} kcal · 蛋白 {fmt1(per100(alt, alt.protein))}g
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`把今日的${food.name}换成${alt.name}`}
                    disabled={busy}
                    onClick={() => onReplace(alt.id)}
                    className="h-[34px] w-[68px] shrink-0 rounded-full bg-white text-[13px] font-medium disabled:opacity-50"
                    style={{ minHeight: 34, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}
                  >
                    换这个
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-[10px] text-[13px]" style={{ color: "var(--dim)" }}>
              同类里暂时没有可替换的食材，先启用或添加几种同类食物。
            </p>
          )}

          <div className="mt-[20px] flex items-baseline justify-between gap-3">
            <h3 className="text-[16px] font-bold leading-[1.3]">相关食谱</h3>
            <span className="text-[13px] tabular-nums" style={{ color: "var(--dim)" }}>
              {relatedRecipes.length} 道用到{food.name}
            </span>
          </div>
          {relatedRecipes.length > 0 ? (
            <div className="group-card mt-[10px]">
              {relatedRecipes.slice(0, 6).map((recipe, i) => (
                <button
                  key={recipe.id}
                  type="button"
                  aria-label={`看搭配 ${recipe.name}，${MEAL_LABEL[recipe.mealType]}${recipe.unavailableReason ? `，暂不推荐，${recipe.unavailableReason}` : ""}`}
                  onClick={() => onOpenRecipe(recipe)}
                  className={`flex w-full items-center gap-[12px] px-[14px] py-[10px] text-left ${i === Math.min(relatedRecipes.length, 6) - 1 ? "" : "hairline-b"}`}
                  style={{ minHeight: 56, opacity: recipe.unavailableReason ? 0.62 : 1 }}
                >
                  <RecipeTile mealType={recipe.mealType} size={48} image={recipeImage(recipe)} alt={`${recipe.name}成品菜图`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold leading-snug">{recipe.name}</span>
                    <span className="mt-[2px] block text-[12.5px] tabular-nums" style={{ color: "var(--dim)" }}>
                      {MEAL_LABEL[recipe.mealType]} · {recipe.kcal} kcal · 蛋白 {fmt1(recipe.protein)}g
                      {recipe.unavailableReason ? ` · 暂不推荐` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-[13px] font-semibold">看搭配 ›</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-[10px] text-[13px]" style={{ color: "var(--dim)" }}>
              食谱库里暂时没有用到{food.name}的成品菜，可以先把它加入套餐混搭。
            </p>
          )}

          <h3 className="mt-[20px] text-[16px] font-bold leading-[1.3]">我的偏好</h3>
          <div
            role="group"
            aria-label="我的偏好"
            className="mt-[10px] flex rounded-full p-[3px]"
            style={{ background: "rgba(120,120,128,0.14)" }}
          >
            {(
              [
                ["love", "爱吃"],
                ["dislike", "不爱吃"],
                ["unavailable", "买不到"],
              ] as [FoodPref, string][]
            ).map(([value, label]) => {
              const active = food.preference === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-label={`${label}${active ? "，已选，点按恢复一般" : ""}`}
                  aria-pressed={active}
                  disabled={busy}
                  onClick={() => onPreference(active ? "normal" : value)}
                  className="min-w-0 flex-1 rounded-full px-2 text-[14px] transition-all disabled:opacity-60"
                  style={{
                    minHeight: 38,
                    background: active ? "#ffffff" : "transparent",
                    color: active ? "var(--ink)" : "#6e6e73",
                    fontWeight: active ? 600 : 400,
                    boxShadow: active ? "0 2px 8px rgba(0,0,0,0.10), 0 0 0 0.5px rgba(0,0,0,0.04)" : "none",
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <p className="mt-[10px] text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>
            不爱吃和买不到的食材，生成时会自动避开；爱吃会优先出现。再点一次恢复一般。
          </p>

          <div className="mt-[16px] flex gap-[12px]">
            <button
              type="button"
              aria-label={`把${food.name}加入今日`}
              disabled={busy}
              onClick={onAddToToday}
              className="flex-[1.6] rounded-full bg-[var(--ink)] text-[16px] font-semibold text-white disabled:opacity-60"
              style={{ minHeight: 54, boxShadow: "0 10px 26px rgba(0,0,0,0.18)" }}
            >
              加入今日
            </button>
            <button
              type="button"
              aria-label={`把${food.name}加入套餐`}
              aria-expanded={showComboPicker}
              disabled={busy}
              onClick={() => setShowComboPicker(!showComboPicker)}
              className="flex-1 rounded-full text-[16px] font-semibold disabled:opacity-60"
              style={{ minHeight: 54, background: "rgba(120,120,128,0.12)" }}
            >
              加入套餐
            </button>
          </div>
          <p className="mt-[10px] text-center text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
            加入今日按每份 {food.grams}g · {food.kcal} kcal 添加
          </p>

          {showComboPicker && (
            <div className="group-card mt-[14px]" aria-label="选择要加入的套餐">
              {/* 套餐有 520 套，不能整表塞进弹窗：先搜再选，只列前 30 套，
                  自建套餐排前面。 */}
              <div className="px-[16px] pt-[12px]">
                <input
                  aria-label="搜索套餐"
                  value={comboQuery}
                  onChange={(e) => setComboQuery(e.target.value)}
                  placeholder="搜套餐名，如番茄牛肉"
                  className="w-full rounded-[14px] px-3.5 py-3 text-[15px]"
                  style={{ background: "#ffffff", minHeight: 44 }}
                />
              </div>
              {combos
                .filter((c) => !comboQuery.trim() || c.name.includes(comboQuery.trim()))
                .sort((a, b) => Number(a.isPreset) - Number(b.isPreset) || a.id - b.id)
                .slice(0, 30)
                .map((combo, i, shown) => {
                const already = combo.items.some((item) => item.foodId === food.id);
                return (
                  <button
                    key={combo.id}
                    type="button"
                    aria-label={already ? `${combo.name}里已经有${food.name}` : `把${food.name}加入套餐${combo.name}`}
                    disabled={busy || already}
                    onClick={() => onAddToCombo(combo.id)}
                    className={`flex w-full items-center gap-[10px] px-[16px] py-[12px] text-left disabled:opacity-50 ${i === shown.length - 1 ? "" : "hairline-b"}`}
                    style={{ minHeight: 52 }}
                  >
                    <span className="min-w-0 flex-1">
                      <ComboLine parts={comboDisplayParts(combo, recipes)} className="block text-[15px] font-semibold leading-snug" />
                      <span className="mt-[2px] block text-[12px]" style={{ color: "var(--dim)" }}>
                        {MEAL_LABEL[combo.mealType as MealType]} · {combo.items.length} 样食材
                      </span>
                    </span>
                    <span className="shrink-0 text-[13px] font-medium" style={{ color: already ? "var(--dim)" : "var(--ink)" }}>
                      {already ? "已有" : "加入"}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                aria-label={`新建套餐并加入${food.name}`}
                disabled={busy}
                onClick={onCreateCombo}
                className="flex w-full items-center gap-[10px] px-[16px] py-[12px] text-left disabled:opacity-60"
                style={{ minHeight: 52, borderTop: combos.length > 0 ? "1px solid var(--hairline)" : "none" }}
              >
                <span className="flex-1 text-[15px] font-semibold">新建套餐</span>
                <span className="text-[13px]" style={{ color: "var(--dim)" }}>以{food.name}开头</span>
              </button>
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

type ComboDraft = ApiResponse<typeof api, "parseComboTable">["combos"][number];

interface PickedImage {
  dataBase64: string;
  mimeType: "image/jpeg";
  previewUrl: string;
  name: string;
}

/** 上传图片先在本地缩到最长边 1280 并转 JPEG：截图文字仍看得清，
 * 传给识别的体积也小；HEIC 等格式浏览器能解就转，解不了报错。 */
async function fileToJpeg(file: File): Promise<PickedImage> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  let width = 0;
  let height = 0;
  let draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  if (bitmap) {
    width = bitmap.width;
    height = bitmap.height;
    draw = (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h);
  } else {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("decode"));
        el.src = url;
      });
      width = img.naturalWidth;
      height = img.naturalHeight;
      draw = (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  if (!width || !height) throw new Error("decode");
  const scale = Math.min(1, 1280 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("decode");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  draw(ctx, canvas.width, canvas.height);
  bitmap?.close();
  const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  const dataBase64 = dataUrl.split(",")[1] ?? "";
  if (!dataBase64) throw new Error("decode");
  return { dataBase64, mimeType: "image/jpeg", previewUrl: dataUrl, name: file.name };
}

/**
 * 添加套餐只粘贴（+传图片）：粘贴文字或上传截图/食谱表/成品菜照片，
 * 识别后自动拆成套餐，确认名称餐次克数再存入。没有手动添加食材。
 * 编辑已有套餐时同一入口，识别结果替换食材，下方表单照常可改。
 */
function ComboSheet({
  foods,
  initial,
  onClose,
  onSave,
  onImportTable,
  onError,
}: {
  foods: State["foods"];
  initial: Combo | null;
  onClose: () => void;
  onSave: (args: { id: number | null; name: string; source: string; mealType: MealType; items: ComboItem[] }) => Promise<void>;
  onImportTable: (drafts: { name: string; source: string; mealType: MealType; items: ComboItem[] }[]) => Promise<{ ok: boolean; message: string }>;
  onError: (e: unknown) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [source, setSource] = useState(initial?.source ?? "自创");
  const [mealType, setMealType] = useState<MealType>((initial?.mealType as MealType) ?? "lunch");
  const [items, setItems] = useState<ComboItem[]>(initial?.items ?? []);
  const [paste, setPaste] = useState("");
  const [parsing, setParsing] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [tableDrafts, setTableDrafts] = useState<ComboDraft[]>([]);
  const [tableSelected, setTableSelected] = useState<Set<number>>(new Set());
  const [importingTable, setImportingTable] = useState(false);
  const [images, setImages] = useState<PickedImage[]>([]);
  const [recognizingImage, setRecognizingImage] = useState(false);
  const [autoName, setAutoName] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  const totals = {
    kcal: Math.round(items.filter((i) => i.state === "normal").reduce((a, i) => a + i.kcal, 0)),
    protein: Math.round(items.filter((i) => i.state === "normal").reduce((a, i) => a + i.protein, 0) * 10) / 10,
  };

  /** 粘贴与图片识别共用：单套填进下方表单确认，多套勾选导入。 */
  const applyResult = (
    result: { combos: ComboDraft[]; unmatchedLines: string[] },
    fromImage: boolean,
    summary = "",
  ) => {
    if (result.combos.length === 0) {
      setTableDrafts([]);
      setNote(
        summary ||
          `没识别出套餐${result.unmatchedLines.length > 0 ? `：${result.unmatchedLines.slice(0, 3).join("；")}` : ""}。试试一行一餐，如「午餐：糙米饭60g+凉拌鸡丝160g+清炒绿豆芽250g」`,
      );
      return;
    }
    if (result.combos.length === 1) {
      const draft = result.combos[0];
      if (!draft) return;
      setTableDrafts([]);
      setItems(draft.items);
      setMealType(draft.mealType);
      const nextName =
        draft.name.includes("·") && !/周|第\d天/.test(draft.name) ? (draft.name.split("·")[1] ?? draft.name) : draft.name;
      if (!name.trim() || name === autoName) {
        setName(nextName);
        setAutoName(nextName);
      }
      if (fromImage && (source === "自创" || source === "图片识别")) setSource("图片识别");
      setNote(
        draft.unmatched.length > 0
          ? `没匹配上：${draft.unmatched.join("、")}（热量未计，可删掉或先去食物库添加）`
          : `已拆出 ${draft.items.length} 样食材，热量按食物库估算${fromImage ? "，克数是看图估的，存入前可改" : ""}`,
      );
      return;
    }
    setTableDrafts(result.combos);
    setTableSelected(new Set(result.combos.map((_, i) => i)));
    setNote(
      `已识别 ${result.combos.length} 套${result.unmatchedLines.length > 0 ? `，${result.unmatchedLines.length} 行没识别（${result.unmatchedLines.slice(0, 2).join("；")}）` : ""}，确认后导入我的套餐`,
    );
  };

  const parse = async () => {
    if (!paste.trim()) {
      return setError("先粘贴文字：一套如「糙米饭120g+鸡胸肉100g+西兰花200g」，食谱表整周粘贴也行；也可以传图片识别");
    }
    setParsing(true);
    setError("");
    try {
      const result = await api.parseComboTable({ text: paste.trim() });
      applyResult(result, false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "识别失败，再试一次");
      void onError;
    } finally {
      setParsing(false);
    }
  };

  const pickImages = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError("");
    const room = 4 - images.length;
    if (room <= 0) return setError("一次最多传 4 张，先识别这几张或删掉几张");
    const picked: PickedImage[] = [];
    let failed = 0;
    for (const file of Array.from(files).slice(0, room)) {
      try {
        picked.push(await fileToJpeg(file));
      } catch {
        failed++;
      }
    }
    if (picked.length > 0) setImages((prev) => [...prev, ...picked].slice(0, 4));
    if (failed > 0) setError(`${failed} 张图读不了，换 JPG 或 PNG 再试`);
  };

  const recognizeImages = async () => {
    if (images.length === 0) return setError("先选择图片：截图、食谱表照片、成品菜照片都可以");
    setRecognizingImage(true);
    setError("");
    try {
      const result = await api.parseComboImage({
        images: images.map((image) => ({ dataBase64: image.dataBase64, mimeType: image.mimeType })),
      });
      applyResult(result, true, result.summary);
    } catch (e) {
      setError(e instanceof Error ? e.message : "图片识别失败，再试一次");
      void onError;
    } finally {
      setRecognizingImage(false);
    }
  };

  const importTable = async () => {
    const selected = tableDrafts.filter((_, i) => tableSelected.has(i));
    if (selected.length === 0) return setError("先勾选要导入的套餐");
    setError("");
    setImportingTable(true);
    try {
      const r = await onImportTable(
        selected.map((d) => ({ name: d.name, source: "食谱表导入", mealType: d.mealType, items: d.items })),
      );
      if (!r.ok) setError(r.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "导入失败，再试一次");
    } finally {
      setImportingTable(false);
    }
  };

  const setGrams = (index: number, grams: number) => {
    setItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index || !Number.isFinite(grams) || grams < 0) return item;
        // 改了克数，原文的具体量（如1个）作废，按新克数显示。
        const { qty: _oldQty, ...rest } = item;
        const food = foods.find((f) => f.id === item.foodId);
        if (!food) return { ...rest, grams };
        const ratio = grams / food.grams;
        return {
          ...rest,
          grams,
          kcal: Math.round(food.kcal * ratio),
          protein: Math.round(food.protein * ratio * 10) / 10,
          carbs: Math.round(food.carbs * ratio * 10) / 10,
          fat: Math.round(food.fat * ratio * 10) / 10,
          fiber: Math.round(food.fiber * ratio * 10) / 10,
        };
      }),
    );
  };

  const submit = async () => {
    if (tableDrafts.length > 0) return importTable();
    if (items.length === 0) {
      return setError("先粘贴文字点「识别粘贴内容」，或传图片识别，识别后再存入");
    }
    if (!name.trim()) return setError("给这套起个名字");
    if (!source.trim()) return setError("填一下来源，比如：自创");
    if (items.length > 12) return setError("一套最多 12 样食材，先删掉几样");
    const bad = items.find((i) => !Number.isFinite(i.grams) || i.grams <= 0 || i.grams > 2000);
    if (bad) return setError(`「${bad.name}」的克数要填 1–2000 之间的数字`);
    setError("");
    setSaving(true);
    try {
      await onSave({ id: initial?.id ?? null, name: name.trim(), source: source.trim(), mealType, items });
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败，再试一次");
    } finally {
      setSaving(false);
    }
  };

  const inputCls = "w-full rounded-[14px] px-3.5 py-3 text-[15px]";
  const inputStyle = { background: "rgba(120,120,128,0.10)" } as const;
  const showForm = initial !== null || items.length > 0;

  const [initialSnapshot] = useState(() =>
    JSON.stringify({
      name: initial?.name ?? "",
      source: initial?.source ?? "自创",
      mealType: (initial?.mealType as MealType) ?? "lunch",
      items: initial?.items ?? [],
    }),
  );
  const dirty =
    paste.trim() !== "" ||
    images.length > 0 ||
    tableDrafts.length > 0 ||
    JSON.stringify({ name, source, mealType, items }) !== initialSnapshot;

  return (
    <Sheet
      title={initial ? "编辑套餐" : "添加套餐"}
      dirty={dirty}
      saving={saving || importingTable}
      onClose={onClose}
    >
        <div className="mt-2 space-y-4">
          <div>
            <h3 className="text-[22px] font-bold leading-tight">{initial ? "粘贴或传图替换" : "粘贴导入"}</h3>
            <p className="mt-1 text-[13.5px]" style={{ color: "var(--dim)" }}>
              {initial
                ? "粘贴文字或传图片，识别后替换下面这套的食材"
                : "抖音 / 小红书看到喜欢的，复制文字粘进来就行"}
            </p>
            <textarea
              aria-label="粘贴食谱文字或食谱表"
              {...FIELDS.parseComboTable.text}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder={"粘贴文字自动识别：一套食材，\n或整周食谱表一次导入多套\n\n比如：糙米饭120g+香煎鸡胸100g+西兰花200g\n或食谱表：\n早餐：煮玉米1根+煮鸡蛋1个+水果黄瓜1根\n午餐：糙米饭60g+凉拌鸡丝160g+清炒绿豆芽250g"}
              rows={8}
              className="mt-3 w-full resize-none rounded-[20px] px-4 py-4 text-[15px] leading-relaxed"
              style={{ background: "rgba(120,120,128,0.08)" }}
            />
            <button
              type="button"
              aria-label="识别粘贴内容"
              onClick={parse}
              disabled={parsing}
              className="mt-3 w-full rounded-full text-[15.5px] font-semibold disabled:opacity-60"
              style={{ minHeight: 52, background: "rgba(120,120,128,0.12)" }}
            >
              {parsing ? "识别中…" : "识别粘贴内容"}
            </button>
            <p className="mt-2.5 text-[12.5px]" style={{ color: "var(--dim)" }}>
              识别后自动拆成早 / 午 / 晚套餐，克数和热量自动算
            </p>
          </div>

          <div className="rounded-[20px] px-4 py-4" style={{ background: "rgba(120,120,128,0.06)" }}>
            <div className="flex items-center gap-3">
              <span
                aria-hidden
                className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[13px]"
                style={{ background: "var(--cream)", color: "var(--gold)" }}
              >
                <Icon name="image" size={21} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15.5px] font-semibold leading-snug">传图片识别</span>
                <span className="mt-0.5 block text-[12.5px] leading-snug" style={{ color: "var(--dim)" }}>
                  截图、食谱表照片、成品菜照片都可以，一次最多 4 张
                </span>
              </span>
              <button
                type="button"
                aria-label="选择图片上传识别减脂餐"
                onClick={() => fileInputRef.current?.click()}
                className="shrink-0 rounded-full bg-white px-4 text-[14px] font-semibold"
                style={{ minHeight: 40, boxShadow: "0 2px 10px rgba(31,38,60,0.08)" }}
              >
                选择图片
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                aria-label="上传减脂餐图片"
                className="hidden"
                onChange={(e) => {
                  void pickImages(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
            {images.length > 0 && (
              <>
                <div className="mt-3 flex flex-wrap gap-2">
                  {images.map((image, index) => (
                    <span key={`${image.name}-${index}`} className="relative block">
                      <img
                        src={image.previewUrl}
                        alt={`待识别的图片${index + 1}`}
                        className="h-[72px] w-[72px] rounded-[14px] object-cover"
                      />
                      <button
                        type="button"
                        aria-label={`移除第${index + 1}张图片`}
                        onClick={() => setImages((prev) => prev.filter((_, i) => i !== index))}
                        className="absolute -right-1.5 -top-1.5 flex h-[22px] w-[22px] items-center justify-center rounded-full bg-[var(--ink)] text-[13px] font-semibold text-white"
                        style={{ minHeight: 22 }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  aria-label={`识别这${images.length}张图片里的减脂餐`}
                  onClick={recognizeImages}
                  disabled={recognizingImage}
                  className="mt-3 w-full rounded-full text-[15.5px] font-semibold disabled:opacity-60"
                  style={{ minHeight: 52, background: "rgba(120,120,128,0.12)" }}
                >
                  {recognizingImage ? "识别中，图片多时稍等…" : "识别图片里的减脂餐"}
                </button>
                <p className="mt-2.5 text-[12.5px]" style={{ color: "var(--dim)" }}>
                  图里没写克数的按一人份估算，识别后克数可改，确认再存入
                </p>
              </>
            )}
          </div>

          {note && <p className="text-[12.5px] leading-relaxed" style={{ color: "var(--dim)" }}>{note}</p>}
          {tableDrafts.length > 0 && (
            <div className="group-card px-4 py-1" aria-label={`识别出${tableDrafts.length}套套餐，勾选要导入的`}>
              {tableDrafts.map((draft, index) => {
                const checked = tableSelected.has(index);
                const kcal = Math.round(draft.items.reduce((a, i) => a + i.kcal, 0));
                return (
                  <button
                    key={`${draft.mealType}-${draft.name}-${index}`}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    aria-label={`${draft.name}，${MEAL_LABEL[draft.mealType]}，约${kcal}千卡${checked ? "，已选，点按取消" : "，未选，点按选择"}`}
                    onClick={() =>
                      setTableSelected((prev) => {
                        const next = new Set(prev);
                        if (next.has(index)) next.delete(index);
                        else next.add(index);
                        return next;
                      })
                    }
                    className={`flex w-full items-center gap-3 py-3 text-left ${index === tableDrafts.length - 1 ? "" : "hairline-b"}`}
                    style={{ minHeight: 56 }}
                  >
                    <span
                      aria-hidden
                      className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[8px] text-white"
                      style={{
                        background: checked ? "var(--ink)" : "transparent",
                        border: checked ? "none" : "1.5px solid rgba(120,120,128,0.4)",
                      }}
                    >
                      {checked && <Icon name="check" size={15} strokeWidth={2.2} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <ComboLine
                        parts={draft.items.map((i) => itemDisplayPart(i))}
                        className="block text-[14.5px] font-semibold leading-snug"
                      />
                      {draft.unmatched.length > 0 && (
                        <span className="mt-0.5 block truncate text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                          没匹配：{draft.unmatched.join("、")}
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 text-[13px] font-semibold tabular-nums">{kcal} kcal</span>
                  </button>
                );
              })}
            </div>
          )}

          {showForm && tableDrafts.length === 0 && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1.5 block text-[12px]" style={{ color: "var(--dim)" }}>套餐名称</span>
                  <input aria-label="套餐名称" {...FIELDS.saveCombo.name} value={name} onChange={(e) => setName(e.target.value)} placeholder="比如：鸡胸糙米西兰花" className={inputCls} style={inputStyle} />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[12px]" style={{ color: "var(--dim)" }}>来源</span>
                  <input aria-label="套餐来源" {...FIELDS.saveCombo.source} value={source} onChange={(e) => setSource(e.target.value)} placeholder="自创" className={inputCls} style={inputStyle} />
                </label>
              </div>
              <Segmented
                ariaLabel="套餐餐次"
                value={mealType}
                onChange={setMealType}
                options={(Object.keys(MEAL_LABEL) as MealType[]).map((t) => ({ value: t, label: MEAL_LABEL[t] }))}
              />
              <p className="text-[12px] leading-relaxed" style={{ color: "var(--dim)" }}>
                一套 = 这一顿全部食物，固定公式：优质碳水 + 优质蛋白成品菜 + 膳食纤维蔬菜（211），午晚餐蛋白须含肉鱼虾、鸡蛋豆腐不能单独当蛋白；加餐选1种。缺样时列表会标出来；加入和生成都按套餐原样，不加食材不改克数。
              </p>

              {items.length > 0 && (
                <div className="group-card px-4 py-1">
                  {items.map((item, index) => (
                    <div key={`${item.name}-${index}`} className={`flex items-center gap-2.5 py-2.5 ${index === items.length - 1 ? "" : "hairline-b"}`}>
                      <CategoryTile category={item.category} name={item.name} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-semibold leading-snug">
                          <ComboLine parts={[itemDisplayPart(item)]} />
                          {item.foodId === null && <span className="ml-1.5 text-[11px] font-medium" style={{ color: "#b42318" }}>未匹配</span>}
                        </span>
                        <span className="block text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>{item.kcal} kcal · 蛋白 {item.protein}g</span>
                      </span>
                      <input
                        aria-label={`${item.name}克数`}
                        type="number"
                        inputMode="numeric"
                        value={item.grams}
                        onChange={(e) => setGrams(index, Number(e.target.value))}
                        className="w-[68px] rounded-[10px] px-2 py-2 text-center text-[14px] tabular-nums"
                        style={{ background: "#ffffff", minHeight: 38 }}
                      />
                      <span className="text-[12px]" style={{ color: "var(--dim)" }}>g</span>
                      <button
                        type="button"
                        aria-label={`移除${item.name}`}
                        onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== index))}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                        style={{ color: "#aeaeb2", minHeight: 36 }}
                      >
                        <Icon name="trash" size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {items.length > 0 && (
                <p className="text-[12px] tabular-nums" style={{ color: "var(--dim)" }}>
                  合计约 {fmt(totals.kcal)} kcal · 蛋白 {totals.protein}g（估算）
                </p>
              )}
            </>
          )}

          {error && (
            <p role="alert" className="rounded-[14px] px-4 py-3 text-[14px] font-medium" style={{ background: "#fdf0ef", color: "#b42318" }}>
              {error}
            </p>
          )}
          <button
            type="button"
            aria-label={tableDrafts.length > 0 ? `导入选中的${tableSelected.size}套套餐到我的套餐` : initial ? "保存修改" : "存入我的套餐"}
            onClick={submit}
            disabled={saving || importingTable || (tableDrafts.length > 0 && tableSelected.size === 0)}
            className="w-full rounded-full bg-[var(--ink)] text-[16px] font-semibold text-white disabled:opacity-60"
            style={{ minHeight: 54, boxShadow: "0 10px 26px rgba(0,0,0,0.18)" }}
          >
            {saving
              ? "保存中…"
              : importingTable
                ? "导入中…"
                : tableDrafts.length > 0
                  ? `导入这 ${tableSelected.size} 套`
                  : initial
                    ? "保存修改"
                    : "存入我的套餐"}
          </button>
        </div>
    </Sheet>
  );
}
