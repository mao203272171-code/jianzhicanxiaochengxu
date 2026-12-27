import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, eq } from "drizzle-orm";
import * as schema from "./schema";

// ---------- shared shapes ----------
const mealTypeEnum = z.enum(["breakfast", "lunch", "dinner", "snack"]);
type MealType = z.infer<typeof mealTypeEnum>;

const mealItemSchema = z.object({
  foodId: z.number(),
  name: z.string().trim().min(1).max(30),
  category: z.string().max(20),
  emoji: z.string().max(8),
  grams: z.number().positive().max(5000),
  kcal: z.number().min(0).max(20000),
  protein: z.number().min(0).max(2000),
  carbs: z.number().min(0).max(2000),
  fat: z.number().min(0).max(2000),
  fiber: z.number().min(0).max(2000).default(0),
});
type MealItem = z.infer<typeof mealItemSchema>;

const mealSchema = z.object({
  mealType: mealTypeEnum,
  items: z.array(mealItemSchema).min(1).max(12),
  kcal: z.number().min(0).max(20000),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  fiber: z.number().default(0),
});
type Meal = z.infer<typeof mealSchema>;

const settingsSchema = z.object({
  calorieGoal: z.number().int().min(800).max(4000),
  mealsPerDay: z.union([z.literal(2), z.literal(3)]),
  excludeTags: z.array(z.string().max(20)).max(20),
  preference: z.enum(["balanced", "highProtein", "lowCarb"]),
  maxRepeat: z.number().int().min(1).max(7),
  // 搭配模式：leftover=余量优先（默认开，买多的食材优先排进下一顿/第二天，
  // 仍守热量/蛋白/纤维底线）；science=科学搭配（完全按营养依据，
  // 轮换优先、重复上限严格）。旧设置无此字段时默认余量优先。
  pairingMode: z.enum(["science", "leftover"]).default("leftover"),
});
type Settings = z.infer<typeof settingsSchema>;

const foodSchema = z.object({
  id: z.number(),
  name: z.string(),
  category: z.string(),
  emoji: z.string(),
  grams: z.number(),
  kcal: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  fiber: z.number(),
  meals: z.array(z.string()),
  tags: z.array(z.string()),
  enabled: z.boolean(),
  isDefault: z.boolean(),
  preference: z.enum(["normal", "love", "dislike", "unavailable"]),
});
type Food = z.infer<typeof foodSchema>;

const daySchema = z.object({
  dayLabel: z.string(),
  meals: z.array(mealSchema),
  kcal: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
});
type Day = z.infer<typeof daySchema>;

const weekSchema = z.object({
  generatedAt: z.string(),
  days: z.array(daySchema),
});
type Week = z.infer<typeof weekSchema>;

const todaySchema = z.object({
  date: z.string(),
  meals: z.array(mealSchema),
});
type Today = z.infer<typeof todaySchema>;

const comboItemSchema = z.object({
  foodId: z.number().nullable(),
  name: z.string().trim().min(1).max(30),
  category: z.string().max(20),
  grams: z.number().positive().max(5000),
  kcal: z.number().min(0).max(20000),
  protein: z.number().min(0).max(2000),
  carbs: z.number().min(0).max(2000),
  fat: z.number().min(0).max(2000),
  fiber: z.number().min(0).max(2000).default(0),
  state: z.enum(["normal", "removed", "unavailable"]),
});
type ComboItem = z.infer<typeof comboItemSchema>;

const comboSchema = z.object({
  id: z.number(),
  name: z.string(),
  source: z.string(),
  mealType: mealTypeEnum,
  items: z.array(comboItemSchema),
  isPreset: z.boolean(),
  kcal: z.number(),
  protein: z.number(),
});
type Combo = z.infer<typeof comboSchema>;

// 食谱专区一道成品菜（只午餐/晚餐）：只给菜名、食材搭配与营养，
// 不带做法步骤。dishItems 是菜本身的食材，staple 是搭配主食，
// 营养由食材库按克数折算。
const recipeSchema = z.object({
  id: z.string(),
  name: z.string(),
  mealType: mealTypeEnum,
  tags: z.array(z.string()),
  dishItems: z.array(comboItemSchema),
  staple: comboItemSchema.nullable(),
  kcal: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  fiber: z.number(),
  totalKcal: z.number(),
  totalProtein: z.number(),
  unavailableReason: z.string().nullable(),
});
type Recipe = z.infer<typeof recipeSchema>;

const weightRecordSchema = z.object({
  id: z.number(),
  date: z.string(),
  weightKg: z.number(),
  note: z.string(),
});

const weightSchema = z.object({
  records: z.array(weightRecordSchema),
  goalKg: z.number().nullable(),
});
type WeightState = z.infer<typeof weightSchema>;

const DEFAULT_SETTINGS: Settings = {
  calorieGoal: 1600,
  mealsPerDay: 3,
  excludeTags: [],
  preference: "balanced",
  maxRepeat: 2,
  pairingMode: "leftover",
};

const DAY_LABELS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];

// 食材只分四区：主食 / 蛋白质 / 蔬菜 / 坚果。旧六类（水果、奶类饮品、
// 坚果油脂）在读入与写入时一律归并到四区，库里存的也是四区。
const ZONES = ["主食", "蛋白质", "蔬菜", "坚果"] as const;
const LEGACY_ZONE: Record<string, string> = {
  "水果": "蔬菜",
  "奶类饮品": "蛋白质",
  "坚果油脂": "坚果",
};
function normalizeCategory(category: string): string {
  return LEGACY_ZONE[category] ?? category;
}
function zoneCategoryOrThrow(category: string): string {
  const zone = normalizeCategory(category.trim());
  if (!(ZONES as readonly string[]).includes(zone)) {
    throw new Error("分类只分四区：主食、蛋白质、蔬菜、坚果");
  }
  return zone;
}
// 四区之内生成算法仍要分清果蔬与奶饮（早餐果蔬位、午晚不拿水果当蔬菜、
// 奶饮克数与肉蛋不同），按食材名识别，不再单设区域。
const FRUIT_NAMES = new Set([
  "苹果", "香蕉", "橙子", "蓝莓", "草莓", "猕猴桃",
  "梨", "葡萄", "西瓜", "火龙果", "柚子", "牛油果", "柠檬",
]);
function isFruit(name: string): boolean {
  return FRUIT_NAMES.has(name);
}
const MISC_BEANS = new Set(["鹰嘴豆（熟）", "红豆（熟）", "绿豆（熟）"]);
function isMiscBean(name: string): boolean {
  return MISC_BEANS.has(name);
}
function isDairyDrink(name: string): boolean {
  return ["豆浆", "牛奶", "酸奶", "奶酪", "蛋白粉", "燕麦奶", "椰子水", "拿铁"].some((n) =>
    name.includes(n),
  );
}

// ---------- default food library ----------
// [name, emoji, grams per serving, kcal, protein, carbs, fat, meals, tags, fiber]
// Nutrition values are common per-serving estimates, shown in the UI as estimates.
type DefaultFood = [string, string, number, number, number, number, number, MealType[], string[], number];
const B: MealType[] = ["breakfast"];
const LD: MealType[] = ["lunch", "dinner"];
const ALL: MealType[] = ["breakfast", "lunch", "dinner", "snack"];
const BS: MealType[] = ["breakfast", "snack"];
const LDS: MealType[] = ["lunch", "dinner", "snack"];
const BL: MealType[] = ["breakfast", "lunch"];
const BLD: MealType[] = ["breakfast", "lunch", "dinner"];

// 定版固定（2026-12-27 用户定）：以下四区 155 种为食材库最终版（原 99 种
// + 小红书第一批 9 篇补入 39 种 + 第二批 9 篇补入 17 种），不再自动增删迁移；只在全新安装首次种子、
// 用户手动恢复默认时整表写入，存量库由 applyXhsFoodsV1/V2 一次性补齐缺的。
// 155 种默认食材：营养按 ~/workspace/goals/goal-13/files/nutrition-research.md
// 的每100g数值（《中国食物成分表》第6版代表值与USDA交叉核对）折算到常用份量，
// 为估算。只分四区、区内按截图细分：主食23（米饭/薯芋/玉米/面条/面点/杂豆/魔芋）/
// 蛋白质52（禽畜肉/鱼类/虾贝/蛋奶/豆制品/水煮豆）/ 蔬菜70（叶菜/瓜类/茄果/花叶菜/
// 根茎/鲜菌/豆菜/水果）/ 坚果10（含橄榄油、枸杞）。鹰嘴豆/红豆/绿豆按主食杂豆，毛豆/黑豆/扁豆按蛋白质水煮豆。
// 2026-12-27 小红书 9 篇补入 39 种，营养同口径估算：粉丝/紫菜/银耳/虾米/
// 枸杞干重，莲藕/百合鲜重，肉类生重。
// 南瓜/包菜/圣女果/千张为抖音小红书高频食材整合（social-nutrition.md），
// 南瓜与土豆玉米一样算主食不算蔬菜。
// 口径统一（2026-12-27 数据核查 data-audit.md）：主食熟重（燕麦片干重）、
// 肉鱼虾生重去皮、豆制品成品重、坚果去壳可食部、干货（腐竹）干重且套餐
// 克数同为干重、木耳水发重/海带鲜重。核查修正 14 项：鸡胸肉改生重
// 133/19.4/2.5/5.0、老豆腐 98/9.2/2.4/5.6、嫩豆腐 57/4.9/2.0/3.0、
// 猪里脊 118/20.2/0/3.6、牛奶碳水 4.8、无糖酸奶蛋白 3.0、玉米
// 106/4.0/19.9/1.2、红薯 86/1.6/20.1/0.1、全麦面包蛋白 10 纤维 6、
// 千张 262/24.5/6.5/15.7、南瓜 23/0.7/5.3/0.1、包菜 24/1.5/3.6/0.2、
// 圣女果 22/1.0/5.8/0.2（均为每100g，表中已折算到常用份量）；
// 北/南豆腐改名老/嫩豆腐。存量库由 applyNutritionAuditV1 一次性同步。
const DEFAULT_FOODS: Record<string, DefaultFood[]> = {
  "主食": [
    ["糙米饭", "🍚", 150, 174, 3.9, 38.8, 1.4, LD, [], 2.7],
    ["白米饭", "🍚", 150, 174, 3.9, 38.4, 0.4, LD, [], 0.4],
    ["藜麦饭", "🍚", 150, 180, 6.6, 32.0, 2.8, LD, [], 4.2],
    ["燕麦片（干）", "🥣", 40, 147, 5.2, 26.8, 2.6, B, [], 4.0],
    ["全麦面包", "🍞", 60, 148, 6.0, 25.2, 2.5, B, ["麸质"], 3.6],
    ["全麦馒头", "🍞", 80, 176, 6.4, 35.2, 1.2, BL, ["麸质"], 3.2],
    ["荞麦面（熟）", "🍜", 200, 220, 8.0, 44.0, 1.0, LD, [], 4.0],
    ["玉米", "🌽", 150, 159, 6.0, 29.9, 1.8, BLD, [], 4.1],
    ["红薯", "🍠", 150, 129, 2.4, 30.2, 0.2, BLD, [], 4.5],
    ["紫薯", "🍠", 150, 123, 2.4, 28.5, 0.3, BL, [], 4.5],
    ["土豆", "🥔", 180, 146, 4.7, 32.0, 0.4, LD, [], 4.7],
    ["芋头", "🍠", 150, 118, 3.3, 27.2, 0.3, BLD, [], 3.0],
    ["山药", "🌿", 150, 86, 2.8, 18.6, 0.3, LD, [], 1.2],
    ["小米粥", "🥣", 300, 138, 4.2, 25.2, 2.1, B, [], 0.9],
    ["杂粮粥", "🥣", 300, 195, 7.5, 36.0, 2.4, B, [], 6.0],
    ["南瓜", "🎃", 200, 46, 1.4, 10.6, 0.2, BLD, [], 1.6],
    ["鹰嘴豆（熟）", "🫘", 100, 164, 9.0, 27.0, 2.6, LD, [], 7.6],
    ["红豆（熟）", "🫘", 100, 127, 8.7, 22.0, 0.5, BL, [], 6.0],
    ["绿豆（熟）", "🫘", 100, 105, 7.0, 19.0, 0.5, BL, [], 6.0],
    ["莲藕", "🌿", 150, 71, 2.9, 17.3, 0.3, LD, [], 1.8],
    ["粉丝（干）", "🍜", 30, 101, 0.2, 25.0, 0.0, LD, [], 0.3],
    ["饺子皮", "🥟", 60, 145, 4.3, 29.7, 0.6, LD, ["麸质"], 0.9],
    ["魔芋结", "🍢", 200, 20, 0.4, 4.8, 0.0, LD, [], 3.0],
  ],
  "蛋白质": [
    ["鸡胸肉", "🍗", 120, 160, 23.3, 3.0, 6.0, LD, [], 0.0],
    ["鸡腿肉（去皮）", "🍗", 130, 190, 26.0, 0.0, 9.1, LD, [], 0.0],
    ["鸭胸肉（去皮）", "🍗", 120, 168, 24.0, 0.0, 7.2, LD, [], 0.0],
    ["瘦牛肉", "🥩", 120, 150, 26.4, 0.0, 4.2, LD, ["牛肉"], 0.0],
    ["牛里脊", "🥩", 120, 126, 26.4, 0.0, 2.3, LD, ["牛肉"], 0.0],
    ["瘦猪肉", "🐖", 120, 172, 24.4, 0.0, 7.4, LD, ["猪肉"], 0.0],
    ["猪里脊", "🐖", 120, 142, 24.2, 0.0, 4.3, LD, ["猪肉"], 0.0],
    ["羊肉（瘦）", "🥩", 100, 160, 20.0, 0.0, 8.0, LD, [], 0.0],
    ["鸡蛋", "🥚", 100, 139, 13.1, 2.4, 8.6, BLD, ["鸡蛋"], 0.0],
    ["虾仁", "🍤", 120, 112, 22.3, 1.0, 1.8, LD, ["海鲜"], 0.0],
    ["三文鱼", "🐟", 120, 250, 24.0, 0.0, 15.6, LD, ["海鲜"], 0.0],
    ["鳕鱼", "🐠", 130, 107, 23.4, 0.0, 0.9, LD, ["海鲜"], 0.0],
    ["鲈鱼", "🐟", 150, 158, 27.9, 0.0, 5.1, LD, ["海鲜"], 0.0],
    ["草鱼", "🐟", 150, 170, 25.5, 0.0, 7.5, LD, ["海鲜"], 0.0],
    ["鲫鱼", "🐟", 150, 162, 25.6, 0.0, 4.1, LD, ["海鲜"], 0.0],
    ["金枪鱼（水浸）", "🐟", 100, 116, 26.0, 0.0, 1.0, LD, ["海鲜"], 0.0],
    ["带鱼", "🐟", 130, 165, 23.0, 0.0, 6.4, LD, ["海鲜"], 0.0],
    ["扇贝", "🐚", 120, 106, 19.2, 3.6, 1.0, LD, ["海鲜"], 0.0],
    ["蛤蜊肉", "🐚", 100, 62, 10.0, 3.0, 0.8, LD, ["海鲜"], 0.0],
    ["千张（豆皮）", "🟨", 60, 157, 14.7, 3.9, 9.4, LD, [], 0.5],
    ["老豆腐", "⬜", 150, 147, 13.8, 3.6, 8.4, LD, [], 1.5],
    ["嫩豆腐", "⬜", 200, 114, 9.8, 4.0, 6.0, LD, [], 1.0],
    ["豆干", "🟨", 60, 84, 9.6, 3.6, 3.6, LD, [], 0.9],
    ["腐竹（干）", "🟨", 30, 138, 13.2, 6.6, 6.6, LD, [], 0.6],
    ["毛豆", "🫛", 100, 131, 13.1, 10.0, 5.0, LDS, [], 4.0],
    ["天贝", "🫘", 100, 193, 19.0, 9.0, 11.0, LD, [], 5.0],
    ["黑豆（熟）", "🫘", 100, 132, 8.9, 23.0, 0.5, LD, [], 8.7],
    ["扁豆（熟）", "🫘", 100, 116, 9.0, 20.0, 0.4, LD, [], 8.0],
    ["豆浆（无糖）", "🥛", 300, 93, 9.0, 3.6, 4.8, B, [], 1.5],
    ["牛奶", "🥛", 250, 135, 7.5, 12.0, 8.0, BS, ["乳制品"], 0.0],
    ["低脂牛奶", "🥛", 250, 105, 8.5, 12.5, 2.5, BS, ["乳制品"], 0.0],
    ["无糖酸奶", "🥛", 200, 124, 6.0, 13.0, 4.0, BS, ["乳制品"], 0.0],
    ["希腊酸奶（无糖）", "🍦", 170, 165, 15.3, 6.8, 8.5, BS, ["乳制品"], 0.0],
    ["奶酪", "🧀", 30, 98, 7.5, 0.4, 8.4, BS, ["乳制品"], 0.0],
    ["蛋白粉（乳清）", "🥤", 30, 120, 24.0, 2.4, 1.2, BS, ["乳制品"], 0.0],
    ["燕麦奶（无糖）", "🥛", 250, 112, 2.5, 16.2, 3.8, B, [], 2.0],
    ["鱿鱼", "🦑", 150, 138, 23.4, 4.7, 1.5, LD, ["海鲜"], 0.0],
    ["火腿", "🍖", 50, 115, 6.0, 2.0, 9.5, LD, ["猪肉"], 0.0],
    ["猪肝", "🥩", 120, 155, 23.2, 6.0, 4.2, LD, ["猪肉"], 0.0],
    ["鸡翅", "🍗", 150, 255, 25.5, 0.0, 16.5, LD, [], 0.0],
    ["猪排骨", "🍖", 150, 315, 25.5, 0.0, 22.5, LD, ["猪肉"], 0.0],
    ["牛腩", "🥩", 150, 188, 25.7, 0.0, 8.1, LD, ["牛肉"], 0.0],
    ["龙利鱼", "🐟", 150, 135, 22.5, 0.0, 3.0, LD, ["海鲜"], 0.0],
    ["海蜇", "🪼", 100, 33, 3.7, 4.0, 0.1, LD, ["海鲜"], 0.0],
    ["蛏子", "🐚", 150, 60, 11.0, 3.6, 0.5, LD, ["海鲜"], 0.0],
    ["虾滑", "🍤", 120, 132, 19.2, 7.2, 2.4, LD, ["海鲜"], 0.0],
    ["虾米（干）", "🦐", 15, 37, 6.6, 0.7, 0.4, LD, ["海鲜"], 0.0],
    ["香干", "🟨", 80, 112, 12.6, 3.6, 5.0, LD, [], 0.8],
    ["油豆腐", "🟨", 80, 195, 13.6, 3.2, 14.4, LD, [], 0.8],
    ["青花鱼", "🐟", 130, 217, 24.7, 0.0, 13.4, LD, ["海鲜"], 0.0],
    ["巴沙鱼", "🐟", 150, 135, 22.5, 0.0, 3.0, LD, ["海鲜"], 0.0],
    ["鹌鹑蛋", "🥚", 100, 160, 12.8, 2.1, 11.1, BLD, ["鸡蛋"], 0.0],
  ],
  "蔬菜": [
    ["西兰花", "🥦", 150, 54, 6.1, 6.4, 0.9, LD, [], 3.9],
    ["菠菜", "🥬", 150, 36, 3.9, 4.2, 0.4, LD, [], 2.6],
    ["生菜", "🥬", 120, 18, 1.6, 2.6, 0.4, LD, [], 1.3],
    ["黄瓜", "🥒", 150, 24, 1.2, 4.4, 0.3, ALL, [], 0.8],
    ["番茄", "🍅", 180, 34, 1.6, 6.3, 0.4, ALL, [], 2.2],
    ["胡萝卜", "🥕", 120, 49, 1.1, 11.5, 0.2, LD, [], 3.4],
    ["彩椒", "🫑", 120, 37, 1.2, 7.2, 0.4, LD, [], 2.5],
    ["芦笋", "🌿", 150, 30, 3.3, 5.8, 0.2, LD, [], 3.2],
    ["菌菇（香菇鲜）", "🍄", 150, 39, 3.3, 7.8, 0.4, LD, [], 3.0],
    ["金针菇", "🍄", 150, 48, 3.6, 9.0, 0.6, LD, [], 4.1],
    ["白菜", "🥬", 200, 34, 3.0, 5.6, 0.2, LD, [], 1.8],
    ["油菜", "🥬", 150, 34, 2.7, 4.5, 0.8, LD, [], 1.6],
    ["空心菜", "🥬", 150, 30, 3.3, 4.4, 0.4, LD, [], 2.1],
    ["芹菜", "🌿", 150, 24, 1.0, 4.5, 0.3, LD, [], 2.4],
    ["冬瓜", "🥒", 200, 20, 0.8, 4.8, 0.4, LD, [], 1.4],
    ["茄子", "🍆", 150, 34, 1.6, 7.4, 0.3, LD, [], 2.0],
    ["豆芽", "🌱", 150, 27, 3.2, 3.9, 0.2, LD, [], 1.5],
    ["四季豆", "🫛", 150, 46, 3.0, 9.0, 0.3, LD, [], 4.1],
    ["荷兰豆", "🫛", 120, 50, 3.4, 8.4, 0.5, LD, [], 3.1],
    ["木耳（水发）", "🍄", 100, 27, 1.5, 6.0, 0.2, LD, [], 2.6],
    ["海带（鲜）", "🌿", 100, 13, 1.2, 2.1, 0.1, LD, [], 1.6],
    ["包菜", "🥬", 200, 48, 3.0, 7.2, 0.4, LD, [], 2.0],
    ["圣女果", "🍅", 150, 33, 1.5, 8.7, 0.3, ALL, [], 2.7],
    ["苹果", "🍎", 180, 95, 0.7, 24.3, 0.4, BS, [], 3.1],
    ["香蕉", "🍌", 120, 112, 1.7, 26.4, 0.2, BS, [], 1.4],
    ["橙子", "🍊", 180, 85, 1.6, 20.0, 0.4, BS, [], 1.1],
    ["蓝莓", "🫐", 100, 57, 0.7, 14.5, 0.3, BS, [], 2.4],
    ["草莓", "🍓", 150, 48, 1.0, 11.6, 0.4, BS, [], 3.0],
    ["猕猴桃", "🥝", 100, 61, 1.1, 14.7, 0.5, BS, [], 3.0],
    ["梨", "🍐", 180, 92, 0.7, 23.4, 0.4, BS, [], 5.6],
    ["葡萄", "🍇", 150, 104, 1.0, 27.0, 0.3, BS, [], 1.4],
    ["西瓜", "🍉", 250, 78, 1.5, 19.0, 0.5, BS, [], 0.8],
    ["火龙果", "🍓", 150, 90, 1.6, 20.0, 0.6, BS, [], 2.4],
    ["柚子", "🍊", 150, 63, 1.2, 15.0, 0.3, BS, [], 1.5],
    ["牛油果", "🥑", 70, 112, 1.4, 6.3, 10.5, BL, [], 4.9],
    ["青椒", "🫑", 200, 44, 2.0, 10.8, 0.4, LD, [], 4.2],
    ["花菜", "🥦", 250, 60, 5.3, 8.5, 0.8, LD, [], 4.5],
    ["莴笋", "🌿", 250, 38, 2.5, 7.0, 0.3, LD, [], 1.5],
    ["油麦菜", "🥬", 250, 38, 3.5, 5.3, 1.0, LD, [], 2.5],
    ["菜心", "🥬", 250, 33, 3.3, 5.0, 0.8, LD, [], 2.0],
    ["豆苗", "🌱", 200, 64, 9.6, 7.4, 1.2, LD, [], 3.0],
    ["芥蓝", "🥬", 250, 55, 3.5, 9.8, 1.0, LD, [], 3.0],
    ["娃娃菜", "🥬", 250, 33, 4.8, 4.8, 0.3, LD, [], 2.0],
    ["白萝卜", "🌿", 250, 40, 2.3, 10.0, 0.3, LD, [], 2.5],
    ["丝瓜", "🥒", 250, 50, 2.5, 10.5, 0.5, LD, [], 1.5],
    ["苦瓜", "🥒", 200, 44, 2.0, 9.8, 0.2, LD, [], 2.8],
    ["豆角", "🫛", 250, 85, 6.8, 16.8, 0.5, LD, [], 5.3],
    ["洋葱", "🧅", 150, 60, 1.7, 14.0, 0.2, LD, [], 2.6],
    ["香椿", "🌿", 80, 38, 3.6, 5.8, 0.6, LD, [], 1.5],
    ["虫草花", "🍄", 50, 15, 1.5, 2.0, 0.2, LD, [], 0.5],
    ["口蘑", "🍄", 150, 44, 5.6, 6.2, 0.8, LD, [], 2.0],
    ["平菇", "🍄", 200, 40, 3.8, 6.4, 0.6, LD, [], 3.0],
    ["杏鲍菇", "🍄", 200, 70, 7.0, 10.8, 0.8, LD, [], 3.0],
    ["紫菜（干）", "🌿", 10, 25, 2.6, 4.4, 0.1, LD, [], 2.1],
    ["银耳（干）", "🍄", 15, 30, 1.5, 10.0, 0.2, LD, [], 4.5],
    ["百合", "🌸", 50, 83, 1.6, 19.0, 0.1, LD, [], 1.0],
    ["西葫芦", "🥒", 250, 48, 2.0, 9.5, 0.5, LD, [], 1.5],
    ["柠檬", "🍋", 50, 19, 0.6, 4.7, 0.2, LD, [], 1.4],
    ["秋葵", "🌿", 150, 50, 3.0, 11.3, 0.3, LD, [], 4.8],
    ["韭菜", "🌿", 200, 52, 4.8, 8.6, 0.8, LD, [], 3.2],
    ["豌豆尖", "🌱", 150, 47, 4.5, 6.0, 0.6, LD, [], 3.0],
    ["裙带菜（鲜）", "🌿", 100, 14, 1.5, 2.5, 0.2, LD, [], 1.5],
    ["西兰苔", "🥦", 150, 53, 5.3, 8.0, 0.6, LD, [], 3.8],
    ["白玉菇", "🍄", 150, 45, 4.5, 7.0, 0.8, LD, [], 3.0],
    ["鹿茸菇", "🍄", 100, 35, 3.0, 6.0, 0.5, LD, [], 2.5],
    ["糯米笋", "🎋", 150, 40, 2.5, 7.0, 0.3, LD, [], 3.0],
    ["紫甘蓝", "🥬", 200, 62, 2.8, 12.6, 0.4, LD, [], 4.2],
    ["上海青", "🥬", 200, 36, 3.4, 5.0, 0.6, LD, [], 2.4],
    ["海鲜菇", "🍄", 150, 45, 4.0, 7.5, 0.6, LD, [], 3.0],
    ["黄豆芽", "🌱", 200, 94, 8.6, 12.0, 4.2, LD, [], 3.0],
  ],
  "坚果": [
    ["核桃", "🌰", 20, 131, 3.0, 2.8, 13.0, BS, ["坚果"], 1.4],
    ["杏仁", "🌰", 20, 116, 4.2, 4.4, 10.0, BS, ["坚果"], 2.4],
    ["腰果", "🌰", 20, 111, 3.6, 6.0, 8.8, BS, ["坚果"], 0.6],
    ["花生", "🥜", 20, 113, 5.2, 3.2, 9.8, BS, ["坚果"], 1.8],
    ["南瓜籽", "🎃", 20, 112, 6.0, 2.2, 9.8, BS, ["坚果"], 1.2],
    ["葵花籽", "🌻", 20, 117, 4.2, 4.0, 10.2, BS, ["坚果"], 1.8],
    ["奇亚籽", "✨", 15, 73, 2.6, 6.3, 4.6, BS, ["坚果"], 5.1],
    ["亚麻籽", "✨", 15, 80, 2.7, 4.4, 6.3, BS, ["坚果"], 4.0],
    ["橄榄油", "🫒", 10, 88, 0.0, 0.0, 10.0, LD, [], 0.0],
    ["枸杞（干）", "🔴", 15, 39, 2.1, 9.6, 0.2, LDS, [], 1.9],
  ],
};

/** 2026-12-27 小红书 9 篇补入的 39 种食材名：存量库一次性补齐缺的
 * （applyXhsFoodsV1），之后用户删了不再塞回。 */
const XHS_FOOD_NAMES = new Set([
  "莲藕", "粉丝（干）", "饺子皮",
  "鱿鱼", "火腿", "猪肝", "鸡翅", "猪排骨", "牛腩", "龙利鱼", "海蜇",
  "蛏子", "虾滑", "虾米（干）", "香干",
  "青椒", "花菜", "莴笋", "油麦菜", "菜心", "豆苗", "芥蓝", "娃娃菜",
  "白萝卜", "丝瓜", "苦瓜", "豆角", "洋葱", "香椿", "虫草花", "口蘑",
  "平菇", "杏鲍菇", "紫菜（干）", "银耳（干）", "百合", "西葫芦", "柠檬",
  "枸杞（干）",
]);

/** 2026-12-27 小红书第二批 9 篇补入的 17 种食材名（虾滑第一批已在库）：
 * 存量库一次性补齐缺的（applyXhsFoodsV2），之后用户删了不再塞回。 */
const XHS2_FOOD_NAMES = new Set([
  "魔芋结",
  "油豆腐", "青花鱼", "巴沙鱼", "鹌鹑蛋",
  "秋葵", "韭菜", "豌豆尖", "裙带菜（鲜）", "西兰苔", "白玉菇",
  "鹿茸菇", "糯米笋", "紫甘蓝", "上海青", "海鲜菇", "黄豆芽",
]);

// ---------- storage helpers ----------
function parseJsonArray(text: string): string[] {
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

async function loadFoods(ctx: Ctx): Promise<Food[]> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.foods).orderBy(asc(schema.foods.id));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: normalizeCategory(r.category),
    emoji: r.emoji,
    grams: r.grams,
    kcal: r.kcal,
    protein: r.protein,
    carbs: r.carbs,
    fat: r.fat,
    fiber: r.fiber,
    meals: parseJsonArray(r.meals),
    tags: parseJsonArray(r.tags),
    enabled: r.enabled === 1,
    isDefault: r.isDefault === 1,
    preference: r.preference,
  }));
}

async function kvGet(ctx: Ctx, key: string): Promise<string | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.kv).where(eq(schema.kv.key, key));
  return rows[0]?.value ?? null;
}

async function kvSet(ctx: Ctx, key: string, value: string): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db
    .insert(schema.kv)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.kv.key, set: { value } });
}

async function seedDefaults(ctx: Ctx): Promise<void> {
  const db = ctx.db<typeof schema>();
  const values = Object.entries(DEFAULT_FOODS).flatMap(([category, list]) =>
    list.map(([name, emoji, grams, kcal, protein, carbs, fat, meals, tags, fiber]) => ({
      name,
      category,
      emoji,
      grams,
      kcal,
      protein,
      carbs,
      fat,
      fiber,
      meals: JSON.stringify(meals),
      tags: JSON.stringify(tags),
      enabled: 1,
      isDefault: 1,
    })),
  );
  await db.insert(schema.foods).values(values);
}

// ---------- 营养数据核查一次性同步（2026-12-27） ----------
// data-audit.md 逐项核对《中国食物成分表》后修正 14 项（生熟/干重口径
// 混杂为主要问题），北/南豆腐改名老/嫩豆腐。存量库只同步「仍是旧默认
// 值」的默认食材：用户改过营养的保留其数值（豆腐只改名）、自定义食材
// 不动、删掉的默认食材不塞回、启用与三态偏好不动。套餐与已排餐单里
// 引用这些食材的营养快照按新值重算，克数与划掉/买不到状态保留。
// [旧名, 新名, 旧份量值, 新份量值]，份量值 = [克数, 热量, 蛋白, 碳水, 脂肪, 纤维]
type NutritionTuple = [number, number, number, number, number, number];
const NUTRITION_AUDIT_V1: [string, string, NutritionTuple, NutritionTuple][] = [
  ["鸡胸肉", "鸡胸肉", [120, 142, 29.5, 0, 2.3, 0], [120, 160, 23.3, 3.0, 6.0, 0]],
  ["北豆腐", "老豆腐", [150, 174, 18.3, 6.0, 9.0, 1.5], [150, 147, 13.8, 3.6, 8.4, 1.5]],
  ["南豆腐", "嫩豆腐", [200, 114, 12.4, 4.8, 5.0, 1.0], [200, 114, 9.8, 4.0, 6.0, 1.0]],
  ["猪里脊", "猪里脊", [120, 186, 24.5, 0, 9.5, 0], [120, 142, 24.2, 0, 4.3, 0]],
  ["牛奶", "牛奶", [250, 135, 7.5, 8.5, 8.0, 0], [250, 135, 7.5, 12.0, 8.0, 0]],
  ["无糖酸奶", "无糖酸奶", [200, 124, 10.0, 12.0, 4.0, 0], [200, 124, 6.0, 13.0, 4.0, 0]],
  ["玉米", "玉米", [150, 129, 4.9, 28.5, 1.8, 4.1], [150, 159, 6.0, 29.9, 1.8, 4.1]],
  ["红薯", "红薯", [150, 122, 1.6, 30.2, 0.3, 4.5], [150, 129, 2.4, 30.2, 0.2, 4.5]],
  ["全麦面包", "全麦面包", [60, 148, 7.8, 24.6, 2.5, 4.2], [60, 148, 6.0, 25.2, 2.5, 3.6]],
  ["腐竹（干）", "腐竹（干）", [30, 138, 13.2, 6.6, 6.6, 0.6], [30, 138, 13.2, 6.6, 6.6, 0.6]],
  ["千张（豆皮）", "千张（豆皮）", [60, 157, 14.7, 1.1, 10.4, 0.5], [60, 157, 14.7, 3.9, 9.4, 0.5]],
  ["南瓜", "南瓜", [200, 46, 1.4, 10.6, 0.2, 1.6], [200, 46, 1.4, 10.6, 0.2, 1.6]],
  ["包菜", "包菜", [200, 48, 3.0, 6.8, 0.4, 2.0], [200, 48, 3.0, 7.2, 0.4, 2.0]],
  ["圣女果", "圣女果", [150, 33, 1.5, 7.5, 0.3, 1.8], [150, 33, 1.5, 8.7, 0.3, 2.7]],
];

async function applyNutritionAuditV1(ctx: Ctx): Promise<void> {
  if (await kvGet(ctx, "nutrition_audit_v1")) return;
  const db = ctx.db<typeof schema>();
  const before = await loadFoods(ctx);
  const correctedIds = new Set<number>();
  const near = (a: number, b: number) => Math.abs(a - b) < 0.001;
  for (const [oldName, newName, oldValues, newValues] of NUTRITION_AUDIT_V1) {
    const food = before.find((f) => f.isDefault && f.name === oldName);
    if (!food) continue;
    correctedIds.add(food.id);
    const untouched =
      near(food.grams, oldValues[0]) && near(food.kcal, oldValues[1]) &&
      near(food.protein, oldValues[2]) && near(food.carbs, oldValues[3]) &&
      near(food.fat, oldValues[4]) && near(food.fiber, oldValues[5]);
    const renameBlocked =
      newName !== oldName && before.some((f) => f.id !== food.id && f.name === newName);
    const set: Partial<typeof schema.foods.$inferInsert> = {};
    if (!renameBlocked && newName !== food.name) set.name = newName;
    if (untouched) {
      set.grams = newValues[0];
      set.kcal = newValues[1];
      set.protein = newValues[2];
      set.carbs = newValues[3];
      set.fat = newValues[4];
      set.fiber = newValues[5];
    }
    if (Object.keys(set).length > 0) {
      await db.update(schema.foods).set(set).where(eq(schema.foods.id, food.id));
    }
  }
  const foods = await loadFoods(ctx);
  const byId = new Map(foods.map((f) => [f.id, f]));
  const entryByOldName = new Map(NUTRITION_AUDIT_V1.map((e) => [e[0], e]));
  // 引用了被修正食材的快照条目（套餐/餐单）按新值重算；食材已被用户
  // 删除的按新默认表折算并更新名字，套餐仍按缺食材规则标不可用。
  function recalcItem<T extends {
    foodId: number | null; name: string; grams: number;
    kcal: number; protein: number; carbs: number; fat: number; fiber: number;
  }>(item: T): T | null {
    const food = item.foodId !== null ? byId.get(item.foodId) : undefined;
    if (food) {
      if (!correctedIds.has(food.id)) return null;
      const ratio = food.grams > 0 ? item.grams / food.grams : 1;
      return {
        ...item,
        name: food.name,
        kcal: Math.round(food.kcal * ratio),
        protein: round1(food.protein * ratio),
        carbs: round1(food.carbs * ratio),
        fat: round1(food.fat * ratio),
        fiber: round1(food.fiber * ratio),
      };
    }
    const entry = entryByOldName.get(item.name);
    if (!entry) return null;
    const sameName = foods.find((f) => f.name === entry[1]);
    if (sameName && !correctedIds.has(sameName.id)) return null;
    const [, , , newValues] = entry;
    const ratio = newValues[0] > 0 ? item.grams / newValues[0] : 1;
    return {
      ...item,
      name: entry[1],
      kcal: Math.round(newValues[1] * ratio),
      protein: round1(newValues[2] * ratio),
      carbs: round1(newValues[3] * ratio),
      fat: round1(newValues[4] * ratio),
      fiber: round1(newValues[5] * ratio),
    };
  }
  for (const combo of await loadCombos(ctx)) {
    let changed = false;
    const items = combo.items.map((item) => {
      const next = recalcItem(item);
      if (next) changed = true;
      return next ?? item;
    });
    if (changed) {
      await db.update(schema.combos).set({ items: JSON.stringify(items) }).where(eq(schema.combos.id, combo.id));
    }
  }
  const recalcMeals = (meals: Meal[]): { meals: Meal[]; changed: boolean } => {
    let changed = false;
    const next = meals.map((meal) => {
      const items = meal.items.map((item) => {
        const recalculated = recalcItem(item);
        if (recalculated) changed = true;
        return recalculated ?? item;
      });
      return { mealType: meal.mealType, items, ...totalsOf(items) };
    });
    return { meals: next, changed };
  };
  const week = await loadWeek(ctx);
  if (week) {
    let changed = false;
    const days = week.days.map((day) => {
      const result = recalcMeals(day.meals);
      if (result.changed) changed = true;
      return buildDay(day.dayLabel, result.meals);
    });
    if (changed) await kvSet(ctx, "week", JSON.stringify({ ...week, days }));
  }
  const today = await loadToday(ctx);
  if (today && today.meals.length > 0) {
    const result = recalcMeals(today.meals);
    if (result.changed) {
      await kvSet(ctx, "today", JSON.stringify({ date: today.date, meals: result.meals }));
    }
  }
  await kvSet(ctx, "nutrition_audit_v1", "1");
}

/**
 * 一次性补齐小红书 9 篇缺的 39 种食材（2026-12-27 用户定：食材缺的补）：
 * 只插入库里没有同名的，自定义同名食材保留用户版本；已有食材的数值、
 * 启用与三态偏好不动。置标记后用户再删这些食材不会被塞回。
 */
async function applyXhsFoodsV1(ctx: Ctx): Promise<void> {
  if (await kvGet(ctx, "xhs_foods_v1")) return;
  const existing = await loadFoods(ctx);
  const existingNames = new Set(existing.map((f) => f.name));
  const values = Object.entries(DEFAULT_FOODS).flatMap(([category, list]) =>
    list
      .filter(([name]) => XHS_FOOD_NAMES.has(name) && !existingNames.has(name))
      .map(([name, emoji, grams, kcal, protein, carbs, fat, meals, tags, fiber]) => ({
        name,
        category,
        emoji,
        grams,
        kcal,
        protein,
        carbs,
        fat,
        fiber,
        meals: JSON.stringify(meals),
        tags: JSON.stringify(tags),
        enabled: 1,
        isDefault: 1,
      })),
  );
  if (values.length > 0) {
    const db = ctx.db<typeof schema>();
    await db.insert(schema.foods).values(values);
  }
  await kvSet(ctx, "xhs_foods_v1", "1");
}

/** 一次性补齐小红书第二批 9 篇缺的 17 种食材：同 V1 规则，
 * 只插入没有同名的，置标记后删了不再塞回。 */
async function applyXhsFoodsV2(ctx: Ctx): Promise<void> {
  if (await kvGet(ctx, "xhs_foods_v2")) return;
  const existing = await loadFoods(ctx);
  const existingNames = new Set(existing.map((f) => f.name));
  const values = Object.entries(DEFAULT_FOODS).flatMap(([category, list]) =>
    list
      .filter(([name]) => XHS2_FOOD_NAMES.has(name) && !existingNames.has(name))
      .map(([name, emoji, grams, kcal, protein, carbs, fat, meals, tags, fiber]) => ({
        name,
        category,
        emoji,
        grams,
        kcal,
        protein,
        carbs,
        fat,
        fiber,
        meals: JSON.stringify(meals),
        tags: JSON.stringify(tags),
        enabled: 1,
        isDefault: 1,
      })),
  );
  if (values.length > 0) {
    const db = ctx.db<typeof schema>();
    await db.insert(schema.foods).values(values);
  }
  await kvSet(ctx, "xhs_foods_v2", "1");
}

async function loadSettings(ctx: Ctx): Promise<Settings> {
  const raw = await kvGet(ctx, "settings");
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const parsed = settingsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function normalizeMealCategories<T extends { meals: Meal[] }>(value: T): T {
  for (const meal of value.meals) {
    for (const item of meal.items) item.category = normalizeCategory(item.category);
  }
  return value;
}

async function loadWeek(ctx: Ctx): Promise<Week | null> {
  const raw = await kvGet(ctx, "week");
  if (!raw) return null;
  try {
    const parsed = weekSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    for (const day of parsed.data.days) normalizeMealCategories(day);
    return parsed.data;
  } catch {
    return null;
  }
}

async function loadToday(ctx: Ctx): Promise<Today | null> {
  const raw = await kvGet(ctx, "today");
  if (!raw) return null;
  try {
    const parsed = todaySchema.safeParse(JSON.parse(raw));
    return parsed.success ? normalizeMealCategories(parsed.data) : null;
  } catch {
    return null;
  }
}

// ---------- random meal engine ----------
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function mealBudget(settings: Settings, mealType: MealType): number {
  if (mealType === "snack") return Math.round(settings.calorieGoal * 0.1);
  if (settings.mealsPerDay === 2) {
    return Math.round(settings.calorieGoal * (mealType === "lunch" ? 0.45 : 0.55));
  }
  const ratio = mealType === "breakfast" ? 0.3 : mealType === "lunch" ? 0.4 : 0.3;
  return Math.round(settings.calorieGoal * ratio);
}

function mealTypesFor(settings: Settings): MealType[] {
  return settings.mealsPerDay === 2 ? ["lunch", "dinner"] : ["breakfast", "lunch", "dinner"];
}

/** 四区里挑一餐，在 display order。每餐 3 样：
 * - breakfast：主食 + 蛋白质 + 蔬菜（适合餐次筛出蛋/奶饮与果蔬）；
 * - lunch/dinner：主食 + 蛋白质 + 蔬菜（水果不占蔬菜位）；
 * - snack 2 样：蔬菜/蛋白质 + 坚果/蛋白质/蔬菜（适合餐次筛出果蔬、
 *   奶饮、毛豆与坚果，肉蛋不进加餐）。
 * Nuts never fill lunch/dinner calories; they only appear as a small
 * portion at snack. */
function slotsFor(mealType: MealType): string[][] {
  switch (mealType) {
    case "breakfast":
    case "lunch":
    case "dinner":
      return [["主食"], ["蛋白质"], ["蔬菜"]];
    case "snack":
      return [
        ["蔬菜", "蛋白质"],
        ["坚果", "蛋白质", "蔬菜"],
      ];
  }
}

/** Bean-family foods: never stack two as double main protein in one meal
 * （豆腐+毛豆、豆浆+豆干…). 土豆是薯类主食、豆芽/四季豆/荷兰豆是蔬菜，不算豆类蛋白。 */
function isBeanish(name: string): boolean {
  if (name === "土豆" || ["豆芽", "四季豆", "荷兰豆", "豆角", "豆苗"].some((n) => name.includes(n))) return false;
  return name.includes("豆") || ["天贝", "香干", "腐竹", "纳豆"].some((n) => name.includes(n));
}

/** 深色蔬菜（深绿/橙红/紫）：膳食指南要求占蔬菜一半以上。 */
const DARK_VEG = [
  "西兰花", "菠菜", "油菜", "空心菜", "胡萝卜", "彩椒", "番茄", "圣女果",
  "芦笋", "荷兰豆", "四季豆", "海带", "菌菇", "金针菇", "茄子",
  "青椒", "芥蓝", "油麦菜", "菜心", "豆苗", "苦瓜", "豆角", "莴笋",
];
function isDarkVeg(name: string): boolean {
  return DARK_VEG.some((n) => name.includes(n));
}

function isFishOrShrimp(name: string, tags: string[] = []): boolean {
  return (
    tags.includes("海鲜") ||
    ["鱼", "虾", "扇贝", "蛤蜊", "贝"].some((n) => name.includes(n))
  );
}

function isRedMeat(name: string, tags: string[] = []): boolean {
  return tags.includes("牛肉") || tags.includes("猪肉") || name.includes("羊肉");
}

/** 蛋白来源类别：一周轮换 ≥5 类（禽/鱼虾/蛋/瘦畜/豆/奶）。 */
function proteinClass(name: string, tags: string[] = []): string | null {
  if (isFishOrShrimp(name, tags)) return "鱼虾";
  if (name.includes("鸡蛋")) return "蛋";
  if (["鸡", "鸭"].some((n) => name.includes(n))) return "禽";
  if (isRedMeat(name, tags)) return "瘦畜";
  if (isBeanish(name)) return "豆";
  if (isDairyDrink(name)) return "奶";
  return null;
}

/** Cold/raw side dishes: at most one per meal, and preferably not the only vegetable. */
function isColdSide(food: Food): boolean {
  return (
    food.category === "蔬菜" &&
    (["凉拌", "辣拌", "沙拉"].some((n) => food.name.includes(n)) ||
      ["黄瓜", "番茄", "圣女果", "生菜"].some((n) => food.name.includes(n)))
  );
}

/**
 * 避坑校验（social-nutrition.md，抖音/小红书热门结构 × 膳食指南）：
 * - 土豆/玉米/南瓜/山药/红薯是主食不是蔬菜，配了就不再叠米饭面条；
 * - 沙拉酱/咖喱块/蘸料热量与钠都高，不作一餐的组成部分推荐，克数封顶；
 * - 即食鸡胸/蛋白棒/代餐/蛋白粉不替代正餐结构，午晚餐不整套推荐。
 */
const STARCHY_STAPLES = ["土豆", "玉米", "南瓜", "山药", "红薯", "紫薯", "芋头"];
function isStarchyStaple(name: string): boolean {
  return STARCHY_STAPLES.some((n) => name.includes(n));
}
function isSauce(name: string): boolean {
  return ["沙拉酱", "咖喱", "蘸料", "火锅底料", "蛋黄酱", "千岛酱"].some((n) =>
    name.includes(n),
  ) || name.endsWith("酱");
}
function isInstantSubstitute(name: string): boolean {
  return ["即食鸡胸", "蛋白棒", "代餐", "蛋白粉"].some((n) => name.includes(n));
}

/** A protein that can carry a meal: meat/egg/fish/soy products, or a
 * protein-bearing dairy/soy drink at breakfast/snack. 毛豆 and similar
 * snack beans are a side, never the main protein. */
function isMainProtein(food: Food, mealType: MealType): boolean {
  if (food.category !== "蛋白质") return false;
  if (isDairyDrink(food.name)) {
    return (
      (mealType === "breakfast" || mealType === "snack") &&
      food.protein >= 5 &&
      !food.name.includes("椰子水")
    );
  }
  if (food.name.includes("毛豆") || food.name.includes("青豆")) return false;
  // 虾米/火腿是小份配菜、加工肉，不作一餐主蛋白（食谱里照常搭配）。
  if (food.name.includes("虾米") || food.name.includes("火腿")) return false;
  const per100 = food.grams > 0 ? (food.protein / food.grams) * 100 : 0;
  return per100 >= 7;
}

function eligible(foods: Food[], settings: Settings, mealType: MealType, categories: string[]): Food[] {
  return foods.filter(
    (f) =>
      f.enabled &&
      f.preference !== "dislike" &&
      f.preference !== "unavailable" &&
      categories.includes(f.category) &&
      f.meals.includes(mealType) &&
      !f.tags.some((t) => settings.excludeTags.includes(t)),
  );
}

function pickFood(
  pool: Food[],
  usage?: Map<number, number>,
  settings?: Settings,
): Food | undefined {
  if (pool.length === 0) return undefined;
  const weights = pool.map((f) => {
    let w = f.preference === "love" ? 3.5 : 1;
    // 余量优先：本周已买/已用的食材（尤其易坏的蔬果肉蛋奶）权重随已用
    // 次数上升，下一顿/第二天优先把它用掉，买菜种类更集中、克数合并。
    if (settings?.pairingMode === "leftover" && usage) {
      const used = usage.get(f.id) ?? 0;
      if (used > 0) {
        const perishable = f.category === "蔬菜" || f.category === "蛋白质";
        w *= 1 + used * (perishable ? 2.4 : 1.2);
      }
    }
    return w;
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i] ?? 1;
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

/** Per-meal protein floor: 75% of the meal's protein target
 * (30% of meal calories from protein, mirroring the client target). */
function proteinFloor(targetKcal: number): number {
  return (targetKcal * 0.3) / 4 * 0.75;
}

/** 同一食物一周重复上限：科学搭配严格按用户设置；余量优先放宽到至少
 * 3 次，让买多的食材能在随后几天用完（仍守热量/蛋白/纤维底线）。 */
function repeatCap(settings: Settings): number {
  return settings.pairingMode === "leftover" ? Math.max(settings.maxRepeat, 3) : settings.maxRepeat;
}

/** Realistic gram range for one food in one meal, so scaling to the calorie
 * budget never produces 335g of potato or 45g of cashews. `recipe` portions
 * (from 我的套餐） may scale around the recipe amount within the same caps. */
function gramRange(
  name: string,
  category: string,
  baseGrams: number,
  mealType: MealType,
  recipe = false,
  side = false,
): [number, number] {
  let lo: number;
  let hi: number;
  // 小份配菜/干货封顶：紫菜银耳虾米这类按克数小份，不随热量目标放大。
  const SMALL_PORTION: [string, number, number][] = [
    ["粉丝", 20, 50], ["饺子皮", 40, 90], ["虾米", 10, 25], ["火腿", 30, 60],
    ["紫菜", 5, 20], ["银耳", 10, 30], ["虫草花", 20, 80], ["香椿", 40, 100],
    ["百合", 30, 80], ["柠檬", 30, 80], ["莲藕", 120, 220], ["枸杞", 10, 20],
  ];
  const small = SMALL_PORTION.find(([key]) => name.includes(key));
  if (small) {
    [lo, hi] = [small[1], small[2]];
  } else if (isSauce(name)) {
    // 避坑：酱料热量钠都高，只按小份调味封顶，不随热量目标放大。
    [lo, hi] = [5, 15];
  } else if (isMiscBean(name)) {
    [lo, hi] = [80, 160];
  } else if (isDairyDrink(name)) {
    if (name.includes("蛋白粉")) [lo, hi] = [25, 35];
    else if (name.includes("奶酪")) [lo, hi] = [20, 45];
    else if (name.includes("酸奶")) [lo, hi] = [150, 260];
    else [lo, hi] = [200, 350];
  } else if (isFruit(name)) {
    if (name.includes("牛油果")) [lo, hi] = [50, 100];
    else if (["蓝莓", "草莓", "猕猴桃"].some((n) => name.includes(n))) [lo, hi] = [80, 150];
    else [lo, hi] = [90, 210];
  } else if (category === "蔬菜") {
    // 午晚蔬菜 150–250g（报告餐盘结构）；木耳/海带/菌菇是配菜量。
    if (["木耳", "海带"].some((n) => name.includes(n))) [lo, hi] = [60, 150];
    else if (["菌菇", "金针菇"].some((n) => name.includes(n))) [lo, hi] = [100, 200];
    else {
      lo = 150;
      hi = ["胡萝卜", "彩椒", "生菜", "圣女果"].some((n) => name.includes(n)) ? 200 : 250;
    }
  } else if (category === "蛋白质") {
    if (name.includes("毛豆")) [lo, hi] = [80, 130];
    else if (name.includes("豆腐")) [lo, hi] = [150, 240];
    else if (name.includes("天贝")) [lo, hi] = [100, 170];
    else if (name.includes("豆干")) [lo, hi] = [50, 110];
    else if (name.includes("千张")) [lo, hi] = [40, 90];
    else if (name.includes("腐竹")) [lo, hi] = [20, 45];
    else if (name.includes("（熟）")) [lo, hi] = [80, 160];
    else if (name.includes("鸡蛋")) [lo, hi] = [50, 150];
    else [lo, hi] = mealType === "breakfast" || mealType === "snack" ? [60, 150] : [100, 180];
  } else if (category === "主食") {
    if (name.includes("燕麦片")) [lo, hi] = [35, 65];
    else if (name.includes("粥")) [lo, hi] = [250, 380];
    else if (name.includes("荞麦面（熟）")) [lo, hi] = [180, 270];
    else if (name.includes("荞麦面") || name.includes("面条")) [lo, hi] = [70, 115];
    else if (name.includes("面包") || name.includes("馒头")) [lo, hi] = [50, 110];
    else [lo, hi] = [120, mealType === "breakfast" ? 220 : 270];
  } else if (category === "坚果") {
    [lo, hi] = name.includes("籽") ? [10, 20] : [12, 25];
  } else {
    [lo, hi] = [baseGrams * 0.7, baseGrams * 1.5];
  }
  if (side && category === "蛋白质") {
    // 配菜位是小份：鸡蛋/豆干/毛豆/虾仁等不放大成第二道主荤。
    hi = Math.min(hi, name.includes("豆腐") ? 120 : name.includes("毛豆") ? 110 : 100);
    lo = Math.min(lo, 50);
  }
  if (recipe) {
    // 套餐原克数是配比基准：下限不高于原克数（80g 胡萝卜不被抬到 112g）。
    lo = Math.min(lo, Math.max(baseGrams * 0.6, lo * 0.5));
    hi = Math.min(hi, Math.max(baseGrams, baseGrams * 1.8));
    if (lo > hi) [lo, hi] = [baseGrams * 0.8, baseGrams * 1.25];
  } else {
    // A much smaller user-defined serving stays reachable, never exceeded;
    // a serving merely below the floor (e.g. 120g of carrots) scales up to it.
    // 配菜位例外：上限就是小份上限，不被库内份量顶回去。
    if (baseGrams < lo * 0.65) lo = Math.min(lo, baseGrams);
    if (!side) hi = Math.max(hi, baseGrams);
  }
  return [lo, hi];
}

interface Scalable {
  name: string;
  category: string;
  baseGrams: number;
  kcal: number;
  protein: number;
  /** 午晚餐第五样配菜位：小份上限、热量调整份额小。 */
  side?: boolean;
}

/** Scale portions to the meal budget inside realistic gram ranges.
 * The staple absorbs most of the calorie adjustment, then the protein;
 * vegetables move least and nuts stay a fixed small portion. Afterwards
 * the protein portion is pushed up (staple down) until the meal reaches
 * its protein floor or the caps bind. */
function scaleGrams(
  list: Scalable[],
  targetKcal: number,
  settings: Settings,
  mealType: MealType,
  recipe = false,
): number[] {
  const ranges = list.map((f) =>
    gramRange(f.name, f.category, f.baseGrams, mealType, recipe, f.side ?? false),
  );
  const grams = list.map((f, i) => {
    const [lo = 0, hi = f.baseGrams] = ranges[i] ?? [];
    let g = Math.min(hi, Math.max(lo, f.baseGrams));
    if (settings.preference === "highProtein" && f.category === "蛋白质") {
      g = Math.min(hi, g * 1.15);
    }
    if (settings.preference === "lowCarb" && f.category === "主食") g = Math.max(lo, g * 0.75);
    return g;
  });
  const kcalPerGram = list.map((f) => (f.baseGrams > 0 ? f.kcal / f.baseGrams : 0));
  const proteinPerGram = list.map((f) => (f.baseGrams > 0 ? f.protein / f.baseGrams : 0));
  const share = (f: Scalable): number => {
    if (f.category === "坚果") return 0;
    if (isMiscBean(f.name)) return 1.2;
    if (f.category === "主食") return settings.preference === "lowCarb" ? 1.2 : 3;
    if (isDairyDrink(f.name)) return 1.2;
    if (f.category === "蛋白质" && f.side) return 0.6;
    if (f.category === "蛋白质") return settings.preference === "highProtein" ? 2.6 : 2;
    if (isFruit(f.name)) return 1;
    // 蔬菜不随热量目标大幅削减（报告规则 2）：调整份额最小。
    return 0.35;
  };
  const totalKcal = () => grams.reduce((sum, g, i) => sum + g * (kcalPerGram[i] ?? 0), 0);
  for (let iter = 0; iter < 60; iter++) {
    const diff = targetKcal - totalKcal();
    if (Math.abs(diff) < 3) break;
    const adjustable = list
      .map((f, i) => ({ f, i, w: share(f) }))
      .filter(({ i, w }) => {
        if (w <= 0 || (kcalPerGram[i] ?? 0) <= 0) return false;
        const [lo = 0, hi = 0] = ranges[i] ?? [];
        return diff > 0 ? (grams[i] ?? 0) < hi - 0.5 : (grams[i] ?? 0) > lo + 0.5;
      });
    const totalShare = adjustable.reduce((sum, a) => sum + a.w, 0);
    if (totalShare <= 0) break;
    for (const { i, w } of adjustable) {
      const [lo = 0, hi = 0] = ranges[i] ?? [];
      const delta = ((diff * w) / totalShare) / (kcalPerGram[i] ?? 1);
      grams[i] = Math.min(hi, Math.max(lo, (grams[i] ?? 0) + delta));
    }
  }
  if (mealType !== "snack") {
    const floor = proteinFloor(targetKcal);
    const totalProtein = () => grams.reduce((sum, g, i) => sum + g * (proteinPerGram[i] ?? 0), 0);
    for (let iter = 0; iter < 60 && totalProtein() < floor; iter++) {
      const pi = list.findIndex(
        (f, i) =>
          f.category === "蛋白质" &&
          (grams[i] ?? 0) < (ranges[i]?.[1] ?? 0) - 0.5 &&
          (proteinPerGram[i] ?? 0) > 0,
      );
      if (pi < 0) break;
      const step = Math.min(5, (ranges[pi]?.[1] ?? 0) - (grams[pi] ?? 0));
      if (step <= 0) break;
      grams[pi] = (grams[pi] ?? 0) + step;
      // Keep calories roughly put by trimming the staple.
      const si = list.findIndex((f) => f.category === "主食");
      if (si >= 0 && (kcalPerGram[si] ?? 0) > 0) {
        const cut = (step * (kcalPerGram[pi] ?? 0)) / (kcalPerGram[si] ?? 1);
        grams[si] = Math.max(ranges[si]?.[0] ?? 0, (grams[si] ?? 0) - cut);
      }
    }
  }
  return grams.map((g, i) => {
    const [lo = 0, hi = g] = ranges[i] ?? [];
    const rounded = Math.round(g / 5) * 5;
    return Math.max(5, Math.min(Math.ceil(hi / 5) * 5, Math.max(Math.floor(lo / 5) * 5, rounded)));
  });
}

function scaleCombo(combo: Food[], targetKcal: number, settings: Settings, mealType: MealType): MealItem[] {
  const scaled = scaleGrams(
    combo.map((f, i) => ({
      name: f.name,
      category: f.category,
      baseGrams: f.grams,
      kcal: f.kcal,
      protein: f.protein,
      side: false,
    })),
    targetKcal,
    settings,
    mealType,
  );
  return combo.map((f, i) => {
    const grams = scaled[i] ?? f.grams;
    const ratio = grams / f.grams;
    return {
      foodId: f.id,
      name: f.name,
      category: f.category,
      emoji: f.emoji,
      grams,
      kcal: Math.round(f.kcal * ratio),
      protein: round1(f.protein * ratio),
      carbs: round1(f.carbs * ratio),
      fat: round1(f.fat * ratio),
      fiber: round1(f.fiber * ratio),
    };
  });
}

function totalsOf(items: MealItem[]): { kcal: number; protein: number; carbs: number; fat: number; fiber: number } {
  return {
    kcal: items.reduce((a, i) => a + i.kcal, 0),
    protein: round1(items.reduce((a, i) => a + i.protein, 0)),
    carbs: round1(items.reduce((a, i) => a + i.carbs, 0)),
    fat: round1(items.reduce((a, i) => a + i.fat, 0)),
    fiber: round1(items.reduce((a, i) => a + i.fiber, 0)),
  };
}

function mealSignature(items: { foodId: number }[]): string {
  return items.map((i) => i.foodId).sort((a, b) => a - b).join(",");
}

interface DrawResult {
  meal: Meal | null;
  missing: string | null;
}

function drawMeal(
  foods: Food[],
  settings: Settings,
  mealType: MealType,
  usage: Map<number, number>,
  lockedIds: number[] = [],
  combos: Combo[] = [],
  avoidSignature = "",
  // 抽一顿 is a standalone meal idea: weekly repeat counts only nudge the
  // choice instead of shrinking the pool to whatever is under the cap.
  softUsage = false,
  // 整天生成时传入当天已用食材：同日不重复，一天 9 种。
  opts: { dayUsed?: Set<number> } = {},
): DrawResult {
  const target = mealBudget(settings, mealType);
  const dayUsed = opts.dayUsed;
  // 整套套餐参与抽取：约三成概率整套出现，其余按每餐 3 样结构混搭；
  // 套餐避开不爱吃/买不到/忌口（comboEligible），缩放后热量偏离预算
  // 太多或蛋白够不到下限时不用，改走混搭贴合目标。整套推荐只用
  // 正好 3 样（加餐 2 样）的套餐，样数不对的用户套餐改走混搭；
  // 整天生成时还要求与当天已用食材不重叠。
  if (lockedIds.length === 0 && combos.length > 0 && Math.random() < 0.3) {
    const pool = combos
      .filter((c) => c.mealType === mealType && comboEligible(c, foods, settings, softUsage ? new Map() : usage))
      .filter((c) => {
        const active = c.items.filter((i) => i.state === "normal");
        if (mealType === "snack" ? active.length < 1 || active.length > 2 : active.length !== 3) return false;
        if (!dayUsed) return true;
        return active.every((i) => i.foodId === null || !dayUsed.has(i.foodId));
      })
      .sort((a, b) => {
        if (settings.pairingMode !== "leftover") return Math.random() - 0.5;
        const overlap = (c: Combo) =>
          c.items.filter((i) => i.state === "normal" && i.foodId !== null && (usage.get(i.foodId) ?? 0) > 0).length;
        return overlap(b) - overlap(a) || Math.random() - 0.5;
      });
    for (const chosen of pool) {
      const meal = comboToMeal(chosen, foods, settings);
      if (!meal) continue;
      if (avoidSignature && mealSignature(meal.items) === avoidSignature) continue;
      const proteinOk = mealType === "snack" || meal.protein >= proteinFloor(target) * 0.9;
      if (proteinOk && Math.abs(meal.kcal - target) / target <= 0.12) return { meal, missing: null };
    }
  }
  const slots = slotsFor(mealType);
  // 餐盘结构：早午晚每餐固定 3 样、加餐 2 样，三餐同日不重复即
  // 一天 9 种；毛豆永不作唯一主蛋白。每一位都是必需位，库里缺类
  // 时明确提示缺什么，不凑半餐。
  const optionalFrom = slots.length;
  // Locked foods are always kept, even when their category has no slot in
  // this meal (e.g. 黄瓜 locked at breakfast from a combo).
  const locked: Food[] = [];
  for (const id of lockedIds) {
    const food = foods.find((f) => f.id === id);
    if (food && !locked.some((f) => f.id === id)) locked.push(food);
  }
  const covered = new Set<number>();
  for (const food of locked) {
    const idx = slots.findIndex((cats, i) => !covered.has(i) && cats.includes(food.category));
    if (idx >= 0) covered.add(idx);
  }
  const pools = slots.map((cats, i) => {
    let pool = eligible(foods, settings, mealType, cats);
    // The protein slot only takes proteins that can carry the meal.
    if (mealType !== "snack" && i === 1) {
      const quality = pool.filter((f) => isMainProtein(f, mealType));
      if (quality.length > 0) pool = quality;
    }
    // 午晚蔬菜位不拿水果凑（牛油果排了午餐也不占蔬菜位）。
    if ((mealType === "lunch" || mealType === "dinner") && i === 2) {
      const vegOnly = pool.filter((f) => !isFruit(f.name));
      if (vegOnly.length > 0) pool = vegOnly;
    }
    // 小份配菜/干货（紫菜银耳虾米粉丝饺子皮等）不占一餐的主食/蛋白/
    // 蔬菜位，只在食谱与套餐里搭配出现；库里实在没别的才放行。
    const SIDE_ONLY = ["紫菜", "银耳", "虫草花", "香椿", "百合", "柠檬", "虾米", "火腿", "粉丝", "饺子皮", "魔芋结"];
    const mains = pool.filter((f) => !SIDE_ONLY.some((key) => f.name.includes(key)));
    if (mains.length > 0) pool = mains;
    return pool;
  });
  const missingCats: string[] = [];
  pools.forEach((pool, i) => {
    if (i >= optionalFrom) return; // optional extra dishes
    if (!covered.has(i) && pool.length === 0) missingCats.push((slots[i] ?? []).join("/"));
  });
  if (missingCats.length > 0) {
    return { meal: null, missing: `食物库里缺少可用的「${missingCats.join("、")}」，先去食物库添加或启用一些，再来抽。` };
  }

  let best: { items: MealItem[]; score: number } | null = null;
  for (let attempt = 0; attempt < 240; attempt++) {
    const combo: Food[] = [...locked];
    const usedIds = new Set<number>(locked.map((f) => f.id));
    let ok = true;
    for (let i = 0; i < slots.length; i++) {
      if (covered.has(i)) continue;
      let pool = (pools[i] ?? []).filter((f) => !usedIds.has(f.id));
      // Optional extra dishes simply drop out when nothing is left.
      if (pool.length === 0 && i >= optionalFrom) continue;
      // Real-meal structure guards, each with a fallback when the library
      // offers nothing else: no bean-on-bean, at most one cold side dish,
      // no two drinks, at most one nut portion and two fruits per meal.
      const guard = (keep: (f: Food) => boolean) => {
        const filtered = pool.filter(keep);
        if (filtered.length > 0) pool = filtered;
      };
      if (combo.some((f) => isBeanish(f.name))) guard((f) => !isBeanish(f.name));
      if (combo.some((f) => isColdSide(f))) guard((f) => !isColdSide(f));
      // 避坑：已有主食（含土豆/玉米/南瓜等主食类蔬菜）不再叠第二份主食；
      // 酱料、即食/代餐/蛋白粉不进午晚餐推荐（库里实在没别的才放行）。
      if (combo.some((f) => f.category === "主食")) guard((f) => f.category !== "主食");
      guard((f) => !isSauce(f.name));
      if (mealType !== "snack") {
        guard((f) => !isInstantSubstitute(f.name));
      }
      if (combo.some((f) => isDairyDrink(f.name))) guard((f) => !isDairyDrink(f.name));
      if (combo.some((f) => f.category === "坚果")) guard((f) => f.category !== "坚果");
      if (combo.filter((f) => isFruit(f.name)).length >= 2) guard((f) => !isFruit(f.name));
      // 同日不重复：当天其他餐已用的食材先排除（无替代时才放行，
      // 无替代时才放行）。
      if (dayUsed && dayUsed.size > 0) guard((f) => !dayUsed.has(f.id));
      // Respect the weekly repeat cap when alternatives exist; when every
      // option is already at the cap, take the least-used ones.
      const underCap = softUsage ? [] : pool.filter((f) => (usage.get(f.id) ?? 0) < repeatCap(settings));
      if (underCap.length > 0) {
        pool = underCap;
      } else if (!softUsage && pool.length > 0) {
        const minUsed = Math.min(...pool.map((f) => usage.get(f.id) ?? 0));
        pool = pool.filter((f) => (usage.get(f.id) ?? 0) === minUsed);
      }
      const chosen = pickFood(pool, usage, settings);
      if (!chosen) {
        ok = false;
        break;
      }
      combo.push(chosen);
      usedIds.add(chosen.id);
    }
    if (!ok) continue;
    const items = scaleCombo(combo, target, settings, mealType);
    const t = totalsOf(items);
    let score = Math.abs(t.kcal - target) / target;
    // Protein must reach the meal floor; falling short is heavily penalized
    // so weak-protein plates (tofu alone, egg alone) lose to real ones.
    if (mealType !== "snack") {
      const floor = proteinFloor(target);
      if (t.protein < floor) score += ((floor - t.protein) / floor) * 2;
    }
    const vegItems = combo.filter((f) => f.category === "蔬菜" && !isFruit(f.name));
    // Bean stacking that slipped through a fallback still loses.
    const beanCount = combo.filter((f) => isBeanish(f.name)).length;
    if (beanCount > 1) score += 0.3 * (beanCount - 1);
    // 避坑校验（热门结构 × 指南）：主食只一份（土豆玉米南瓜算主食）、
    // 午晚餐不无主食（选低碳才放宽）、酱料/即食代餐不替代正餐、
    // 蔬菜不能全是生冷轻食样。
    if (mealType !== "snack") {
      const stapleCount = combo.filter((f) => f.category === "主食").length;
      if (stapleCount > 1) score += 0.35 * (stapleCount - 1);
      if (stapleCount === 0) score += settings.preference === "lowCarb" ? 0.12 : 0.5;
      if (combo.some((f) => isSauce(f.name))) score += 0.25;
      if (combo.some((f) => isInstantSubstitute(f.name))) {
        score += 0.25;
      }
    }
    // 科学搭配校验（营养报告）：纤维每餐约 ≥8g（早餐 ≥6g）、脂肪占比
    // 不超过约 35%、精制主食不单独大份、深色蔬菜优先。
    if (mealType !== "snack") {
      const fiberTarget = mealType === "breakfast" ? 6 : 8;
      if (t.fiber < fiberTarget) score += ((fiberTarget - t.fiber) / fiberTarget) * 0.35;
      const fatRatio = t.kcal > 0 ? (t.fat * 9) / t.kcal : 0;
      if (fatRatio > 0.35) score += (fatRatio - 0.35) * 1.5;
      if (combo.some((f) => f.name === "白米饭")) score += 0.025;
      if (vegItems.length > 0 && !vegItems.some((f) => isDarkVeg(f.name))) score += 0.04;
      // 一周轮换：鱼虾每周 ≥2 次、红肉控频。usage 是本周已用次数。
      let fishUsed = 0;
      let redUsed = 0;
      for (const [id, count] of usage) {
        const used = foods.find((f) => f.id === id);
        if (!used) continue;
        if (isFishOrShrimp(used.name, used.tags)) fishUsed += count;
        if (isRedMeat(used.name, used.tags)) redUsed += count;
      }
      if (fishUsed < 2 && combo.some((f) => isFishOrShrimp(f.name, f.tags))) score -= 0.03;
      if (redUsed >= 4 && combo.some((f) => isRedMeat(f.name, f.tags))) score += 0.06;
    }
    if (settings.preference === "highProtein") {
      const proteinRatio = t.kcal > 0 ? (t.protein * 4) / t.kcal : 0;
      score += Math.max(0, 0.35 - proteinRatio) * 1.2;
    }
    if (settings.preference === "lowCarb") {
      const carbRatio = t.kcal > 0 ? (t.carbs * 4) / t.kcal : 0;
      score += Math.max(0, carbRatio - 0.3) * 1.2;
    }
    // Penalize repeats beyond the cap and identical combos get variety via randomness.
    for (const f of combo) {
      const used = usage.get(f.id) ?? 0;
      if (used >= repeatCap(settings)) {
        score += softUsage ? 0.03 : 0.25 * (used - repeatCap(settings) + 1);
      }
      // 余量优先：复用已买食材加分（易坏类更多），新开一种轻微扣分；
      // 蛋白/纤维/热量惩罚量级更大，底线不被复用冲掉。
      if (settings.pairingMode === "leftover" && !softUsage) {
        if (used > 0) score -= f.category === "蔬菜" || f.category === "蛋白质" ? 0.09 : 0.045;
        else if (usage.size > 0) score += 0.02;
      }
    }
    // 毛豆 is a side, not a vegetable substitute; eggs carry lunch/dinner
    // only occasionally. Both lose a little to fuller plates.
    if (combo.some((f) => f.name.includes("毛豆"))) score += 0.04;
    if (
      (mealType === "lunch" || mealType === "dinner") &&
      combo.some((f) => f.category === "蛋白质" && f.name.includes("鸡蛋"))
    ) {
      score += 0.03;
    }
    if (dayUsed) {
      for (const f of combo) if (dayUsed.has(f.id)) score += 0.6;
    }
    if (avoidSignature && mealSignature(items) === avoidSignature) score += 10;
    // Enough jitter that re-draws rotate among good plates instead of
    // always landing on the single lowest-deviation combination.
    score += Math.random() * 0.09;
    if (!best || score < best.score) best = { items, score };
    if (score < 0.03 && (mealType === "snack" || t.protein >= proteinFloor(target))) break;
  }
  if (!best) {
    return { meal: null, missing: "这次没凑出一顿完整的搭配，试试放宽忌口或往食物库里多加几种食物。" };
  }
  const t = totalsOf(best.items);
  return { meal: { mealType, items: best.items, ...t }, missing: null };
}

const MEAL_ORDER: Record<MealType, number> = { breakfast: 0, lunch: 1, dinner: 2, snack: 3 };
function sortMeals(meals: Meal[]): Meal[] {
  return [...meals].sort((a, b) => MEAL_ORDER[a.mealType] - MEAL_ORDER[b.mealType]);
}

function usageFromWeek(
  week: Week | null,
  excludeDay?: number,
  excludeMeal?: { dayIndex: number; mealType: MealType },
): Map<number, number> {
  const usage = new Map<number, number>();
  if (!week) return usage;
  week.days.forEach((day, idx) => {
    if (idx === excludeDay) return;
    for (const meal of day.meals) {
      if (excludeMeal && excludeMeal.dayIndex === idx && excludeMeal.mealType === meal.mealType) continue;
      for (const item of meal.items) {
        usage.set(item.foodId, (usage.get(item.foodId) ?? 0) + 1);
      }
    }
  });
  return usage;
}

function buildDay(label: string, meals: Meal[]): Day {
  const items = meals.flatMap((m) => m.items);
  return { dayLabel: label, meals, ...totalsOf(items) };
}

/**
 * 整周科学搭配校验（营养报告规则 3/4）：纤维 ≥25g/天、宏量比例
 * 蛋白 20–30% / 脂肪 20–30% / 碳水 40–55%（按偏好放宽）、每餐 3 样一天 9 种、
 * 一周 ≥25 种、蛋白来源 ≥5 类、鱼虾 ≥2 次、深色蔬菜占蔬菜一半。
 * 返回惩罚分（越低越好）与未达标项，供候选周排序和生成后提示。
 */
function weekNutritionCheck(
  days: Day[],
  foods: Food[],
  settings: Settings,
): { penalty: number; issues: string[]; avgFiber: number; variety: number; fishMeals: number } {
  const foodById = new Map(foods.map((f) => [f.id, f]));
  const allItems = days.flatMap((d) => d.meals.flatMap((m) => m.items));
  const variety = new Set(allItems.map((i) => i.foodId)).size;
  const classes = new Set<string>();
  let fishMeals = 0;
  let vegCount = 0;
  let darkVegCount = 0;
  for (const day of days) {
    for (const meal of day.meals) {
      if (meal.items.some((i) => isFishOrShrimp(i.name, foodById.get(i.foodId)?.tags ?? []))) fishMeals++;
      for (const item of meal.items) {
        const cls = proteinClass(item.name, foodById.get(item.foodId)?.tags ?? []);
        if (cls) classes.add(cls);
        if (item.category === "蔬菜" && !isFruit(item.name)) {
          vegCount++;
          if (isDarkVeg(item.name)) darkVegCount++;
        }
      }
    }
  }
  let penalty = 0;
  const issues: string[] = [];
  let fiberTotal = 0;
  let lowVarietyDays = 0;
  for (const day of days) {
    const dayFiber = day.meals.reduce((a, m) => a + m.fiber, 0);
    fiberTotal += dayFiber;
    if (dayFiber < 25) penalty += (25 - dayFiber) * 2;
    const dayVariety = new Set(day.meals.flatMap((m) => m.items.map((i) => i.foodId))).size;
    const dayTarget = day.meals.reduce((a, m) => a + (m.mealType === "snack" ? 2 : 3), 0);
    if (dayVariety < dayTarget) {
      lowVarietyDays++;
      // 同日不重复是硬指标：权重压过热量偏差，候选周优先选每天达标的。
      penalty += (dayTarget - dayVariety) * 60;
    }
    if (day.kcal > 0) {
      const proteinRatio = (day.protein * 4) / day.kcal;
      const fatRatio = (day.fat * 9) / day.kcal;
      const carbRatio = (day.carbs * 4) / day.kcal;
      const proteinHi = settings.preference === "highProtein" ? 0.4 : 0.32;
      const carbLo = settings.preference === "lowCarb" ? 0.2 : 0.38;
      penalty += Math.max(0, 0.18 - proteinRatio) * 300;
      penalty += Math.max(0, proteinRatio - proteinHi) * 200;
      penalty += Math.max(0, fatRatio - 0.32) * 300;
      penalty += Math.max(0, carbLo - carbRatio) * 200;
      penalty += Math.max(0, carbRatio - 0.58) * 200;
    }
  }
  const avgFiber = days.length > 0 ? fiberTotal / days.length : 0;
  if (avgFiber < 25) issues.push(`日均纤维约 ${Math.round(avgFiber)}g，未到 25g`);
  if (variety < 25) {
    penalty += (25 - variety) * 8;
    issues.push(`一周食材 ${variety} 种，未到 25 种`);
  }
  if (lowVarietyDays > 0) issues.push(`${lowVarietyDays} 天有食材同日重复`);
  if (classes.size < 5) {
    penalty += (5 - classes.size) * 25;
    issues.push(`蛋白来源 ${classes.size} 类，未到 5 类`);
  }
  if (fishMeals < 2) {
    penalty += (2 - fishMeals) * 30;
    issues.push(`鱼虾 ${fishMeals} 餐，未到每周 2 次`);
  }
  if (vegCount > 0 && darkVegCount / vegCount < 0.5) {
    penalty += (0.5 - darkVegCount / vegCount) * 120;
    issues.push("深色蔬菜不足蔬菜的一半");
  }
  return { penalty, issues, avgFiber, variety, fishMeals };
}

function generateWeek(
  foods: Food[],
  settings: Settings,
  combos: Combo[] = [],
): { week: Week | null; missing: string | null; warning: string | null } {
  let best: { week: Week; violations: number; maxCount: number; overFoods: number; deviation: number; quality: number; issues: string[] } | null = null;
  let lastMissing: string | null = null;
  // Several candidate weeks: keep the one that breaks the repeat cap least,
  // then lands closest to the calorie goal. The cap can be impossible when
  // the enabled pool is small (e.g. 14 staple slots, 6 staples, cap 2), so
  // any remaining breach is reported instead of silently shipped.
  for (let attempt = 0; attempt < 12; attempt++) {
    const usage = new Map<number, number>();
    const days: Day[] = [];
    const lastSignature = new Map<MealType, string>();
    let failed = false;
    for (let d = 0; d < 7 && !failed; d++) {
      const meals: Meal[] = [];
      const dayUsed = new Set<number>();
      for (const mealType of mealTypesFor(settings)) {
        const result = drawMeal(foods, settings, mealType, usage, [], combos, lastSignature.get(mealType) ?? "", false, { dayUsed });
        if (!result.meal) {
          lastMissing = result.missing;
          failed = true;
          break;
        }
        meals.push(result.meal);
        lastSignature.set(mealType, mealSignature(result.meal.items));
        for (const item of result.meal.items) {
          usage.set(item.foodId, (usage.get(item.foodId) ?? 0) + 1);
          dayUsed.add(item.foodId);
        }
      }
      if (!failed) {
        days.push(buildDay(DAY_LABELS[d] ?? `第${d + 1}天`, meals));
      }
    }
    if (failed) continue;
    let violations = 0;
    let maxCount = 0;
    let overFoods = 0;
    for (const count of usage.values()) {
      maxCount = Math.max(maxCount, count);
      if (count > repeatCap(settings)) {
        violations += count - repeatCap(settings);
        overFoods++;
      }
    }
    const deviation = days.reduce((a, d) => a + Math.abs(d.kcal - settings.calorieGoal), 0) / 7;
    // Meals under their protein floor count against the candidate week too,
    // so a week that hits calories with weak-protein plates loses.
    let shortfall = 0;
    for (const day of days) {
      for (const meal of day.meals) {
        shortfall += Math.max(0, proteinFloor(mealBudget(settings, meal.mealType)) - meal.protein);
      }
    }
    const check = weekNutritionCheck(days, foods, settings);
    const candidate = {
      week: { generatedAt: new Date().toISOString(), days },
      violations,
      maxCount,
      overFoods,
      deviation,
      // 余量优先时，候选周买菜种类越少越好（克数合并、少浪费）；
      // 科学搭配不计此项，完全按营养校验与热量贴合排序。
      quality:
        deviation + shortfall * 3 + check.penalty +
        (settings.pairingMode === "leftover" ? check.variety * 0.8 : 0),
      issues: check.issues,
    };
    if (
      !best ||
      candidate.violations < best.violations ||
      (candidate.violations === best.violations && candidate.quality < best.quality)
    ) {
      best = candidate;
    }
    if (
      best.violations === 0 &&
      best.deviation <= settings.calorieGoal * 0.03 &&
      shortfall === 0 &&
      best.issues.length === 0
    ) {
      break;
    }
  }
  if (!best) return { week: null, missing: lastMissing, warning: null };
  const warnings: string[] = [];
  if (best.violations > 0) {
    warnings.push(
      `${best.overFoods} 种食物超过每周 ≤${repeatCap(settings)} 次（最多 ${best.maxCount} 次）`,
    );
  }
  warnings.push(...best.issues);
  const warning =
    warnings.length > 0
      ? `菜单生成好了，但${warnings.join("；")}。多启用食物、放宽忌口或调高重复上限可改善。`
      : null;
  return { week: best.week, missing: null, warning };
}

// ---------- combos (我的套餐 / 专属池子) ----------
function comboTotals(items: ComboItem[]): { kcal: number; protein: number } {
  const active = items.filter((i) => i.state === "normal");
  return {
    kcal: Math.round(active.reduce((a, i) => a + i.kcal, 0)),
    protein: round1(active.reduce((a, i) => a + i.protein, 0)),
  };
}

function parseComboItems(text: string): ComboItem[] {
  try {
    const parsed = z.array(comboItemSchema).safeParse(JSON.parse(text));
    return parsed.success
      ? parsed.data.map((i) => ({ ...i, category: normalizeCategory(i.category) }))
      : [];
  } catch {
    return [];
  }
}

async function loadCombos(ctx: Ctx): Promise<Combo[]> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.combos).orderBy(asc(schema.combos.id));
  return rows.map((r) => {
    const items = parseComboItems(r.items);
    return {
      id: r.id,
      name: r.name,
      source: r.source,
      mealType: r.mealType,
      items,
      isPreset: r.isPreset === 1,
      ...comboTotals(items),
    };
  });
}

function itemFromFood(food: Food, grams: number): ComboItem {
  const ratio = grams / food.grams;
  return {
    foodId: food.id,
    name: food.name,
    category: food.category,
    grams: Math.round(grams),
    kcal: Math.round(food.kcal * ratio),
    protein: round1(food.protein * ratio),
    carbs: round1(food.carbs * ratio),
    fat: round1(food.fat * ratio),
    fiber: round1(food.fiber * ratio),
    state: "normal",
  };
}

// 旧版系统套餐（科学搭配 24 套 + 热门结构 16 套）：仅供一次性同步到
// 60 套默认时识别「用户没改过的旧系统套餐」，不再种入新库。
// [name, source, mealType, [[foodName, grams], ...]]
const LEGACY_SCIENCE_COMBOS: [string, string, MealType, [string, number][]][] = [
  ["燕麦酸奶碗", "科学搭配", "breakfast", [["燕麦片（干）", 40], ["无糖酸奶", 200], ["蓝莓", 100]]],
  ["鸡蛋全麦", "科学搭配", "breakfast", [["全麦面包", 60], ["鸡蛋", 100], ["番茄", 150]]],
  ["红薯豆浆黄瓜", "科学搭配", "breakfast", [["红薯", 200], ["豆浆（无糖）", 300], ["黄瓜", 150]]],
  ["杂粮粥豆腐", "科学搭配", "breakfast", [["杂粮粥", 300], ["北豆腐", 100], ["菠菜", 150]]],
  ["玉米牛奶苹果", "科学搭配", "breakfast", [["玉米", 200], ["低脂牛奶", 250], ["苹果", 150]]],
  ["全麦馒头豆干", "科学搭配", "breakfast", [["全麦馒头", 80], ["豆干", 60], ["番茄", 150]]],
  ["小米粥虾仁油菜", "科学搭配", "breakfast", [["小米粥", 300], ["虾仁", 80], ["油菜", 150]]],
  ["紫薯希腊酸奶", "科学搭配", "breakfast", [["紫薯", 180], ["希腊酸奶（无糖）", 170], ["草莓", 120]]],
  ["鸡胸糙米西兰花", "科学搭配", "lunch", [["糙米饭", 180], ["鸡胸肉", 150], ["西兰花", 250]]],
  ["瘦牛藜麦菠菜", "科学搭配", "lunch", [["藜麦饭", 180], ["瘦牛肉", 130], ["菠菜", 200]]],
  ["鲈鱼土豆油菜", "科学搭配", "lunch", [["土豆", 250], ["鲈鱼", 180], ["油菜", 200]]],
  ["虾仁荞麦面", "科学搭配", "lunch", [["荞麦面（熟）", 220], ["虾仁", 150], ["黄瓜", 200]]],
  ["豆腐杂粮饭", "科学搭配", "lunch", [["糙米饭", 160], ["北豆腐", 180], ["彩椒", 150]]],
  ["鸡腿红薯生菜", "科学搭配", "lunch", [["红薯", 250], ["鸡腿肉（去皮）", 160], ["生菜", 180]]],
  ["三文鱼藜麦芦笋", "科学搭配", "lunch", [["藜麦饭", 160], ["三文鱼", 130], ["芦笋", 200]]],
  ["瘦猪肉糙米芹菜", "科学搭配", "lunch", [["糙米饭", 180], ["瘦猪肉", 130], ["芹菜", 200]]],
  ["鳕鱼冬瓜糙米", "科学搭配", "dinner", [["糙米饭", 130], ["鳕鱼", 180], ["冬瓜", 250]]],
  ["鸡胸玉米黄瓜", "科学搭配", "dinner", [["玉米", 180], ["鸡胸肉", 140], ["黄瓜", 200]]],
  ["豆腐海带山药", "科学搭配", "dinner", [["山药", 200], ["南豆腐", 200], ["海带（鲜）", 150]]],
  ["草鱼土豆白菜", "科学搭配", "dinner", [["土豆", 220], ["草鱼", 180], ["白菜", 250]]],
  ["虾仁藜麦西兰花", "科学搭配", "dinner", [["藜麦饭", 140], ["虾仁", 150], ["西兰花", 250]]],
  ["天贝红薯彩椒", "科学搭配", "dinner", [["红薯", 200], ["天贝", 100], ["彩椒", 180]]],
  ["瘦牛荞麦菌菇", "科学搭配", "dinner", [["荞麦面（熟）", 200], ["瘦牛肉", 120], ["菌菇（香菇鲜）", 180]]],
  ["玉米鸡蛋豆芽", "科学搭配", "dinner", [["玉米", 150], ["鸡蛋", 100], ["豆芽", 200]]],
];

/**
 * 16 套热门结构套餐（social-nutrition.md，含 20 位博主深挖新增 4 套）：抖音/小红书高频搭配只提炼
 * 结构、不抄博主文案，再按膳食指南补齐每套 3 样（主食+蛋白+果蔬）并校验克数。
 * 来源标「热门结构」，与「科学搭配」24 套一起进默认套餐，可在
 * 我的套餐里按来源筛选、划掉替换混搭。
 */
const LEGACY_SOCIAL_COMBOS: [string, string, MealType, [string, number][]][] = [
  ["红薯鸡蛋菠菜", "热门结构", "breakfast", [["红薯", 200], ["鸡蛋", 100], ["菠菜", 150]]],
  ["燕麦希腊酸奶蓝莓", "热门结构", "breakfast", [["燕麦片（干）", 40], ["希腊酸奶（无糖）", 170], ["蓝莓", 100]]],
  ["全麦鸡蛋番茄", "热门结构", "breakfast", [["全麦面包", 60], ["鸡蛋", 100], ["番茄", 150]]],
  ["彩椒牛肉糙米饭", "热门结构", "lunch", [["糙米饭", 180], ["瘦牛肉", 130], ["彩椒", 180]]],
  ["去皮鸡腿包菜糙米饭", "热门结构", "lunch", [["糙米饭", 180], ["鸡腿肉（去皮）", 160], ["包菜", 220]]],
  ["荞麦虾仁豆芽面", "热门结构", "lunch", [["荞麦面（熟）", 220], ["虾仁", 150], ["豆芽", 180]]],
  ["虾仁冬瓜糙米饭", "热门结构", "dinner", [["糙米饭", 120], ["虾仁", 140], ["冬瓜", 220]]],
  ["金针菇蒸鸡腿土豆", "热门结构", "dinner", [["土豆", 220], ["鸡腿肉（去皮）", 150], ["金针菇", 180]]],
  ["玉米豆腐番茄", "热门结构", "dinner", [["玉米", 180], ["北豆腐", 180], ["番茄", 200]]],
  ["土豆鸡蛋生菜碎", "热门结构", "lunch", [["土豆", 280], ["鸡蛋", 120], ["生菜", 180]]],
  ["一锅蒸土豆虾仁西兰花", "热门结构", "dinner", [["土豆", 220], ["虾仁", 150], ["西兰花", 220]]],
  ["千张卷蔬菜糙米饭", "热门结构", "dinner", [["糙米饭", 140], ["千张（豆皮）", 70], ["黄瓜", 180]]],
  ["燕麦鸡蛋碗", "热门结构", "breakfast", [["燕麦片（干）", 40], ["鸡蛋", 100], ["蓝莓", 100]]],
  ["生菜牛肉拌饭", "热门结构", "lunch", [["糙米饭", 180], ["瘦牛肉", 130], ["生菜", 150]]],
  ["黄瓜虾仁拌饭", "热门结构", "lunch", [["糙米饭", 180], ["虾仁", 150], ["黄瓜", 180]]],
  ["玉米鸡腿焖菜", "热门结构", "dinner", [["玉米", 200], ["鸡腿肉（去皮）", 150], ["包菜", 220]]],
];

/**
 * 系统默认套餐 60 套（2026-12-27 用户定）：从中国全网学习减脂餐
 * （combo-research.md，早/午/晚/加餐各 15 套），结构来自公开共识
 * （211 餐盘、万能公式、生活化家常、懒人一锅蒸、备餐派）与
 * 《中国居民膳食指南（2022）》校验，不抄文案。早午晚每套 3 样
 * （主食 1 + 蛋白质 1 + 蔬菜 1），加餐 1–2 样、可以是单个食材。
 * 食材全部在四区 155 种默认库内；任一在用食材不在库或未启用，
 * 整套不推荐/不生成（comboUnavailableReason）。来源标「全网学习」。
 * [name, source, mealType, [[foodName, grams], ...]]
 */
const DEFAULT_COMBOS: [string, string, MealType, [string, number][]][] = [
  ["燕麦酸奶碗", "全网学习", "breakfast", [["燕麦片（干）", 40], ["无糖酸奶", 200], ["蓝莓", 80]]],
  ["鸡蛋全麦奶", "全网学习", "breakfast", [["鸡蛋", 100], ["全麦面包", 60], ["牛奶", 200]]],
  ["红薯豆浆蛋", "全网学习", "breakfast", [["红薯", 200], ["豆浆（无糖）", 300], ["鸡蛋", 50]]],
  ["杂粮粥豆腐蛋", "全网学习", "breakfast", [["杂粮粥", 300], ["老豆腐", 80], ["鸡蛋", 50]]],
  ["玉米牛奶苹果", "全网学习", "breakfast", [["玉米", 200], ["低脂牛奶", 250], ["苹果", 150]]],
  ["馒头豆干豆浆", "全网学习", "breakfast", [["全麦馒头", 80], ["豆干", 50], ["豆浆（无糖）", 250]]],
  ["小米粥虾蛋", "全网学习", "breakfast", [["小米粥", 300], ["虾仁", 60], ["鸡蛋", 50]]],
  ["紫薯酸奶草莓", "全网学习", "breakfast", [["紫薯", 180], ["希腊酸奶（无糖）", 170], ["草莓", 100]]],
  ["南瓜鸡蛋牛奶", "全网学习", "breakfast", [["南瓜", 250], ["鸡蛋", 100], ["低脂牛奶", 200]]],
  ["燕麦鸡蛋香蕉", "全网学习", "breakfast", [["燕麦片（干）", 40], ["鸡蛋", 100], ["香蕉", 120]]],
  ["芋头豆浆黄瓜", "全网学习", "breakfast", [["芋头", 220], ["豆浆（无糖）", 300], ["黄瓜", 150]]],
  ["全麦面包奶酪番茄", "全网学习", "breakfast", [["全麦面包", 70], ["奶酪", 30], ["番茄", 150]]],
  ["杂粮粥毛豆菠菜", "全网学习", "breakfast", [["杂粮粥", 320], ["毛豆", 80], ["菠菜", 150]]],
  ["红薯希腊酸奶核桃", "全网学习", "breakfast", [["红薯", 180], ["希腊酸奶（无糖）", 150], ["核桃", 15]]],
  ["玉米千张生菜", "全网学习", "breakfast", [["玉米", 200], ["千张（豆皮）", 60], ["生菜", 120]]],
  ["鸡胸糙米西兰花", "全网学习", "lunch", [["糙米饭", 180], ["鸡胸肉", 150], ["西兰花", 250]]],
  ["瘦牛藜麦菠菜", "全网学习", "lunch", [["藜麦饭", 180], ["瘦牛肉", 130], ["菠菜", 200]]],
  ["鲈鱼土豆油菜", "全网学习", "lunch", [["土豆", 250], ["鲈鱼", 180], ["油菜", 200]]],
  ["虾仁荞麦黄瓜", "全网学习", "lunch", [["荞麦面（熟）", 220], ["虾仁", 150], ["黄瓜", 150]]],
  ["豆腐糙米彩椒", "全网学习", "lunch", [["糙米饭", 160], ["老豆腐", 180], ["彩椒", 150]]],
  ["鸡腿红薯生菜", "全网学习", "lunch", [["红薯", 250], ["鸡腿肉（去皮）", 160], ["生菜", 150]]],
  ["三文鱼藜麦芦笋", "全网学习", "lunch", [["藜麦饭", 160], ["三文鱼", 130], ["芦笋", 200]]],
  ["瘦猪糙米芹菜", "全网学习", "lunch", [["糙米饭", 180], ["瘦猪肉", 130], ["芹菜", 200]]],
  ["鳕鱼玉米包菜", "全网学习", "lunch", [["玉米", 220], ["鳕鱼", 180], ["包菜", 200]]],
  ["天贝藜麦西兰花", "全网学习", "lunch", [["藜麦饭", 170], ["天贝", 110], ["西兰花", 220]]],
  ["金枪鱼荞麦番茄", "全网学习", "lunch", [["荞麦面（熟）", 220], ["金枪鱼（水浸）", 120], ["番茄", 180]]],
  ["鸭胸糙米空心菜", "全网学习", "lunch", [["糙米饭", 180], ["鸭胸肉（去皮）", 140], ["空心菜", 200]]],
  ["带鱼土豆白菜", "全网学习", "lunch", [["土豆", 240], ["带鱼", 170], ["白菜", 220]]],
  ["牛里脊红薯彩椒", "全网学习", "lunch", [["红薯", 240], ["牛里脊", 140], ["彩椒", 150]]],
  ["千张糙米豆芽", "全网学习", "lunch", [["糙米饭", 170], ["千张（豆皮）", 80], ["豆芽", 200]]],
  ["鳕鱼糙米冬瓜", "全网学习", "dinner", [["糙米饭", 130], ["鳕鱼", 180], ["冬瓜", 250]]],
  ["鸡胸玉米黄瓜", "全网学习", "dinner", [["玉米", 180], ["鸡胸肉", 140], ["黄瓜", 200]]],
  ["豆腐山药菠菜", "全网学习", "dinner", [["山药", 220], ["嫩豆腐", 220], ["菠菜", 150]]],
  ["草鱼土豆白菜", "全网学习", "dinner", [["土豆", 220], ["草鱼", 180], ["白菜", 250]]],
  ["虾仁藜麦西兰花", "全网学习", "dinner", [["藜麦饭", 140], ["虾仁", 150], ["西兰花", 250]]],
  ["天贝红薯彩椒", "全网学习", "dinner", [["红薯", 200], ["天贝", 100], ["彩椒", 150]]],
  ["瘦牛荞麦菌菇", "全网学习", "dinner", [["荞麦面（熟）", 200], ["瘦牛肉", 120], ["菌菇（香菇鲜）", 180]]],
  ["鸡蛋玉米豆芽", "全网学习", "dinner", [["玉米", 170], ["鸡蛋", 100], ["豆芽", 220]]],
  ["鲫鱼芋头油菜", "全网学习", "dinner", [["芋头", 220], ["鲫鱼", 180], ["油菜", 200]]],
  ["扇贝糙米芦笋", "全网学习", "dinner", [["糙米饭", 140], ["扇贝", 160], ["芦笋", 200]]],
  ["鸡腿南瓜生菜", "全网学习", "dinner", [["南瓜", 300], ["鸡腿肉（去皮）", 150], ["生菜", 150]]],
  ["豆干荞麦芹菜", "全网学习", "dinner", [["荞麦面（熟）", 200], ["豆干", 110], ["芹菜", 200]]],
  ["蛤蜊土豆冬瓜", "全网学习", "dinner", [["土豆", 220], ["蛤蜊肉", 180], ["冬瓜", 250]]],
  ["猪里脊糙米茄子", "全网学习", "dinner", [["糙米饭", 150], ["猪里脊", 120], ["茄子", 220]]],
  ["毛豆玉米番茄", "全网学习", "dinner", [["玉米", 200], ["毛豆", 120], ["番茄", 180]]],
  ["苹果", "全网学习", "snack", [["苹果", 200]]],
  ["希腊酸奶", "全网学习", "snack", [["希腊酸奶（无糖）", 170]]],
  ["鸡蛋", "全网学习", "snack", [["鸡蛋", 100]]],
  ["牛奶", "全网学习", "snack", [["低脂牛奶", 250]]],
  ["毛豆", "全网学习", "snack", [["毛豆", 120]]],
  ["草莓酸奶", "全网学习", "snack", [["草莓", 150], ["无糖酸奶", 150]]],
  ["杏仁苹果", "全网学习", "snack", [["杏仁", 20], ["苹果", 150]]],
  ["黄瓜鸡蛋", "全网学习", "snack", [["黄瓜", 200], ["鸡蛋", 50]]],
  ["柚子", "全网学习", "snack", [["柚子", 250]]],
  ["核桃牛奶", "全网学习", "snack", [["核桃", 15], ["牛奶", 200]]],
  ["圣女果", "全网学习", "snack", [["圣女果", 250]]],
  ["猕猴桃酸奶", "全网学习", "snack", [["猕猴桃", 150], ["无糖酸奶", 150]]],
  ["南瓜籽豆浆", "全网学习", "snack", [["南瓜籽", 20], ["豆浆（无糖）", 250]]],
  ["香蕉", "全网学习", "snack", [["香蕉", 150]]],
  ["蓝莓希腊酸奶", "全网学习", "snack", [["蓝莓", 100], ["希腊酸奶（无糖）", 150]]],
];

const ALL_PRESET_COMBOS = DEFAULT_COMBOS;

/**
 * 把套餐定义解析成带营养快照的条目。食材不在当前库里（用户删了）也
 * 保留条目：按定版食材表折算快照、foodId 置空，列表照常显示这套，
 * 并按「缺食材不推」规则标不可用；食材日后加回库里（同名）即恢复。
 */
function resolveComboItems(defItems: [string, number][], foods: Food[]): ComboItem[] {
  return defItems.flatMap(([foodName, grams]) => {
    const food = foods.find((f) => f.name === foodName);
    if (food) return [itemFromFood(food, grams)];
    for (const [category, list] of Object.entries(DEFAULT_FOODS)) {
      const def = list.find(([name]) => name === foodName);
      if (!def) continue;
      const [, , baseGrams, kcal, protein, carbs, fat, , , fiber] = def;
      const ratio = grams / baseGrams;
      return [{
        foodId: null,
        name: foodName,
        category,
        grams: Math.round(grams),
        kcal: Math.round(kcal * ratio),
        protein: round1(protein * ratio),
        carbs: round1(carbs * ratio),
        fat: round1(fat * ratio),
        fiber: round1(fiber * ratio),
        state: "normal" as const,
      }];
    }
    return [];
  });
}

/**
 * 旧版食谱 60 道（已被 recipe-research.md 新版 60 道替代）：仅保留
 * 用于判断系统套餐是否被用户改过（syncRecipeCombosV1/V2 一次性对齐），
 * 不再对外展示。
 * [id, 菜名, 餐次, 分钟, 做法, 标签, 调味, 小贴士/做法, 菜食材, 主食]
 */
type RecipeMethod = "bowl" | "nocook" | "stir" | "steam" | "boil" | "pan" | "soup" | "braise";
type RecipeDef = [
  string, string, MealType, number, RecipeMethod, string[], string, string,
  [string, number][], [string, number] | null,
];
const LEGACY_RECIPES_V1: RecipeDef[] = [
  // 早餐 15
  ["b01", "菠菜鸡蛋饼", "breakfast", 10, "pan", ["一锅出"], "盐 · 黑胡椒", "菠菜先焯水挤干，饼才不水；配全麦面包就是一顿早餐。", [["鸡蛋", 100], ["菠菜", 80]], ["全麦面包", 60]],
  ["b02", "燕麦酸奶碗", "breakfast", 5, "bowl", ["免开火"], "无糖 · 可加肉桂粉少许", "燕麦提前一晚泡酸奶，第二天直接吃。", [["无糖酸奶", 200], ["蓝莓", 80]], ["燕麦片（干）", 40]],
  ["b03", "番茄鸡蛋三明治", "breakfast", 10, "pan", [], "盐 · 黑胡椒", "番茄切片垫底，面包烤脆更香。", [["鸡蛋", 100], ["番茄", 150]], ["全麦面包", 60]],
  ["b04", "红薯蒸蛋配豆浆", "breakfast", 15, "steam", ["一锅出"], "无糖豆浆", "红薯和鸡蛋一锅蒸，省时。", [["鸡蛋", 50], ["豆浆（无糖）", 300]], ["红薯", 200]],
  ["b05", "杂粮粥配豆腐蛋", "breakfast", 15, "boil", ["一锅出"], "盐 · 小葱", "豆腐切小块下粥，蛋花最后淋。", [["老豆腐", 80], ["鸡蛋", 50]], ["杂粮粥", 300]],
  ["b06", "玉米牛奶苹果", "breakfast", 10, "steam", [], "无糖", "玉米蒸熟掰段，牛奶温热喝。", [["低脂牛奶", 250], ["苹果", 150]], ["玉米", 200]],
  ["b07", "馒头豆干豆浆", "breakfast", 8, "steam", [], "无糖豆浆", "豆干切片夹馒头，像中式三明治。", [["豆干", 50], ["豆浆（无糖）", 250]], ["全麦馒头", 80]],
  ["b08", "小米粥虾仁蛋", "breakfast", 15, "soup", ["一锅出"], "盐 · 白胡椒 · 小葱", "虾仁最后下，变色就关火。", [["虾仁", 60], ["鸡蛋", 50]], ["小米粥", 300]],
  ["b09", "紫薯希腊酸奶碗", "breakfast", 10, "bowl", ["免开火"], "无糖", "紫薯蒸熟压泥垫底，酸奶盖上去。", [["希腊酸奶（无糖）", 170], ["草莓", 100]], ["紫薯", 180]],
  ["b10", "南瓜鸡蛋牛奶", "breakfast", 15, "steam", ["一锅出"], "无糖", "南瓜和鸡蛋同蒸，牛奶温热。", [["鸡蛋", 100], ["低脂牛奶", 200]], ["南瓜", 250]],
  ["b11", "燕麦香蕉鸡蛋饼", "breakfast", 10, "pan", ["一锅出"], "无糖 · 肉桂粉少许", "香蕉压泥代替糖，饼自带甜味。", [["鸡蛋", 100], ["香蕉", 120]], ["燕麦片（干）", 40]],
  ["b12", "芋头豆浆黄瓜", "breakfast", 15, "steam", [], "无糖豆浆", "芋头蒸到筷子能戳透，黄瓜生吃脆口。", [["豆浆（无糖）", 300], ["黄瓜", 150]], ["芋头", 220]],
  ["b13", "奶酪番茄全麦三明治", "breakfast", 5, "nocook", ["免开火"], "黑胡椒", "奶酪选原制，番茄厚切多汁。", [["奶酪", 30], ["番茄", 150]], ["全麦面包", 70]],
  ["b14", "杂粮粥毛豆菠菜", "breakfast", 12, "boil", ["一锅出"], "盐 · 香油2滴", "毛豆菠菜焯水拌好配粥。", [["毛豆", 80], ["菠菜", 150]], ["杂粮粥", 320]],
  ["b15", "玉米千张生菜卷", "breakfast", 10, "boil", [], "生抽 · 醋 · 蒜末", "千张焯水卷生菜，蘸汁吃。", [["千张（豆皮）", 60], ["生菜", 120]], ["玉米", 200]],
  // 午餐（原 15 道中的 3 道汤类已按用户要求移到晚餐）
  ["l01", "虾仁豆腐焖蛋", "lunch", 15, "braise", ["一锅出"], "小葱 · 生抽 · 白胡椒", "全程小火，蛋才嫩；配糙米饭就是一顿午餐。", [["虾仁", 120], ["嫩豆腐", 150], ["鸡蛋", 50]], ["糙米饭", 150]],
  ["l02", "番茄炒蛋", "lunch", 10, "stir", ["一锅出"], "盐 · 少许糖提鲜", "番茄炒出汁再回锅鸡蛋，少油一样香。", [["番茄", 200], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["l03", "彩椒牛肉", "lunch", 20, "stir", [], "生抽 · 黑胡椒 · 蒜末", "牛肉逆纹切薄片，滑炒变色就出锅。", [["瘦牛肉", 130], ["彩椒", 150]], ["糙米饭", 150]],
  ["l04", "香煎鸡胸西兰花", "lunch", 20, "pan", [], "盐 · 黑胡椒 · 柠檬汁", "鸡胸拍松再煎，不柴；西兰花焯水拌蒜末。", [["鸡胸肉", 150], ["西兰花", 250]], ["糙米饭", 180]],
  ["l05", "菠菜瘦牛肉", "lunch", 15, "stir", ["一锅出"], "生抽 · 蒜末", "菠菜先焯水去草酸，再和牛肉快炒。", [["瘦牛肉", 130], ["菠菜", 200]], ["藜麦饭", 180]],
  ["l06", "清蒸鲈鱼油菜", "lunch", 20, "steam", ["一锅出"], "蒸鱼豉油 · 姜丝 · 小葱", "鱼身划刀，蒸8分钟关火焖2分钟。", [["鲈鱼", 180], ["油菜", 200]], ["土豆", 250]],
  ["l07", "虾仁黄瓜拌荞麦面", "lunch", 15, "boil", ["一锅出"], "生抽 · 醋 · 蒜末 · 小米辣少许", "面过凉水更筋道，虾仁焯到变色。", [["虾仁", 150], ["黄瓜", 150]], ["荞麦面（熟）", 220]],
  ["l08", "彩椒老豆腐", "lunch", 15, "stir", ["一锅出"], "生抽 · 蒜末", "豆腐先少油煎定型，再下彩椒。", [["老豆腐", 180], ["彩椒", 150]], ["糙米饭", 160]],
  ["l09", "去皮鸡腿生菜", "lunch", 20, "steam", [], "生抽 · 姜丝", "鸡腿蒸熟撕条，生菜垫底拌汁。", [["鸡腿肉（去皮）", 160], ["生菜", 150]], ["红薯", 250]],
  ["l10", "香煎三文鱼芦笋", "lunch", 15, "pan", ["一锅出"], "盐 · 黑胡椒 · 柠檬", "三文鱼皮面先煎，芦笋同锅煎熟。", [["三文鱼", 130], ["芦笋", 200]], ["藜麦饭", 160]],
  ["l11", "芹菜瘦猪肉", "lunch", 15, "stir", ["一锅出"], "生抽 · 料酒 · 蒜末", "芹菜大火快炒，脆口不老。", [["瘦猪肉", 130], ["芹菜", 200]], ["糙米饭", 180]],
  ["l12", "清蒸鳕鱼包菜", "lunch", 15, "steam", ["一锅出"], "蒸鱼豉油 · 姜丝", "包菜垫底吸鱼汁，一锅蒸好。", [["鳕鱼", 180], ["包菜", 200]], ["玉米", 220]],
  ["l13", "天贝西兰花", "lunch", 15, "pan", ["一锅出"], "生抽 · 黑胡椒", "天贝切片少油煎香，西兰花焯水同拌。", [["天贝", 110], ["西兰花", 220]], ["藜麦饭", 170]],
  ["l14", "金枪鱼番茄拌面", "lunch", 10, "nocook", ["免开火"], "黑胡椒 · 柠檬汁", "金枪鱼选水浸，番茄切丁拌面。", [["金枪鱼（水浸）", 120], ["番茄", 180]], ["荞麦面（熟）", 220]],
  ["l15", "空心菜鸭胸", "lunch", 15, "stir", ["一锅出"], "生抽 · 蒜末 · 料酒", "鸭胸去皮切片，空心菜大火快炒。", [["鸭胸肉（去皮）", 140], ["空心菜", 200]], ["糙米饭", 180]],
  // 晚餐（原 15 道 + 午餐移来的 3 道汤类）
  ["d01", "彩椒牛里脊", "dinner", 20, "stir", [], "生抽 · 黑胡椒", "牛里脊最嫩，滑炒别过火；配红薯饱腹。", [["牛里脊", 140], ["彩椒", 150]], ["红薯", 180]],
  ["d02", "冬瓜鳕鱼汤", "dinner", 15, "soup", ["一锅出"], "盐 · 白胡椒 · 小葱", "冬瓜煮透明再下鱼片，汤清不腥。", [["鳕鱼", 180], ["冬瓜", 250]], ["糙米饭", 130]],
  ["d03", "黄瓜鸡胸", "dinner", 15, "stir", ["一锅出"], "生抽 · 蒜末 · 醋", "鸡胸切丁滑炒，黄瓜最后下保持脆。", [["鸡胸肉", 140], ["黄瓜", 200]], ["玉米", 180]],
  ["d04", "菠菜嫩豆腐汤", "dinner", 12, "soup", ["一锅出"], "盐 · 白胡椒 · 香油2滴", "豆腐下锅别搅，菠菜烫软就关火。", [["嫩豆腐", 220], ["菠菜", 150]], ["山药", 220]],
  ["d05", "白菜草鱼", "dinner", 20, "steam", ["一锅出"], "蒸鱼豉油 · 姜丝", "白菜垫底蒸鱼，汁水拌土豆。", [["草鱼", 180], ["白菜", 250]], ["土豆", 220]],
  ["d06", "西兰花虾仁", "dinner", 12, "stir", ["一锅出"], "盐 · 蒜末", "西兰花焯水，虾仁滑炒变色合炒。", [["虾仁", 150], ["西兰花", 250]], ["藜麦饭", 140]],
  ["d07", "彩椒天贝", "dinner", 15, "stir", ["一锅出"], "生抽 · 黑胡椒", "天贝切丁煎香，彩椒快炒。", [["天贝", 100], ["彩椒", 150]], ["红薯", 200]],
  ["d08", "菌菇瘦牛肉", "dinner", 15, "stir", ["一锅出"], "生抽 · 蒜末 · 黑胡椒", "菌菇先炒出水，再下牛肉。", [["瘦牛肉", 120], ["菌菇（香菇鲜）", 180]], ["荞麦面（熟）", 200]],
  ["d09", "豆芽炒蛋", "dinner", 10, "stir", ["一锅出"], "盐 · 小葱", "豆芽大火快炒，鸡蛋先炒盛出再合炒。", [["鸡蛋", 100], ["豆芽", 220]], ["玉米", 170]],
  ["d10", "油菜鲫鱼汤", "dinner", 20, "soup", ["一锅出"], "盐 · 姜片 · 白胡椒", "鲫鱼少油煎定型再加开水，汤才白。", [["鲫鱼", 180], ["油菜", 200]], ["芋头", 220]],
  ["d11", "芦笋扇贝", "dinner", 12, "stir", ["一锅出"], "盐 · 蒜末 · 黑胡椒", "扇贝擦干水分，煎出焦边再合炒芦笋。", [["扇贝", 160], ["芦笋", 200]], ["糙米饭", 140]],
  ["d12", "生菜去皮鸡腿", "dinner", 20, "steam", [], "生抽 · 姜丝 · 蒜末", "鸡腿蒸熟撕条拌生菜，南瓜同蒸。", [["鸡腿肉（去皮）", 150], ["生菜", 150]], ["南瓜", 300]],
  ["d13", "芹菜豆干", "dinner", 12, "stir", ["一锅出"], "生抽 · 蒜末", "豆干切片先煎香，芹菜快炒。", [["豆干", 110], ["芹菜", 200]], ["荞麦面（熟）", 200]],
  ["d14", "冬瓜蛤蜊汤", "dinner", 15, "soup", ["一锅出"], "盐 · 姜丝 · 小葱", "蛤蜊吐沙洗净，开口就关火。", [["蛤蜊肉", 180], ["冬瓜", 250]], ["土豆", 220]],
  ["d15", "蒸茄子猪里脊", "dinner", 18, "steam", ["一锅出"], "生抽 · 蒜末 · 醋", "茄子蒸软撕条，里脊滑炒后拌在一起，免油炸。", [["猪里脊", 120], ["茄子", 220]], ["糙米饭", 150]],
  // 加餐 15
  ["s01", "希腊酸奶碗", "snack", 5, "bowl", ["免开火"], "无糖", "蓝莓压碎拌出颜色，燕麦脆撒面。", [["希腊酸奶（无糖）", 150], ["蓝莓", 60]], ["燕麦片（干）", 20]],
  ["s02", "草莓酸奶碗", "snack", 5, "bowl", ["免开火"], "无糖", "草莓一半切丁拌、一半摆面。", [["无糖酸奶", 150], ["草莓", 150]], ["燕麦片（干）", 20]],
  ["s03", "猕猴桃酸奶杯", "snack", 5, "bowl", ["免开火"], "无糖", "猕猴桃现切现拌，放久会苦。", [["无糖酸奶", 150], ["猕猴桃", 150]], ["燕麦片（干）", 20]],
  ["s04", "黄瓜鸡蛋沙拉", "snack", 10, "boil", [], "盐 · 黑胡椒 · 醋", "鸡蛋煮8分钟，黄瓜拍碎拌。", [["黄瓜", 200], ["鸡蛋", 50]], ["玉米", 100]],
  ["s05", "毛豆海盐碗", "snack", 10, "boil", ["一锅出"], "盐", "毛豆带荚煮，剥着吃更慢更饱。", [["毛豆", 120]], ["玉米", 100]],
  ["s06", "核桃牛奶燕麦杯", "snack", 5, "bowl", ["免开火"], "无糖", "核桃掰碎，燕麦泡软再吃。", [["核桃", 15], ["牛奶", 200]], ["燕麦片（干）", 20]],
  ["s07", "南瓜籽豆浆", "snack", 8, "steam", [], "无糖豆浆", "红薯蒸熟配豆浆，下午不饿。", [["南瓜籽", 20], ["豆浆（无糖）", 250]], ["红薯", 100]],
  ["s08", "杏仁苹果盘", "snack", 5, "nocook", ["免开火"], "无糖", "苹果切瓣，杏仁一小把定量。", [["杏仁", 20], ["苹果", 150]], null],
  ["s09", "圣女果奶酪", "snack", 5, "nocook", ["免开火"], "黑胡椒", "圣女果对半切，奶酪撕小块。", [["圣女果", 200], ["奶酪", 30]], null],
  ["s10", "香蕉酸奶杯", "snack", 5, "bowl", ["免开火"], "无糖", "香蕉选熟的，代替糖。", [["香蕉", 120], ["无糖酸奶", 150]], ["燕麦片（干）", 20]],
  ["s11", "柚子希腊酸奶", "snack", 5, "bowl", ["免开火"], "无糖", "柚子掰小瓣拌酸奶，清爽解腻。", [["柚子", 150], ["希腊酸奶（无糖）", 150]], null],
  ["s12", "水煮蛋圣女果", "snack", 10, "boil", ["一锅出"], "盐 · 黑胡椒", "鸡蛋冷水下锅煮8分钟，冰水过一下好剥。", [["鸡蛋", 100], ["圣女果", 150]], null],
  ["s13", "毛豆圣女果拌碗", "snack", 10, "boil", [], "盐 · 黑胡椒 · 柠檬汁", "毛豆剥粒拌圣女果，像沙拉。", [["毛豆", 100], ["圣女果", 150]], null],
  ["s14", "苹果核桃酸奶", "snack", 5, "bowl", ["免开火"], "无糖", "苹果切小丁，核桃掰碎撒面。", [["苹果", 150], ["核桃", 15], ["无糖酸奶", 150]], null],
  ["s15", "蓝莓牛奶燕麦杯", "snack", 5, "bowl", ["免开火"], "无糖", "提前泡一晚，早上当加餐都行。", [["蓝莓", 80], ["低脂牛奶", 200]], ["燕麦片（干）", 30]],
];

/**
 * 食谱库 278 道（2026-12-27 用户定：食谱去掉早餐和加餐、只留午餐/晚餐
 * 食材搭配；用户发的菜名去重后全部加入，汤/羹/粥类一律放晚餐）：
 * 原 30 道 + 小红书第一批 9 篇新增 170 道（x001 起，午餐 105 / 晚餐 65）
 * + 第二批 9 篇新增 78 道（y001 起，午餐 40 / 晚餐 38，含 6 款减脂汤、
 * 一碗汤 8 款、水油焖菜 30 道）。只给菜名、食材搭配与营养，
 * 不带做法步骤。食材全部在四区 155 库内，任一缺失/未启用整道不推荐。
 * 早餐/加餐只在套餐与餐单里保留，不进食谱库；1 人食那篇的早餐组合
 * 不进食谱，午晚菜已全部加入。与已有菜同名/同食材的重复菜只留一道。
 */
const RECIPES: RecipeDef[] = [
  // 午餐 15
  ["l01", "番茄炒蛋", "lunch", 10, "stir", ["组合炒菜", "一锅出"], "盐 · 少许糖提鲜", "少油炒蛋盛出，番茄炒沙回锅", [["番茄", 250], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["l02", "虾仁豆腐焖蛋", "lunch", 15, "braise", ["焖菜", "一锅出"], "小葱 · 生抽 · 白胡椒", "豆腐虾仁下锅焖5分钟，淋蛋液", [["虾仁", 120], ["嫩豆腐", 200], ["鸡蛋", 50]], null],
  ["l03", "彩椒炒牛肉", "lunch", 20, "stir", ["组合炒菜"], "生抽 · 黑胡椒 · 蒜末", "牛肉腌10分钟，快炒彩椒", [["瘦牛肉", 130], ["彩椒", 200]], ["藜麦饭", 150]],
  ["l04", "西兰花炒鸡胸", "lunch", 18, "stir", ["组合炒菜"], "盐 · 黑胡椒 · 蒜末", "鸡胸滑炒，西兰花焯水合炒", [["鸡胸肉", 150], ["西兰花", 250]], ["糙米饭", 150]],
  ["l05", "清蒸鲈鱼", "lunch", 20, "steam", ["蒸菜", "一锅出"], "蒸鱼豉油 · 姜丝 · 小葱", "鱼蒸8分钟淋蒸鱼豉油，配油菜土豆", [["鲈鱼", 200], ["油菜", 200]], ["土豆", 200]],
  ["l06", "芹菜炒里脊", "lunch", 15, "stir", ["组合炒菜"], "生抽 · 料酒 · 蒜末", "里脊丝滑炒芹菜段", [["猪里脊", 130], ["芹菜", 250]], ["糙米饭", 150]],
  ["l09", "蒜蓉西兰花配虾", "lunch", 15, "stir", ["组合炒菜"], "蒜末 · 盐 · 柠檬汁", "虾仁快炒，西兰花焯水拌面", [["虾仁", 150], ["西兰花", 250]], ["荞麦面（熟）", 200]],
  ["l10", "木耳炒鸡蛋", "lunch", 12, "stir", ["组合炒菜", "一锅出"], "生抽 · 蒜末", "木耳焯水，与蛋快炒", [["木耳（水发）", 150], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["l11", "香菇炖鸡胸", "lunch", 20, "soup", ["炖菜", "一锅出"], "生抽 · 姜片 · 小葱", "鸡胸香菇加水炖15分钟", [["鸡胸肉", 150], ["菌菇（香菇鲜）", 200]], ["藜麦饭", 150]],
  ["l12", "凉拌手撕鸡", "lunch", 20, "boil", ["拌"], "醋 · 蒜末 · 生抽", "鸡胸煮熟撕丝，拌黄瓜面醋蒜汁", [["鸡胸肉", 150], ["黄瓜", 200]], ["荞麦面（熟）", 200]],
  ["l13", "茄子蒸豆干", "lunch", 15, "steam", ["蒸菜"], "蒜末 · 醋 · 生抽", "茄子蒸软撕条，拌豆干蒜醋", [["茄子", 250], ["豆干", 100]], ["糙米饭", 150]],
  ["l14", "四季豆炒瘦肉", "lunch", 18, "stir", ["组合炒菜"], "生抽 · 蒜末", "四季豆焯熟透，再炒肉", [["四季豆", 250], ["瘦猪肉", 120]], ["糙米饭", 150]],
  // 晚餐 15
  ["d01", "冬瓜口蘑汤", "dinner", 12, "soup", ["炖汤", "一锅出"], "盐 · 白胡椒 · 小葱", "冬瓜菌菇煮10分钟，打蛋花", [["冬瓜", 300], ["菌菇（香菇鲜）", 150], ["鸡蛋", 50]], null],
  ["d02", "金针菇蒸鸡腿", "dinner", 25, "steam", ["蒸菜", "一锅出"], "生抽 · 姜丝", "鸡腿划刀铺金针菇，蒸20分钟", [["鸡腿肉（去皮）", 150], ["金针菇", 200]], ["红薯", 180]],
  ["d03", "清蒸鳕鱼", "dinner", 15, "steam", ["蒸菜"], "蒸鱼豉油 · 姜丝", "鱼蒸7分钟，配西兰花饭", [["鳕鱼", 200], ["西兰花", 200]], ["糙米饭", 120]],
  ["d04", "白菜虾仁汤", "dinner", 12, "soup", ["炖汤", "一锅出"], "盐 · 姜丝 · 小葱", "白菜煮软，下虾仁3分钟", [["白菜", 300], ["虾仁", 120]], ["玉米", 150]],
  ["d05", "菠菜豆腐汤", "dinner", 15, "soup", ["炖汤", "一锅出"], "盐 · 白胡椒", "菠菜焯水，豆腐山药煮10分钟", [["菠菜", 200], ["老豆腐", 150]], ["山药", 200]],
  ["d06", "凉拌黄瓜鸡丝", "dinner", 15, "boil", ["拌"], "醋 · 蒜末 · 生抽", "鸡丝黄瓜醋蒜拌", [["黄瓜", 250], ["鸡胸肉", 120]], ["玉米", 150]],
  ["d07", "番茄炖牛里脊", "dinner", 35, "soup", ["炖菜", "一锅出"], "盐 · 黑胡椒 · 姜片", "番茄炒沙，炖牛肉25分钟", [["番茄", 300], ["牛里脊", 130]], ["土豆", 200]],
  ["d08", "豆芽炒鸡蛋", "dinner", 12, "stir", ["组合炒菜", "一锅出"], "盐 · 小葱", "豆芽快炒鸡蛋，拌面", [["豆芽", 300], ["鸡蛋", 100]], ["荞麦面（熟）", 180]],
  ["d09", "油菜炒香菇", "dinner", 12, "stir", ["组合炒菜", "一锅出"], "生抽 · 蒜末", "香菇炒软，下油菜豆腐", [["油菜", 250], ["菌菇（香菇鲜）", 150], ["老豆腐", 120]], null],
  ["d10", "鲫鱼豆腐汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "盐 · 姜片 · 白胡椒", "鱼煎香加开水炖15分钟，下豆腐白菜", [["鲫鱼", 180], ["嫩豆腐", 150], ["白菜", 200]], null],
  ["d11", "芦笋炒虾仁", "dinner", 12, "stir", ["组合炒菜"], "盐 · 蒜末 · 黑胡椒", "芦笋焯水，虾仁快炒", [["芦笋", 250], ["虾仁", 140]], ["藜麦饭", 130]],
  ["d12", "包菜炒鸡蛋", "dinner", 12, "stir", ["组合炒菜", "一锅出"], "盐 · 蒜末", "包菜手撕，快炒鸡蛋", [["包菜", 300], ["鸡蛋", 100]], ["红薯", 180]],
  ["d13", "茄子拌豆干", "dinner", 15, "steam", ["拌"], "蒜末 · 醋 · 生抽", "茄子蒸软，拌豆干蒜醋", [["茄子", 250], ["豆干", 80]], ["玉米", 150]],
  ["d14", "蛤蜊冬瓜汤", "dinner", 15, "soup", ["炖汤", "一锅出"], "盐 · 姜丝 · 小葱", "冬瓜煮软，下蛤蜊煮开", [["蛤蜊肉", 150], ["冬瓜", 300]], ["土豆", 180]],
  ["d15", "空心菜炒瘦肉", "dinner", 12, "stir", ["组合炒菜", "一锅出"], "生抽 · 蒜末 · 料酒", "瘦肉滑炒，空心菜大火快炒", [["空心菜", 300], ["瘦猪肉", 110]], ["糙米饭", 130]],
  ["l07", "冬瓜炖鸡腿", "dinner", 30, "soup", ["炖汤", "一锅出"], "盐 · 姜片 · 小葱", "鸡腿焯水炖20分钟，下冬瓜", [["鸡腿肉（去皮）", 160], ["冬瓜", 300]], ["玉米", 180]],
  ["l08", "白菜炖豆腐", "dinner", 15, "soup", ["炖菜", "一锅出"], "盐 · 生抽 · 蒜末", "白菜豆腐加水炖12分钟", [["白菜", 300], ["老豆腐", 180]], ["红薯", 200]],
  ["l15", "海带豆腐汤", "dinner", 15, "soup", ["炖汤", "一锅出"], "盐 · 姜丝 · 小葱", "海带豆腐煮12分钟，配土豆", [["海带（鲜）", 150], ["嫩豆腐", 200]], ["土豆", 200]],
  // 小红书 9 篇去重新增 170 道（汤类都在晚餐）
  ["x001", "生菜牛肉蛋炒饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["生菜", 150], ["瘦牛肉", 120], ["鸡蛋", 100], ["白米饭", 150]], null],
  ["x002", "虾仁蔬菜蛋炒饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["虾仁", 120], ["胡萝卜", 100], ["包菜", 150], ["鸡蛋", 100], ["白米饭", 150]], null],
  ["x003", "酸黄瓜牛肉炒饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["黄瓜", 150], ["瘦牛肉", 120], ["胡萝卜", 80], ["白米饭", 150]], null],
  ["x004", "彩椒牛肉蛋炒饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["彩椒", 180], ["瘦牛肉", 120], ["鸡蛋", 100], ["白米饭", 150]], null],
  ["x005", "辣椒炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["青椒", 200], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x006", "芹菜炒鸡胸肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["芹菜", 250], ["鸡胸肉", 150]], ["糙米饭", 150]],
  ["x007", "木耳炒肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["木耳（水发）", 150], ["瘦猪肉", 120]], ["糙米饭", 150]],
  ["x008", "牛肉炒豆芽", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦牛肉", 130], ["豆芽", 250]], ["糙米饭", 150]],
  ["x009", "西葫芦虾仁炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["西葫芦", 200], ["虾仁", 120], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x010", "香菇胡萝卜炒鸡片", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["菌菇（香菇鲜）", 150], ["胡萝卜", 120], ["鸡胸肉", 150]], ["糙米饭", 150]],
  ["x011", "番茄土豆炖鸡腿", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["番茄", 300], ["鸡腿肉（去皮）", 180]], ["土豆", 200]],
  ["x012", "蒜香芦笋牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦牛肉", 150], ["芦笋", 200]], ["糙米饭", 150]],
  ["x013", "黄瓜木耳炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["黄瓜", 200], ["木耳（水发）", 80], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x014", "清蒸鳕鱼豆腐", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鳕鱼", 200], ["嫩豆腐", 150]], ["糙米饭", 120]],
  ["x015", "彩椒口蘑鸡丁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["鸡胸肉", 150], ["彩椒", 200], ["口蘑", 100]], ["糙米饭", 150]],
  ["x016", "西兰花胡萝卜炒虾仁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["西兰花", 200], ["胡萝卜", 80], ["虾仁", 150]], ["糙米饭", 150]],
  ["x017", "青椒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["青椒", 200], ["瘦牛肉", 150], ["西兰花", 200]], ["糙米饭", 150]],
  ["x018", "香菇滑鸡", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 180], ["菌菇（香菇鲜）", 100], ["菜心", 200]], ["糙米饭", 150]],
  ["x019", "土豆炖牛腩", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["牛腩", 200], ["胡萝卜", 80]], ["土豆", 200]],
  ["x020", "木耳炒山药", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["木耳（水发）", 80], ["枸杞（干）", 10]], ["山药", 200]],
  ["x021", "番茄炖鸡腿肉", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 180], ["番茄", 300], ["西兰花", 200]], ["糙米饭", 150]],
  ["x022", "虾仁炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["虾仁", 150], ["鸡蛋", 100], ["生菜", 200]], ["糙米饭", 150]],
  ["x023", "虾仁蒸蛋", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["虾仁", 120], ["鸡蛋", 100]], ["糙米饭", 100]],
  ["x024", "番茄豆腐汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["番茄", 300], ["嫩豆腐", 250], ["鸡蛋", 100]], ["全麦馒头", 80]],
  ["x025", "丝瓜鸡蛋汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["丝瓜", 300], ["鸡蛋", 100]], ["玉米", 150]],
  ["x026", "白菜豆腐肉丸汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["瘦猪肉", 150], ["嫩豆腐", 200], ["白菜", 300]], ["糙米饭", 100]],
  ["x027", "土豆泥鸡蛋生菜沙拉", "lunch", 15, "nocook", ["拌"], "少油少盐", "", [["鸡蛋", 100], ["生菜", 200]], ["土豆", 250]],
  ["x028", "生菜拌荷包蛋", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["生菜", 200], ["鸡蛋", 100]], ["玉米", 150]],
  ["x029", "番茄牛肉鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["番茄", 250], ["瘦牛肉", 120], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x030", "金针菇番茄豆腐", "dinner", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["番茄", 250], ["嫩豆腐", 200], ["金针菇", 150], ["鸡蛋", 50]], ["玉米", 150]],
  ["x031", "无水蒸虾", "dinner", 15, "steam", ["蒸菜"], "少油少盐", "", [["虾仁", 180]], ["玉米", 150]],
  ["x032", "菠菜炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["菠菜", 200], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x033", "西兰花炒肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["西兰花", 250], ["瘦猪肉", 120]], ["糙米饭", 150]],
  ["x034", "芹菜炒香干", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["芹菜", 250], ["香干", 80]], ["糙米饭", 150]],
  ["x035", "莴笋炒肉丝", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["莴笋", 250], ["猪里脊", 120]], ["糙米饭", 150]],
  ["x036", "青椒炒猪肝", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["青椒", 200], ["猪肝", 120]], ["糙米饭", 150]],
  ["x037", "芦笋煎三文鱼", "lunch", 15, "pan", ["组合炒菜"], "少油少盐", "", [["芦笋", 200], ["三文鱼", 130]], ["藜麦饭", 150]],
  ["x038", "花菜炒鸡肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["花菜", 250], ["鸡胸肉", 150]], ["糙米饭", 150]],
  ["x039", "鸡肉炒西葫芦", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["鸡胸肉", 150], ["西葫芦", 250]], ["糙米饭", 150]],
  ["x040", "黄瓜炒虾仁", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["黄瓜", 250], ["虾仁", 140]], ["玉米", 150]],
  ["x041", "凉拌黄瓜", "dinner", 15, "nocook", ["拌"], "少油少盐", "", [["黄瓜", 300]], ["玉米", 150]],
  ["x042", "番茄炒牛肉", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["番茄", 300], ["瘦牛肉", 140]], ["糙米饭", 150]],
  ["x043", "蒜蓉西兰花", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["西兰花", 300]], ["红薯", 180]],
  ["x044", "黄瓜炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["黄瓜", 250], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x045", "蒜蓉油麦菜", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["油麦菜", 300]], ["玉米", 150]],
  ["x046", "清蒸鲈鱼配荷兰豆", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鲈鱼", 200], ["荷兰豆", 150]], ["糙米饭", 120]],
  ["x047", "牛肉炒菠菜", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦牛肉", 130], ["菠菜", 200]], ["藜麦饭", 150]],
  ["x048", "清蒸鲈鱼配菠菜", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鲈鱼", 200], ["菠菜", 200]], ["糙米饭", 120]],
  ["x049", "肉片炒荷兰豆", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦猪肉", 120], ["荷兰豆", 200]], ["糙米饭", 150]],
  ["x050", "芹菜炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["芹菜", 250], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["x051", "青椒香煎鱼", "lunch", 15, "pan", ["组合炒菜"], "少油少盐", "", [["青椒", 200], ["鲈鱼", 180]], ["糙米饭", 150]],
  ["x052", "虾仁炒油麦菜", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["虾仁", 140], ["油麦菜", 250]], ["玉米", 150]],
  ["x053", "猪肉炒油麦菜", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦猪肉", 120], ["油麦菜", 250]], ["糙米饭", 150]],
  ["x054", "猪肉炒菜心", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦猪肉", 120], ["菜心", 250]], ["糙米饭", 150]],
  ["x055", "口蘑炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["口蘑", 200], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["x056", "胡萝卜炒肉片", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["胡萝卜", 200], ["瘦猪肉", 120]], ["糙米饭", 150]],
  ["x057", "鸡肉炒豆苗", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["鸡胸肉", 150], ["豆苗", 200]], ["糙米饭", 150]],
  ["x058", "猪肉炒菠菜", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦猪肉", 120], ["菠菜", 200]], ["糙米饭", 150]],
  ["x059", "彩椒炒鸡丁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["彩椒", 200], ["鸡胸肉", 150]], ["糙米饭", 150]],
  ["x060", "牛肉炒芥蓝", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦牛肉", 130], ["芥蓝", 250]], ["糙米饭", 150]],
  ["x061", "口蘑煎鱼肉", "lunch", 15, "pan", ["组合炒菜"], "少油少盐", "", [["口蘑", 150], ["鳕鱼", 180]], ["糙米饭", 150]],
  ["x062", "酸汤鱼肉炖豆腐", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["鲈鱼", 180], ["嫩豆腐", 200], ["番茄", 200]], ["糙米饭", 100]],
  ["x063", "清炒四季豆", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["四季豆", 300]], ["玉米", 150]],
  ["x064", "清炒菠菜", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["菠菜", 300]], ["玉米", 150]],
  ["x065", "蒜蓉娃娃菜", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["娃娃菜", 300]], ["玉米", 150]],
  ["x066", "香煎鸡胸肉", "lunch", 15, "pan", ["组合炒菜"], "少油少盐", "", [["鸡胸肉", 150]], ["糙米饭", 150]],
  ["x067", "麻婆豆腐（低脂）", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["老豆腐", 200], ["瘦猪肉", 100]], ["糙米饭", 150]],
  ["x068", "山药萝卜蒸排骨", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["猪排骨", 150], ["白萝卜", 200]], ["山药", 200]],
  ["x069", "豆芽炒海蜇", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["豆芽", 250], ["海蜇", 100]], ["玉米", 150]],
  ["x070", "娃娃菜炒鸡腿肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["娃娃菜", 250], ["鸡腿肉（去皮）", 160]], ["糙米饭", 150]],
  ["x071", "青椒炒扇贝肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["青椒", 200], ["扇贝", 150]], ["糙米饭", 150]],
  ["x072", "金针菇炒瘦肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["金针菇", 200], ["瘦猪肉", 120]], ["糙米饭", 150]],
  ["x073", "虾米萝卜丝", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["虾米（干）", 15], ["白萝卜", 250]], ["玉米", 150]],
  ["x074", "芹菜炒虾仁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["芹菜", 250], ["虾仁", 140]], ["糙米饭", 150]],
  ["x075", "丝瓜蒸肉丸", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["丝瓜", 250], ["瘦猪肉", 120]], ["玉米", 150]],
  ["x076", "清炒豆苗", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["豆苗", 250]], ["玉米", 150]],
  ["x077", "豆角炒肉末", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["豆角", 250], ["瘦猪肉", 110]], ["糙米饭", 150]],
  ["x078", "冬瓜炒花甲", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["冬瓜", 300], ["蛤蜊肉", 150]], ["玉米", 150]],
  ["x079", "番茄炖豆腐", "dinner", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["番茄", 300], ["老豆腐", 200]], ["玉米", 150]],
  ["x080", "海带炖排骨", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["海带（鲜）", 150], ["猪排骨", 150]], ["玉米", 150]],
  ["x081", "黄瓜炒肉片", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["黄瓜", 250], ["瘦猪肉", 120]], ["糙米饭", 150]],
  ["x082", "蘑菇炒猪肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["菌菇（香菇鲜）", 200], ["瘦猪肉", 120]], ["糙米饭", 150]],
  ["x083", "黄瓜拌豆腐皮", "dinner", 15, "nocook", ["拌"], "少油少盐", "", [["黄瓜", 250], ["千张（豆皮）", 80]], ["玉米", 150]],
  ["x084", "鱼肉炖萝卜", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["鲈鱼", 180], ["白萝卜", 250]], ["糙米饭", 100]],
  ["x085", "虾仁炒荷兰豆", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["虾仁", 140], ["荷兰豆", 200]], ["糙米饭", 150]],
  ["x086", "鳕鱼煎芦笋", "lunch", 15, "pan", ["组合炒菜"], "少油少盐", "", [["鳕鱼", 180], ["芦笋", 200]], ["糙米饭", 150]],
  ["x087", "蒜蓉空心菜", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["空心菜", 300]], ["玉米", 150]],
  ["x088", "青椒炒花甲", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["青椒", 200], ["蛤蜊肉", 150]], ["糙米饭", 150]],
  ["x089", "腐竹焖鸭肉", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["腐竹（干）", 30], ["鸭胸肉（去皮）", 150]], ["糙米饭", 150]],
  ["x090", "丝瓜炒虾仁", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["丝瓜", 250], ["虾仁", 140]], ["玉米", 150]],
  ["x091", "白萝卜排骨汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["白萝卜", 300], ["猪排骨", 150]], ["玉米", 150]],
  ["x092", "虫草花蒸鸡肉", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["虫草花", 50], ["鸡胸肉", 150]], ["玉米", 150]],
  ["x093", "苦瓜炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["苦瓜", 250], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x094", "丝瓜炒蛏子", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["丝瓜", 250], ["蛏子", 150]], ["玉米", 150]],
  ["x095", "胡萝卜蒸肉饼", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["胡萝卜", 150], ["瘦猪肉", 150]], ["玉米", 150]],
  ["x096", "西葫芦炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["西葫芦", 250], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x097", "彩椒炒瘦肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["彩椒", 200], ["瘦猪肉", 120]], ["糙米饭", 150]],
  ["x098", "蒜炒荷兰豆", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["荷兰豆", 250]], ["玉米", 150]],
  ["x099", "萝卜玉米炒鸡丁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["白萝卜", 200], ["鸡胸肉", 150]], ["玉米", 180]],
  ["x100", "木耳炒鸡肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["木耳（水发）", 150], ["鸡胸肉", 150]], ["糙米饭", 150]],
  ["x101", "卤鸡腿", "lunch", 25, "braise", ["炖菜"], "少油少盐", "", [["鸡腿肉（去皮）", 180]], ["糙米饭", 150]],
  ["x102", "洋葱炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["洋葱", 200], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["x103", "冬瓜焖鸭肉", "dinner", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["冬瓜", 300], ["鸭胸肉（去皮）", 150]], ["玉米", 150]],
  ["x104", "香椿炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["香椿", 80], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x105", "丝瓜蒸牛肉", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["丝瓜", 250], ["瘦牛肉", 130]], ["玉米", 150]],
  ["x106", "南瓜蒸排骨", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["猪排骨", 150]], ["南瓜", 300]],
  ["x107", "香菇焖鸡翅", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["菌菇（香菇鲜）", 150], ["鸡翅", 150]], ["糙米饭", 150]],
  ["x108", "香煎带鱼", "lunch", 15, "pan", ["组合炒菜"], "少油少盐", "", [["带鱼", 180]], ["糙米饭", 150]],
  ["x109", "丝瓜炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["丝瓜", 250], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x110", "干锅花菜", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["花菜", 300], ["青椒", 100], ["彩椒", 100]], ["糙米饭", 150]],
  ["x111", "青椒炒肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["青椒", 250], ["瘦猪肉", 130]], ["糙米饭", 150]],
  ["x112", "香辣鱿鱼", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["鱿鱼", 150], ["青椒", 150], ["彩椒", 100]], ["糙米饭", 150]],
  ["x113", "虾仁鸡蛋炒包菜", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["虾仁", 120], ["鸡蛋", 100], ["包菜", 250]], ["糙米饭", 150]],
  ["x114", "包菜鸡蛋炒胡萝卜丝", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["包菜", 250], ["胡萝卜", 100], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x115", "鸡胸肉黄瓜炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["鸡胸肉", 130], ["黄瓜", 200], ["鸡蛋", 50], ["木耳（水发）", 80]], ["糙米饭", 150]],
  ["x116", "孜然土豆鸡胸肉", "lunch", 15, "pan", ["组合炒菜", "一锅出"], "少油少盐", "", [["鸡胸肉", 150]], ["土豆", 250]],
  ["x117", "青椒豆芽炒鸡蛋火腿", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["青椒", 150], ["豆芽", 200], ["鸡蛋", 50], ["火腿", 50]], ["糙米饭", 150]],
  ["x118", "口蘑豆苗牛肉汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["瘦牛肉", 120], ["口蘑", 150], ["豆苗", 100]], ["玉米", 150]],
  ["x119", "番茄虾滑饺子皮面", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["番茄", 250], ["虾滑", 120]], ["饺子皮", 80]],
  ["x120", "捞汁大虾", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["虾仁", 180]], ["玉米", 150]],
  ["x121", "白菜牛肉汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["白菜", 300], ["瘦牛肉", 130]], ["玉米", 150]],
  ["x122", "凉拌平菇", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["平菇", 250]], ["玉米", 150]],
  ["x123", "凉拌金针菇黄瓜鸡蛋", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["金针菇", 150], ["黄瓜", 200], ["鸡蛋", 100]], ["玉米", 150]],
  ["x124", "丝瓜豆腐鸡蛋汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["丝瓜", 250], ["嫩豆腐", 150], ["鸡蛋", 50]], ["玉米", 150]],
  ["x125", "娃娃菜豆腐鸡蛋汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["娃娃菜", 250], ["嫩豆腐", 150], ["鸡蛋", 100]], ["玉米", 150]],
  ["x126", "凉拌金针菇生菜鸡蛋", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["金针菇", 150], ["生菜", 200], ["鸡蛋", 100]], ["玉米", 150]],
  ["x127", "凉拌黄瓜豆腐", "dinner", 15, "nocook", ["拌"], "少油少盐", "", [["黄瓜", 250], ["嫩豆腐", 200]], ["玉米", 150]],
  ["x128", "凉拌黄瓜大虾", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["虾仁", 150], ["黄瓜", 250]], ["玉米", 150]],
  ["x129", "香菇烧萝卜", "dinner", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["菌菇（香菇鲜）", 150], ["白萝卜", 250]], ["玉米", 150]],
  ["x130", "杏鲍菇炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["杏鲍菇", 200], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["x131", "芦笋口蘑炒虾仁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["芦笋", 150], ["口蘑", 100], ["虾仁", 140]], ["糙米饭", 150]],
  ["x132", "西兰花炒牛肉粒", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["西兰花", 250], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["x133", "凉拌鸡胸肉", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["鸡胸肉", 150]], ["玉米", 150]],
  ["x134", "照烧鸡腿肉", "lunch", 25, "braise", ["炖菜"], "少油少盐", "", [["鸡腿肉（去皮）", 180]], ["糙米饭", 150]],
  ["x135", "虾仁滑蛋", "dinner", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["虾仁", 120], ["鸡蛋", 100]], ["玉米", 150]],
  ["x136", "清炒藕片", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["莲藕", 250]], null],
  ["x137", "蒜蓉炒虾仁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["虾仁", 160]], ["糙米饭", 150]],
  ["x138", "玉米胡萝卜炒鸡丁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["胡萝卜", 120], ["鸡胸肉", 150]], ["玉米", 180]],
  ["x139", "虾仁豆腐汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["虾仁", 120], ["嫩豆腐", 200]], ["玉米", 150]],
  ["x140", "蒜香烤南瓜", "dinner", 15, "steam", ["蒸菜"], "少油少盐", "", [["南瓜", 300]], null],
  ["x141", "藜麦鸡胸肉沙拉", "lunch", 15, "nocook", ["拌"], "少油少盐", "", [["鸡胸肉", 130], ["生菜", 150], ["圣女果", 100]], ["藜麦饭", 150]],
  ["x142", "牛油果鸡胸沙拉", "lunch", 15, "nocook", ["拌"], "少油少盐", "", [["牛油果", 70], ["鸡胸肉", 130], ["生菜", 150]], ["藜麦饭", 150]],
  ["x143", "清蒸龙利鱼", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["龙利鱼", 180], ["油菜", 200]], ["糙米饭", 120]],
  ["x144", "虾仁烧豆腐", "dinner", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["虾仁", 130], ["老豆腐", 180]], ["玉米", 150]],
  ["x145", "木耳炒藕片", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["木耳（水发）", 100], ["莲藕", 200]], null],
  ["x146", "酱香鸡蛋", "lunch", 15, "boil", ["拌"], "少油少盐", "", [["鸡蛋", 100]], ["糙米饭", 150]],
  ["x147", "牛肉炒时蔬", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦牛肉", 130], ["油菜", 200], ["胡萝卜", 100]], ["糙米饭", 150]],
  ["x148", "毛豆炒鸡丁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["毛豆", 100], ["鸡胸肉", 130]], ["糙米饭", 150]],
  ["x149", "玉米香菇鸡丁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["菌菇（香菇鲜）", 150], ["鸡胸肉", 150]], ["玉米", 180]],
  ["x150", "番茄炖牛腩", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["番茄", 300], ["牛腩", 200]], ["糙米饭", 150]],
  ["x151", "蒜蓉粉丝虾", "dinner", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["虾仁", 140]], ["粉丝（干）", 30]],
  ["x152", "紫菜豆腐汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["紫菜（干）", 10], ["嫩豆腐", 200]], ["玉米", 150]],
  ["x153", "荷兰豆炒口蘑", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["荷兰豆", 200], ["口蘑", 150]], ["糙米饭", 150]],
  ["x154", "紫薯燕麦粥", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["燕麦片（干）", 40]], ["紫薯", 180]],
  ["x155", "柠檬煎鳕鱼", "lunch", 15, "pan", ["组合炒菜"], "少油少盐", "", [["鳕鱼", 180], ["柠檬", 50]], ["糙米饭", 150]],
  ["x156", "香菇烧豆腐", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["菌菇（香菇鲜）", 200], ["老豆腐", 180]], ["糙米饭", 150]],
  ["x157", "低脂蒸鸡腿", "lunch", 15, "steam", ["蒸菜"], "少油少盐", "", [["鸡腿肉（去皮）", 180]], ["糙米饭", 150]],
  ["x158", "番茄鱼片汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["番茄", 300], ["鲈鱼", 180]], ["玉米", 150]],
  ["x159", "时蔬炒虾仁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["虾仁", 140], ["包菜", 150], ["胡萝卜", 100]], ["糙米饭", 150]],
  ["x160", "金针菇牛肉卷", "lunch", 15, "pan", ["组合炒菜", "一锅出"], "少油少盐", "", [["金针菇", 200], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["x161", "南瓜炖鸡肉", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["鸡胸肉", 150]], ["南瓜", 300]],
  ["x162", "金枪鱼蔬菜沙拉", "lunch", 15, "nocook", ["拌"], "少油少盐", "", [["金枪鱼（水浸）", 120], ["生菜", 180], ["圣女果", 100]], ["糙米饭", 120]],
  ["x163", "银耳百合羹", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["银耳（干）", 15], ["百合", 50], ["枸杞（干）", 10]], null],
  ["x164", "红薯炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["鸡蛋", 100]], ["红薯", 220]],
  ["x165", "香菇炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["菌菇（香菇鲜）", 200], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["x166", "花菜炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["花菜", 250], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["x167", "凉拌豆芽菜", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["豆芽", 300], ["胡萝卜", 80]], ["玉米", 150]],
  ["x168", "鸡肉菌菇汤", "dinner", 25, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["鸡胸肉", 130], ["菌菇（香菇鲜）", 150], ["金针菇", 100]], ["玉米", 150]],
  ["x169", "菠菜炒豆腐", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["菠菜", 200], ["老豆腐", 180]], ["糙米饭", 150]],
  ["x170", "茄子炒肉末", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["茄子", 250], ["瘦猪肉", 110]], ["糙米饭", 150]],
  // 小红书第二批 9 篇去重新增 78 道（y001 起，午餐 40 / 晚餐 38）：
  // 6 款减脂汤 + 一碗汤 8 款全晚餐，番茄鸡蛋滑牛肉、一周午餐 6、
  // 9 道碱性素菜、8 道中式热菜、水油焖菜 30、生活化 9、番茄牛肉饭。
  ["y001", "裙带菜豆腐汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["裙带菜（鲜）", 120], ["嫩豆腐", 180], ["虾米（干）", 10]], null],
  ["y002", "番茄魔芋结汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["番茄", 250], ["魔芋结", 200], ["鸡蛋", 50]], null],
  ["y003", "冬瓜虾滑汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["冬瓜", 300], ["虾滑", 120], ["枸杞（干）", 8]], null],
  ["y004", "丝瓜白玉菇汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["丝瓜", 250], ["白玉菇", 150], ["鸡蛋", 50]], null],
  ["y005", "白菜油豆腐汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["白菜", 300], ["油豆腐", 60], ["菌菇（香菇鲜）", 100]], null],
  ["y006", "黄豆芽牛肉汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["黄豆芽", 200], ["瘦牛肉", 110], ["韭菜", 80]], null],
  ["y007", "番茄鸡蛋滑牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["番茄", 250], ["鸡蛋", 100], ["牛里脊", 130]], ["糙米饭", 150]],
  ["y008", "青花鱼西兰苔饭", "lunch", 15, "pan", ["组合炒菜"], "少油少盐", "", [["青花鱼", 130], ["西兰苔", 200]], ["藜麦饭", 150]],
  ["y009", "韭菜炒虾仁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["韭菜", 200], ["虾仁", 140]], ["糙米饭", 150]],
  ["y010", "秋葵炒鸡胸", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["秋葵", 180], ["鸡胸肉", 150]], ["糙米饭", 150]],
  ["y011", "紫甘蓝鸡丝拌饭", "lunch", 15, "boil", ["拌"], "少油少盐", "", [["紫甘蓝", 180], ["鸡胸肉", 140], ["胡萝卜", 80]], ["藜麦饭", 150]],
  ["y012", "巴沙鱼番茄焖菜", "lunch", 15, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["巴沙鱼", 180], ["番茄", 200], ["金针菇", 120]], ["糙米饭", 130]],
  ["y013", "糯米笋炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["糯米笋", 200], ["瘦牛肉", 130], ["青椒", 100]], ["糙米饭", 150]],
  ["y014", "凉拌秋葵", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["秋葵", 220], ["圣女果", 100]], ["玉米", 150]],
  ["y015", "韭菜炒鸡蛋", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["韭菜", 220], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["y016", "蒜蓉豌豆尖", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["豌豆尖", 220], ["菌菇（香菇鲜）", 100]], ["红薯", 180]],
  ["y017", "白灼西兰苔", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["西兰苔", 250], ["胡萝卜", 80]], ["玉米", 150]],
  ["y018", "凉拌裙带菜", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["裙带菜（鲜）", 180], ["黄瓜", 150], ["胡萝卜", 60]], ["荞麦面（熟）", 180]],
  ["y019", "蒜蓉上海青", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["上海青", 280], ["菌菇（香菇鲜）", 80]], ["红薯", 180]],
  ["y020", "清炒白玉菇", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["白玉菇", 220], ["彩椒", 120], ["荷兰豆", 100]], ["糙米饭", 140]],
  ["y021", "鹿茸菇炒青椒", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["鹿茸菇", 180], ["青椒", 150]], ["藜麦饭", 150]],
  ["y022", "凉拌紫甘蓝", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["紫甘蓝", 220], ["黄瓜", 120], ["胡萝卜", 60]], ["荞麦面（熟）", 180]],
  ["y023", "豌豆尖炒虾仁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["豌豆尖", 180], ["虾仁", 140]], ["糙米饭", 150]],
  ["y024", "海鲜菇炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["海鲜菇", 200], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["y025", "上海青炒香菇", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["上海青", 250], ["菌菇（香菇鲜）", 150], ["老豆腐", 100]], ["糙米饭", 140]],
  ["y026", "秋葵蒸蛋", "lunch", 15, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["秋葵", 150], ["鸡蛋", 100], ["虾仁", 80]], ["糙米饭", 140]],
  ["y027", "韭菜炒豆干", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["韭菜", 200], ["豆干", 100]], ["糙米饭", 150]],
  ["y028", "黄豆芽炒瘦肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["黄豆芽", 250], ["瘦猪肉", 120], ["韭菜", 60]], ["糙米饭", 150]],
  ["y029", "油豆腐焖白菜", "lunch", 15, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["油豆腐", 70], ["白菜", 300], ["胡萝卜", 80]], ["糙米饭", 140]],
  ["y030", "西兰苔炒虾仁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["西兰苔", 220], ["虾仁", 140]], ["藜麦饭", 150]],
  ["y031", "鹿茸菇鸡汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["鹿茸菇", 120], ["鸡腿肉（去皮）", 130], ["枸杞（干）", 8]], null],
  ["y032", "裙带菜虾滑汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["裙带菜（鲜）", 120], ["虾滑", 120], ["嫩豆腐", 120]], null],
  ["y033", "番茄巴沙鱼汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["番茄", 250], ["巴沙鱼", 170], ["金针菇", 100]], null],
  ["y034", "白玉菇豆腐汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["白玉菇", 180], ["嫩豆腐", 180], ["菠菜", 120]], null],
  ["y035", "糯米笋排骨汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["糯米笋", 180], ["猪排骨", 130], ["胡萝卜", 80]], null],
  ["y036", "海鲜菇冬瓜汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["海鲜菇", 160], ["冬瓜", 280], ["虾仁", 90]], null],
  ["y037", "豌豆尖鸡蛋汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["豌豆尖", 180], ["鸡蛋", 50], ["嫩豆腐", 120]], null],
  ["y038", "紫甘蓝番茄汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["紫甘蓝", 180], ["番茄", 200], ["老豆腐", 120]], null],
  ["y039", "水油焖西兰花鸡胸", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["西兰花", 250], ["鸡胸肉", 150]], ["糙米饭", 140]],
  ["y040", "水油焖包菜鸡蛋", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["包菜", 300], ["鸡蛋", 100]], ["红薯", 180]],
  ["y041", "水油焖秋葵虾仁", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["秋葵", 180], ["虾仁", 140]], ["糙米饭", 140]],
  ["y042", "水油焖西兰苔牛肉", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["西兰苔", 220], ["瘦牛肉", 130]], ["藜麦饭", 150]],
  ["y043", "水油焖娃娃菜鸡腿", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["娃娃菜", 300], ["鸡腿肉（去皮）", 140]], ["玉米", 150]],
  ["y044", "水油焖上海青豆腐", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["上海青", 280], ["老豆腐", 150]], ["红薯", 180]],
  ["y045", "水油焖白玉菇鸡胸", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["白玉菇", 200], ["鸡胸肉", 150], ["胡萝卜", 80]], ["糙米饭", 140]],
  ["y046", "水油焖海鲜菇牛肉", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["海鲜菇", 200], ["瘦牛肉", 130], ["青椒", 100]], ["糙米饭", 150]],
  ["y047", "水油焖鹿茸菇鸡腿", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["鹿茸菇", 150], ["鸡腿肉（去皮）", 140]], ["玉米", 150]],
  ["y048", "水油焖糯米笋瘦肉", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["糯米笋", 220], ["瘦猪肉", 120]], ["糙米饭", 150]],
  ["y049", "水油焖紫甘蓝鸡胸", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["紫甘蓝", 220], ["鸡胸肉", 150]], ["藜麦饭", 150]],
  ["y050", "水油焖韭菜鸡蛋", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["韭菜", 220], ["鸡蛋", 100], ["豆芽", 150]], ["玉米", 150]],
  ["y051", "水油焖豌豆尖虾仁", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["豌豆尖", 200], ["虾仁", 130]], ["红薯", 180]],
  ["y052", "水油焖裙带菜豆腐", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["裙带菜（鲜）", 150], ["嫩豆腐", 200], ["胡萝卜", 60]], null],
  ["y053", "水油焖魔芋结牛肉", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["魔芋结", 200], ["瘦牛肉", 120], ["芹菜", 150]], ["糙米饭", 120]],
  ["y054", "水油焖油豆腐白菜", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["油豆腐", 70], ["白菜", 300]], ["玉米", 150]],
  ["y055", "水油焖黄豆芽瘦肉", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["黄豆芽", 250], ["瘦猪肉", 120], ["韭菜", 60]], ["糙米饭", 150]],
  ["y056", "水油焖青花鱼西兰花", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["青花鱼", 130], ["西兰花", 220]], ["藜麦饭", 140]],
  ["y057", "水油焖巴沙鱼番茄", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["巴沙鱼", 180], ["番茄", 220], ["金针菇", 100]], null],
  ["y058", "水油焖冬瓜虾滑", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["冬瓜", 300], ["虾滑", 120]], ["玉米", 150]],
  ["y059", "水油焖丝瓜鸡蛋", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["丝瓜", 280], ["鸡蛋", 100], ["白玉菇", 100]], ["红薯", 180]],
  ["y060", "水油焖茄子豆干", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["茄子", 280], ["豆干", 100], ["青椒", 100]], ["糙米饭", 150]],
  ["y061", "水油焖四季豆鸡胸", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["四季豆", 250], ["鸡胸肉", 140]], ["糙米饭", 150]],
  ["y062", "水油焖荷兰豆虾仁", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["荷兰豆", 200], ["虾仁", 140], ["胡萝卜", 60]], ["藜麦饭", 150]],
  ["y063", "水油焖油麦菜牛肉", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["油麦菜", 280], ["瘦牛肉", 120]], ["玉米", 150]],
  ["y064", "水油焖空心菜瘦肉", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["空心菜", 280], ["瘦猪肉", 110]], ["红薯", 180]],
  ["y065", "水油焖芥蓝牛肉", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["芥蓝", 250], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["y066", "水油焖菜心鸡胸", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["菜心", 280], ["鸡胸肉", 150]], ["糙米饭", 140]],
  ["y067", "水油焖豆苗虾仁", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["豆苗", 220], ["虾仁", 130]], ["玉米", 150]],
  ["y068", "水油焖莴笋瘦肉", "lunch", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["莴笋", 280], ["瘦猪肉", 120], ["胡萝卜", 60]], ["糙米饭", 150]],
  ["y069", "家常青椒炒蛋", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["青椒", 200], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["y070", "家常上海青炒肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["上海青", 260], ["瘦猪肉", 120]], ["糙米饭", 150]],
  ["y071", "家常秋葵炒蛋", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["秋葵", 200], ["鸡蛋", 100]], ["玉米", 150]],
  ["y072", "家常韭菜炒河虾", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["韭菜", 200], ["虾仁", 130]], ["糙米饭", 150]],
  ["y073", "家常白玉菇炒蛋", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["白玉菇", 200], ["鸡蛋", 100], ["胡萝卜", 60]], ["红薯", 180]],
  ["y074", "家常糯米笋炒肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["糯米笋", 220], ["瘦猪肉", 120], ["青椒", 80]], ["糙米饭", 150]],
  ["y075", "家常紫甘蓝炒蛋", "dinner", 15, "stir", ["组合炒菜"], "少油少盐", "", [["紫甘蓝", 220], ["鸡蛋", 100]], ["玉米", 150]],
  ["y076", "家常西兰苔炒肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["西兰苔", 220], ["瘦猪肉", 120]], ["糙米饭", 150]],
  ["y077", "家常海鲜菇豆腐煲", "dinner", 15, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["海鲜菇", 180], ["老豆腐", 150], ["白菜", 180]], null],
  ["y078", "番茄牛肉饭", "lunch", 15, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["番茄", 250], ["瘦牛肉", 140], ["洋葱", 80]], ["糙米饭", 170]],
];

/** 食谱食材可用性：任一菜食材/主食不在食材库或未启用，整道不推荐。 */
function recipeUnavailableReason(items: ComboItem[], foods: Food[]): string | null {
  const problems: string[] = [];
  for (const item of items) {
    const food =
      (item.foodId !== null ? foods.find((f) => f.id === item.foodId) : undefined) ??
      foods.find((f) => f.name === item.name);
    if (!food) problems.push(`${item.name}已不在食材库`);
    else if (!food.enabled) problems.push(`${item.name}未启用`);
  }
  return problems.length > 0 ? problems.join("、") : null;
}

function buildRecipes(foods: Food[]): Recipe[] {
  return RECIPES.map((def) => {
    const [id, name, mealType, , , tags, , , dishDef, stapleDef] = def;
    const dishItems = resolveComboItems(dishDef, foods);
    const staple = stapleDef ? (resolveComboItems([stapleDef], foods)[0] ?? null) : null;
    const sum = (items: ComboItem[], key: "kcal" | "protein" | "carbs" | "fat" | "fiber") =>
      round1(items.reduce((a, i) => a + i[key], 0));
    const all = staple ? [...dishItems, staple] : dishItems;
    return {
      id, name, mealType, tags,
      dishItems, staple,
      kcal: Math.round(sum(dishItems, "kcal")),
      protein: sum(dishItems, "protein"),
      carbs: sum(dishItems, "carbs"),
      fat: sum(dishItems, "fat"),
      fiber: sum(dishItems, "fiber"),
      totalKcal: Math.round(sum(all, "kcal")),
      totalProtein: sum(all, "protein"),
      unavailableReason: recipeUnavailableReason(all, foods),
    };
  });
}

function recipeComboItems(def: RecipeDef, foods: Food[]): ComboItem[] {
  const dish = resolveComboItems(def[8], foods);
  const staple = def[9] ? resolveComboItems([def[9]], foods) : [];
  return [...dish, ...staple];
}

/**
 * 一次性把套餐库对齐食谱库：套餐 = 成品菜 + 主食（早/午/晚/加各15套，
 * 共60套定版）。只动「没改过的系统套餐」（与旧60套/旧系统定义完全
 * 一致），按餐次顺序逐套换成对应食谱；用户改过的套餐、自建套餐不动，
 * 用户删掉的套餐不塞回（食谱仍在食谱专区，可收藏回我的套餐）。
 */
async function syncRecipeCombosV1(ctx: Ctx, foods: Food[]): Promise<void> {
  if (await kvGet(ctx, "recipes_v1")) return;
  const db = ctx.db<typeof schema>();
  const combos = await loadCombos(ctx);
  const legacyDefs = [...DEFAULT_COMBOS, ...LEGACY_SCIENCE_COMBOS, ...LEGACY_SOCIAL_COMBOS];
  const isUntouched = (combo: Combo): boolean =>
    legacyDefs.some(
      ([name, source, mt, defItems]) =>
        name === combo.name &&
        mt === combo.mealType &&
        combo.source === source &&
        comboItemSignature(combo.items) === defItemSignature(defItems),
    );
  for (const mealType of ["breakfast", "lunch", "dinner", "snack"] as MealType[]) {
    const queue = combos.filter((c) => c.isPreset && c.mealType === mealType && isUntouched(c));
    const defs = LEGACY_RECIPES_V1.filter((d) => d[2] === mealType);
    for (let i = 0; i < Math.min(queue.length, defs.length); i++) {
      const combo = queue[i];
      const def = defs[i];
      if (!combo || !def) continue;
      await db
        .update(schema.combos)
        .set({ name: def[1], source: "全网学习", items: JSON.stringify(recipeComboItems(def, foods)) })
        .where(eq(schema.combos.id, combo.id));
    }
  }
  await kvSet(ctx, "recipes_v1", "1");
}

/**
 * 一次性把套餐库对齐 recipe-research.md 新版食谱 60 道：只动
 * 「没改过的系统套餐」（与旧版食谱套餐定义完全一致），按餐次顺序
 * 逐套换成新版食谱；用户改过的、自建的、已删的不动不塞回。
 */
async function syncRecipeCombosV2(ctx: Ctx, foods: Food[]): Promise<void> {
  if (await kvGet(ctx, "recipes_v2")) return;
  const db = ctx.db<typeof schema>();
  const combos = await loadCombos(ctx);
  const isUntouched = (combo: Combo): boolean =>
    LEGACY_RECIPES_V1.some((def) => {
      if (def[1] !== combo.name || def[2] !== combo.mealType || combo.source !== "全网学习") return false;
      const defItems = [...def[8], ...(def[9] ? [def[9]] : [])];
      return comboItemSignature(combo.items) === defItemSignature(defItems);
    });
  for (const mealType of ["breakfast", "lunch", "dinner", "snack"] as MealType[]) {
    const queue = combos.filter((c) => c.isPreset && c.mealType === mealType && isUntouched(c));
    const defs = RECIPES.filter((d) => d[2] === mealType);
    for (let i = 0; i < Math.min(queue.length, defs.length); i++) {
      const combo = queue[i];
      const def = defs[i];
      if (!combo || !def) continue;
      await db
        .update(schema.combos)
        .set({ name: def[1], source: "全网学习", items: JSON.stringify(recipeComboItems(def, foods)) })
        .where(eq(schema.combos.id, combo.id));
    }
  }
  await kvSet(ctx, "recipes_v2", "1");
}

async function seedPresetCombos(ctx: Ctx, foods: Food[]): Promise<void> {
  const seeded = await kvGet(ctx, "combos_seeded");
  if (seeded) return;
  const db = ctx.db<typeof schema>();
  const values = DEFAULT_COMBOS.map(([name, source, mealType, items]) => ({
    name,
    source,
    mealType,
    items: JSON.stringify(resolveComboItems(items, foods)),
    isPreset: 1,
  }));
  await db.insert(schema.combos).values(values);
  await kvSet(ctx, "combos_seeded", "1");
  await kvSet(ctx, "combos60_v2", "1");
}

/** 套餐条目指纹：食材名+克数+状态，用于判断旧系统套餐有没有被用户改过。 */
function comboItemSignature(items: ComboItem[]): string {
  return items.map((i) => `${i.name}:${i.grams}:${i.state}`).join("|");
}

function defItemSignature(defItems: [string, number][]): string {
  return defItems.map(([name, grams]) => `${name}:${grams}:normal`).join("|");
}

/**
 * 一次性把系统默认套餐同步为全网学习 60 套（早/午/晚/加各 15）：
 * - 60 套里已有同名同餐次、且没被用户改过的，更新为新克数/来源；
 *   被用户划掉/替换/改过的保留用户版本，仍算默认套餐一份；
 * - 缺的补入（含用户以前删掉的同名套餐，只补这一次）；
 * - 旧系统套餐（科学搭配/热门结构）不在 60 套内的：没改过的删除，
 *   改过的转成用户自己的套餐保留，不丢个人喜好；
 * - 用户自建套餐不动。同步后置标记，之后用户删默认套餐不再塞回。
 */
async function syncDefaultCombos60(ctx: Ctx, foods: Food[]): Promise<void> {
  if (await kvGet(ctx, "combos60_v2")) return;
  const db = ctx.db<typeof schema>();
  const combos = await loadCombos(ctx);
  const legacyDefs = [...LEGACY_SCIENCE_COMBOS, ...LEGACY_SOCIAL_COMBOS];
  // 没改过 = 与新版或旧版任一系统定义完全一致（同名套餐旧克数也算）。
  const isUntouched = (combo: Combo): boolean =>
    [...DEFAULT_COMBOS, ...legacyDefs].some(
      ([name, source, mt, defItems]) =>
        name === combo.name &&
        mt === combo.mealType &&
        combo.source === source &&
        comboItemSignature(combo.items) === defItemSignature(defItems),
    );
  const presets = combos.filter((c) => c.isPreset);
  for (const combo of presets) {
    const inDefault = DEFAULT_COMBOS.some(
      ([name, , mt]) => name === combo.name && mt === combo.mealType,
    );
    if (inDefault) continue;
    if (isUntouched(combo)) {
      await db.delete(schema.combos).where(eq(schema.combos.id, combo.id));
    } else {
      await db.update(schema.combos).set({ isPreset: 0 }).where(eq(schema.combos.id, combo.id));
    }
  }
  for (const [name, source, mealType, defItems] of DEFAULT_COMBOS) {
    const existing = presets.find((c) => c.name === name && c.mealType === mealType);
    if (!existing) {
      await db.insert(schema.combos).values({
        name,
        source,
        mealType,
        items: JSON.stringify(resolveComboItems(defItems, foods)),
        isPreset: 1,
      });
    } else if (isUntouched(existing)) {
      await db
        .update(schema.combos)
        .set({ source, items: JSON.stringify(resolveComboItems(defItems, foods)) })
        .where(eq(schema.combos.id, existing.id));
    }
  }
  await kvSet(ctx, "combos60_v2", "1");
}

/**
 * 一次性升级「每餐 3 样」：早午晚主食+蛋白+果蔬/蔬菜、加餐 2 样。
 * - 预置套餐同步到 3 样新版（未改动的整套换新定义含改名；划掉/买不到
 *   改过的按 主食/蛋白/果蔬 裁剪，保留状态）；用户自建套餐不动；
 * - 已保存的一周计划与今日餐单原地裁剪到 3 样并按热量目标重新缩放，
 *   不推倒重抽，用户换过的餐保留主菜。
 */
const COMBO_RENAMES: Record<string, string> = {
  "红薯豆浆蛋": "红薯豆浆黄瓜",
  "玉米牛奶蛋": "玉米牛奶苹果",
  "小米粥虾蛋": "小米粥虾仁油菜",
  "鸡蛋豆腐豆芽": "玉米鸡蛋豆芽",
  "红薯鸡蛋豆浆菠菜": "红薯鸡蛋菠菜",
  "全麦鸡蛋牛奶番茄": "全麦鸡蛋番茄",
  "虾仁豆腐焖蛋冬瓜": "虾仁冬瓜糙米饭",
  "番茄豆腐玉米菠菜": "玉米豆腐番茄",
  "一锅蒸土豆虾蛋": "一锅蒸土豆虾仁西兰花",
  "黄瓜虾仁鸡蛋拌饭": "黄瓜虾仁拌饭",
};

/** 从一餐里挑 主食 / 蛋白 / 果蔬 各一样（加餐挑前两样不同类）。 */
function pickThree<T extends { category: string }>(items: T[], mealType: MealType): T[] {
  if (mealType === "snack") {
    const picked: T[] = [];
    for (const item of items) {
      if (picked.length >= 2) break;
      if (!picked.some((p) => p.category === item.category)) picked.push(item);
    }
    for (const item of items) {
      if (picked.length >= 2) break;
      if (!picked.includes(item)) picked.push(item);
    }
    return picked;
  }
  const staple = items.find((i) => i.category === "主食");
  const protein = items.find((i) => i !== staple && i.category === "蛋白质");
  const veg = items.find((i) => i !== staple && i !== protein && i.category === "蔬菜");
  const picked = [staple, protein, veg].filter((i): i is T => i !== undefined);
  for (const item of items) {
    if (picked.length >= 3) break;
    if (!picked.includes(item)) picked.push(item);
  }
  return picked.slice(0, 3);
}

function trimMealToThree(meal: Meal, foods: Food[], settings: Settings): Meal {
  const targetCount = meal.mealType === "snack" ? 2 : 3;
  if (meal.items.length <= targetCount) return meal;
  const picked = pickThree(meal.items, meal.mealType);
  const foodById = new Map(foods.map((f) => [f.id, f]));
  const scaled = scaleGrams(
    picked.map((i) => ({
      name: i.name,
      category: i.category,
      baseGrams: i.grams,
      kcal: i.kcal,
      protein: i.protein,
    })),
    mealBudget(settings, meal.mealType),
    settings,
    meal.mealType,
  );
  const items = picked.map((item, idx) => {
    const grams = scaled[idx] ?? item.grams;
    const food = foodById.get(item.foodId);
    if (food) return mealItemFromFood(food, grams);
    const ratio = item.grams > 0 ? grams / item.grams : 1;
    return {
      ...item,
      grams: Math.round(grams),
      kcal: Math.round(item.kcal * ratio),
      protein: round1(item.protein * ratio),
      carbs: round1(item.carbs * ratio),
      fat: round1(item.fat * ratio),
      fiber: round1(item.fiber * ratio),
    };
  });
  return { mealType: meal.mealType, items, ...totalsOf(items) };
}

async function upgradeThreeItems(
  ctx: Ctx,
  foods: Food[],
  settings: Settings,
  week: Week | null,
  today: Today | null,
  combos: Combo[],
): Promise<{ week: Week | null; today: Today | null; combos: Combo[] }> {
  if (await kvGet(ctx, "three_items_v1")) return { week, today, combos };
  const db = ctx.db<typeof schema>();
  let combosChanged = false;
  for (const combo of combos) {
    if (!combo.isPreset) continue;
    const defName = COMBO_RENAMES[combo.name] ?? combo.name;
    const def = ALL_PRESET_COMBOS.find(([name]) => name === defName);
    const untouched = combo.items.every((i) => i.state === "normal");
    if (def && untouched) {
      const [, source, mealType, defItems] = def;
      const resolved = defItems.flatMap(([foodName, grams]) => {
        const food = foods.find((f) => f.name === foodName);
        return food ? [itemFromFood(food, grams)] : [];
      });
      if (resolved.length === defItems.length) {
        await db
          .update(schema.combos)
          .set({ name: defName, source, mealType, items: JSON.stringify(resolved) })
          .where(eq(schema.combos.id, combo.id));
        combosChanged = true;
        continue;
      }
    }
    const targetCount = combo.mealType === "snack" ? 2 : 3;
    if (combo.items.length > targetCount) {
      const trimmed = pickThree(combo.items, combo.mealType);
      await db
        .update(schema.combos)
        .set({ items: JSON.stringify(trimmed) })
        .where(eq(schema.combos.id, combo.id));
      combosChanged = true;
    }
  }
  let nextWeek = week;
  if (week) {
    const days = week.days.map((day) =>
      buildDay(day.dayLabel, sortMeals(day.meals.map((m) => trimMealToThree(m, foods, settings)))),
    );
    nextWeek = { ...week, days };
    await kvSet(ctx, "week", JSON.stringify(nextWeek));
  }
  let nextToday = today;
  if (today && today.meals.length > 0) {
    const meals = sortMeals(today.meals.map((m) => trimMealToThree(m, foods, settings)));
    nextToday = { ...today, meals };
    await kvSet(ctx, "today", JSON.stringify(nextToday));
  }
  await kvSet(ctx, "three_items_v1", "1");
  await kvSet(ctx, "rich_meals_v1", "1");
  return {
    week: nextWeek,
    today: nextToday,
    combos: combosChanged ? await loadCombos(ctx) : combos,
  };
}

/** 套餐条目对应的库内食材：先按 id，id 失效（删后重加）再按同名找。 */
function resolveComboFood(item: ComboItem, foods: Food[]): Food | undefined {
  return (
    (item.foodId !== null ? foods.find((f) => f.id === item.foodId) : undefined) ??
    foods.find((f) => f.name === item.name)
  );
}

/**
 * 套餐不可用原因（2026-12-27 用户规则）：任一在用食材（未划掉/未标
 * 买不到）已不在食材库、或未启用，整套不可用——不推荐、不生成，
 * 手动加入今日/本周也拦截；列表显示此原因。全部可用返回 null。
 */
function comboUnavailableReason(combo: Combo, foods: Food[]): string | null {
  const problems: string[] = [];
  for (const item of combo.items) {
    if (item.state !== "normal") continue;
    const food = resolveComboFood(item, foods);
    if (!food) problems.push(`${item.name}已不在食材库`);
    else if (!food.enabled) problems.push(`${item.name}未启用`);
  }
  return problems.length > 0 ? problems.join("、") : null;
}

/** Scale a combo's active items to the meal budget (统一标准).
 *  任一在用食材不存在或未启用时整套不可用，直接返回 null（见
 *  comboUnavailableReason），不再用套餐里的营养快照凑数生成。 */
function comboToMeal(combo: Combo, foods: Food[], settings: Settings): Meal | null {
  if (comboUnavailableReason(combo, foods) !== null) return null;
  const active = combo.items.filter((i) => i.state === "normal");
  // 一顿可以是单个食材（加餐苹果/鸡蛋等），也可以是几样拼的。
  if (active.length < 1) return null;
  const target = mealBudget(settings, combo.mealType);
  const baseKcal = active.reduce((a, i) => a + i.kcal, 0);
  if (baseKcal <= 0) return null;
  // Scale the whole set toward the budget inside realistic portion ranges,
  // same rules as a mixed draw, instead of one uniform multiplier.
  const scaled = scaleGrams(
    active.map((i, idx) => ({
      name: i.name,
      category: i.category,
      baseGrams: i.grams,
      kcal: i.kcal,
      protein: i.protein,
      // 用户自建多于 3 样的套餐手动加入时，末样蛋白按小份缩放。
      side:
        active.length > 3 &&
        (combo.mealType === "lunch" || combo.mealType === "dinner") &&
        idx === active.length - 1 &&
        i.category === "蛋白质",
    })),
    target,
    settings,
    combo.mealType,
    true,
  );
  const items: MealItem[] = [];
  active.forEach((item, idx) => {
    // 上面已保证每个在用食材都存在且启用，这里必然找得到。
    const food = resolveComboFood(item, foods);
    if (!food) return;
    const grams = scaled[idx] ?? item.grams;
    const ratio = grams / food.grams;
    items.push({
      foodId: food.id,
      name: food.name,
      category: food.category,
      emoji: food.emoji,
      grams,
      kcal: Math.round(food.kcal * ratio),
      protein: round1(food.protein * ratio),
      carbs: round1(food.carbs * ratio),
      fat: round1(food.fat * ratio),
      fiber: round1(food.fiber * ratio),
    });
  });
  return { mealType: combo.mealType, items, ...totalsOf(items) };
}

function comboEligible(combo: Combo, foods: Food[], settings: Settings, usage: Map<number, number>): boolean {
  const active = combo.items.filter((i) => i.state === "normal");
  if (active.length < (combo.mealType === "snack" ? 1 : 2)) return false;
  // 硬规则：任一在用食材不存在或未启用，整套不推荐/不生成。
  if (comboUnavailableReason(combo, foods) !== null) return false;
  // 避坑校验：整套推荐须是完整一餐——午晚有主食（低碳偏好除外）且只一份
  // （土豆/玉米/南瓜算主食，不与米饭叠）、有蔬菜有蛋白、豆不叠豆、
  // 无酱料/即食/代餐/蛋白粉。手动点「加入今日」不受此限，用户说了算。
  if (combo.mealType === "lunch" || combo.mealType === "dinner") {
    const staples = active.filter((i) => i.category === "主食").length;
    if (staples > 1) return false;
    if (staples === 0 && settings.preference !== "lowCarb") return false;
    if (!active.some((i) => i.category === "蔬菜" && !isFruit(i.name))) return false;
    if (!active.some((i) => i.category === "蛋白质" || i.protein >= 5)) return false;
  }
  // 豆不叠豆；豆浆是饮品位，与豆干/豆腐同餐（如馒头豆干豆浆）不算叠。
  if (active.filter((i) => isBeanish(i.name) && !i.name.includes("豆浆")).length > 1) return false;
  if (active.some((i) => isSauce(i.name) || isInstantSubstitute(i.name))) return false;
  return active.every((item) => {
    const food = resolveComboFood(item, foods);
    if (!food || !food.enabled) return false;
    if (food.preference === "dislike" || food.preference === "unavailable") return false;
    if (food.tags.some((t) => settings.excludeTags.includes(t))) return false;
    if ((usage.get(food.id) ?? 0) >= repeatCap(settings)) return false;
    return true;
  });
}

async function loadWeight(ctx: Ctx): Promise<WeightState> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.weightRecords).orderBy(asc(schema.weightRecords.date));
  const goalRows = await db.select().from(schema.weightGoal).where(eq(schema.weightGoal.id, 1));
  return {
    records: rows.map((r) => ({ id: r.id, date: r.date, weightKg: r.weightKg, note: r.note })),
    goalKg: goalRows[0]?.goalKg ?? null,
  };
}

function isRealDate(value: string): boolean {
  const [y = 0, m = 0, d = 0] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Ensure seeded library + a first week plan + today's meals exist.
 *
 * 食材库定版固定（2026-12-27 用户定）：四区 155 种为最终版。除全新安装
 * 首次种子、用户手动点「恢复默认食物库」、营养数据核查的一次性修正
 * （applyNutritionAuditV1，只改未被用户动过的旧默认数值）、以及小红书
 * 两批 18 篇缺食材的一次性补齐（applyXhsFoodsV1/V2，只补没有同名的）外，
 * 服务端不再自动增删、改名或迁移食材——用户手动添加的保留、手动
 * 删除的（包括默认食材）不会被塞回来，启用状态与三态偏好也不被改动。
 */
async function ensureState(
  ctx: Ctx,
  clientDate: string,
  weekdayIndex: number,
): Promise<{ foods: Food[]; settings: Settings; week: Week | null; today: Today | null; missing: string | null; combos: Combo[] }> {
  const seeded = await kvGet(ctx, "seeded");
  if (!seeded) {
    // 只在食材表为空时种入定版 155 种；表里已有食材（用户数据）绝不叠加。
    const existing = await loadFoods(ctx);
    if (existing.length === 0) await seedDefaults(ctx);
    await kvSet(ctx, "seeded", "1");
  }
  await applyNutritionAuditV1(ctx);
  await applyXhsFoodsV1(ctx);
  await applyXhsFoodsV2(ctx);
  const foods = await loadFoods(ctx);
  await seedPresetCombos(ctx, foods);
  await syncDefaultCombos60(ctx, foods);
  await syncRecipeCombosV1(ctx, foods);
  await syncRecipeCombosV2(ctx, foods);
  let combos = await loadCombos(ctx);
  const settings = await loadSettings(ctx);
  let week = await loadWeek(ctx);
  let missing: string | null = null;
  if (!week) {
    const generated = generateWeek(foods, settings, combos);
    if (generated.week) {
      week = generated.week;
      await kvSet(ctx, "week", JSON.stringify(week));
    } else {
      missing = generated.missing;
    }
  }
  let today = await loadToday(ctx);
  if (!today || today.date !== clientDate) {
    const dayMeals = week?.days[weekdayIndex]?.meals ?? [];
    if (dayMeals.length > 0) {
      today = { date: clientDate, meals: dayMeals };
      await kvSet(ctx, "today", JSON.stringify(today));
    } else {
      today = { date: clientDate, meals: [] };
    }
  }
  // 每餐 3 样升级（一次性）：预置套餐与已存计划原地裁剪缩放，之后
  // 新抽的餐单由 drawMeal 的 3 样结构直接生成。
  const upgraded = await upgradeThreeItems(ctx, foods, settings, week, today, combos);
  week = upgraded.week;
  today = upgraded.today;
  combos = upgraded.combos;
  return { foods, settings, week, today, missing, combos };
}

/** Keep today's meals and the week plan's today column in sync, so editing
 *  either place (home date bar, week page, draw, combos) shows in both. */
async function syncWeekDayMeal(ctx: Ctx, dayIndex: number, meal: Meal): Promise<void> {
  const week = await loadWeek(ctx);
  const day = week?.days[dayIndex];
  if (!week || !day) return;
  const meals = day.meals.some((m) => m.mealType === meal.mealType)
    ? day.meals.map((m) => (m.mealType === meal.mealType ? meal : m))
    : [...day.meals, meal];
  week.days[dayIndex] = buildDay(day.dayLabel, sortMeals(meals));
  await kvSet(ctx, "week", JSON.stringify(week));
}

async function syncWeekDayMeals(ctx: Ctx, dayIndex: number, meals: Meal[]): Promise<void> {
  const week = await loadWeek(ctx);
  const day = week?.days[dayIndex];
  if (!week || !day) return;
  week.days[dayIndex] = buildDay(day.dayLabel, sortMeals(meals));
  await kvSet(ctx, "week", JSON.stringify(week));
}

async function syncTodayMeal(ctx: Ctx, date: string, meal: Meal): Promise<void> {
  const today = await loadToday(ctx);
  if (!today || today.date !== date) return;
  const meals = today.meals.some((m) => m.mealType === meal.mealType)
    ? today.meals.map((m) => (m.mealType === meal.mealType ? meal : m))
    : [...today.meals, meal];
  await kvSet(ctx, "today", JSON.stringify({ date, meals: sortMeals(meals) }));
}

async function syncTodayMeals(ctx: Ctx, date: string, meals: Meal[]): Promise<void> {
  const today = await loadToday(ctx);
  if (!today || today.date !== date) return;
  await kvSet(ctx, "today", JSON.stringify({ date, meals: sortMeals(meals) }));
}

const MEAL_LABEL_ZH: Record<MealType, string> = {
  breakfast: "早餐",
  lunch: "午餐",
  dinner: "晚餐",
  snack: "加餐",
};

/** One serving of a library food as a meal item, optionally at other grams. */
function mealItemFromFood(food: Food, grams: number = food.grams): MealItem {
  const ratio = food.grams > 0 ? grams / food.grams : 1;
  return {
    foodId: food.id,
    name: food.name,
    category: food.category,
    emoji: food.emoji,
    grams: Math.round(grams),
    kcal: Math.round(food.kcal * ratio),
    protein: round1(food.protein * ratio),
    carbs: round1(food.carbs * ratio),
    fat: round1(food.fat * ratio),
    fiber: round1(food.fiber * ratio),
  };
}

/**
 * Append one serving of `food` to today's most suitable meal (lunch/dinner
 * first for main foods, breakfast for breakfast foods). Creates that meal
 * when today does not have it yet (e.g. a breakfast food on a two-meal day).
 * Returns the updated meals plus a user-facing message, or ok:false.
 */
function addFoodToTodayMeals(
  meals: Meal[],
  food: Food,
): { ok: boolean; meals: Meal[]; message: string } {
  const existing = meals.find((m) => m.items.some((i) => i.foodId === food.id));
  if (existing) {
    return { ok: false, meals, message: `今日${MEAL_LABEL_ZH[existing.mealType]}里已经有${food.name}了` };
  }
  const suitable = (["lunch", "dinner", "breakfast", "snack"] as MealType[]).filter((t) =>
    food.meals.includes(t),
  );
  const targetType =
    suitable.find((t) => meals.some((m) => m.mealType === t)) ?? suitable[0] ?? "lunch";
  const item = mealItemFromFood(food);
  const target = meals.find((m) => m.mealType === targetType);
  if (target && target.items.length >= 8) {
    return { ok: false, meals, message: `今日${MEAL_LABEL_ZH[targetType]}已经排满了，先换一换再加` };
  }
  const nextMeal: Meal = target
    ? { mealType: targetType, items: [...target.items, item], ...totalsOf([...target.items, item]) }
    : { mealType: targetType, items: [item], ...totalsOf([item]) };
  const next = target
    ? meals.map((m) => (m.mealType === targetType ? nextMeal : m))
    : [...meals, nextMeal];
  return {
    ok: true,
    meals: sortMeals(next),
    message: `已把${food.name}（${item.grams}g）加入今日${MEAL_LABEL_ZH[targetType]}`,
  };
}

// ---------- actions ----------
const stateResponse = z.object({
  foods: z.array(foodSchema),
  settings: settingsSchema,
  week: weekSchema.nullable(),
  today: todaySchema.nullable(),
  missing: z.string().nullable(),
  combos: z.array(comboSchema),
  recipes: z.array(recipeSchema),
  shoppingChecked: z.array(z.string()),
  weight: weightSchema,
  appearance: z.enum(["aurora", "cream", "plain"]),
  fridge: z.array(z.string()),
});

export const Actions = {
  getState: defineAction({
    description: "Loads the food library, settings, week plan and today's meals, seeding defaults and a first week plan on first open.",
    request: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weekdayIndex: z.number().int().min(0).max(6),
    }),
    response: stateResponse,
    async handler(ctx, args): Promise<z.infer<typeof stateResponse>> {
      const base = await ensureState(ctx, args.date, args.weekdayIndex);
      const raw = await kvGet(ctx, "shopping_checked");
      let shoppingChecked: string[] = [];
      if (raw) {
        try {
          const parsed: unknown = JSON.parse(raw);
          if (Array.isArray(parsed)) shoppingChecked = parsed.filter((x): x is string => typeof x === "string");
        } catch { shoppingChecked = []; }
      }
      const rawAppearance = await kvGet(ctx, "appearance");
      const appearance =
        rawAppearance === "cream" || rawAppearance === "plain" ? rawAppearance : "aurora";
      const rawFridge = await kvGet(ctx, "fridge_foods");
      let fridge: string[] = [];
      if (rawFridge) {
        try {
          const parsed: unknown = JSON.parse(rawFridge);
          if (Array.isArray(parsed)) fridge = parsed.filter((x): x is string => typeof x === "string");
        } catch { fridge = []; }
      }
      return { ...base, recipes: buildRecipes(base.foods), shoppingChecked, weight: await loadWeight(ctx), appearance, fridge };
    },
  }),

  updateSettings: defineAction({
    description: "Saves calorie goal, meals per day, excluded tags, preference and repeat cap.",
    request: settingsSchema,
    response: z.object({ settings: settingsSchema }),
    async handler(ctx, args) {
      await kvSet(ctx, "settings", JSON.stringify(args));
      ctx.invalidateQueries();
      return { settings: args };
    },
  }),

  generateWeek: defineAction({
    description: "Randomly generates a fresh one-week meal plan from the enabled food library using the given settings, and saves both.",
    request: z.object({
      settings: settingsSchema,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weekdayIndex: z.number().int().min(0).max(6),
    }),
    response: z.object({
      week: weekSchema.nullable(),
      missing: z.string().nullable(),
      warning: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const foods = await loadFoods(ctx);
      const combos = await loadCombos(ctx);
      const generated = generateWeek(foods, args.settings, combos);
      // Only persist the new settings once generation succeeds, so a failed
      // generate does not leave settings and the old menu out of sync.
      if (generated.week) {
        await kvSet(ctx, "settings", JSON.stringify(args.settings));
        await kvSet(ctx, "week", JSON.stringify(generated.week));
        const dayMeals = generated.week.days[args.weekdayIndex]?.meals ?? [];
        await kvSet(ctx, "today", JSON.stringify({ date: args.date, meals: dayMeals }));
        await kvSet(ctx, "shopping_checked", JSON.stringify([]));
      }
      ctx.invalidateQueries();
      return generated;
    },
  }),

  swapWeekMeal: defineAction({
    description: "Re-draws one meal inside the saved week plan.",
    request: z.object({
      dayIndex: z.number().int().min(0).max(6),
      mealType: mealTypeEnum,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      weekdayIndex: z.number().int().min(0).max(6).optional(),
    }),
    response: z.object({ ok: z.boolean(), missing: z.string().nullable() }),
    async handler(ctx, args) {
      const [foods, settings, week] = await Promise.all([loadFoods(ctx), loadSettings(ctx), loadWeek(ctx)]);
      if (!week) return { ok: false, missing: "还没有周计划，先生成一周。" };
      const day = week.days[args.dayIndex];
      if (!day) return { ok: false, missing: "这一天不存在。" };
      if (!day.meals.some((m) => m.mealType === args.mealType)) {
        return { ok: false, missing: "这一天还没有这餐，先生成一周或从抽一顿存入。" };
      }
      const usage = usageFromWeek(week, undefined, { dayIndex: args.dayIndex, mealType: args.mealType });
      const current = day.meals.find((m) => m.mealType === args.mealType);
      const dayUsed = new Set(day.meals.filter((m) => m.mealType !== args.mealType).flatMap((m) => m.items.map((i) => i.foodId)));
      const result = drawMeal(
        foods, settings, args.mealType, usage, [], await loadCombos(ctx),
        current ? mealSignature(current.items) : "", false, { dayUsed },
      );
      if (!result.meal) return { ok: false, missing: result.missing };
      const meals = day.meals.map((m) => (m.mealType === args.mealType ? (result.meal as Meal) : m));
      week.days[args.dayIndex] = buildDay(day.dayLabel, meals);
      await kvSet(ctx, "week", JSON.stringify(week));
      if (args.date && args.dayIndex === args.weekdayIndex) {
        await syncTodayMeal(ctx, args.date, result.meal);
      }
      ctx.invalidateQueries();
      return { ok: true, missing: null };
    },
  }),

  redrawWeekDay: defineAction({
    description: "Re-draws every meal of one day in the saved week plan.",
    request: z.object({
      dayIndex: z.number().int().min(0).max(6),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      weekdayIndex: z.number().int().min(0).max(6).optional(),
    }),
    response: z.object({ ok: z.boolean(), missing: z.string().nullable() }),
    async handler(ctx, args) {
      const [foods, settings, week] = await Promise.all([loadFoods(ctx), loadSettings(ctx), loadWeek(ctx)]);
      if (!week) return { ok: false, missing: "还没有周计划，先生成一周。" };
      const day = week.days[args.dayIndex];
      if (!day) return { ok: false, missing: "这一天不存在。" };
      const usage = usageFromWeek(week, args.dayIndex);
      const combos = await loadCombos(ctx);
      const drawn: Meal[] = [];
      const dayUsed = new Set<number>();
      for (const mealType of mealTypesFor(settings)) {
        const old = day.meals.find((m) => m.mealType === mealType);
        const result = drawMeal(foods, settings, mealType, usage, [], combos, old ? mealSignature(old.items) : "", false, { dayUsed });
        if (!result.meal) return { ok: false, missing: result.missing };
        drawn.push(result.meal);
        for (const item of result.meal.items) {
          usage.set(item.foodId, (usage.get(item.foodId) ?? 0) + 1);
          dayUsed.add(item.foodId);
        }
      }
      const extra = day.meals.filter((m) => !mealTypesFor(settings).includes(m.mealType));
      const meals = sortMeals([...drawn, ...extra]);
      week.days[args.dayIndex] = buildDay(day.dayLabel, meals);
      await kvSet(ctx, "week", JSON.stringify(week));
      if (args.date && args.dayIndex === args.weekdayIndex) {
        await syncTodayMeals(ctx, args.date, meals);
      }
      ctx.invalidateQueries();
      return { ok: true, missing: null };
    },
  }),

  swapTodayMeal: defineAction({
    description: "Re-draws one of today's meals.",
    request: z.object({
      mealType: mealTypeEnum,
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weekdayIndex: z.number().int().min(0).max(6),
    }),
    response: z.object({ ok: z.boolean(), missing: z.string().nullable() }),
    async handler(ctx, args) {
      const state = await ensureState(ctx, args.date, args.weekdayIndex);
      if (!state.today || state.today.meals.length === 0) {
        return { ok: false, missing: state.missing ?? "今日餐单还没生成，先生成一周计划。" };
      }
      const usage = usageFromWeek(state.week, args.weekdayIndex);
      for (const meal of state.today.meals) {
        if (meal.mealType === args.mealType) continue;
        for (const item of meal.items) usage.set(item.foodId, (usage.get(item.foodId) ?? 0) + 1);
      }
      const current = state.today.meals.find((m) => m.mealType === args.mealType);
      const dayUsed = new Set(state.today.meals.filter((m) => m.mealType !== args.mealType).flatMap((m) => m.items.map((i) => i.foodId)));
      const result = drawMeal(
        state.foods, state.settings, args.mealType, usage, [], state.combos,
        current ? mealSignature(current.items) : "", false, { dayUsed },
      );
      if (!result.meal) return { ok: false, missing: result.missing };
      const meals = state.today.meals.map((m) => (m.mealType === args.mealType ? (result.meal as Meal) : m));
      if (!meals.some((m) => m.mealType === args.mealType)) meals.push(result.meal);
      await kvSet(ctx, "today", JSON.stringify({ date: args.date, meals: sortMeals(meals) }));
      await syncWeekDayMeal(ctx, args.weekdayIndex, result.meal);
      ctx.invalidateQueries();
      return { ok: true, missing: null };
    },
  }),

  redrawToday: defineAction({
    description: "Re-draws all of today's meals at once; either every meal changes or none does.",
    request: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weekdayIndex: z.number().int().min(0).max(6),
    }),
    response: z.object({ ok: z.boolean(), missing: z.string().nullable() }),
    async handler(ctx, args) {
      const state = await ensureState(ctx, args.date, args.weekdayIndex);
      if (!state.today || state.today.meals.length === 0) {
        return { ok: false, missing: state.missing ?? "今日餐单还没生成，先生成一周计划。" };
      }
      const usage = usageFromWeek(state.week, args.weekdayIndex);
      const drawn: Meal[] = [];
      const dayUsed = new Set<number>();
      for (const old of sortMeals(state.today.meals)) {
        const result = drawMeal(
          state.foods, state.settings, old.mealType, usage, [], state.combos,
          mealSignature(old.items), false, { dayUsed },
        );
        if (!result.meal) return { ok: false, missing: result.missing };
        drawn.push(result.meal);
        for (const item of result.meal.items) {
          usage.set(item.foodId, (usage.get(item.foodId) ?? 0) + 1);
          dayUsed.add(item.foodId);
        }
      }
      const meals = drawn;
      await kvSet(ctx, "today", JSON.stringify({ date: args.date, meals: sortMeals(meals) }));
      await syncWeekDayMeals(ctx, args.weekdayIndex, meals);
      ctx.invalidateQueries();
      return { ok: true, missing: null };
    },
  }),

  drawMeal: defineAction({
    description: "Randomly draws one complete meal for the chosen meal type, keeping any locked foods.",
    request: z.object({
      mealType: mealTypeEnum,
      lockedFoodIds: z.array(z.number().int()).max(3).default([]),
      avoidFoodIds: z.array(z.number().int()).max(8).default([]),
    }),
    response: z.object({ meal: mealSchema.nullable(), missing: z.string().nullable(), budget: z.number() }),
    async handler(ctx, args) {
      const [foods, settings, week] = await Promise.all([loadFoods(ctx), loadSettings(ctx), loadWeek(ctx)]);
      const avoid = args.lockedFoodIds.length > 0 ? "" : mealSignature(args.avoidFoodIds.map((foodId) => ({ foodId })));
      const result = drawMeal(foods, settings, args.mealType, usageFromWeek(week), args.lockedFoodIds, await loadCombos(ctx), avoid, true);
      return { meal: result.meal, missing: result.missing, budget: mealBudget(settings, args.mealType) };
    },
  }),

  saveDrawnMeal: defineAction({
    description: "Saves a drawn meal into today or into a chosen day of the week plan.",
    request: z.object({
      meal: mealSchema,
      target: z.enum(["today", "week"]),
      dayIndex: z.number().int().min(0).max(6).default(0),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weekdayIndex: z.number().int().min(0).max(6),
    }),
    response: z.object({ ok: z.boolean(), missing: z.string().nullable() }),
    async handler(ctx, args) {
      const state = await ensureState(ctx, args.date, args.weekdayIndex);
      for (const item of args.meal.items) {
        item.category = normalizeCategory(item.category);
        if (isMiscBean(item.name) && item.category === "蛋白质") item.category = "主食";
      }
      if (args.target === "today") {
        const base = state.today?.meals ?? [];
        const meals = base.some((m) => m.mealType === args.meal.mealType)
          ? base.map((m) => (m.mealType === args.meal.mealType ? args.meal : m))
          : [...base, args.meal];
        await kvSet(ctx, "today", JSON.stringify({ date: args.date, meals: sortMeals(meals) }));
        await syncWeekDayMeal(ctx, args.weekdayIndex, args.meal);
      } else {
        if (!state.week) return { ok: false, missing: "还没有周计划，先生成一周。" };
        const day = state.week.days[args.dayIndex];
        if (!day) return { ok: false, missing: "这一天不存在。" };
        const meals = day.meals.some((m) => m.mealType === args.meal.mealType)
          ? day.meals.map((m) => (m.mealType === args.meal.mealType ? args.meal : m))
          : [...day.meals, args.meal];
        state.week.days[args.dayIndex] = buildDay(day.dayLabel, sortMeals(meals));
        await kvSet(ctx, "week", JSON.stringify(state.week));
        if (args.dayIndex === args.weekdayIndex) await syncTodayMeal(ctx, args.date, args.meal);
      }
      ctx.invalidateQueries();
      return { ok: true, missing: null };
    },
  }),

  addFood: defineAction({
    description: "Adds a custom food to the library.",
    request: z.object({
      name: z.string().trim().min(1, "先填食物名称").max(30),
      category: z.string().trim().min(1).max(20),
      emoji: z.string().trim().min(1).max(8),
      grams: z.number().positive().max(2000),
      kcal: z.number().min(0).max(3000),
      protein: z.number().min(0).max(300),
      carbs: z.number().min(0).max(300),
      fat: z.number().min(0).max(300),
      fiber: z.number().min(0).max(300).default(0),
      meals: z.array(mealTypeEnum).min(1),
      tags: z.array(z.string().max(20)).max(10),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const existing = await loadFoods(ctx);
      if (existing.some((f) => f.name.trim().toLowerCase() === args.name.trim().toLowerCase())) {
        throw new Error(`食物库里已经有「${args.name.trim()}」了，换个名字或直接用已有的`);
      }
      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.foods)
        .values({
          name: args.name,
          category: zoneCategoryOrThrow(args.category),
          emoji: args.emoji,
          grams: args.grams,
          kcal: args.kcal,
          protein: args.protein,
          carbs: args.carbs,
          fat: args.fat,
          fiber: args.fiber,
          meals: JSON.stringify(args.meals),
          tags: JSON.stringify(args.tags),
          enabled: 1,
          isDefault: 0,
        })
        .returning({ id: schema.foods.id });
      if (!inserted) throw new Error("添加失败，再试一次");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  deleteFood: defineAction({
    description: "Deletes one food from the library, including default foods.",
    request: z.object({ id: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.foods).where(eq(schema.foods.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  toggleFood: defineAction({
    description: "Enables or disables a food; disabled foods do not take part in random draws.",
    request: z.object({ id: z.number().int(), enabled: z.boolean() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.foods)
        .set({ enabled: args.enabled ? 1 : 0 })
        .where(eq(schema.foods.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  restoreDefaults: defineAction({
    description: "Restores the default food library, replacing all current foods, and regenerates the week plan and today.",
    request: z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weekdayIndex: z.number().int().min(0).max(6),
    }),
    response: z.object({ ok: z.boolean(), count: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const oldCombos = await loadCombos(ctx);
      await db.delete(schema.foods);
      await seedDefaults(ctx);
      await kvSet(ctx, "seeded", "1");
      const foods = await loadFoods(ctx);
      // Reseeded foods get fresh ids; point every combo item at the new row
      // with the same name so saved combos keep working after a restore.
      // Items whose food no longer exists keep their nutrition snapshot.
      for (const combo of oldCombos) {
        const items = combo.items.map((item) => {
          const itemName = item.name === "北豆腐" ? "老豆腐" : item.name === "南豆腐" ? "嫩豆腐" : item.name;
          const food = foods.find((f) => f.name === itemName);
          return food
            ? { ...item, name: food.name, foodId: food.id, category: food.category }
            : { ...item, name: itemName, foodId: null, category: normalizeCategory(item.category) };
        });
        await db.update(schema.combos).set({ items: JSON.stringify(items) }).where(eq(schema.combos.id, combo.id));
      }
      const settings = await loadSettings(ctx);
      const generated = generateWeek(foods, settings, await loadCombos(ctx));
      if (generated.week) {
        await kvSet(ctx, "week", JSON.stringify(generated.week));
        const dayMeals = generated.week.days[args.weekdayIndex]?.meals ?? [];
        await kvSet(ctx, "today", JSON.stringify({ date: args.date, meals: dayMeals }));
      } else {
        await kvSet(ctx, "week", "null");
        await kvSet(ctx, "today", JSON.stringify({ date: args.date, meals: [] }));
      }
      await kvSet(ctx, "shopping_checked", JSON.stringify([]));
      ctx.invalidateQueries();
      return { ok: true, count: foods.length };
    },
  }),
  setFoodPreference: defineAction({
    description: "Marks a food as love, dislike, unavailable or normal; dislike and unavailable are avoided in generation, love is weighted first.",
    request: z.object({
      id: z.number().int(),
      preference: z.enum(["normal", "love", "dislike", "unavailable"]),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.update(schema.foods).set({ preference: args.preference }).where(eq(schema.foods.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  updateFood: defineAction({
    description: "Edits one library food's name, category, per-serving nutrition (including fiber) and suitable meals.",
    request: z.object({
      id: z.number().int(),
      name: z.string().trim().min(1, "先填食物名称").max(30),
      category: z.string().trim().min(1).max(20),
      grams: z.number().positive().max(2000),
      kcal: z.number().min(0).max(3000),
      protein: z.number().min(0).max(300),
      carbs: z.number().min(0).max(300),
      fat: z.number().min(0).max(300),
      fiber: z.number().min(0).max(300).default(0),
      meals: z.array(mealTypeEnum).min(1),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const foods = await loadFoods(ctx);
      const current = foods.find((f) => f.id === args.id);
      if (!current) throw new Error("这种食物已经不存在了");
      if (
        foods.some(
          (f) => f.id !== args.id && f.name.trim().toLowerCase() === args.name.trim().toLowerCase(),
        )
      ) {
        throw new Error(`食物库里已经有「${args.name.trim()}」了，换个名字`);
      }
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.foods)
        .set({
          name: args.name,
          category: zoneCategoryOrThrow(args.category),
          emoji: current.emoji,
          grams: args.grams,
          kcal: args.kcal,
          protein: args.protein,
          carbs: args.carbs,
          fat: args.fat,
          fiber: args.fiber,
          meals: JSON.stringify(args.meals),
        })
        .where(eq(schema.foods.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  addFoodToToday: defineAction({
    description: "Adds one serving of a library food into today's most suitable meal and syncs the week plan.",
    request: z.object({
      foodId: z.number().int(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weekdayIndex: z.number().int().min(0).max(6),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const state = await ensureState(ctx, args.date, args.weekdayIndex);
      const food = state.foods.find((f) => f.id === args.foodId);
      if (!food) return { ok: false, message: "这种食物已经不存在了" };
      const result = addFoodToTodayMeals(state.today?.meals ?? [], food);
      if (!result.ok) return { ok: false, message: result.message };
      await kvSet(ctx, "today", JSON.stringify({ date: args.date, meals: result.meals }));
      await syncWeekDayMeals(ctx, args.weekdayIndex, result.meals);
      ctx.invalidateQueries();
      return { ok: true, message: result.message };
    },
  }),

  replaceFoodInToday: defineAction({
    description: "Swaps a food in today's meals for a same-category alternative at the same grams; if the original is not in today yet, adds the alternative to today instead.",
    request: z.object({
      fromFoodId: z.number().int(),
      toFoodId: z.number().int(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weekdayIndex: z.number().int().min(0).max(6),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const state = await ensureState(ctx, args.date, args.weekdayIndex);
      const from = state.foods.find((f) => f.id === args.fromFoodId);
      const to = state.foods.find((f) => f.id === args.toFoodId);
      if (!from || !to) return { ok: false, message: "这种食物已经不存在了" };
      const meals = state.today?.meals ?? [];
      const host = meals.find((m) => m.items.some((i) => i.foodId === from.id));
      if (!host) {
        const result = addFoodToTodayMeals(meals, to);
        if (!result.ok) return { ok: false, message: result.message };
        await kvSet(ctx, "today", JSON.stringify({ date: args.date, meals: result.meals }));
        await syncWeekDayMeals(ctx, args.weekdayIndex, result.meals);
        ctx.invalidateQueries();
        return { ok: true, message: `今日还没有${from.name}，${result.message}` };
      }
      if (host.items.some((i) => i.foodId === to.id)) {
        return { ok: false, message: `今日${MEAL_LABEL_ZH[host.mealType]}里已经有${to.name}了` };
      }
      const items = host.items.map((i) => (i.foodId === from.id ? mealItemFromFood(to, i.grams) : i));
      const nextMeal: Meal = { mealType: host.mealType, items, ...totalsOf(items) };
      const next = meals.map((m) => (m.mealType === host.mealType ? nextMeal : m));
      await kvSet(ctx, "today", JSON.stringify({ date: args.date, meals: sortMeals(next) }));
      await syncWeekDayMeals(ctx, args.weekdayIndex, next);
      ctx.invalidateQueries();
      return { ok: true, message: `今日${MEAL_LABEL_ZH[host.mealType]}的${from.name}已换成${to.name}` };
    },
  }),

  addFoodToCombo: defineAction({
    description: "Adds one serving of a library food into an existing saved combo (套餐).",
    request: z.object({
      foodId: z.number().int(),
      comboId: z.number().int(),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const foods = await loadFoods(ctx);
      const food = foods.find((f) => f.id === args.foodId);
      if (!food) return { ok: false, message: "这种食物已经不存在了" };
      const combos = await loadCombos(ctx);
      const combo = combos.find((c) => c.id === args.comboId);
      if (!combo) return { ok: false, message: "这套套餐不存在了" };
      if (combo.items.some((i) => i.foodId === food.id)) {
        return { ok: false, message: `「${combo.name}」里已经有${food.name}了` };
      }
      if (combo.items.length >= 12) {
        return { ok: false, message: `「${combo.name}」已经排满了` };
      }
      const items = [...combo.items, itemFromFood(food, food.grams)];
      const db = ctx.db<typeof schema>();
      await db.update(schema.combos).set({ items: JSON.stringify(items) }).where(eq(schema.combos.id, combo.id));
      ctx.invalidateQueries();
      return { ok: true, message: `已把${food.name}加入套餐「${combo.name}」` };
    },
  }),

  parseComboText: defineAction({
    description: "Parses pasted recipe text like 糙米饭120g+香煎鸡胸100g+西兰花200g into matched combo draft items.",
    request: z.object({ text: z.string().trim().min(1).max(2000) }),
    response: z.object({ items: z.array(comboItemSchema), unmatched: z.array(z.string()) }),
    async handler(ctx, args) {
      const foods = await loadFoods(ctx);
      const aliases: Record<string, string> = {
        "香煎鸡胸": "鸡胸肉", "煎鸡胸": "鸡胸肉", "鸡胸": "鸡胸肉", "西红柿": "番茄",
        "小番茄": "圣女果", "水煮蛋": "鸡蛋", "蒸鸡蛋": "鸡蛋", "煎蛋": "鸡蛋",
        "白灼虾": "虾仁", "煎虾仁": "虾仁", "清蒸鲈鱼": "鲈鱼", "蒸鲈鱼": "鲈鱼",
        "卤牛肉": "瘦牛肉", "煎牛肉": "瘦牛肉", "牛排": "瘦牛肉", "鸡腿": "鸡腿肉（去皮）",
        "蒸红薯": "红薯", "番薯": "红薯", "蒸土豆": "土豆", "煮玉米": "玉米",
        "蒸玉米": "玉米", "杂粮饭": "藜麦饭", "燕麦片": "燕麦片（干）", "燕麦": "燕麦片（干）",
        "纯牛奶": "牛奶", "酸奶": "无糖酸奶", "豆浆": "豆浆（无糖）",
        "菜心": "油菜", "青菜": "油菜",
        "香菇": "菌菇（香菇鲜）", "蘑菇": "菌菇（香菇鲜）", "豆腐": "老豆腐", "北豆腐": "老豆腐", "南豆腐": "嫩豆腐", "木棉豆腐": "老豆腐",
      };
      // Split on + , 、 ; and newlines, and also on whitespace between items
      // ("糙米饭120 鸡胸肉100 西兰花200" or "糙米饭 120g 鸡胸肉 100g").
      const rawParts = args.text.split(/[+＋,，、;；\n]/).map((t) => t.trim()).filter(Boolean);
      const parts: string[] = [];
      for (const raw of rawParts) {
        const tokens = raw.split(/\s+/).filter(Boolean);
        let current = "";
        for (const token of tokens) {
          const isAmount = /^\d+(?:\.\d+)?\s*(?:g|克|ml|毫升|个|只|根|片|杯|瓶|碗|把)?$/i.test(token);
          if (isAmount && current) {
            current += token;
          } else if (current && /\d/.test(current)) {
            parts.push(current);
            current = token;
          } else {
            current = current ? `${current}${token}` : token;
          }
        }
        if (current) parts.push(current);
      }
      const items: ComboItem[] = [];
      const unmatched: string[] = [];
      const pushItem = (item: ComboItem) => {
        const grams = Math.min(2000, Math.max(1, Math.round(item.grams)));
        const existing = items.find(
          (i) => (item.foodId !== null && i.foodId === item.foodId) || (item.foodId === null && i.foodId === null && i.name === item.name),
        );
        if (existing) {
          const food = existing.foodId !== null ? foods.find((f) => f.id === existing.foodId) : undefined;
          const totalGrams = Math.min(2000, existing.grams + grams);
          if (food) Object.assign(existing, itemFromFood(food, totalGrams));
          else existing.grams = totalGrams;
          return;
        }
        if (items.length >= 12) {
          unmatched.push(item.name);
          return;
        }
        items.push({ ...item, grams });
      };
      for (const part of parts) {
        const gramMatch = part.match(/(\d+(?:\.\d+)?)\s*(?:g|克|ml|毫升)/i);
        const countMatch = part.match(/(\d+(?:\.\d+)?)\s*(?:个|只|根|片|杯|瓶|碗|把)/);
        const bareMatch = !gramMatch && !countMatch ? part.match(/(\d+(?:\.\d+)?)\s*$/) : null;
        const namePart = part
          .replace(/\d+(?:\.\d+)?\s*(?:g|克|ml|毫升|个|只|根|片|杯|瓶|碗|把)?/gi, "")
          .replace(/^[^\u4e00-\u9fa5a-zA-Z]+|[^\u4e00-\u9fa5a-zA-Z]+$/g, "")
          .trim();
        if (!namePart) {
          unmatched.push(part);
          continue;
        }
        let food = foods.find((f) => f.name === namePart);
        if (!food && aliases[namePart]) food = foods.find((f) => f.name === aliases[namePart]);
        if (!food) {
          const aliasKey = Object.keys(aliases).sort((a, b) => b.length - a.length).find((k) => namePart.includes(k));
          if (aliasKey) food = foods.find((f) => f.name === aliases[aliasKey]);
        }
        if (!food) {
          food = foods
            .filter((f) => namePart.includes(f.name) || f.name.includes(namePart))
            .sort((a, b) => b.name.length - a.name.length)[0];
        }
        if (!food) {
          unmatched.push(part);
          pushItem({
            foodId: null, name: namePart, category: "未匹配",
            grams: gramMatch ? Number(gramMatch[1]) : bareMatch ? Number(bareMatch[1]) : 100,
            kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, state: "normal",
          });
          continue;
        }
        let grams = food.grams;
        if (gramMatch) grams = Number(gramMatch[1]);
        else if (countMatch) {
          const n = Number(countMatch[1]);
          grams = food.name === "鸡蛋" ? n * 50 : food.name === "玉米" ? n * 150 : n * food.grams;
        } else if (bareMatch) {
          grams = Number(bareMatch[1]);
        }
        if (!(grams > 0)) grams = food.grams;
        pushItem(itemFromFood(food, Math.min(2000, grams)));
      }
      return { items, unmatched };
    },
  }),

  saveCombo: defineAction({
    description: "Creates or updates a saved combo (套餐) with its items and per-item states.",
    request: z.object({
      id: z.number().int().nullable().default(null),
      name: z.string().trim().min(1).max(40),
      source: z.string().trim().min(1).max(20),
      mealType: mealTypeEnum,
      items: z.array(comboItemSchema).min(1).max(12),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const items = args.items.map((i) => {
        const category = normalizeCategory(i.category);
        return { ...i, category: isMiscBean(i.name) && category === "蛋白质" ? "主食" : category };
      });
      if (args.id !== null) {
        await db.update(schema.combos)
          .set({ name: args.name, source: args.source, mealType: args.mealType, items: JSON.stringify(items) })
          .where(eq(schema.combos.id, args.id));
        ctx.invalidateQueries();
        return { id: args.id };
      }
      const [inserted] = await db.insert(schema.combos).values({
        name: args.name, source: args.source, mealType: args.mealType,
        items: JSON.stringify(items), isPreset: 0,
      }).returning({ id: schema.combos.id });
      if (!inserted) throw new Error("保存套餐失败，再试一次");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  deleteCombo: defineAction({
    description: "Deletes one saved combo.",
    request: z.object({ id: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.combos).where(eq(schema.combos.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  applyCombo: defineAction({
    description: "Scales a whole combo to the user's meal calorie budget and puts it into today or a chosen week day.",
    request: z.object({
      id: z.number().int(),
      target: z.enum(["today", "week"]),
      dayIndex: z.number().int().min(0).max(6).default(0),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weekdayIndex: z.number().int().min(0).max(6),
    }),
    response: z.object({ ok: z.boolean(), missing: z.string().nullable(), kcal: z.number() }),
    async handler(ctx, args) {
      const state = await ensureState(ctx, args.date, args.weekdayIndex);
      const combo = state.combos.find((c) => c.id === args.id);
      if (!combo) return { ok: false, missing: "这套套餐不存在了。", kcal: 0 };
      const unavailable = comboUnavailableReason(combo, state.foods);
      if (unavailable !== null) {
        return {
          ok: false,
          missing: `这套暂不可用：${unavailable}。先在食材库启用，或把这样食材替换/划掉。`,
          kcal: 0,
        };
      }
      const meal = comboToMeal(combo, state.foods, state.settings);
      if (!meal) return { ok: false, missing: "套餐里可用食材太少，先恢复几样再加入。", kcal: 0 };
      if (args.target === "today") {
        const base = state.today?.meals ?? [];
        const meals = base.some((m) => m.mealType === meal.mealType)
          ? base.map((m) => (m.mealType === meal.mealType ? meal : m))
          : [...base, meal];
        await kvSet(ctx, "today", JSON.stringify({ date: args.date, meals: sortMeals(meals) }));
        await syncWeekDayMeal(ctx, args.weekdayIndex, meal);
      } else {
        if (!state.week) return { ok: false, missing: "还没有周计划，先生成一周。", kcal: 0 };
        const day = state.week.days[args.dayIndex];
        if (!day) return { ok: false, missing: "这一天不存在。", kcal: 0 };
        const meals = day.meals.some((m) => m.mealType === meal.mealType)
          ? day.meals.map((m) => (m.mealType === meal.mealType ? meal : m))
          : [...day.meals, meal];
        state.week.days[args.dayIndex] = buildDay(day.dayLabel, sortMeals(meals));
        await kvSet(ctx, "week", JSON.stringify(state.week));
        if (args.dayIndex === args.weekdayIndex) await syncTodayMeal(ctx, args.date, meal);
      }
      ctx.invalidateQueries();
      return { ok: true, missing: null, kcal: meal.kcal };
    },
  }),

  applyRecipe: defineAction({
    description: "Puts a recipe dish plus its staple into today or a chosen week day, scaled to the meal calorie budget; blocked when any ingredient is missing or disabled.",
    request: z.object({
      recipeId: z.string().min(1).max(20),
      target: z.enum(["today", "week"]),
      dayIndex: z.number().int().min(0).max(6).default(0),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weekdayIndex: z.number().int().min(0).max(6),
    }),
    response: z.object({ ok: z.boolean(), missing: z.string().nullable(), kcal: z.number() }),
    async handler(ctx, args) {
      const def = RECIPES.find((d) => d[0] === args.recipeId);
      if (!def) return { ok: false, missing: "这道食谱不存在了。", kcal: 0 };
      const state = await ensureState(ctx, args.date, args.weekdayIndex);
      const items = recipeComboItems(def, state.foods);
      const unavailable = recipeUnavailableReason(items, state.foods);
      if (unavailable !== null) {
        return { ok: false, missing: `这道暂不推荐：${unavailable}。先在食材库启用再加入。`, kcal: 0 };
      }
      const pseudo: Combo = {
        id: 0, name: def[1], source: "食谱", mealType: def[2], items, isPreset: false,
        ...comboTotals(items),
      };
      const meal = comboToMeal(pseudo, state.foods, state.settings);
      if (!meal) return { ok: false, missing: "这道食谱可用食材太少，先启用几样再加入。", kcal: 0 };
      if (args.target === "today") {
        const base = state.today?.meals ?? [];
        const meals = base.some((m) => m.mealType === meal.mealType)
          ? base.map((m) => (m.mealType === meal.mealType ? meal : m))
          : [...base, meal];
        await kvSet(ctx, "today", JSON.stringify({ date: args.date, meals: sortMeals(meals) }));
        await syncWeekDayMeal(ctx, args.weekdayIndex, meal);
      } else {
        if (!state.week) return { ok: false, missing: "还没有周计划，先生成一周。", kcal: 0 };
        const day = state.week.days[args.dayIndex];
        if (!day) return { ok: false, missing: "这一天不存在。", kcal: 0 };
        const meals = day.meals.some((m) => m.mealType === meal.mealType)
          ? day.meals.map((m) => (m.mealType === meal.mealType ? meal : m))
          : [...day.meals, meal];
        state.week.days[args.dayIndex] = buildDay(day.dayLabel, sortMeals(meals));
        await kvSet(ctx, "week", JSON.stringify(state.week));
        if (args.dayIndex === args.weekdayIndex) await syncTodayMeal(ctx, args.date, meal);
      }
      ctx.invalidateQueries();
      return { ok: true, missing: null, kcal: meal.kcal };
    },
  }),

  favoriteRecipe: defineAction({
    description: "Saves a recipe dish plus its staple into 我的套餐 as a personal combo that can be trimmed, swapped and drawn; blocked when any ingredient is missing or disabled.",
    request: z.object({ recipeId: z.string().min(1).max(20) }),
    response: z.object({ ok: z.boolean(), exists: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const def = RECIPES.find((d) => d[0] === args.recipeId);
      if (!def) return { ok: false, exists: false, message: "这道食谱不存在了" };
      const foods = await loadFoods(ctx);
      const items = recipeComboItems(def, foods);
      const unavailable = recipeUnavailableReason(items, foods);
      if (unavailable !== null) {
        return { ok: false, exists: false, message: `这道暂不推荐：${unavailable}，先在食材库启用` };
      }
      const combos = await loadCombos(ctx);
      const existing = combos.find(
        (c) => c.name === def[1] && c.mealType === def[2] && c.source === "食谱收藏",
      );
      if (existing) return { ok: true, exists: true, message: `「${def[1]}」已在我的套餐里` };
      const db = ctx.db<typeof schema>();
      await db.insert(schema.combos).values({
        name: def[1], source: "食谱收藏", mealType: def[2],
        items: JSON.stringify(items), isPreset: 0,
      });
      ctx.invalidateQueries();
      return { ok: true, exists: false, message: `已收藏「${def[1]}」到我的套餐，可划掉替换混搭` };
    },
  }),

  splitComboToPool: defineAction({
    description: "Adds a combo's matched foods into the personal pool: enables them in the food library.",
    request: z.object({ id: z.number().int() }),
    response: z.object({ ok: z.boolean(), count: z.number() }),
    async handler(ctx, args) {
      const combos = await loadCombos(ctx);
      const combo = combos.find((c) => c.id === args.id);
      if (!combo) return { ok: false, count: 0 };
      const db = ctx.db<typeof schema>();
      const foods = await loadFoods(ctx);
      let count = 0;
      for (const item of combo.items) {
        if (item.foodId === null || item.state !== "normal") continue;
        if (!foods.some((f) => f.id === item.foodId)) continue;
        await db.update(schema.foods).set({ enabled: 1 }).where(eq(schema.foods.id, item.foodId));
        count++;
      }
      ctx.invalidateQueries();
      return { ok: true, count };
    },
  }),

  setShoppingChecked: defineAction({
    description: "Saves which shopping-list foods are already bought.",
    request: z.object({ checked: z.array(z.string().max(40)).max(200) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await kvSet(ctx, "shopping_checked", JSON.stringify(args.checked));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveWeightRecord: defineAction({
    description: "Adds or edits a body-weight record for one date; reports a conflict instead of overwriting when that date already has a record and overwrite is false.",
    request: z.object({
      id: z.number().int().nullable(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weightKg: z.number().min(20).max(300),
      note: z.string().trim().max(60),
      overwrite: z.boolean(),
      today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
    response: z.object({
      ok: z.boolean(),
      id: z.number().nullable(),
      overwritten: z.boolean(),
      conflictWeightKg: z.number().nullable(),
      message: z.string().nullable(),
    }),
    async handler(ctx, args) {
      if (!isRealDate(args.date)) {
        return { ok: false, id: null, overwritten: false, conflictWeightKg: null, message: "这个日期不对，重新选一下" };
      }
      const limit =
        args.today && isRealDate(args.today)
          ? args.today
          : new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
      if (args.date > limit) {
        return { ok: false, id: null, overwritten: false, conflictWeightKg: null, message: "不能记录未来的体重" };
      }
      const weightKg = Math.round(args.weightKg * 10) / 10;
      const db = ctx.db<typeof schema>();
      const sameDay = await db.select().from(schema.weightRecords).where(eq(schema.weightRecords.date, args.date));
      const conflict = sameDay.find((r) => r.id !== args.id);
      if (conflict && !args.overwrite) {
        return { ok: false, id: null, overwritten: false, conflictWeightKg: conflict.weightKg, message: "这一天已经有一条记录" };
      }
      if (conflict && args.overwrite) {
        await db.delete(schema.weightRecords).where(eq(schema.weightRecords.id, conflict.id));
      }
      if (args.id !== null) {
        const existing = await db.select().from(schema.weightRecords).where(eq(schema.weightRecords.id, args.id));
        if (existing.length === 0) {
          return { ok: false, id: null, overwritten: false, conflictWeightKg: null, message: "这条记录已经不存在了" };
        }
        await db.update(schema.weightRecords)
          .set({ date: args.date, weightKg, note: args.note })
          .where(eq(schema.weightRecords.id, args.id));
        ctx.invalidateQueries();
        return { ok: true, id: args.id, overwritten: Boolean(conflict), conflictWeightKg: null, message: null };
      }
      const inserted = await db.insert(schema.weightRecords)
        .values({ date: args.date, weightKg, note: args.note })
        .returning({ id: schema.weightRecords.id });
      ctx.invalidateQueries();
      return { ok: true, id: inserted[0]?.id ?? null, overwritten: Boolean(conflict), conflictWeightKg: null, message: null };
    },
  }),

  deleteWeightRecord: defineAction({
    description: "Deletes one body-weight record by id.",
    request: z.object({ id: z.number().int() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.weightRecords).where(eq(schema.weightRecords.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setAppearance: defineAction({
    description: "Saves the appearance theme: aurora, cream or plain.",
    request: z.object({ appearance: z.enum(["aurora", "cream", "plain"]) }),
    response: z.object({ appearance: z.enum(["aurora", "cream", "plain"]) }),
    async handler(ctx, args) {
      await kvSet(ctx, "appearance", args.appearance);
      ctx.invalidateQueries();
      return { appearance: args.appearance };
    },
  }),

  setFridge: defineAction({
    description: "Saves the fridge ingredient names the user checked or typed, used for fridge recipe recommendations.",
    request: z.object({ names: z.array(z.string().trim().min(1).max(30)).max(200) }),
    response: z.object({ fridge: z.array(z.string()) }),
    async handler(ctx, args) {
      const fridge = [...new Set(args.names)];
      await kvSet(ctx, "fridge_foods", JSON.stringify(fridge));
      ctx.invalidateQueries();
      return { fridge };
    },
  }),

  setWeightGoal: defineAction({
    description: "Sets or clears the target body weight in kilograms.",
    request: z.object({ goalKg: z.number().min(20).max(300).nullable() }),
    response: z.object({ ok: z.boolean(), goalKg: z.number().nullable() }),
    async handler(ctx, args) {
      const goalKg = args.goalKg === null ? null : Math.round(args.goalKg * 10) / 10;
      const db = ctx.db<typeof schema>();
      const existing = await db.select().from(schema.weightGoal).where(eq(schema.weightGoal.id, 1));
      if (existing.length > 0) {
        await db.update(schema.weightGoal).set({ goalKg, updatedAt: new Date() }).where(eq(schema.weightGoal.id, 1));
      } else {
        await db.insert(schema.weightGoal).values({ id: 1, goalKg });
      }
      ctx.invalidateQueries();
      return { ok: true, goalKg };
    },
  }),

} satisfies ActionsModule;
