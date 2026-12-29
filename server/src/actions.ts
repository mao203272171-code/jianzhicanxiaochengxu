import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { asc, eq, inArray } from "drizzle-orm";
import * as schema from "./schema";

// ---------- shared shapes ----------
const mealTypeEnum = z.enum(["breakfast", "lunch", "dinner", "snack"]);
type MealType = z.infer<typeof mealTypeEnum>;

const mealItemSchema = z.object({
  foodId: z.number(),
  name: z.string().trim().min(1).max(30),
  // 原菜名与具体量（煮鸡蛋 / 1个）：与我的套餐逐字一致显示，
  // 不简化成光食材名（2026-12-28 用户定）。
  label: z.string().trim().min(1).max(30).optional(),
  qty: z.string().trim().min(1).max(12).optional(),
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
  // 从套餐库抽/加入的餐单带套餐名，客户端按套餐显示三种菜名；
  // 旧餐单与手动拼的餐单无此字段。
  comboName: z.string().max(60).optional(),
  // 引用的我的套餐 id：套餐改名/改量/改餐次后靠 id 对回去同步，
  // 套餐删了靠 id 认出旧餐单重新安排（2026-12-28 用户定硬规则）。
  comboId: z.number().int().positive().optional(),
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
  // 识别/上传时这道菜的原名（如凉拌鸡丝、清炒绿豆芽、去皮鸡腿）：
  // name 是匹配到的食材库食材，label 保留客户写的菜名，显示与
  // 自动配图都按 label，不把菜名改成光食材名。
  label: z.string().trim().min(1).max(30).optional(),
  // 原文写的具体量（1根 / 1个 / 半个）：显示时跟在菜名后，
  // 所有联动处与我的套餐逐字一致；没写个数时按克数显示。
  qty: z.string().trim().min(1).max(12).optional(),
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
  // 对应系统食谱 id（成品图用）：只导入套餐、没导入食谱时，
  // 套餐列表仍能显示这道菜的实物图；自建套餐无对应为 null。
  imageRecipeId: z.string().nullable(),
  // 自动配图（2026-12-28 用户定：根据食物配图）：客户套餐没有
  // 对应食谱时，按食材/菜名从食谱成品图与早餐加餐实拍图里匹配
  // 最接近的一张。"recipe:<id>" 或 "combo:<餐次>:<图名>"。
  autoImageKey: z.string().nullable(),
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

// 定版固定（2026-12-27 用户定）：以下四区 165 种为食材库最终版（原 99 种
// + 小红书第一批 9 篇补入 39 种 + 第二批 9 篇补入 17 种 + 第三批 20 篇补入 10 种），不再自动增删迁移；只在全新安装首次种子、
// 用户手动恢复默认时整表写入，存量库由 applyXhsFoodsV1/V2/V3 一次性补齐缺的。
// 165 种默认食材：营养按 ~/workspace/goals/goal-13/files/nutrition-research.md
// 的每100g数值（《中国食物成分表》第6版代表值与USDA交叉核对）折算到常用份量，
// 为估算。只分四区、区内按截图细分：主食23（米饭/薯芋/玉米/面条/面点/杂豆/魔芋）/
// 蛋白质55（禽畜肉/鱼类/虾贝/蛋奶/豆制品/水煮豆）/ 蔬菜76（叶菜/瓜类/茄果/花叶菜/
// 根茎/鲜菌/豆菜/水果）/ 坚果11（含橄榄油、枸杞、白芝麻）。鹰嘴豆/红豆/绿豆按主食杂豆，毛豆/黑豆/扁豆按蛋白质水煮豆。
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
    ["火腿肠", "🌭", 60, 127, 8.4, 6.0, 6.0, LD, ["猪肉"], 0.0],
    ["香肠", "🌭", 50, 149, 7.0, 2.0, 13.0, LD, ["猪肉"], 0.0],
    ["虾皮", "🦐", 10, 15, 3.1, 0.5, 0.2, LD, ["海鲜"], 0.0],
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
    ["韭菜花", "🌿", 150, 57, 4.7, 10.4, 0.6, LD, [], 3.5],
    ["蒜苗", "🌿", 100, 37, 2.2, 6.7, 0.4, LD, [], 1.9],
    ["泡椒", "🌶️", 30, 8, 0.3, 1.5, 0.1, LD, [], 0.5],
    ["香菜", "🌿", 50, 16, 1.1, 1.8, 0.3, LD, [], 0.6],
    ["玉米笋", "🌽", 150, 39, 3.9, 5.9, 0.3, LD, [], 3.0],
    ["菠萝", "🍍", 150, 75, 0.8, 19.5, 0.2, BL, [], 2.1],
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
    ["白芝麻", "✨", 10, 57, 1.7, 2.3, 5.0, BS, ["坚果"], 1.2],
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

/** 2026-12-27 小红书第三批 20 篇补入的 10 种食材名：
 * 存量库一次性补齐缺的（applyXhsFoodsV3），之后用户删了不再塞回。 */
const XHS3_FOOD_NAMES = new Set([
  "火腿肠", "香肠", "虾皮",
  "韭菜花", "蒜苗", "泡椒", "香菜", "玉米笋", "菠萝",
  "白芝麻",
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

// 食材索引缓存：同一份 foods 数组在整周生成里被反复查（套餐池几百套），
// 按数组身份缓存 id/名字索引，避免每套都线性扫 165 种食材。
const foodIndexCache = new WeakMap<Food[], { byId: Map<number, Food>; byName: Map<string, Food> }>();
function foodIndex(foods: Food[]): { byId: Map<number, Food>; byName: Map<string, Food> } {
  let index = foodIndexCache.get(foods);
  if (!index) {
    index = {
      byId: new Map(foods.map((f) => [f.id, f])),
      byName: new Map(foods.map((f) => [f.name, f])),
    };
    foodIndexCache.set(foods, index);
  }
  return index;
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

/** 一次性补齐小红书第三批 20 篇缺的 10 种食材：同 V1/V2 规则，
 * 只插入没有同名的，置标记后删了不再塞回。 */
async function applyXhsFoodsV3(ctx: Ctx): Promise<void> {
  if (await kvGet(ctx, "xhs_foods_v3")) return;
  const existing = await loadFoods(ctx);
  const existingNames = new Set(existing.map((f) => f.name));
  const values = Object.entries(DEFAULT_FOODS).flatMap(([category, list]) =>
    list
      .filter(([name]) => XHS3_FOOD_NAMES.has(name) && !existingNames.has(name))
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
  await kvSet(ctx, "xhs_foods_v3", "1");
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
 * (30% of meal calories from protein, mirroring the client target).
 * 早餐按减脂公式蛋白 15–25g，下限 18g，不按热量预算硬抬。 */
function proteinFloor(targetKcal: number, mealType?: MealType): number {
  if (mealType === "breakfast") return 18;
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
    // 套餐原克数是配比基准：下限不高于原克数（80g 胡萝卜不被抬到 112g）；
    // 上限蔬菜最多放大 1.3 倍、其余 1.5 倍，热量宁可略低于目标，
    // 也不把一盘菜的蔬菜撑到 250g 一样。
    lo = Math.min(lo, Math.max(baseGrams * 0.6, lo * 0.5));
    hi = Math.min(hi, Math.max(baseGrams, baseGrams * (category === "蔬菜" ? 1.3 : 1.5)));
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
    const floor = proteinFloor(targetKcal, mealType);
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

/**
 * 搭配模式打分（2026-12-27 用户核实：科学搭配/余量优先必须真联动
 * 一周生成）。此前套餐抽取只按热量贴合 + 余量复用 -0.03/样打分，
 * 科学轮换（纤维/深色蔬菜/鱼虾/红肉/蛋白来源/食材多样性）只在
 * 食材拼凑兜底里，套餐库全拼后根本走不到；余量复用权重又被热量
 * 偏差与随机抖动淹没，且同日不重复惩罚把「下一顿先用掉」挡住，
 * 候选还先随机抽 80 套、能复用的套餐可能压根没被评估。
 * 现在两种模式共用同一套打分：热量/蛋白/纤维底线都守；
 * 科学搭配按营养轮换（新蛋白来源、鱼虾补够、深色蔬菜、新食材
 * 加分，已用食材扣分）；余量优先按已买食材复用加分（易坏的
 * 蔬果肉蛋奶更多，上一顿/昨天用过的权重最高，下一顿/第二天
 * 优先排），新开一种食材扣分。usage 是本周已用次数，
 * recentWeights 是最近几顿的衰减权重（上一顿 1，往前逐顿减半）。
 */
interface UsageStats {
  fishCount: number;
  redCount: number;
  classes: Set<string>;
  vegCount: number;
  darkVegCount: number;
}

function usageStatsOf(foods: Food[], usage: Map<number, number>): UsageStats {
  const stats: UsageStats = { fishCount: 0, redCount: 0, classes: new Set(), vegCount: 0, darkVegCount: 0 };
  for (const [id, count] of usage) {
    const food = foods.find((f) => f.id === id);
    if (!food) continue;
    if (isFishOrShrimp(food.name, food.tags)) stats.fishCount += count;
    if (isRedMeat(food.name, food.tags)) stats.redCount += count;
    const cls = proteinClass(food.name, food.tags);
    if (cls) stats.classes.add(cls);
    if (food.category === "蔬菜" && !isFruit(food.name)) {
      stats.vegCount += count;
      if (isDarkVeg(food.name)) stats.darkVegCount += count;
    }
  }
  return stats;
}

function comboScore(
  items: { foodId: number; name: string; category: string }[],
  totals: { kcal: number; protein: number; carbs: number; fat: number; fiber: number },
  foods: Food[],
  settings: Settings,
  mealType: MealType,
  usage: Map<number, number>,
  stats: UsageStats,
  recentWeights: Map<number, number>,
  dayUsed: Set<number> | undefined,
): number {
  const target = mealBudget(settings, mealType);
  const science = settings.pairingMode === "science";
  // 热量贴合：低于预算罚得比超预算重（此前封顶计分 + 余量复用加分
  // 把热量信号淹没，1600 目标一周只排到日均约 1160）。克数仍只在
  // 211 正常份量上限内补，靠选更贴合的套餐贴近目标，不放大凑热量。
  const underRatio = Math.max(0, (target - totals.kcal) / target);
  const overRatio = Math.max(0, (totals.kcal - target) / target);
  let score = underRatio * 1.5 + overRatio * 0.9;
  if (mealType !== "snack") {
    const floor = proteinFloor(target, mealType);
    if (totals.protein < floor) score += ((floor - totals.protein) / floor) * 1.2;
    // 蛋白叠过量（千张+火腿+补虾仁这类）也不科学，超下限 1.6 倍扣分。
    if (totals.protein > floor * 1.6) score += ((totals.protein - floor * 1.6) / floor) * 0.5;
    const fiberTarget = mealType === "breakfast" ? 6 : 8;
    if (totals.fiber < fiberTarget) {
      score += ((fiberTarget - totals.fiber) / fiberTarget) * (science ? 0.5 : 0.35);
    }
    const fatRatio = totals.kcal > 0 ? (totals.fat * 9) / totals.kcal : 0;
    if (fatRatio > 0.35) score += (fatRatio - 0.35) * 1.5;
    if (items.some((i) => i.name === "白米饭")) score += 0.025;
  }
  if (settings.preference === "highProtein" && totals.kcal > 0) {
    score += Math.max(0, 0.35 - (totals.protein * 4) / totals.kcal) * 1.2;
  }
  if (settings.preference === "lowCarb" && totals.kcal > 0) {
    score += Math.max(0, (totals.carbs * 4) / totals.kcal - 0.3) * 1.2;
  }
  // 营养轮换：深色蔬菜、鱼虾每周 2 次、红肉控频、蛋白来源凑够 5 类。
  // 科学搭配权重全开；余量优先保留底线权重，不冲掉复用优先。
  const vegItems = items.filter((i) => i.category === "蔬菜" && !isFruit(i.name));
  if (mealType === "lunch" || mealType === "dinner") {
    if (vegItems.length === 0) score += 0.04;
    else if (!vegItems.some((i) => isDarkVeg(i.name))) score += science ? 0.06 : 0.03;
    else if (stats.vegCount === 0 || stats.darkVegCount / Math.max(1, stats.vegCount) < 0.5) {
      score -= science ? 0.05 : 0.02;
    }
  }
  const byName = foodIndex(foods).byName;
  const tagsOf = (name: string) => byName.get(name)?.tags ?? [];
  if (stats.fishCount < 2 && items.some((i) => isFishOrShrimp(i.name, tagsOf(i.name)))) {
    score -= science ? 0.09 : 0.04;
  }
  if (stats.redCount >= 4 && items.some((i) => isRedMeat(i.name, tagsOf(i.name)))) {
    score += science ? 0.1 : 0.05;
  }
  const newClasses = new Set<string>();
  for (const item of items) {
    const cls = proteinClass(item.name, tagsOf(item.name));
    if (cls && !stats.classes.has(cls)) newClasses.add(cls);
  }
  if (newClasses.size > 0) {
    score -= science
      ? Math.min(newClasses.size, 2) * (stats.classes.size < 5 ? 0.06 : 0.02)
      : Math.min(newClasses.size, 1) * 0.02;
  }
  let reuseBonus = 0;
  for (const item of items) {
    const used = usage.get(item.foodId) ?? 0;
    const perishable = item.category === "蔬菜" || item.category === "蛋白质";
    if (science) {
      // 轮换优先：已用过的扣分（用得越多扣越多），新食材加分凑多样性。
      if (used > 0) score += 0.04 * used;
      else if (usage.size > 0) score -= 0.014;
      if (dayUsed?.has(item.foodId)) score += 0.25;
    } else {
      // 余量优先：买多的先用完。已用过加分，易坏类更多；最近几顿
      // 用过的权重最高（下一顿/第二天优先排）；新开一种扣分，
      // 买菜种类集中、克数合并。同日复用不扣分——下一顿正是要它。
      // 权重压到热量信号之下：复用不能把一顿排到远低于预算。
      // 总加分封顶 0.25——逐样叠加曾达 0.54，把 414kcal 的午餐
      // （预算 640）排到了 550+ 的前面。
      if (used > 0) {
        reuseBonus += perishable ? 0.075 : 0.04;
        reuseBonus += Math.min(used - 1, 1) * 0.018;
        reuseBonus += (recentWeights.get(item.foodId) ?? 0) * (perishable ? 0.08 : 0.04);
      } else if (usage.size > 0) {
        score += 0.02;
      }
    }
  }
  score -= Math.min(reuseBonus, 0.25);
  return score;
}

function drawMeal(
  foods: Food[],
  settings: Settings,
  mealType: MealType,
  usage: Map<number, number>,
  lockedIds: number[] = [],
  combos: Combo[] = [],
  avoidSignature = "",
  // 重复次数只影响打分、不缩小候选池（套餐少时允许重复）。
  _softUsage = false,
  // 整天生成时传入当天已用食材与最近几顿权重：科学搭配同日不
  // 重复，余量优先靠最近权重把买多的排进下一顿/第二天。
  opts: {
    dayUsed?: Set<number>;
    avoidComboNames?: Set<string>;
    recentWeights?: Map<number, number>;
  } = {},
): DrawResult {
  const dayUsed = opts.dayUsed;
  const recentWeights = opts.recentWeights ?? new Map<number, number>();
  // 只从套餐原样随机（2026-12-28 用户定）：今日/一周/抽一顿只能
  // 从套餐库随机组合，套餐里有什么、多少克就排什么，不系统拼凑、
  // 不加食材、不改克数。客户自己上传的套餐优先：这一餐有客户
  // 套餐就只从客户套餐里抽，系统套餐只补客户没有的餐次（且须
  // 已导入）。套餐少时允许重复出现（只有一套就天天这一套），
  // 重复上限/与昨天相同只作打分惩罚，绝不把唯一套餐排除后落回
  // 食材拼凑。没有可用套餐就明说缺什么，不凑一顿出来。
  {
    const lockedNames = new Set(
      lockedIds
        .map((id) => foods.find((f) => f.id === id)?.name)
        .filter((n): n is string => Boolean(n)),
    );
    const mealCombos = combos.filter((c) => c.mealType === mealType);
    const customerCombos = mealCombos.filter((c) => !c.isPreset);
    const source = customerCombos.length > 0 ? customerCombos : mealCombos;
    const pool = source.filter(
      (c) =>
        comboEligible(c, foods, settings, usage) &&
        [...lockedNames].every((n) =>
          c.items.some((i) => i.state === "normal" && i.name === n),
        ),
    );
    if (pool.length === 0) {
      const mealLabel = MEAL_LABEL_ZH[mealType];
      if (mealCombos.length === 0) {
        return {
          meal: null,
          missing: `还没有${mealLabel}套餐，先上传你的减脂餐或导入系统套餐，今日、一周和抽一顿只从套餐里随机组合。`,
        };
      }
      if (lockedNames.size > 0) {
        return {
          meal: null,
          missing: `你的${mealLabel}套餐里没有含「${[...lockedNames].join("、")}」的套餐，先解锁或上传含它的套餐。`,
        };
      }
      return {
        meal: null,
        missing: `${mealLabel}套餐暂时都不可用（食材已删/停用，或标了不爱吃、买不到），先在食物库处理一下。`,
      };
    }
    const stats = usageStatsOf(foods, usage);
    const preScored = pool
      .flatMap((c) => {
        const meal = comboToMeal(c, foods, settings);
        if (!meal) return [];
        let pre =
          comboScore(meal.items, meal, foods, settings, mealType, usage, stats, recentWeights, dayUsed) +
          Math.random() * 0.05;
        if (opts.avoidComboNames?.has(c.name)) pre += 5;
        if (avoidSignature && mealSignature(meal.items) === avoidSignature) pre += 5;
        return [{ combo: c, meal, pre }];
      })
      .sort((a, b) => a.pre - b.pre);
    const candidates = [
      ...preScored.slice(0, 70),
      ...preScored.slice(70).sort(() => Math.random() - 0.5).slice(0, 10),
    ];
    let bestCombo: { meal: Meal; score: number } | null = null;
    for (const { combo: chosen, meal } of candidates) {
      let score = comboScore(
        meal.items, meal, foods, settings, mealType, usage, stats, recentWeights, dayUsed,
      );
      // 一周内同一套餐尽量不重复、与上一顿尽量不同；候选只有
      // 一套时惩罚再大也还是它，不拼凑别的餐。
      if (opts.avoidComboNames?.has(chosen.name)) score += 5;
      if (avoidSignature && mealSignature(meal.items) === avoidSignature) score += 5;
      score += Math.random() * (settings.pairingMode === "science" ? 0.07 : 0.045);
      if (!bestCombo || score < bestCombo.score) bestCombo = { meal, score };
    }
    if (bestCombo) return { meal: bestCombo.meal, missing: null };
    return { meal: null, missing: `还没有可用的${MEAL_LABEL_ZH[mealType]}套餐，先上传你的减脂餐或导入系统套餐。` };
  }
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
      // 科学搭配同日不重复是硬指标，权重压过热量偏差；余量优先
      // 同日复用正是把买多的排进下一顿，只轻罚、不当问题报。
      penalty += (dayTarget - dayVariety) * (settings.pairingMode === "leftover" ? 8 : 60);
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
  if (avgFiber < 24.5) issues.push(`日均纤维约 ${Math.round(avgFiber)}g，未到 25g`);
  // 科学搭配一周 ≥25 种；余量优先买菜种类集中是目标，只守 18 种
  // 多样性底线，不按 25 种罚它。
  const varietyFloor = settings.pairingMode === "leftover" ? 18 : 25;
  if (variety < varietyFloor) {
    penalty += (varietyFloor - variety) * (settings.pairingMode === "leftover" ? 3 : 8);
    issues.push(`一周食材 ${variety} 种，未到 ${varietyFloor} 种`);
  }
  if (lowVarietyDays > 0 && settings.pairingMode === "science") {
    issues.push(`${lowVarietyDays} 天有食材同日重复`);
  }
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
    // 最近几顿权重：上一顿 1，往前逐顿衰减。余量优先靠它把买多
    // 的食材排进下一顿/第二天，而不是一周内平均复用。
    const recentWeights = new Map<number, number>();
    const usedComboNames = new Set<string>();
    const days: Day[] = [];
    const lastSignature = new Map<MealType, string>();
    let failed = false;
    for (let d = 0; d < 7 && !failed; d++) {
      const meals: Meal[] = [];
      const dayUsed = new Set<number>();
      for (const mealType of mealTypesFor(settings)) {
        const result = drawMeal(foods, settings, mealType, usage, [], combos, lastSignature.get(mealType) ?? "", false, { dayUsed, avoidComboNames: usedComboNames, recentWeights });
        if (!result.meal) {
          lastMissing = result.missing;
          failed = true;
          break;
        }
        meals.push(result.meal);
        if (result.meal.comboName) usedComboNames.add(result.meal.comboName);
        lastSignature.set(mealType, mealSignature(result.meal.items));
        for (const [id, w] of recentWeights) {
          const decayed = w * 0.55;
          if (decayed < 0.05) recentWeights.delete(id);
          else recentWeights.set(id, decayed);
        }
        for (const item of result.meal.items) {
          usage.set(item.foodId, (usage.get(item.foodId) ?? 0) + 1);
          dayUsed.add(item.foodId);
          recentWeights.set(item.foodId, 1);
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
        shortfall += Math.max(0, proteinFloor(mealBudget(settings, meal.mealType), meal.mealType) - meal.protein);
      }
    }
    const check = weekNutritionCheck(days, foods, settings);
    const candidate = {
      week: { generatedAt: new Date().toISOString(), days },
      violations,
      maxCount,
      overFoods,
      deviation,
      // 余量优先候选周买菜种类越少越好（克数合并、少浪费），但不能
      // 压过热量偏差（此前 2.5/种把日均差 185 的周选了出来）；
      // 科学搭配反过来奖励多样性。
      quality:
        deviation * 2 + shortfall * 3 + check.penalty +
        (settings.pairingMode === "leftover"
          ? check.variety * 1.2
          : -Math.min(check.variety, 42) * 0.6),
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
  // 日均离目标太远要明说：套餐原样随机，不加食材不改克数凑热量，
  // 差多少就是多少，多上传几套或调目标。
  const avgKcal = Math.round(best.week.days.reduce((a, d) => a + d.kcal, 0) / 7);
  if (best.deviation > settings.calorieGoal * 0.08) {
    warnings.push(
      avgKcal < settings.calorieGoal
        ? `日均约 ${avgKcal} kcal，离目标 ${settings.calorieGoal} 还差约 ${settings.calorieGoal - avgKcal}（套餐原样随机，不加食材不改克数；可多上传几套或调低目标）`
        : `日均约 ${avgKcal} kcal，高于目标 ${settings.calorieGoal} 约 ${avgKcal - settings.calorieGoal}（套餐原样随机，不改克数）`,
    );
  }
  // 套餐少时重复不可避免（每餐只有一两套必然天天重复），不报
  // 重复超标；候选足够轮换时才提醒。
  const poolPerMeal = mealTypesFor(settings).map(
    (mealType) => combos.filter((c) => c.mealType === mealType).length,
  );
  if (best.violations > 0 && Math.min(...poolPerMeal) >= 7) {
    warnings.push(
      `${best.overFoods} 种食物超过每周 ≤${repeatCap(settings)} 次（最多 ${best.maxCount} 次）`,
    );
  }
  if (Math.min(...poolPerMeal) >= 7) warnings.push(...best.issues);
  const warning =
    warnings.length > 0 ? `菜单生成好了，但${warnings.join("；")}。` : null;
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

/** 套餐名去掉星期/餐次前缀（2026-12-28 用户定：周一这种识别词
 * 不需要）：「周一午餐·糙米饭鸡胸肉豆芽」不是菜名，星期只用来
 * 分段识别，进套餐名后显示、缺样判断、配图全被带偏。 */
function cleanComboName(name: string): string {
  return name
    .replace(
      /^(?:周[一二三四五六日天]|星期[一二三四五六日天]|第[一二三四五六七1-7]天|[Dd]ay\s*[1-7])\s*(?:早餐|午餐|晚餐|加餐)?\s*[·:：]?\s*/,
      "",
    )
    .replace(/^(?:早餐|午餐|晚餐|加餐)\s*[·:：]\s*/, "")
    .trim();
}

async function loadCombos(ctx: Ctx): Promise<Combo[]> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.combos).orderBy(asc(schema.combos.id));
  const combos: Combo[] = [];
  for (const r of rows) {
    let items = parseComboItems(r.items);
    let name = r.name;
    const isPreset = r.isPreset === 1;
    // 存量修复：旧识别把「周一午餐·食材名连写」当套餐名。客户套餐
    // 原地改名：菜名部分若是食材名连写，按每样原名拼回三种菜名
    // （糙米饭+鸡胸肉+豆芽），是真菜名就只去掉星期餐次前缀。
    if (!isPreset && cleanComboName(name) !== name) {
      const rest = cleanComboName(name);
      const active = items.filter((i) => i.state === "normal");
      const joined = active.map((i) => i.name.replace(/（[^）]*）/g, "")).join("");
      const dishParts = active.map(
        (i) => i.label ?? i.name.replace(/（[^）]*）/g, ""),
      );
      name = rest === joined && dishParts.length > 0 ? dishParts.join("+").slice(0, 40) : rest;
      items = items.map((i) =>
        i.label ? i : { ...i, label: i.name.replace(/（[^）]*）/g, "") },
      );
      await db
        .update(schema.combos)
        .set({ name, items: JSON.stringify(items) })
        .where(eq(schema.combos.id, r.id));
    }
    const combo: Combo = {
      id: r.id,
      name,
      source: r.source,
      mealType: r.mealType,
      items,
      isPreset,
      imageRecipeId: recipeImageIdForCombo(name, r.mealType),
      autoImageKey: null,
      ...comboTotals(items),
    };
    combo.autoImageKey = autoImageKeyForCombo(combo);
    combos.push(combo);
  }
  return combos;
}

// 早餐/加餐实拍图名（与 client/src/comboImages.ts 的键保持一致）：
// 食谱库只有午/晚餐，早餐加餐套餐自动配图从这批实拍图里按食物选。
const COMBO_IMAGE_NAMES: Record<"breakfast" | "snack", string[]> = {
  breakfast: [
    "水煮蛋", "燕麦鸡蛋碗", "番茄鸡蛋饼", "番茄鸡蛋荞麦面", "红薯配豆浆",
    "玉米配鸡蛋", "杂粮粥配豆干", "紫薯酸奶碗", "小米虾仁粥", "全麦三明治",
    "南瓜蒸蛋", "芋头豆浆", "燕麦香蕉碗", "千张卷黄瓜", "苹果酸奶",
  ],
  snack: [
    "苹果", "希腊酸奶", "水煮蛋", "毛豆", "圣女果", "牛奶", "草莓",
    "杏仁", "黄瓜", "柚子", "猕猴桃", "核桃", "香蕉", "蓝莓", "豆浆",
  ],
};

/**
 * 自动配图根据食物（2026-12-28 用户定）：客户套餐没有对应食谱图
 * 时，按套餐里的食材与菜名原名，从食谱成品图（午/晚餐）与早餐
 * 加餐实拍图里选最接近的一张——凉拌鸡丝配凉拌鸡丝的图、去皮
 * 鸡腿配去皮鸡腿的图、玉米鸡蛋配玉米配鸡蛋的图，不再灰色占位，
 * 也不拿无关的图凑。蛋白食材权重最高，其次蔬菜、主食；菜名
 * 原名整段命中（如「凉拌鸡丝」）再加权；同餐次优先。
 */
function autoImageKeyForCombo(combo: Combo): string | null {
  const active = combo.items.filter((i) => i.state === "normal");
  if (active.length === 0) return null;
  const clean = (s: string) => s.replace(/（[^）]*）/g, "").trim();
  const features = active.map((i) => ({
    name: i.name,
    short: clean(i.name),
    label: i.label ? clean(i.label) : "",
    weight: i.category === "蛋白质" ? 3 : i.category === "蔬菜" ? 2 : i.category === "主食" ? 1.2 : 1,
  }));
  let best: { key: string; score: number } | null = null;
  const consider = (key: string, score: number) => {
    if (score >= 3 && (!best || score > best.score)) best = { key, score };
  };
  // 早餐/加餐先看同餐次实拍图（玉米配鸡蛋这类整顿图）。
  if (combo.mealType === "breakfast" || combo.mealType === "snack") {
    for (const imageName of COMBO_IMAGE_NAMES[combo.mealType]) {
      let score = 2;
      for (const f of features) {
        if (imageName.includes(f.short) || (f.label && imageName.includes(f.label))) {
          score += f.weight;
        } else if (f.label && f.label.includes(imageName)) {
          score += f.weight * 0.8;
        }
      }
      consider(`combo:${combo.mealType}:${imageName}`, score);
    }
    if (best) return (best as { key: string }).key;
  }
  for (const def of RECIPES) {
    const [id, dishName, mealType, , , , , , dishDef, stapleDef] = def;
    const ingredientNames = new Set(dishDef.map(([n]) => n));
    if (stapleDef) ingredientNames.add(stapleDef[0]);
    let score = mealType === combo.mealType ? 1 : 0;
    let mainHit = false;
    for (const f of features) {
      if (ingredientNames.has(f.name)) {
        score += f.weight;
        if (f.weight >= 2) mainHit = true;
      } else if (dishName.includes(f.short)) {
        score += f.weight * 0.8;
        if (f.weight >= 2) mainHit = true;
      }
      if (f.label && f.label.length >= 3 && dishName.includes(f.label)) {
        score += 4;
        mainHit = true;
      }
    }
    if (!mainHit) continue;
    // 菜里多出套餐没有的食材越多，图越不像这一顿，轻微扣分。
    const extra = [...ingredientNames].filter(
      (n) => !features.some((f) => f.name === n),
    ).length;
    score -= extra * 0.4;
    consider(`recipe:${id}`, score);
  }
  return best ? (best as { key: string }).key : null;
}

function itemFromFood(food: Food, grams: number, label?: string, qty?: string): ComboItem {
  const ratio = grams / food.grams;
  return {
    foodId: food.id,
    name: food.name,
    ...(label && label !== food.name ? { label } : {}),
    ...(qty ? { qty } : {}),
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
  ["l02", "虾仁豆腐焖蛋", "dinner", 15, "braise", ["焖菜", "一锅出"], "小葱 · 生抽 · 白胡椒", "豆腐虾仁下锅焖5分钟，淋蛋液", [["虾仁", 120], ["嫩豆腐", 200], ["鸡蛋", 50]], null],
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
  ["y012", "巴沙鱼番茄焖菜", "dinner", 15, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["巴沙鱼", 180], ["番茄", 200], ["金针菇", 120]], ["糙米饭", 130]],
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
  ["y029", "油豆腐焖白菜", "dinner", 15, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["油豆腐", 70], ["白菜", 300], ["胡萝卜", 80]], ["糙米饭", 140]],
  ["y030", "西兰苔炒虾仁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["西兰苔", 220], ["虾仁", 140]], ["藜麦饭", 150]],
  ["y031", "鹿茸菇鸡汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["鹿茸菇", 120], ["鸡腿肉（去皮）", 130], ["枸杞（干）", 8]], null],
  ["y032", "裙带菜虾滑汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["裙带菜（鲜）", 120], ["虾滑", 120], ["嫩豆腐", 120]], null],
  ["y033", "番茄巴沙鱼汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["番茄", 250], ["巴沙鱼", 170], ["金针菇", 100]], null],
  ["y034", "白玉菇豆腐汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["白玉菇", 180], ["嫩豆腐", 180], ["菠菜", 120]], null],
  ["y035", "糯米笋排骨汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["糯米笋", 180], ["猪排骨", 130], ["胡萝卜", 80]], null],
  ["y036", "海鲜菇冬瓜汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["海鲜菇", 160], ["冬瓜", 280], ["虾仁", 90]], null],
  ["y037", "豌豆尖鸡蛋汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["豌豆尖", 180], ["鸡蛋", 50], ["嫩豆腐", 120]], null],
  ["y038", "紫甘蓝番茄汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["紫甘蓝", 180], ["番茄", 200], ["老豆腐", 120]], null],
  ["y039", "水油焖西兰花鸡胸", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["西兰花", 250], ["鸡胸肉", 150]], ["糙米饭", 140]],
  ["y040", "水油焖包菜鸡蛋", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["包菜", 300], ["鸡蛋", 100]], ["红薯", 180]],
  ["y041", "水油焖秋葵虾仁", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["秋葵", 180], ["虾仁", 140]], ["糙米饭", 140]],
  ["y042", "水油焖西兰苔牛肉", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["西兰苔", 220], ["瘦牛肉", 130]], ["藜麦饭", 150]],
  ["y043", "水油焖娃娃菜鸡腿", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["娃娃菜", 300], ["鸡腿肉（去皮）", 140]], ["玉米", 150]],
  ["y044", "水油焖上海青豆腐", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["上海青", 280], ["老豆腐", 150]], ["红薯", 180]],
  ["y045", "水油焖白玉菇鸡胸", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["白玉菇", 200], ["鸡胸肉", 150], ["胡萝卜", 80]], ["糙米饭", 140]],
  ["y046", "水油焖海鲜菇牛肉", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["海鲜菇", 200], ["瘦牛肉", 130], ["青椒", 100]], ["糙米饭", 150]],
  ["y047", "水油焖鹿茸菇鸡腿", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["鹿茸菇", 150], ["鸡腿肉（去皮）", 140]], ["玉米", 150]],
  ["y048", "水油焖糯米笋瘦肉", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["糯米笋", 220], ["瘦猪肉", 120]], ["糙米饭", 150]],
  ["y049", "水油焖紫甘蓝鸡胸", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["紫甘蓝", 220], ["鸡胸肉", 150]], ["藜麦饭", 150]],
  ["y050", "水油焖韭菜鸡蛋", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["韭菜", 220], ["鸡蛋", 100], ["豆芽", 150]], ["玉米", 150]],
  ["y051", "水油焖豌豆尖虾仁", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["豌豆尖", 200], ["虾仁", 130]], ["红薯", 180]],
  ["y052", "水油焖裙带菜豆腐", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["裙带菜（鲜）", 150], ["嫩豆腐", 200], ["胡萝卜", 60]], null],
  ["y053", "水油焖魔芋结牛肉", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["魔芋结", 200], ["瘦牛肉", 120], ["芹菜", 150]], ["糙米饭", 120]],
  ["y054", "水油焖油豆腐白菜", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["油豆腐", 70], ["白菜", 300]], ["玉米", 150]],
  ["y055", "水油焖黄豆芽瘦肉", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["黄豆芽", 250], ["瘦猪肉", 120], ["韭菜", 60]], ["糙米饭", 150]],
  ["y056", "水油焖青花鱼西兰花", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["青花鱼", 130], ["西兰花", 220]], ["藜麦饭", 140]],
  ["y057", "水油焖巴沙鱼番茄", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["巴沙鱼", 180], ["番茄", 220], ["金针菇", 100]], null],
  ["y058", "水油焖冬瓜虾滑", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["冬瓜", 300], ["虾滑", 120]], ["玉米", 150]],
  ["y059", "水油焖丝瓜鸡蛋", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["丝瓜", 280], ["鸡蛋", 100], ["白玉菇", 100]], ["红薯", 180]],
  ["y060", "水油焖茄子豆干", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["茄子", 280], ["豆干", 100], ["青椒", 100]], ["糙米饭", 150]],
  ["y061", "水油焖四季豆鸡胸", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["四季豆", 250], ["鸡胸肉", 140]], ["糙米饭", 150]],
  ["y062", "水油焖荷兰豆虾仁", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["荷兰豆", 200], ["虾仁", 140], ["胡萝卜", 60]], ["藜麦饭", 150]],
  ["y063", "水油焖油麦菜牛肉", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["油麦菜", 280], ["瘦牛肉", 120]], ["玉米", 150]],
  ["y064", "水油焖空心菜瘦肉", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["空心菜", 280], ["瘦猪肉", 110]], ["红薯", 180]],
  ["y065", "水油焖芥蓝牛肉", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["芥蓝", 250], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["y066", "水油焖菜心鸡胸", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["菜心", 280], ["鸡胸肉", 150]], ["糙米饭", 140]],
  ["y067", "水油焖豆苗虾仁", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["豆苗", 220], ["虾仁", 130]], ["玉米", 150]],
  ["y068", "水油焖莴笋瘦肉", "dinner", 15, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["莴笋", 280], ["瘦猪肉", 120], ["胡萝卜", 60]], ["糙米饭", 150]],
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
  // 小红书第三批 20 篇（2026-12-27 用户定：发的都要加、归类去重、
  // 汤类晚餐、实物图、缺食材补库）：302 道与已有 278 道及批内按
  // 同名/同食材组合（含主食）去重后新增 161 道，食谱合计 439 道
  // （午餐 233/晚餐 206，汤类 55 道、焖菜 40 道全晚餐）。96 道那篇待登录未加。
  ["z001", "低脂麻婆豆腐牛肉饭", "lunch", 25, "braise", ["川菜", "一锅出"], "少油少盐", "", [["瘦牛肉", 70], ["嫩豆腐", 180], ["上海青", 100]], ["白米饭", 100]],
  ["z002", "鱼香鸡丝茄子饭", "lunch", 15, "stir", ["川菜", "一锅出"], "少油少盐", "", [["鸡胸肉", 100], ["茄子", 200], ["木耳（水发）", 50], ["青椒", 50]], ["白米饭", 100]],
  ["z003", "低脂宫保鸡丁饭", "lunch", 15, "stir", ["川菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 100], ["黄瓜", 100], ["彩椒", 50], ["花生", 5]], ["白米饭", 100]],
  ["z004", "少油水煮牛肉饭", "lunch", 25, "braise", ["川菜", "一锅出"], "少油少盐", "", [["瘦牛肉", 100], ["生菜", 200], ["黄豆芽", 100]], ["白米饭", 100]],
  ["z005", "藤椒鸡腿肉菜心饭", "lunch", 15, "stir", ["川菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 120], ["菜心", 200], ["口蘑", 100]], ["白米饭", 100]],
  ["z006", "酸辣番茄鱼片饭", "lunch", 25, "braise", ["川菜", "一锅出"], "少油少盐", "", [["巴沙鱼", 180], ["番茄", 250], ["泡椒", 20]], ["白米饭", 100]],
  ["z007", "川香回锅鸡腿肉饭", "lunch", 15, "stir", ["川菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 120], ["包菜", 200], ["青椒", 80], ["蒜苗", 50]], ["白米饭", 100]],
  ["z008", "干煸四季豆牛肉饭", "lunch", 15, "stir", ["川菜", "一锅出"], "少油少盐", "", [["瘦牛肉", 80], ["四季豆", 200], ["菌菇（香菇鲜）", 100]], ["白米饭", 100]],
  ["z009", "蒜蓉粉丝蒸虾", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["虾仁", 150], ["西兰花", 200]], ["粉丝（干）", 30]],
  ["z010", "豆豉蒸排骨", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["猪排骨", 120], ["芦笋", 200]], ["芋头", 180]],
  ["z011", "粉蒸牛肉", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["瘦牛肉", 120], ["娃娃菜", 200]], ["红薯", 180]],
  ["z012", "剁椒蒸龙利鱼", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["龙利鱼", 150], ["秋葵", 150], ["泡椒", 20]], ["山药", 180]],
  ["z013", "香菇蒸鸡胸肉", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鸡胸肉", 150], ["菌菇（香菇鲜）", 100]], ["糙米饭", 120]],
  ["z014", "南瓜蒸鸡腿肉", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 150]], ["南瓜", 200]],
  ["z015", "山药蒸肉饼", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["瘦猪肉", 120]], ["山药", 180]],
  ["z016", "冬瓜蒸虾仁", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["虾仁", 150], ["冬瓜", 250]], ["糙米饭", 120]],
  ["z017", "西兰花虾仁蒸蛋", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鸡蛋", 100], ["虾仁", 80], ["西兰花", 100]], ["糙米饭", 120]],
  ["z018", "娃娃菜蒸鸡肉卷", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["娃娃菜", 200], ["鸡胸肉", 120], ["胡萝卜", 50]], ["糙米饭", 120]],
  ["z019", "番茄蒸鳕鱼", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鳕鱼", 150], ["番茄", 200]], ["糙米饭", 120]],
  ["z020", "香菇豆腐蒸鸡蛋", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鸡蛋", 100], ["嫩豆腐", 150], ["菌菇（香菇鲜）", 80]], ["糙米饭", 120]],
  ["z021", "莲藕蒸肉丸", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["瘦猪肉", 120], ["胡萝卜", 50]], ["莲藕", 150]],
  ["z022", "蒜蓉蒸巴沙鱼", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["巴沙鱼", 150], ["娃娃菜", 200]], ["糙米饭", 120]],
  ["z023", "秋葵虾滑蒸蛋", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鸡蛋", 100], ["虾滑", 80], ["秋葵", 80]], ["糙米饭", 120]],
  ["z024", "白萝卜蒸牛肉", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["瘦牛肉", 120], ["白萝卜", 200]], ["糙米饭", 120]],
  ["z025", "丝瓜蒸虾仁豆腐", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["虾仁", 100], ["嫩豆腐", 150], ["丝瓜", 200]], ["糙米饭", 120]],
  ["z026", "白菜豆腐鸡肉丸", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鸡胸肉", 120], ["老豆腐", 100], ["白菜", 200]], ["糙米饭", 120]],
  ["z027", "菌菇蒸鲈鱼", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鲈鱼", 150], ["海鲜菇", 120]], ["糙米饭", 120]],
  ["z028", "西葫芦蒸鸡肉饼", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鸡胸肉", 120], ["西葫芦", 120], ["鸡蛋", 50]], ["糙米饭", 120]],
  ["z029", "豆腐蒸瘦肉末", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["嫩豆腐", 200], ["瘦猪肉", 100], ["菌菇（香菇鲜）", 50]], ["糙米饭", 120]],
  ["z030", "芋头蒸排骨", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["猪排骨", 150]], ["芋头", 180]],
  ["z031", "生菜牛肉口蘑饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["瘦牛肉", 120], ["生菜", 150], ["口蘑", 100]], ["白米饭", 150]],
  ["z032", "西葫芦牛肉胡萝卜饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["瘦牛肉", 120], ["西葫芦", 150], ["胡萝卜", 80]], ["白米饭", 150]],
  ["z033", "牛肉西兰花玉米饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["瘦牛肉", 120], ["西兰花", 150], ["口蘑", 80]], ["玉米", 150]],
  ["z034", "包菜牛肉鸡蛋饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["瘦牛肉", 120], ["包菜", 180], ["鸡蛋", 100]], ["白米饭", 150]],
  ["z035", "西兰花虾仁炒口蘑", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["西兰花", 200], ["虾仁", 120], ["口蘑", 100]], ["糙米饭", 150]],
  ["z036", "洋葱青椒炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦牛肉", 130], ["洋葱", 100], ["青椒", 120]], ["糙米饭", 150]],
  ["z037", "西葫芦木耳炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["西葫芦", 200], ["木耳（水发）", 80], ["鸡蛋", 100], ["胡萝卜", 60]], ["糙米饭", 150]],
  ["z038", "荷兰豆山药木耳小炒", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["荷兰豆", 150], ["木耳（水发）", 80], ["胡萝卜", 60]], ["山药", 180]],
  ["z039", "彩椒芦笋炒鸡胸肉丁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["彩椒", 120], ["芦笋", 150], ["鸡胸肉", 130]], ["糙米饭", 150]],
  ["z040", "口蘑炒鸡腿肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["鸡腿肉（去皮）", 150], ["口蘑", 180]], ["糙米饭", 150]],
  ["z041", "西兰花炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["牛里脊", 130], ["西兰花", 250]], ["糙米饭", 150]],
  ["z042", "豆腐虾仁煲", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["嫩豆腐", 200], ["虾仁", 150]], ["糙米饭", 150]],
  ["z043", "香菇蒸鸡蛋肉饼", "lunch", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["瘦猪肉", 120], ["鸡蛋", 100], ["菌菇（香菇鲜）", 80]], ["糙米饭", 150]],
  ["z044", "青椒炒里脊", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["猪里脊", 130], ["青椒", 200]], ["糙米饭", 150]],
  ["z045", "番茄豆皮掉秤汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["番茄", 250], ["千张（豆皮）", 60], ["鸡蛋", 100], ["金针菇", 120], ["上海青", 120]], null],
  ["z046", "菌菇豆腐虾仁鸡蛋汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["鸡蛋", 100], ["口蘑", 100], ["白玉菇", 100], ["嫩豆腐", 150], ["虾仁", 100], ["西兰花", 100]], null],
  ["z047", "紫菜虾皮荷包蛋汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["紫菜（干）", 10], ["虾皮", 10], ["鸡蛋", 100]], null],
  ["z048", "生菜鸡蛋豆腐汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["嫩豆腐", 180], ["生菜", 150], ["鸡蛋", 100]], null],
  ["z049", "低卡豆腐三鲜汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["白菜", 200], ["嫩豆腐", 180], ["鸡蛋", 100], ["枸杞（干）", 10]], null],
  ["z050", "冬瓜鸡肉丸子汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["鸡胸肉", 120], ["冬瓜", 300], ["香菜", 20]], null],
  ["z051", "冬瓜口蘑鸡蛋汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["冬瓜", 300], ["口蘑", 120], ["鸡蛋", 100]], null],
  ["z052", "番茄豆腐虾", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["番茄", 250], ["嫩豆腐", 150], ["虾仁", 120]], ["糙米饭", 150]],
  ["z053", "蒜香生菜鸡胸", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["生菜", 180], ["鸡胸肉", 140]], ["糙米饭", 150]],
  ["z054", "黄瓜鸡丝", "lunch", 15, "boil", ["拌"], "少油少盐", "", [["黄瓜", 200], ["鸡胸肉", 130]], ["糙米饭", 150]],
  ["z055", "三文鱼配芦笋", "lunch", 15, "pan", ["组合炒菜"], "少油少盐", "", [["三文鱼", 130], ["芦笋", 200]], ["糙米饭", 150]],
  ["z056", "冬瓜虾仁汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["冬瓜", 300], ["虾仁", 120]], null],
  ["z057", "西兰花炒口蘑", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["西兰花", 250], ["口蘑", 150]], ["糙米饭", 150]],
  ["z058", "鸡胸蔬菜沙拉", "lunch", 10, "nocook", ["拌"], "少油少盐", "", [["鸡胸肉", 130], ["生菜", 150], ["番茄", 120], ["黄瓜", 120]], ["糙米饭", 150]],
  ["z059", "木耳黄瓜鸡丝", "lunch", 15, "boil", ["拌"], "少油少盐", "", [["木耳（水发）", 100], ["黄瓜", 150], ["鸡胸肉", 130]], ["糙米饭", 150]],
  ["z060", "洋葱牛肉粒", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["洋葱", 120], ["瘦牛肉", 140], ["彩椒", 100]], ["糙米饭", 150]],
  ["z061", "生菜包牛肉末", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["生菜", 180], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["z062", "番茄龙利鱼", "dinner", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["番茄", 300], ["龙利鱼", 150]], ["糙米饭", 120]],
  ["z063", "西芹百合虾仁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["芹菜", 180], ["百合", 50], ["虾仁", 120]], ["糙米饭", 150]],
  ["z064", "海带鸡丝", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["海带（鲜）", 150], ["鸡胸肉", 130]], ["糙米饭", 120]],
  ["z065", "茄汁豆腐鸡丸", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["番茄", 250], ["嫩豆腐", 150], ["鸡胸肉", 120]], ["糙米饭", 150]],
  ["z066", "白菜豆腐汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["白菜", 300], ["老豆腐", 180]], null],
  ["z067", "玉米笋炒鸡胸", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["玉米笋", 150], ["鸡胸肉", 130]], ["糙米饭", 150]],
  ["z068", "油麦菜牛肉片", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["油麦菜", 250], ["瘦牛肉", 130]], ["糙米饭", 150]],
  ["z069", "番茄蘑菇烩蛋", "dinner", 25, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["番茄", 250], ["口蘑", 120], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["z070", "丝瓜虾仁汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["丝瓜", 300], ["虾仁", 120]], null],
  ["z071", "香煎豆腐青菜", "lunch", 15, "pan", ["组合炒菜"], "少油少盐", "", [["老豆腐", 180], ["上海青", 200]], ["糙米饭", 150]],
  ["z072", "藜麦鸡胸能量碗", "lunch", 10, "nocook", ["拌"], "少油少盐", "", [["鸡胸肉", 130], ["玉米", 100], ["番茄", 120], ["黄瓜", 100], ["西兰花", 120]], ["藜麦饭", 150]],
  ["z073", "鸡胸白菜卷", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鸡胸肉", 130], ["白菜", 250]], ["糙米饭", 120]],
  ["z074", "魔芋结鸡丁", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["鸡胸肉", 130], ["彩椒", 100]], ["魔芋结", 200]],
  ["z075", "西兰花鸡蛋沙拉", "lunch", 10, "nocook", ["拌"], "少油少盐", "", [["西兰花", 250], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["z076", "冬瓜海带虾皮汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["冬瓜", 300], ["海带（鲜）", 120], ["虾皮", 10]], null],
  ["z077", "肉末豆腐蒸蛋", "lunch", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["嫩豆腐", 200], ["鸡蛋", 100], ["瘦猪肉", 80]], ["糙米饭", 150]],
  ["z078", "彩椒口蘑炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦牛肉", 140], ["口蘑", 120], ["彩椒", 120]], ["糙米饭", 150]],
  ["z079", "青椒香干炒肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["猪里脊", 130], ["香干", 100], ["青椒", 150]], ["糙米饭", 150]],
  ["z080", "山药胡萝卜炖鸡", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 160], ["胡萝卜", 100]], ["山药", 200]],
  ["z081", "莴笋木耳炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["莴笋", 250], ["木耳（水发）", 80], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["z082", "蒜蓉小青菜", "dinner", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["上海青", 300]], ["糙米饭", 120]],
  ["z083", "白菜香菇鸡肉丸汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["鸡胸肉", 130], ["白菜", 200], ["菌菇（香菇鲜）", 80]], null],
  ["z084", "西葫芦胡萝卜牛肉烩饭", "lunch", 25, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["西葫芦", 150], ["胡萝卜", 80], ["瘦牛肉", 120]], ["藜麦饭", 150]],
  ["z085", "彩椒牛肉烩饭", "lunch", 25, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["彩椒", 120], ["生菜", 100], ["瘦牛肉", 120]], ["藜麦饭", 150]],
  ["z086", "西兰花口蘑鸡胸烩饭", "lunch", 25, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["口蘑", 100], ["西兰花", 150], ["鸡胸肉", 130]], ["藜麦饭", 150]],
  ["z087", "包菜鸡蛋牛肉烩饭", "lunch", 25, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["包菜", 180], ["鸡蛋", 100], ["瘦牛肉", 120]], ["藜麦饭", 150]],
  ["z088", "香菇蒸滑鸡", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 160], ["菌菇（香菇鲜）", 120]], ["糙米饭", 120]],
  ["z089", "菠菜鸡蛋牛肉末炒饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["菠菜", 150], ["鸡蛋", 100], ["瘦牛肉", 100], ["白米饭", 150]], null],
  ["z090", "口蘑四季豆鸡腿肉炒饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["口蘑", 100], ["四季豆", 150], ["鸡腿肉（去皮）", 120], ["白米饭", 150]], null],
  ["z091", "西兰花口蘑虾仁炒饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["西兰花", 150], ["口蘑", 100], ["虾仁", 120], ["白米饭", 150]], null],
  ["z092", "彩椒生菜牛肉炒饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["彩椒", 100], ["生菜", 120], ["瘦牛肉", 120], ["白米饭", 150]], null],
  ["z093", "芦笋口蘑鸡腿肉炒饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["芦笋", 150], ["口蘑", 100], ["鸡腿肉（去皮）", 120], ["白米饭", 150]], null],
  ["z094", "豆角牛肉末炒饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["豆角", 200], ["瘦牛肉", 100], ["白米饭", 150]], null],
  ["z095", "葱烧鸡腿肉", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 160], ["洋葱", 80]], ["糙米饭", 150]],
  ["z096", "青椒炒千张", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["千张（豆皮）", 80], ["青椒", 150], ["木耳（水发）", 60], ["火腿肠", 50]], ["糙米饭", 150]],
  ["z097", "包菜烧豆腐", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["白菜", 250], ["老豆腐", 180]], ["糙米饭", 150]],
  ["z098", "虾仁西兰花", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["西兰花", 250], ["虾仁", 130]], ["糙米饭", 150]],
  ["z099", "香菇炒小油菜", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["菌菇（香菇鲜）", 150], ["油菜", 250]], ["糙米饭", 150]],
  ["z100", "土豆青椒炒鸡肉", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 140], ["青椒", 120]], ["土豆", 200]],
  ["z101", "酸辣番茄鸡", "lunch", 25, "braise", ["川菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 150], ["番茄", 300], ["洋葱", 80], ["泡椒", 20]], ["糙米饭", 150]],
  ["z102", "西兰花口蘑鸡胸肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["鸡胸肉", 140], ["西兰花", 200], ["口蘑", 120]], ["糙米饭", 150]],
  ["z103", "黄瓜胡萝卜鸡肉木耳", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["鸡胸肉", 130], ["黄瓜", 150], ["胡萝卜", 80], ["木耳（水发）", 60], ["鸡蛋", 50]], ["糙米饭", 150]],
  ["z104", "双椒鸡", "lunch", 15, "stir", ["川菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 150], ["青椒", 150], ["彩椒", 100]], ["糙米饭", 150]],
  ["z105", "盐葱鸡肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["鸡腿肉（去皮）", 150], ["白芝麻", 5]], ["糙米饭", 150]],
  ["z106", "烧椒鸡肉", "lunch", 15, "stir", ["川菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 150], ["青椒", 180]], ["糙米饭", 150]],
  ["z107", "韭菜花鸡蛋炒饭", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["韭菜花", 120], ["鸡蛋", 100], ["白米饭", 150]], null],
  ["z108", "秋葵炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["秋葵", 200], ["鸡蛋", 150]], ["糙米饭", 150]],
  ["z109", "白玉菇炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["白玉菇", 200], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["z110", "娃娃菜火腿肠炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["娃娃菜", 250], ["火腿肠", 60], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["z111", "白菜鸡蛋焖豆腐", "dinner", 25, "braise", ["焖菜", "一锅出"], "少油少盐", "", [["娃娃菜", 250], ["老豆腐", 150], ["鸡蛋", 100]], ["糙米饭", 120]],
  ["z112", "白萝卜丝炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["白萝卜", 250], ["鸡蛋", 150], ["芹菜", 80]], ["糙米饭", 150]],
  ["z113", "韭菜花炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["韭菜花", 180], ["鸡蛋", 150]], ["糙米饭", 150]],
  ["z114", "白玉菇火腿肠炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["白玉菇", 180], ["火腿肠", 60], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["z115", "莴笋炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["莴笋", 280], ["鸡蛋", 150]], ["糙米饭", 150]],
  ["z116", "豌豆苗炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["豆苗", 200], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["z117", "番茄香菇蒸牛肉", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["番茄", 250], ["菌菇（香菇鲜）", 100], ["瘦牛肉", 130]], ["糙米饭", 120]],
  ["z118", "山药蒸排骨", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["猪排骨", 140], ["胡萝卜", 80]], ["山药", 200]],
  ["z119", "娃娃菜蒸肉片", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["娃娃菜", 280], ["瘦猪肉", 120]], ["糙米饭", 120]],
  ["z120", "肉沫蒸蛋", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["瘦猪肉", 80], ["鸡蛋", 100]], ["糙米饭", 120]],
  ["z121", "番茄豆腐煲", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["嫩豆腐", 200], ["番茄", 300]], ["糙米饭", 120]],
  ["z122", "西葫芦蒸肉丸", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["瘦牛肉", 120], ["胡萝卜", 60], ["西葫芦", 150]], ["山药", 150]],
  ["z123", "鲈鱼蒸蛋", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鲈鱼", 150], ["鸡蛋", 100]], ["糙米饭", 120]],
  ["z124", "时蔬蒸鸡腿", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["鸡腿肉（去皮）", 150], ["胡萝卜", 80]], ["土豆", 200]],
  ["z125", "番茄鸡片焖西葫芦", "dinner", 25, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["鸡胸肉", 140], ["番茄", 200], ["西葫芦", 180]], ["糙米饭", 120]],
  ["z126", "香菇豆腐煲", "dinner", 25, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["老豆腐", 150], ["菌菇（香菇鲜）", 100], ["菠菜", 120]], ["糙米饭", 120]],
  ["z127", "虾仁菌菇汤菜", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["虾仁", 110], ["白玉菇", 120], ["番茄", 200]], null],
  ["z128", "白灼菜心", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["菜心", 300]], ["糙米饭", 120]],
  ["z129", "蒜蓉金针菇", "dinner", 25, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["金针菇", 220]], ["糙米饭", 120]],
  ["z130", "番茄豆腐焖金针菇", "dinner", 25, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["嫩豆腐", 160], ["番茄", 250], ["金针菇", 180]], ["糙米饭", 120]],
  ["z131", "龙利鱼焖娃娃菜", "dinner", 25, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["龙利鱼", 150], ["娃娃菜", 250]], ["粉丝（干）", 30]],
  ["z132", "青椒牛柳", "dinner", 25, "braise", ["水油焖菜", "焖菜", "一锅出"], "少油少盐", "", [["牛里脊", 140], ["青椒", 150], ["洋葱", 80]], ["糙米饭", 120]],
  ["z133", "丝瓜菌菇牛肉汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["瘦牛肉", 130], ["丝瓜", 250], ["海鲜菇", 100]], null],
  ["z134", "生菜拌牛肉", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["瘦牛肉", 140], ["生菜", 200], ["白芝麻", 5]], ["糙米饭", 120]],
  ["z135", "潮汕牛肉汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["瘦牛肉", 150], ["芹菜", 100]], null],
  ["z136", "四季豆炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦牛肉", 130], ["四季豆", 250], ["彩椒", 60]], ["糙米饭", 150]],
  ["z137", "牛肉滑蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["瘦牛肉", 130], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["z138", "凉拌牛肉", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["瘦牛肉", 150], ["香菜", 40]], ["糙米饭", 120]],
  ["z139", "西葫芦炒牛肉", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦牛肉", 130], ["西葫芦", 250]], ["糙米饭", 150]],
  ["z140", "包菜鸡蛋炒鸡胸肉", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["包菜", 220], ["鸡蛋", 50], ["鸡胸肉", 130]], ["糙米饭", 150]],
  ["z141", "荷兰豆炒鸡蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["荷兰豆", 200], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["z142", "包菜炒鸡腿", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["包菜", 250], ["鸡腿肉（去皮）", 150]], ["糙米饭", 150]],
  ["z143", "生菜鸡蛋炒魔芋结", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["生菜", 180], ["鸡蛋", 100], ["香肠", 50]], ["魔芋结", 200]],
  ["z144", "娃娃菜炖鸡胸肉", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["娃娃菜", 300], ["鸡胸肉", 140]], ["糙米饭", 150]],
  ["z145", "低脂素馅蒸饺", "lunch", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["白菜", 180], ["胡萝卜", 60], ["菌菇（香菇鲜）", 80]], ["饺子皮", 60]],
  ["z146", "菠萝牛肉粒", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["菠萝", 150], ["瘦牛肉", 140]], ["糙米饭", 150]],
  ["z147", "西兰花香菇炒魔芋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["西兰花", 220], ["菌菇（香菇鲜）", 120]], ["魔芋结", 200]],
  ["z148", "杏鲍菇炒蛋", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["杏鲍菇", 220], ["鸡蛋", 100]], ["糙米饭", 150]],
  ["z149", "青椒牛肉丝", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["瘦牛肉", 130], ["青椒", 150], ["胡萝卜", 60]], ["糙米饭", 150]],
  ["z150", "香菇炒青菜", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["菌菇（香菇鲜）", 150], ["上海青", 250]], ["糙米饭", 150]],
  ["z151", "凉拌鸡丝黄瓜", "dinner", 15, "boil", ["拌"], "少油少盐", "", [["鸡胸肉", 130], ["黄瓜", 200], ["胡萝卜", 60]], ["糙米饭", 120]],
  ["z152", "白菜肉丸汤", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["瘦猪肉", 120], ["白菜", 300]], null],
  ["z153", "香煎三文鱼", "lunch", 15, "pan", ["组合炒菜"], "少油少盐", "", [["三文鱼", 140], ["柠檬", 30]], ["糙米饭", 150]],
  ["z154", "番茄鱼片", "dinner", 20, "soup", ["炖汤", "一锅出"], "少油少盐", "", [["番茄", 300], ["巴沙鱼", 150]], null],
  ["z155", "鸡胸肉沙拉", "lunch", 10, "nocook", ["拌"], "少油少盐", "", [["鸡胸肉", 140], ["生菜", 180], ["番茄", 120]], ["糙米饭", 150]],
  ["z156", "虾仁蒸蛋豆腐", "dinner", 20, "steam", ["蒸菜", "一锅出"], "少油少盐", "", [["虾仁", 100], ["鸡蛋", 100], ["嫩豆腐", 150]], ["糙米饭", 120]],
  ["z157", "黑椒鸡胸肉沙拉", "lunch", 10, "nocook", ["拌"], "少油少盐", "", [["鸡胸肉", 140], ["生菜", 180], ["番茄", 120]], ["玉米", 120]],
  ["z158", "肉末豆腐", "lunch", 25, "braise", ["炖菜", "一锅出"], "少油少盐", "", [["瘦猪肉", 100], ["嫩豆腐", 200]], ["糙米饭", 150]],
  ["z159", "蒜蓉炒空心菜", "dinner", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["空心菜", 300]], ["糙米饭", 120]],
  ["z160", "玉米毛豆炒鸡丁", "lunch", 15, "stir", ["组合炒菜"], "少油少盐", "", [["毛豆", 80], ["鸡胸肉", 130]], ["玉米", 130]],
  ["z161", "藕片炒木耳", "lunch", 15, "stir", ["组合炒菜", "一锅出"], "少油少盐", "", [["木耳（水发）", 80], ["胡萝卜", 60]], ["莲藕", 220]],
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

function buildRecipes(foods: Food[], removedRecipeIds: Set<string> = new Set()): Recipe[] {
  return RECIPES.filter((def) => !removedRecipeIds.has(def[0])).map((def) => {
    const [id, name, mealType, , , tags, , , dishDef, stapleDef] = def;
    const category = recipeCategoryOf(def);
    const oneDish = category === "汤类" || category === "炒饭拌饭" || category === "焖菜";
    const baseDish = resolveComboItems(dishDef, foods);
    const stapleItem = stapleDef ? (resolveComboItems([stapleDef], foods)[0] ?? null) : null;
    // 一个菜就够：汤/一锅焖菜不另配主食（详情也不再显示主食、不用
    // 主食停用就标暂不推荐）；炒饭拌饭的饭是菜本身的一部分，菜里
    // 没写饭时把搭配主食并进菜里，不能出现「牛肉饭」里没有饭。
    const dishItems =
      category === "炒饭拌饭" && stapleItem && !baseDish.some((i) => comboSlotOf(i) === "staple")
        ? [...baseDish, stapleItem]
        : baseDish;
    const staple = oneDish ? null : stapleItem;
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

// ---------- 系统食谱 / 系统套餐删除与恢复（2026-12-27 用户定）----------
// 系统食谱是代码里的静态库，删了记 id 进 kv removed_system_recipes，
// 之后 buildRecipes 不再返回、applyRecipe/favoriteRecipe 拒绝，
// 同步逻辑也不再把对应套餐塞回来；恢复就是去掉这个记录。
// 系统套餐是数据库行，删之前把整套快照（名字/来源/餐次/食材含
// 划掉状态）存进 kv removed_system_combos 再删行，恢复按快照原样
// 插回。删食谱连带删对应系统套餐（同名同餐次），恢复任一边，
// 另一边一起回来；用户自建/收藏的套餐不动。
const removedComboSnapshotSchema = z.object({
  name: z.string().trim().min(1).max(60),
  source: z.string().max(20),
  mealType: mealTypeEnum,
  items: z.array(comboItemSchema).max(12),
});
type RemovedComboSnapshot = z.infer<typeof removedComboSnapshotSchema>;

function systemComboKey(mealType: MealType, name: string): string {
  return `${mealType}:${name}`;
}

async function loadRemovedRecipeIds(ctx: Ctx): Promise<Set<string>> {
  const raw = await kvGet(ctx, "removed_system_recipes");
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    const valid = new Set(RECIPES.map((d) => d[0]));
    return new Set(parsed.filter((x): x is string => typeof x === "string" && valid.has(x)));
  } catch {
    return new Set();
  }
}

async function saveRemovedRecipeIds(ctx: Ctx, ids: Set<string>): Promise<void> {
  await kvSet(ctx, "removed_system_recipes", JSON.stringify([...ids]));
}

async function loadRemovedCombos(ctx: Ctx): Promise<RemovedComboSnapshot[]> {
  const raw = await kvGet(ctx, "removed_system_combos");
  if (!raw) return [];
  try {
    const parsed = z.array(removedComboSnapshotSchema).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

async function saveRemovedCombos(ctx: Ctx, snapshots: RemovedComboSnapshot[]): Promise<void> {
  await kvSet(ctx, "removed_system_combos", JSON.stringify(snapshots));
}

/** 套餐对应的系统食谱 id（成品图）：先同名同餐次，再同名任意餐次
 *  （午餐汤类食谱归晚餐时套餐在午餐，图仍用那道菜的）。 */
function recipeImageIdForCombo(name: string, mealType: MealType): string | null {
  const exact = RECIPES.find((d) => d[1] === name && d[2] === mealType);
  if (exact) return exact[0];
  const byName = RECIPES.find((d) => d[1] === name);
  return byName ? byName[0] : null;
}

// ---------- 系统内容默认不导入（2026-12-27 用户定，预览 off2）----------
// 用户进入默认没有系统食谱和套餐：食谱列表为空、系统套餐不显示，
// 今日/一周/抽一顿/冰箱也不关联系统内容，只按客户自己添加的套餐
// 来；客户还没添加时，先按食材科学搭配。客户可选择导入系统食谱、
// 系统套餐（可只导一样），导入后才进列表与生成；导入后单删/全部
// 去除仍走上面的删除记录，删了不再自动回来。未导入时系统套餐行
// 保留在库里隐藏（客户之前的划掉/调整不丢），导入即原样显示。
interface SystemImport {
  recipes: boolean;
  combos: boolean;
}

async function loadSystemImport(ctx: Ctx): Promise<SystemImport> {
  const [recipes, combos] = await Promise.all([
    kvGet(ctx, "system_recipes_imported"),
    kvGet(ctx, "system_combos_imported"),
  ]);
  return { recipes: recipes === "1", combos: combos === "1" };
}

/** 客户看得见的套餐：自己的全部 + 导入后的系统套餐。 */
function visibleCombos(combos: Combo[], imported: SystemImport): Combo[] {
  return imported.combos ? combos : combos.filter((c) => !c.isPreset);
}

async function loadVisibleCombos(ctx: Ctx): Promise<Combo[]> {
  const [combos, imported] = await Promise.all([loadCombos(ctx), loadSystemImport(ctx)]);
  return visibleCombos(combos, imported);
}

/**
 * 生成池（今日/一周/抽一顿/换餐共用）：只能从套餐库随机
 * （2026-12-28 用户定）——客户自己的套餐 + 已导入的系统套餐，
 * 原样进池，不补主食蔬菜、不改克数、不从食谱或食材拼凑。
 * 没导入系统套餐时池里只有客户套餐；池为空时生成明说缺套餐，
 * 前面界面显示空状态引导上传或导入。
 */
async function buildGenerationPool(
  _ctx: Ctx,
  _foods: Food[],
  combosAll: Combo[],
  imported: SystemImport,
): Promise<Combo[]> {
  return visibleCombos(combosAll, imported);
}

async function loadGenerationPool(ctx: Ctx, foods: Food[]): Promise<Combo[]> {
  const [combosAll, imported] = await Promise.all([loadCombos(ctx), loadSystemImport(ctx)]);
  return buildGenerationPool(ctx, foods, combosAll, imported);
}

/** 删系统套餐：先存快照（同名同餐次只留最新一份）再删行，恢复靠快照。 */
async function removePresetCombos(ctx: Ctx, targets: Combo[]): Promise<number> {
  const presets = targets.filter((c) => c.isPreset);
  if (presets.length === 0) return 0;
  const snapshots = await loadRemovedCombos(ctx);
  for (const combo of presets) {
    const snapshot: RemovedComboSnapshot = {
      name: combo.name,
      source: combo.source,
      mealType: combo.mealType,
      items: combo.items,
    };
    const idx = snapshots.findIndex(
      (s) => systemComboKey(s.mealType, s.name) === systemComboKey(combo.mealType, combo.name),
    );
    if (idx >= 0) snapshots[idx] = snapshot;
    else snapshots.push(snapshot);
  }
  await saveRemovedCombos(ctx, snapshots);
  const db = ctx.db<typeof schema>();
  const ids = presets.map((c) => c.id);
  for (let i = 0; i < ids.length; i += 100) {
    await db.delete(schema.combos).where(inArray(schema.combos.id, ids.slice(i, i + 100)));
  }
  return presets.length;
}

/**
 * 恢复已删系统套餐：按快照原样插回（已有同名同餐次同食材的系统
 * 套餐不重复插），并把对应系统食谱的删除记录一并去掉，食谱和
 * 套餐一起回来。返回恢复了几套。
 */
async function restoreRemovedCombos(
  ctx: Ctx,
  predicate: (snapshot: RemovedComboSnapshot) => boolean,
): Promise<number> {
  const snapshots = await loadRemovedCombos(ctx);
  const selected = snapshots.filter(predicate);
  if (selected.length === 0) return 0;
  const combos = await loadCombos(ctx);
  const existing = new Set(
    combos
      .filter((c) => c.isPreset)
      .map((c) => `${systemComboKey(c.mealType, c.name)}|${comboItemSignature(c.items)}`),
  );
  const values = selected
    .filter(
      (s) => !existing.has(`${systemComboKey(s.mealType, s.name)}|${comboItemSignature(s.items)}`),
    )
    .map((s) => ({
      name: s.name,
      source: s.source,
      mealType: s.mealType,
      items: JSON.stringify(s.items),
      isPreset: 1,
    }));
  const db = ctx.db<typeof schema>();
  for (let i = 0; i < values.length; i += 100) {
    await db.insert(schema.combos).values(values.slice(i, i + 100));
  }
  await saveRemovedCombos(ctx, snapshots.filter((s) => !selected.includes(s)));
  const removedIds = await loadRemovedRecipeIds(ctx);
  let changed = false;
  for (const s of selected) {
    const def = RECIPES.find((d) => d[1] === s.name && d[2] === s.mealType);
    if (def && removedIds.delete(def[0])) changed = true;
  }
  if (changed) await saveRemovedRecipeIds(ctx, removedIds);
  return selected.length;
}

function recipeComboItems(def: RecipeDef, foods: Food[]): ComboItem[] {
  const dish = resolveComboItems(def[8], foods);
  const staple = def[9] ? resolveComboItems([def[9]], foods) : [];
  return [...dish, ...staple];
}

/**
 * 套餐固定公式（2026-12-27 用户定，减脂公式图）：优质碳水 + 优质蛋白
 * + 膳食纤维，211（蔬菜:肉:主食 = 2:1:1）。每一餐搭配固定、不随机
 * 拼凑：早餐蛋白 15–25g + 低 GI 碳水 1 份 + 瓜果 100–200g（小番茄/
 * 黄瓜/蓝莓/猕猴桃/苹果，早上不用生菜菠菜）；午餐蛋白
 * 1 掌心 + 低 GI 碳水 1 拳头 + 蔬菜 2 拳头；晚餐易消化蛋白 50–100g +
 * 少量低纤维碳水 + 高水分蔬菜 200g；加餐选 1 种。成品菜（如番茄
 * 炒蛋）算蛋白一道菜、食材完整保留不拆，另配主食和蔬菜；午晚餐
 * 蛋白以肉鱼虾为主，鸡蛋豆腐不能单独当一餐蛋白，成品菜含肉才算。
 */
const COMBO_FILL: Record<MealType, { staple: [string, number][]; protein: [string, number][]; veg: [string, number][] }> = {
  breakfast: {
    staple: [["全麦面包", 60], ["燕麦片（干）", 40], ["玉米", 180], ["红薯", 180]],
    protein: [["鸡蛋", 100], ["无糖酸奶", 200], ["豆浆（无糖）", 300]],
    veg: [["圣女果", 150], ["黄瓜", 150], ["蓝莓", 100], ["猕猴桃", 100], ["苹果", 150]],
  },
  lunch: {
    staple: [["糙米饭", 100], ["藜麦饭", 100], ["荞麦面（熟）", 100]],
    protein: [["鸡胸肉", 130], ["虾仁", 130], ["瘦牛肉", 130]],
    veg: [["菠菜", 200], ["油菜", 200], ["生菜", 200], ["西兰花", 200], ["白菜", 200]],
  },
  dinner: {
    staple: [["红薯", 150], ["糙米饭", 90], ["玉米", 150]],
    protein: [["鸡胸肉", 80], ["虾仁", 100], ["鳕鱼", 100]],
    veg: [["黄瓜", 200], ["冬瓜", 200], ["白菜", 200], ["生菜", 200], ["油菜", 200]],
  },
  snack: { staple: [], protein: [], veg: [] },
};

/** 肉鱼虾蛋白：午晚餐必须有，鸡蛋/豆腐/奶豆不能单独当一餐蛋白。 */
function isMeatProtein(name: string): boolean {
  if (/鸡蛋|鹌鹑蛋|牛奶|酸奶|豆浆|豆腐|豆干|香干|千张|天贝|毛豆|黑豆|扁豆|奶酪|蛋白粉|火腿|香肠|燕麦奶|椰子水|拿铁/.test(name)) return false;
  return /鸡|鸭|牛|猪|羊|兔|肉|鱼|虾|贝|蟹|鱿|蛤|蚝|蛏|海蜇|排骨|里脊/.test(name);
}

/**
 * 固定公式克数校准（2026-12-27 用户定）：早餐蛋白 15–25g（蛋 2 个、
 * 豆浆 300ml、牛奶 250ml）+ 低 GI 碳水 1 份 + 蔬果 100–200g；午餐
 * 蛋白 1 掌心（肉鱼虾 100–150g）+ 碳水 1 拳头（熟重约 100g，薯芋
 * 玉米 150–200g）+ 蔬菜 2 拳头（另配 200g）；晚餐易消化蛋白
 * 50–100g（豆腐 100–120g）+ 少量碳水（饭面 90g、薯芋玉米
 * 100–150g）+ 高水分蔬菜 200g。油盐不进套餐食材，烹调少油控盐。
 */
function calibrateComboItem(
  item: ComboItem,
  mealType: MealType,
  foods: Food[],
  // 成品菜内部的蔬菜是配菜（青椒 80g、蒜苗 50g 这类），保留菜谱
  // 原克数只封顶，不每样抬到 150g——此前每样蔬菜都抬到 150–250g，
  // 一顿四样蔬菜合计 700g，再缩放凑热量就成了 890g（用户截图）。
  dishVeg = false,
): ComboItem {
  const slot = comboSlotOf(item);
  const clamp = (g: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, g));
  let name = item.name;
  let grams = item.grams;
  if (slot === "staple") {
    if (name === "白米饭") name = "糙米饭";
    if (/糙米饭|藜麦饭|荞麦面/.test(name)) grams = mealType === "dinner" ? 90 : 100;
    else if (/粥/.test(name)) grams = 250;
    else if (name.includes("燕麦片")) grams = 40;
    else if (name.includes("全麦面包")) grams = 60;
    else if (name.includes("馒头")) grams = 80;
    else if (name.includes("粉丝")) grams = 40;
    else if (/土豆|山药|玉米|红薯|紫薯|南瓜|芋头|莲藕/.test(name)) {
      grams = mealType === "dinner" ? clamp(grams, 100, 150) : clamp(grams, 150, 180);
    } else if (/鹰嘴豆|红豆|绿豆/.test(name)) grams = 100;
    else grams = clamp(grams, 75, 100);
  } else if (slot === "protein") {
    if (name === "鸡蛋" || name === "鹌鹑蛋") grams = mealType === "breakfast" ? 100 : clamp(grams, 50, 100);
    else if (/豆浆/.test(name)) grams = mealType === "breakfast" ? 300 : clamp(grams, 200, 300);
    else if (/牛奶|燕麦奶|椰子水|拿铁/.test(name)) grams = mealType === "breakfast" ? 250 : clamp(grams, 200, 250);
    else if (/酸奶/.test(name)) grams = clamp(grams, 150, 200);
    else if (/奶酪|蛋白粉/.test(name)) grams = 30;
    else if (/豆腐/.test(name)) grams = mealType === "dinner" ? clamp(grams, 100, 120) : clamp(grams, 150, 200);
    else if (/豆干|香干/.test(name)) grams = clamp(grams, 80, 100);
    else if (/千张/.test(name)) grams = clamp(grams, 60, 80);
    else if (/天贝/.test(name)) grams = clamp(grams, 100, 120);
    else if (/毛豆|黑豆|扁豆/.test(name)) grams = clamp(grams, 100, 120);
    else if (/火腿|香肠|腊/.test(name)) grams = clamp(grams, 40, 60);
    else grams = mealType === "dinner" ? clamp(grams, 50, 100) : clamp(grams, 100, 150);
  } else if (slot === "veg") {
    grams = isFruit(name)
      ? clamp(grams, 100, 150)
      : dishVeg
        ? Math.min(grams, 200)
        : mealType === "breakfast"
          ? clamp(grams, 100, 200)
          : clamp(grams, 150, 250);
  }
  if (name === item.name && grams === item.grams) return item;
  const food = foods.find((f) => f.name === name);
  if (food) return itemFromFood(food, grams);
  const [resolved] = resolveComboItems([[name, grams]], foods);
  return resolved ?? rescaleComboItem(item, grams, foods);
}

function comboSlotOf(item: ComboItem): "staple" | "protein" | "veg" | null {
  const cat = normalizeCategory(item.category);
  if (cat === "主食") return "staple";
  if (cat === "蛋白质") return "protein";
  if (cat === "蔬菜") return "veg";
  return null;
}

/** 套餐缺哪样（固定公式）：碳水主食 + 蛋白成品菜 + 蔬菜齐全；
 * 午晚餐蛋白须含肉鱼虾，鸡蛋豆腐不能单独当一餐蛋白。加餐选 1 种。 */
/**
 * 一个菜就够（2026-12-27 用户定）：晚餐汤类、午餐炒饭拌饭烩饭、
 * 一锅焖菜本身就是一顿，只写菜本身，不硬拼主食/另配蔬菜/补肉；
 * 其他成品菜才按碳水+肉蛋白+蔬菜三样拼。分类口径与食谱库一致
 * （川菜酸汤不算汤类）。共 114 道：汤 52、炒饭拌饭 22、焖菜 40。
 */
function recipeCategoryOf(def: RecipeDef): string {
  const name = def[1];
  const tags = def[5];
  if (tags.includes("川菜") || /麻婆|干锅|香辣|酸汤|麻辣|椒麻|辣椒炒鸡蛋|鱼香|宫保|水煮|藤椒|酸辣|回锅|干煸/.test(name)) return "川菜";
  if (/炒饭|拌饭|饭$/.test(name)) return "炒饭拌饭";
  if (tags.includes("炖汤") || /汤|羹|粥/.test(name)) return "汤类";
  if (tags.includes("拌") || /凉拌|沙拉|捞汁|白灼/.test(name)) return "凉拌";
  if (/煎|烤/.test(name)) return "煎烤";
  if (tags.includes("蒸菜") || name.includes("蒸")) return "蒸菜一锅蒸";
  if (tags.includes("炖菜") || /炖|煲|卤|烧/.test(name)) return "炖煲";
  if (tags.includes("焖菜") || tags.includes("水油焖菜") || name.includes("焖")) return "焖菜";
  return "炒菜";
}

function oneDishDef(comboName: string, mealType: MealType): RecipeDef | undefined {
  const def = RECIPES.find((d) => d[1] === comboName && d[2] === mealType);
  if (!def) return undefined;
  const category = recipeCategoryOf(def);
  return category === "汤类" || category === "炒饭拌饭" || category === "焖菜" ? def : undefined;
}

function comboMissingSlots(items: ComboItem[], mealType: MealType, comboName = ""): string[] {
  const active = items.filter((i) => i.state === "normal");
  if (mealType === "snack") return active.length === 1 ? [] : ["加餐只选1种"];
  // 一个菜就够：汤/炒饭/一锅焖菜不要求主食、肉、另配蔬菜齐全。
  if (oneDishDef(comboName, mealType)) return active.length >= 1 ? [] : ["菜本身"];
  const missing: string[] = [];
  if (!active.some((i) => comboSlotOf(i) === "staple")) missing.push("主食");
  if (mealType === "lunch" || mealType === "dinner") {
    if (!active.some((i) => isMeatProtein(i.name))) missing.push("肉鱼虾");
    // 另配蔬菜：成品菜内部的蔬菜不算，须另有一份蔬菜。
    const def = RECIPES.find((d) => d[1] === comboName && d[2] === mealType);
    const dishNames = new Set((def?.[8] ?? []).map(([n]) => n));
    const sideVeg = active.some(
      (i) =>
        comboSlotOf(i) === "veg" &&
        !dishNames.has(i.name) &&
        ![...dishNames].some((n) => n.includes(i.name) || i.name.includes(n)) &&
        !(def === undefined && comboName.includes(i.name.replace(/（[^）]*）/g, ""))),
    );
    if (!sideVeg) missing.push("另配蔬菜");
  } else {
    if (!active.some((i) => comboSlotOf(i) === "protein")) missing.push("蛋白质");
    if (!active.some((i) => comboSlotOf(i) === "veg")) missing.push("蔬菜水果");
  }
  return missing;
}

function comboStructureOk(items: ComboItem[], mealType: MealType, comboName = ""): boolean {
  return comboMissingSlots(items, mealType, comboName).length === 0;
}

function rescaleComboItem(item: ComboItem, grams: number, foods: Food[]): ComboItem {
  const food = foods.find((f) => f.name === item.name);
  if (food) return itemFromFood(food, grams);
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
}

/** 补齐食材的固定选择：按菜名定版轮换（同一道菜每次配同一样，
 * 存进套餐后固定不变，不随机拼凑），避开成品菜里已有的食材。
 * 另配蔬菜午餐深色 2 拳头 200g、晚餐高水分 200g；无肉菜补的肉
 * 在鸡胸/虾仁/瘦牛肉（晚餐鳕鱼）间轮换，缺主食在低 GI 主食间轮换。 */
function fixedFill(
  mealType: MealType,
  slot: "staple" | "protein" | "veg",
  seedName: string,
  taken: Set<string>,
  foods: Food[],
  offset = 0,
): ComboItem | undefined {
  const options = COMBO_FILL[mealType][slot];
  if (options.length === 0) return undefined;
  const seed = [...seedName].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  // 补的食材优先选食材库里启用、且没标不爱吃/买不到的（如鳕鱼被
  // 停用时补肉轮换跳过鳕鱼），全不可用时才退回原轮换。
  const usable = (name: string): boolean => {
    const food = foods.find((f) => f.name === name);
    return !!food && food.enabled && food.preference !== "dislike" && food.preference !== "unavailable";
  };
  for (const requireUsable of [true, false]) {
    for (let k = 0; k < options.length; k++) {
      const picked = options[(seed + offset + k) % options.length];
      if (!picked || taken.has(picked[0])) continue;
      if (requireUsable && !usable(picked[0])) continue;
      const [item] = resolveComboItems([picked], foods);
      if (item) return item;
    }
  }
  return undefined;
}

function fixedSideVeg(mealType: MealType, seedName: string, taken: Set<string>, foods: Food[]): ComboItem | undefined {
  return fixedFill(mealType, "veg", seedName, taken, foods);
}

/**
 * 把一套食材补齐成固定公式一顿：成品菜食材完整保留不拆（鸡蛋番茄
 * 是一道菜），另配碳水主食和蔬菜；午晚餐没有肉鱼虾时补一份肉
 * （鸡蛋豆腐不能单独当一餐蛋白）。separateVeg 用于食谱收藏/加入：
 * 菜里的蔬菜不算另配蔬菜，固定再配一份蔬菜。
 */
function completeComboItems(
  items: ComboItem[],
  mealType: MealType,
  foods: Food[],
  seedName = "",
  separateVeg = false,
  // 客户自己上传的菜：已有蛋白（鸡蛋/豆腐也算）就不硬补肉，
  // 只补缺的主食/蔬菜，保留他喜欢的原样。
  keepProtein = false,
): ComboItem[] {
  const active = items.filter((i) => i.state === "normal");
  // 一个菜就够：汤/炒饭/一锅焖菜只留菜本身食材，不补主食蔬菜肉。
  const oneDish = seedName ? oneDishDef(seedName, mealType) : undefined;
  if (oneDish) {
    const dishNames = new Set(oneDish[8].map(([n]) => n));
    const dishOnly = active.filter((i) => dishNames.has(i.name));
    const base = dishOnly.length > 0 ? dishOnly : active;
    // 炒饭拌饭的饭是菜本身：菜里没写饭时保留搭配主食，不硬拼另配
    // 蔬菜/补肉，但也不能把饭裁掉只剩菜。
    if (
      recipeCategoryOf(oneDish) === "炒饭拌饭" &&
      !base.some((i) => comboSlotOf(i) === "staple")
    ) {
      const staple = active.find((i) => comboSlotOf(i) === "staple");
      if (staple) return [...base, staple];
    }
    return base;
  }
  if (mealType === "snack") {
    return active.slice(0, 1).map((i) =>
      comboSlotOf(i) === "veg" && i.grams > 200 ? rescaleComboItem(i, 200, foods) : i,
    );
  }
  const vegCount = active.filter((i) => comboSlotOf(i) === "veg" && !isFruit(i.name)).length;
  const kept = active.map((i) =>
    calibrateComboItem(i, mealType, foods, separateVeg || vegCount > 1),
  );
  const taken = new Set(kept.map((i) => i.name));
  const fill = (slot: "staple" | "protein", offset: number): ComboItem | undefined => {
    const item = fixedFill(mealType, slot, seedName, taken, foods, offset);
    if (item) taken.add(item.name);
    return item;
  };
  const staple = kept.some((i) => comboSlotOf(i) === "staple") ? undefined : fill("staple", 0);
  const protein =
    mealType === "lunch" || mealType === "dinner"
      ? kept.some((i) => isMeatProtein(i.name)) ||
        (keepProtein && kept.some((i) => comboSlotOf(i) === "protein"))
        ? undefined
        : fill("protein", 1)
      : kept.some((i) => comboSlotOf(i) === "protein")
        ? undefined
        : fill("protein", 1);
  const veg =
    separateVeg || !kept.some((i) => comboSlotOf(i) === "veg")
      ? fixedSideVeg(mealType, seedName, taken, foods)
      : undefined;
  // 顺序固定：碳水主食在前，成品菜食材居中（不拆），补的肉、另配蔬菜在后。
  const keptStaples = kept.filter((i) => comboSlotOf(i) === "staple");
  const keptDish = kept.filter((i) => comboSlotOf(i) !== "staple");
  return [
    ...(staple ? [staple] : []),
    ...keptStaples,
    ...keptDish,
    ...(protein ? [protein] : []),
    ...(veg ? [veg] : []),
  ];
}

/**
 * 无肉午晚餐套餐的固定替换（2026-12-27 用户定：蛋白以肉鱼虾为主，
 * 鸡蛋豆腐不能单独当一餐蛋白）：换成食谱库里含肉的成品菜，餐次不变。
 * [旧套餐名, 新食谱 id]
 */
const MEAT_COMBO_REPLACEMENTS: Record<string, string> = {
  "番茄炒蛋": "x029", // 番茄牛肉鸡蛋
  "白菜炖豆腐": "x047", // 牛肉炒菠菜
  "茄子蒸豆干": "x170", // 茄子炒肉末
  "木耳炒鸡蛋": "x007", // 木耳炒肉
  "海带豆腐汤": "x016", // 西兰花胡萝卜炒虾仁
  "冬瓜口蘑汤": "x078", // 冬瓜炒花甲
  "菠菜豆腐汤": "x048", // 清蒸鲈鱼配菠菜
  "豆芽炒鸡蛋": "y006", // 黄豆芽牛肉汤
  "油菜炒香菇": "z088", // 香菇蒸滑鸡
  "包菜炒鸡蛋": "x040", // 黄瓜炒虾仁
  "茄子拌豆干": "x075", // 丝瓜蒸肉丸
};

/**
 * 一次性把系统套餐与食谱收藏定版为固定公式（2026-12-27 用户定）：
 * 碳水主食 + 蛋白成品菜（食材完整不拆）+ 另配蔬菜，211；午晚餐
 * 含肉鱼虾，无肉的系统套餐换含肉成品菜；早餐按蛋白 15–25g 校准，
 * 晚餐蛋白 50–100g、主食少量、蔬菜 200g。只动没划掉/没标买不到
 * 的套餐，用户调整过的状态保留；纯自建套餐不动。定版后每套固定
 * 搭配，不随机拼凑。
 */
async function syncCombosFormulaV3(ctx: Ctx, foods: Food[]): Promise<void> {
  if (await kvGet(ctx, "combos_formula_v6")) return;
  const db = ctx.db<typeof schema>();
  const combos = await loadCombos(ctx);
  for (const combo of combos) {
    if (!combo.isPreset && combo.source !== "食谱收藏") continue;
    if (combo.items.some((i) => i.state !== "normal")) continue;
    const meal = combo.mealType;
    let name = combo.name;
    let items: ComboItem[];
    if (meal === "lunch" || meal === "dinner") {
      const replacementId =
        combo.isPreset && !combo.items.some((i) => isMeatProtein(i.name))
          ? MEAT_COMBO_REPLACEMENTS[combo.name]
          : undefined;
      const def =
        (replacementId ? RECIPES.find((d) => d[0] === replacementId && d[2] === meal) : undefined) ??
        RECIPES.find((d) => d[1] === combo.name && d[2] === meal);
      if (def) {
        name = def[1];
        const dish = resolveComboItems(def[8], foods).map((i) => calibrateComboItem(i, meal, foods, true));
        const dishNames = new Set(dish.map((i) => i.name));
        const existingStaple = combo.items.find((i) => comboSlotOf(i) === "staple" && !dishNames.has(i.name));
        const staple =
          (existingStaple ? calibrateComboItem(existingStaple, meal, foods) : undefined) ??
          (def[9] ? resolveComboItems([def[9]], foods).map((i) => calibrateComboItem(i, meal, foods))[0] : undefined) ??
          resolveComboItems([COMBO_FILL[meal].staple[0] ?? ["糙米饭", 100]], foods)[0];
        const existingVeg = combo.items.find(
          (i) =>
            comboSlotOf(i) === "veg" &&
            !dishNames.has(i.name) &&
            i.name !== staple?.name &&
            ![...dishNames].some((n) => n.includes(i.name) || i.name.includes(n)),
        );
        const taken = new Set([...dishNames, ...(staple ? [staple.name] : [])]);
        const veg = existingVeg
          ? rescaleComboItem(existingVeg, 200, foods)
          : fixedSideVeg(meal, name, taken, foods);
        items = [...(staple ? [staple] : []), ...dish, ...(veg ? [veg] : [])];
      } else {
        items = completeComboItems(combo.items, meal, foods, combo.name, true);
      }
    } else if (meal === "breakfast") {
      items = combo.items.map((i) => calibrateComboItem(i, meal, foods));
      // 每套固定三种菜名：成品菜里的蔬果不算第三样，另配一份蔬果。
      const breakfastSide: Record<string, [string, number]> = {
        "菠菜鸡蛋饼": ["圣女果", 150],
        "番茄鸡蛋荞麦面": ["黄瓜", 150],
      };
      const side = breakfastSide[combo.name];
      if (side && !items.some((i) => i.name === side[0])) {
        items = [...items, ...resolveComboItems([side], foods)];
      }
    } else {
      // 加餐选 1 种：两样拼的加餐定版为单样。
      const snackSingle: Record<string, [string, [string, number]]> = {
        "草莓酸奶": ["草莓", ["草莓", 150]],
        "核桃牛奶": ["核桃", ["核桃", 15]],
        "蓝莓酸奶": ["蓝莓", ["蓝莓", 100]],
      };
      const single = combo.isPreset ? snackSingle[combo.name] : undefined;
      if (!single) continue;
      name = single[0];
      items = resolveComboItems([single[1]], foods);
    }
    if (name === combo.name && comboItemSignature(items) === comboItemSignature(combo.items)) continue;
    await db
      .update(schema.combos)
      .set({ name, items: JSON.stringify(items) })
      .where(eq(schema.combos.id, combo.id));
  }
  await kvSet(ctx, "combos_formula_v6", "1");
}

/**
 * 早餐瓜果（2026-12-27 用户定，参考其减脂公式图）：早上不适合生菜、
 * 菠菜，早餐蔬果换小番茄/黄瓜/蓝莓/猕猴桃/苹果等瓜果。一次性把
 * 系统早餐套餐里的生菜/菠菜换掉（按套餐名定版轮换、避开套内已有
 * 食材，克数瓜果 100–150g）；带生菜/菠菜名的早餐菜一并改名换食材
 * （菠菜鸡蛋饼→番茄鸡蛋饼、千张卷生菜→千张卷黄瓜），用户划掉/
 * 标买不到的状态保留，自建套餐不动。午晚餐蔬菜不受影响。
 */
async function syncBreakfastFruitV1(ctx: Ctx, foods: Food[]): Promise<void> {
  if (await kvGet(ctx, "breakfast_fruit_v1")) return;
  const db = ctx.db<typeof schema>();
  const combos = await loadCombos(ctx);
  const options = COMBO_FILL.breakfast.veg;
  for (const combo of combos) {
    if (!combo.isPreset || combo.mealType !== "breakfast") continue;
    if (!combo.items.some((i) => i.name === "生菜" || i.name === "菠菜")) continue;
    let name = combo.name;
    const taken = new Set(
      combo.items.filter((i) => i.name !== "生菜" && i.name !== "菠菜").map((i) => i.name),
    );
    const seed = [...combo.name].reduce((a, ch) => a + ch.charCodeAt(0), 0);
    let cursor = 0;
    const pickFruit = (): [string, number] => {
      for (const requireUsable of [true, false]) {
        for (let k = 0; k < options.length; k++) {
          const picked = options[(seed + cursor + k) % options.length];
          if (!picked || taken.has(picked[0])) continue;
          const food = foods.find((f) => f.name === picked[0]);
          if (requireUsable && (!food || !food.enabled || food.preference === "dislike" || food.preference === "unavailable")) continue;
          cursor += k + 1;
          taken.add(picked[0]);
          return picked;
        }
      }
      return ["黄瓜", 150];
    };
    const swap = (item: ComboItem, def: [string, number]): ComboItem => {
      const [resolved] = resolveComboItems([def], foods);
      return resolved ? { ...resolved, state: item.state } : item;
    };
    let items: ComboItem[];
    if (name === "菠菜鸡蛋饼") {
      // 菜里的菠菜换番茄成番茄鸡蛋饼，另配的小番茄换黄瓜避免番茄叠番茄。
      name = "番茄鸡蛋饼";
      taken.add("番茄");
      items = combo.items.map((i) =>
        i.name === "菠菜" ? swap(i, ["番茄", 150]) : i.name === "圣女果" ? swap(i, ["黄瓜", 150]) : i,
      );
    } else if (name === "千张卷生菜" || name === "玉米千张生菜卷") {
      name = name === "千张卷生菜" ? "千张卷黄瓜" : "玉米千张黄瓜卷";
      taken.add("黄瓜");
      items = combo.items.map((i) => (i.name === "生菜" || i.name === "菠菜" ? swap(i, ["黄瓜", 150]) : i));
    } else {
      items = combo.items.map((i) => {
        if (i.name !== "生菜" && i.name !== "菠菜") return i;
        const def = pickFruit();
        name = name.split(i.name).join(def[0] === "圣女果" ? "小番茄" : def[0]);
        return swap(i, def);
      });
    }
    await db
      .update(schema.combos)
      .set({ name, items: JSON.stringify(items) })
      .where(eq(schema.combos.id, combo.id));
  }
  await kvSet(ctx, "breakfast_fruit_v1", "1");
}

/**
 * 食谱全拼套餐（2026-12-27 用户定）：439 道食谱全部按减脂公式图
 * 逻辑拼成套餐——碳水主食 + 肉蛋白成品菜（食材完整不拆）+ 另配
 * 蔬菜，211，午晚餐顿顿有肉（无肉菜补一份鸡胸/虾仁/瘦牛肉/鳕鱼，
 * 按菜名定版轮换），每套三种菜名显示；早餐/加餐套餐保留。
 * 一次性补齐缺的：已有同名同餐次套餐（系统套餐/食谱收藏/用户改过
 * 的）不重复插入、不覆盖用户调整；新插入的标系统套餐、来源
 * 「食谱全拼」。同步后用户删套餐不再塞回。
 */
async function syncAllRecipeCombosV1(ctx: Ctx, foods: Food[]): Promise<void> {
  if (await kvGet(ctx, "combos_all_recipes_v1")) return;
  const db = ctx.db<typeof schema>();
  const combos = await loadCombos(ctx);
  const existing = new Set(combos.map((c) => `${c.mealType}:${c.name}`));
  // 用户删掉的系统食谱/套餐不再塞回（removed_system_* 记录）。
  const removedRecipeIds = await loadRemovedRecipeIds(ctx);
  const removedComboKeys = new Set(
    (await loadRemovedCombos(ctx)).map((s) => systemComboKey(s.mealType, s.name)),
  );
  const values = RECIPES.filter(
    (def) =>
      !existing.has(`${def[2]}:${def[1]}`) &&
      !removedRecipeIds.has(def[0]) &&
      !removedComboKeys.has(systemComboKey(def[2], def[1])),
  ).map((def) => ({
    name: def[1],
    source: "食谱全拼",
    mealType: def[2],
    items: JSON.stringify(
      completeComboItems(recipeComboItems(def, foods), def[2], foods, def[1], true),
    ),
    isPreset: 1,
  }));
  for (let i = 0; i < values.length; i += 100) {
    await db.insert(schema.combos).values(values.slice(i, i + 100));
  }
  await kvSet(ctx, "combos_all_recipes_v1", "1");
}

/**
 * 全拼补齐食材可用性修复：补的肉/主食/另配蔬菜若是用户已停用或
 * 标了不爱吃/买不到的食材（如鳕鱼被停用），换成同槽位可用的
 * 轮换选择，整套不因补的食材不可用；成品菜本身的食材不动，
 * 用户划掉/标买不到的状态保留。
 */
async function syncAllRecipeCombosV2(ctx: Ctx, foods: Food[]): Promise<void> {
  if (await kvGet(ctx, "combos_all_recipes_v2")) return;
  const db = ctx.db<typeof schema>();
  const combos = await loadCombos(ctx);
  const unusable = (name: string): boolean => {
    const food = foods.find((f) => f.name === name);
    return !food || !food.enabled || food.preference === "dislike" || food.preference === "unavailable";
  };
  for (const combo of combos) {
    if (!combo.isPreset || combo.source !== "食谱全拼") continue;
    const def = RECIPES.find((d) => d[1] === combo.name && d[2] === combo.mealType);
    if (!def) continue;
    const dishNames = new Set([...def[8].map(([n]) => n), ...(def[9] ? [def[9][0]] : [])]);
    // 白米饭在套餐里校准为糙米饭，不算补的食材。
    if (dishNames.has("白米饭")) dishNames.add("糙米饭");
    const taken = new Set(combo.items.map((i) => i.name));
    let changed = false;
    const items = combo.items.map((item) => {
      if (dishNames.has(item.name) || !unusable(item.name)) return item;
      const slot = comboSlotOf(item);
      if (!slot) return item;
      taken.delete(item.name);
      const replacement = fixedFill(combo.mealType, slot, combo.name, taken, foods, slot === "protein" ? 1 : 0);
      if (!replacement || replacement.name === item.name) {
        taken.add(item.name);
        return item;
      }
      taken.add(replacement.name);
      changed = true;
      return { ...replacement, state: item.state };
    });
    if (changed) {
      await db
        .update(schema.combos)
        .set({ items: JSON.stringify(items) })
        .where(eq(schema.combos.id, combo.id));
    }
  }
  await kvSet(ctx, "combos_all_recipes_v2", "1");
}

/**
 * 早餐扩套（2026-12-27 用户定，参考其减脂公式图早餐搭配）：早餐从
 * 15 套扩到 65 套。每套固定公式：低 GI 碳水 1 份（燕麦/全麦/红薯/
 * 玉米/粥等）+ 优质蛋白 15–25g（鸡蛋+豆浆/牛奶、希腊酸奶、虾仁、
 * 鸡胸、豆干+豆浆等）+ 瓜果 100–150g（小番茄/黄瓜/蓝莓/猕猴桃/
 * 苹果/草莓，不用生菜菠菜）。一次性补齐：同名或同食材组合的已有
 * 早餐不重复，用户删后不塞回。
 * [name, [[foodName, grams], ...]]
 */
const BREAKFAST_EXPAND_DEFS: [string, [string, number][]][] = [
  ["燕麦鸡蛋豆浆蓝莓", [["燕麦片（干）", 40], ["鸡蛋", 100], ["豆浆（无糖）", 300], ["蓝莓", 100]]],
  ["燕麦希腊酸奶草莓", [["燕麦片（干）", 40], ["希腊酸奶（无糖）", 170], ["草莓", 120]]],
  ["燕麦蛋奶猕猴桃", [["燕麦片（干）", 40], ["鸡蛋", 100], ["低脂牛奶", 250], ["猕猴桃", 100]]],
  ["燕麦蛋白粉蓝莓", [["燕麦片（干）", 40], ["蛋白粉（乳清）", 30], ["蓝莓", 100]]],
  ["全麦鸡蛋豆浆苹果", [["全麦面包", 60], ["鸡蛋", 100], ["豆浆（无糖）", 300], ["苹果", 150]]],
  ["全麦奶酪蛋黄瓜", [["全麦面包", 60], ["奶酪", 30], ["鸡蛋", 50], ["黄瓜", 150]]],
  ["全麦鸡胸小番茄", [["全麦面包", 70], ["鸡胸肉", 100], ["圣女果", 150]]],
  ["全麦虾仁蛋黄瓜", [["全麦面包", 60], ["虾仁", 80], ["鸡蛋", 50], ["黄瓜", 150]]],
  ["馒头豆干豆浆黄瓜", [["全麦馒头", 80], ["豆干", 50], ["豆浆（无糖）", 300], ["黄瓜", 150]]],
  ["馒头鸡蛋豆浆小番茄", [["全麦馒头", 80], ["鸡蛋", 100], ["豆浆（无糖）", 300], ["圣女果", 150]]],
  ["馒头千张豆浆黄瓜", [["全麦馒头", 80], ["千张（豆皮）", 60], ["豆浆（无糖）", 200], ["黄瓜", 150]]],
  ["玉米鸡蛋豆浆蓝莓", [["玉米", 200], ["鸡蛋", 100], ["豆浆（无糖）", 300], ["蓝莓", 100]]],
  ["玉米希腊酸奶苹果", [["玉米", 200], ["希腊酸奶（无糖）", 170], ["苹果", 150]]],
  ["玉米虾仁蛋小番茄", [["玉米", 200], ["虾仁", 80], ["鸡蛋", 50], ["圣女果", 150]]],
  ["玉米毛豆豆浆黄瓜", [["玉米", 200], ["毛豆", 100], ["豆浆（无糖）", 200], ["黄瓜", 150]]],
  ["红薯蛋奶蓝莓", [["红薯", 200], ["鸡蛋", 100], ["低脂牛奶", 250], ["蓝莓", 100]]],
  ["红薯希腊酸奶猕猴桃", [["红薯", 200], ["希腊酸奶（无糖）", 170], ["猕猴桃", 100]]],
  ["红薯鸡胸黄瓜", [["红薯", 200], ["鸡胸肉", 80], ["黄瓜", 150]]],
  ["红薯酸奶蛋草莓", [["红薯", 200], ["无糖酸奶", 200], ["鸡蛋", 100], ["草莓", 120]]],
  ["紫薯鸡蛋豆浆苹果", [["紫薯", 180], ["鸡蛋", 100], ["豆浆（无糖）", 300], ["苹果", 150]]],
  ["紫薯希腊酸奶蓝莓", [["紫薯", 180], ["希腊酸奶（无糖）", 170], ["蓝莓", 100]]],
  ["紫薯豆干豆浆小番茄", [["紫薯", 180], ["豆干", 50], ["豆浆（无糖）", 300], ["圣女果", 150]]],
  ["芋头蛋奶小番茄", [["芋头", 200], ["鸡蛋", 100], ["低脂牛奶", 250], ["圣女果", 150]]],
  ["芋头虾仁蛋黄瓜", [["芋头", 200], ["虾仁", 80], ["鸡蛋", 50], ["黄瓜", 150]]],
  ["芋头毛豆豆浆苹果", [["芋头", 200], ["毛豆", 100], ["豆浆（无糖）", 200], ["苹果", 150]]],
  ["小米粥鸡蛋豆浆黄瓜", [["小米粥", 300], ["鸡蛋", 100], ["豆浆（无糖）", 300], ["黄瓜", 150]]],
  ["小米粥豆腐蛋小番茄", [["小米粥", 300], ["老豆腐", 120], ["鸡蛋", 50], ["圣女果", 150]]],
  ["小米粥虾仁蛋蓝莓", [["小米粥", 300], ["虾仁", 80], ["鸡蛋", 50], ["蓝莓", 100]]],
  ["小米粥豆干豆浆苹果", [["小米粥", 300], ["豆干", 50], ["豆浆（无糖）", 300], ["苹果", 150]]],
  ["杂粮粥鸡蛋豆浆蓝莓", [["杂粮粥", 300], ["鸡蛋", 100], ["豆浆（无糖）", 300], ["蓝莓", 100]]],
  ["杂粮粥毛豆豆浆小番茄", [["杂粮粥", 300], ["毛豆", 100], ["豆浆（无糖）", 200], ["圣女果", 150]]],
  ["杂粮粥鸡胸黄瓜", [["杂粮粥", 300], ["鸡胸肉", 80], ["黄瓜", 150]]],
  ["杂粮粥千张豆浆苹果", [["杂粮粥", 300], ["千张（豆皮）", 60], ["豆浆（无糖）", 200], ["苹果", 150]]],
  ["南瓜鸡蛋豆浆猕猴桃", [["南瓜", 250], ["鸡蛋", 100], ["豆浆（无糖）", 300], ["猕猴桃", 100]]],
  ["南瓜燕麦希腊酸奶草莓", [["南瓜", 250], ["燕麦片（干）", 40], ["希腊酸奶（无糖）", 170], ["草莓", 120]]],
  ["南瓜燕麦虾仁蛋黄瓜", [["南瓜", 250], ["燕麦片（干）", 40], ["虾仁", 80], ["鸡蛋", 50], ["黄瓜", 150]]],
  ["荞麦面鸡蛋豆浆黄瓜", [["荞麦面（熟）", 150], ["鸡蛋", 100], ["豆浆（无糖）", 300], ["黄瓜", 150]]],
  ["荞麦面鸡胸小番茄", [["荞麦面（熟）", 150], ["鸡胸肉", 80], ["圣女果", 150]]],
  ["荞麦面虾仁蛋蓝莓", [["荞麦面（熟）", 150], ["虾仁", 80], ["鸡蛋", 50], ["蓝莓", 100]]],
  ["土豆蛋奶小番茄", [["土豆", 200], ["鸡蛋", 100], ["低脂牛奶", 250], ["圣女果", 150]]],
  ["土豆希腊酸奶黄瓜", [["土豆", 200], ["希腊酸奶（无糖）", 170], ["黄瓜", 150]]],
  ["土豆鸡胸苹果", [["土豆", 200], ["鸡胸肉", 80], ["苹果", 150]]],
  ["山药鸡蛋豆浆草莓", [["山药", 200], ["鸡蛋", 100], ["豆浆（无糖）", 300], ["草莓", 120]]],
  ["山药豆腐蛋黄瓜", [["山药", 200], ["老豆腐", 120], ["鸡蛋", 50], ["黄瓜", 150]]],
  ["山药毛豆豆浆猕猴桃", [["山药", 200], ["毛豆", 100], ["豆浆（无糖）", 200], ["猕猴桃", 100]]],
  ["燕麦酸奶蛋苹果", [["燕麦片（干）", 40], ["无糖酸奶", 200], ["鸡蛋", 100], ["苹果", 150]]],
  ["全麦希腊酸奶蓝莓", [["全麦面包", 60], ["希腊酸奶（无糖）", 170], ["蓝莓", 100]]],
  ["玉米蛋奶猕猴桃", [["玉米", 200], ["鸡蛋", 100], ["低脂牛奶", 250], ["猕猴桃", 100]]],
  ["红薯豆干豆浆小番茄", [["红薯", 200], ["豆干", 50], ["豆浆（无糖）", 300], ["圣女果", 150]]],
  ["紫薯虾仁蛋黄瓜", [["紫薯", 180], ["虾仁", 80], ["鸡蛋", 50], ["黄瓜", 150]]],
  ["小米粥鹌鹑蛋橙子", [["小米粥", 300], ["鹌鹑蛋", 100], ["牛奶", 200], ["橙子", 150]]],
  ["杂粮粥豆腐蛋猕猴桃", [["杂粮粥", 300], ["老豆腐", 120], ["鸡蛋", 50], ["猕猴桃", 100]]],
  ["南瓜燕麦豆干豆浆苹果", [["南瓜", 250], ["燕麦片（干）", 40], ["豆干", 50], ["豆浆（无糖）", 300], ["苹果", 150]]],
  ["芋头希腊酸奶蓝莓", [["芋头", 200], ["希腊酸奶（无糖）", 170], ["蓝莓", 100]]],
  ["馒头鸡胸小番茄", [["全麦馒头", 80], ["鸡胸肉", 80], ["圣女果", 150]]],
];

async function syncBreakfastExpandV1(ctx: Ctx, foods: Food[]): Promise<void> {
  if (await kvGet(ctx, "breakfast_expand_v1")) return;
  const db = ctx.db<typeof schema>();
  const combos = await loadCombos(ctx);
  const breakfast = combos.filter((c) => c.mealType === "breakfast");
  const names = new Set(breakfast.map((c) => c.name));
  const signatures = new Set(
    breakfast.map((c) => c.items.map((i) => i.name).sort().join("|")),
  );
  const removedComboKeys = new Set(
    (await loadRemovedCombos(ctx)).map((s) => systemComboKey(s.mealType, s.name)),
  );
  const values: { name: string; source: string; mealType: MealType; items: string; isPreset: number }[] = [];
  for (const [name, defItems] of BREAKFAST_EXPAND_DEFS) {
    if (breakfast.length + values.length >= 65) break;
    const signature = defItems.map(([n]) => n).sort().join("|");
    if (names.has(name) || signatures.has(signature)) continue;
    if (removedComboKeys.has(systemComboKey("breakfast", name))) continue;
    names.add(name);
    signatures.add(signature);
    values.push({
      name,
      source: "早餐公式",
      mealType: "breakfast",
      items: JSON.stringify(resolveComboItems(defItems, foods)),
      isPreset: 1,
    });
  }
  if (values.length > 0) await db.insert(schema.combos).values(values);
  await kvSet(ctx, "breakfast_expand_v1", "1");
}

/**
 * 一个菜就够一次性裁剪：汤/炒饭/一锅焖菜的系统套餐去掉硬拼的
 * 主食、另配蔬菜和补的肉，只留菜本身食材（用户划掉/标买不到的
 * 状态保留）；自建套餐不动。之后生成/收藏走 completeComboItems
 * 的一个菜逻辑，不再拼。
 */
async function syncOneDishV1(ctx: Ctx): Promise<void> {
  if (await kvGet(ctx, "one_dish_v1")) return;
  const db = ctx.db<typeof schema>();
  const combos = await loadCombos(ctx);
  for (const combo of combos) {
    if (!combo.isPreset && combo.source !== "食谱收藏") continue;
    const def = oneDishDef(combo.name, combo.mealType);
    if (!def) continue;
    const dishNames = new Set(def[8].map(([n]) => n));
    const items = combo.items.filter((i) => dishNames.has(i.name));
    if (items.length === 0 || items.length === combo.items.length) continue;
    await db
      .update(schema.combos)
      .set({ items: JSON.stringify(items) })
      .where(eq(schema.combos.id, combo.id));
  }
  await kvSet(ctx, "one_dish_v1", "1");
}

/**
 * 焖菜全归晚餐（2026-12-27 用户定）：一锅焖菜食谱定义已全改晚餐
 * （40 道，午餐 20 道挪晚餐，食谱午 233/晚 206）；存量午餐焖菜套餐
 * 一次性改晚餐（焖菜食谱同名套餐，或菜名带「焖」的套餐），一周/
 * 今日午餐排了焖菜的只重抽那一顿午餐、其余不动。之后生成按餐次
 * 从套餐库抽，午餐不会再抽到焖菜，冰箱推荐同理只推晚餐。
 */
async function syncBraisedDinnerV1(
  ctx: Ctx,
  foods: Food[],
  settings: Settings,
  week: Week | null,
  today: Today | null,
  combos: Combo[],
): Promise<{ week: Week | null; today: Today | null }> {
  if (await kvGet(ctx, "braised_dinner_v1")) return { week, today };
  const braisedNames = new Set(
    RECIPES.filter((def) => recipeCategoryOf(def) === "焖菜").map((def) => def[1]),
  );
  const isBraised = (name: string): boolean => braisedNames.has(name) || name.includes("焖");
  const db = ctx.db<typeof schema>();
  for (const combo of combos) {
    if (combo.mealType !== "lunch" || !isBraised(combo.name)) continue;
    await db
      .update(schema.combos)
      .set({ mealType: "dinner" })
      .where(eq(schema.combos.id, combo.id));
    combo.mealType = "dinner";
  }
  const redrawBraisedLunch = (meals: Meal[], avoidComboNames: Set<string>): Meal[] =>
    meals.map((meal) => {
      if (meal.mealType !== "lunch" || !meal.comboName || !isBraised(meal.comboName)) return meal;
      const result = drawMeal(foods, settings, "lunch", usageFromWeek(week), [], combos, "", false, {
        avoidComboNames,
      });
      return result.meal ?? meal;
    });
  if (week && week.days.some((d) => d.meals.some((m) => m.mealType === "lunch" && m.comboName && isBraised(m.comboName)))) {
    const avoidComboNames = new Set(
      week.days.flatMap((d) => d.meals.map((m) => m.comboName).filter((n): n is string => Boolean(n))),
    );
    week = {
      ...week,
      days: week.days.map((day) => buildDay(day.dayLabel, sortMeals(redrawBraisedLunch(day.meals, avoidComboNames)))),
    };
    await kvSet(ctx, "week", JSON.stringify(week));
  }
  if (today && today.meals.some((m) => m.mealType === "lunch" && m.comboName && isBraised(m.comboName))) {
    const avoidComboNames = new Set(
      (week?.days.flatMap((d) => d.meals) ?? today.meals)
        .map((m) => m.comboName)
        .filter((n): n is string => Boolean(n)),
    );
    today = { date: today.date, meals: sortMeals(redrawBraisedLunch(today.meals, avoidComboNames)) };
    await kvSet(ctx, "today", JSON.stringify(today));
  }
  await kvSet(ctx, "braised_dinner_v1", "1");
  return { week, today };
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
  const removedComboKeys = new Set(
    (await loadRemovedCombos(ctx)).map((s) => systemComboKey(s.mealType, s.name)),
  );
  const values = DEFAULT_COMBOS.filter(
    ([name, , mealType]) => !removedComboKeys.has(systemComboKey(mealType, name)),
  ).map(([name, source, mealType, items]) => ({
    name,
    source,
    mealType,
    items: JSON.stringify(resolveComboItems(items, foods)),
    isPreset: 1,
  }));
  if (values.length > 0) await db.insert(schema.combos).values(values);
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
  const removedComboKeys = new Set(
    (await loadRemovedCombos(ctx)).map((s) => systemComboKey(s.mealType, s.name)),
  );
  for (const [name, source, mealType, defItems] of DEFAULT_COMBOS) {
    const existing = presets.find((c) => c.name === name && c.mealType === mealType);
    if (!existing && removedComboKeys.has(systemComboKey(mealType, name))) {
      continue;
    }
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
/**
 * 211 份量一次性修复（2026-12-27 用户截图）：存量系统套餐里成品
 * 菜配菜曾被每样抬到 150g（青椒 80→150、蒜苗 50→150），已排的
 * 一周/今日餐单还按热量预算放大过（蔬菜合计 890g）。系统套餐按
 * 食谱原克数重建并封顶到 211 正常份量，已排餐单原地封顶重算
 * 营养（不重抽、不换菜）；用户划掉/标买不到的套餐与自建套餐
 * 不动。之后抽一顿/一周/今日生成都走 comboToMeal 的 211 封顶，
 * 不再放大凑热量。
 */
async function syncPortion211V1(
  ctx: Ctx,
  foods: Food[],
  settings: Settings,
  week: Week | null,
  today: Today | null,
  combos: Combo[],
): Promise<{ week: Week | null; today: Today | null; combos: Combo[] }> {
  if (await kvGet(ctx, "portion211_v1")) return { week, today, combos };
  const db = ctx.db<typeof schema>();
  let combosChanged = false;
  for (const combo of combos) {
    if (!combo.isPreset && combo.source !== "食谱收藏") continue;
    if (combo.items.some((i) => i.state !== "normal")) continue;
    const def = combo.isPreset
      ? RECIPES.find((d) => d[1] === combo.name && d[2] === combo.mealType)
      : undefined;
    const baseItems = def
      ? completeComboItems(recipeComboItems(def, foods), combo.mealType, foods, def[1], true)
      : combo.items;
    const raw: { food: Food; grams: number }[] = [];
    let resolvable = true;
    for (const item of baseItems) {
      const food = resolveComboFood(item, foods);
      if (!food) {
        resolvable = false;
        break;
      }
      raw.push({ food, grams: item.grams });
    }
    if (!resolvable) continue;
    const grams = normalizePortionGrams(raw, settings, combo.mealType, false);
    const items = baseItems.map((item, i) => {
      const food = raw[i]?.food;
      const nextGrams = grams[i] ?? item.grams;
      return food
        ? { ...itemFromFood(food, nextGrams, item.label, nextGrams === item.grams ? item.qty : undefined), state: item.state }
        : item;
    });
    if (comboItemSignature(items) === comboItemSignature(combo.items)) continue;
    await db
      .update(schema.combos)
      .set({ items: JSON.stringify(items) })
      .where(eq(schema.combos.id, combo.id));
    combosChanged = true;
  }
  const fixMeal = (meal: Meal): Meal => {
    const raw: { food: Food; grams: number }[] = [];
    for (const item of meal.items) {
      const food = foods.find((f) => f.id === item.foodId) ?? foods.find((f) => f.name === item.name);
      if (!food) return meal;
      raw.push({ food, grams: item.grams });
    }
    const items = mealItemsFromPortions(raw, settings, meal.mealType, false);
    return { ...meal, items, ...totalsOf(items) };
  };
  let nextWeek = week;
  if (week) {
    nextWeek = {
      ...week,
      days: week.days.map((day) => buildDay(day.dayLabel, sortMeals(day.meals.map(fixMeal)))),
    };
    await kvSet(ctx, "week", JSON.stringify(nextWeek));
  }
  let nextToday = today;
  if (today && today.meals.length > 0) {
    nextToday = { ...today, meals: sortMeals(today.meals.map(fixMeal)) };
    await kvSet(ctx, "today", JSON.stringify(nextToday));
  }
  await kvSet(ctx, "portion211_v1", "1");
  return {
    week: nextWeek,
    today: nextToday,
    combos: combosChanged ? await loadCombos(ctx) : combos,
  };
}

/**
 * 热量补足一次性修复：此前生成只补午晚餐、打分又把热量信号淹没，
 * 1600 目标一周日均只有约 1160；炒饭拌饭套餐还把饭裁掉了
 * （生菜牛肉口蘑饭 202kcal、没有饭）。存量系统套餐把饭加回，
 * 已排一周/今日不换菜、原地按新上限补足克数重算营养。
 */
async function syncCalorieFillV1(
  ctx: Ctx,
  foods: Food[],
  settings: Settings,
  week: Week | null,
  today: Today | null,
  combos: Combo[],
): Promise<{ week: Week | null; today: Today | null; combos: Combo[] }> {
  if (await kvGet(ctx, "calorie_fill_v1")) return { week, today, combos };
  const db = ctx.db<typeof schema>();
  let combosChanged = false;
  for (const combo of combos) {
    if (!combo.isPreset && combo.source !== "食谱收藏") continue;
    if (combo.items.some((i) => i.state !== "normal")) continue;
    const def = oneDishDef(combo.name, combo.mealType);
    if (!def || recipeCategoryOf(def) !== "炒饭拌饭" || !def[9]) continue;
    if (combo.items.some((i) => comboSlotOf(i) === "staple")) continue;
    const [staple] = resolveComboItems([def[9]], foods);
    if (!staple) continue;
    const items = [...combo.items, staple];
    await db
      .update(schema.combos)
      .set({ items: JSON.stringify(items) })
      .where(eq(schema.combos.id, combo.id));
    combosChanged = true;
  }
  const fixMeal = (meal: Meal): Meal => {
    let items = meal.items;
    const def = meal.comboName ? oneDishDef(meal.comboName, meal.mealType) : undefined;
    if (
      def &&
      recipeCategoryOf(def) === "炒饭拌饭" &&
      def[9] &&
      !items.some((i) => i.category === "主食")
    ) {
      const [staple] = resolveComboItems([def[9]], foods);
      const food = staple ? resolveComboFood(staple, foods) : undefined;
      if (staple && food) items = [...items, mealItemFromFood(food, staple.grams)];
    }
    const raw: { food: Food; grams: number }[] = [];
    for (const item of items) {
      const food = foodIndex(foods).byId.get(item.foodId) ?? foodIndex(foods).byName.get(item.name);
      if (!food) return meal;
      raw.push({ food, grams: item.grams });
    }
    const filled = mealItemsFromPortions(raw, settings, meal.mealType, true);
    return { ...meal, items: filled, ...totalsOf(filled) };
  };
  let nextWeek = week;
  if (week) {
    nextWeek = {
      ...week,
      days: week.days.map((day) => buildDay(day.dayLabel, sortMeals(day.meals.map(fixMeal)))),
    };
    await kvSet(ctx, "week", JSON.stringify(nextWeek));
  }
  let nextToday = today;
  if (today && today.meals.length > 0) {
    nextToday = { ...today, meals: sortMeals(today.meals.map(fixMeal)) };
    await kvSet(ctx, "today", JSON.stringify(nextToday));
  }
  await kvSet(ctx, "calorie_fill_v1", "1");
  return {
    week: nextWeek,
    today: nextToday,
    combos: combosChanged ? await loadCombos(ctx) : combos,
  };
}

function resolveComboFood(item: ComboItem, foods: Food[]): Food | undefined {
  const index = foodIndex(foods);
  return (
    (item.foodId !== null ? index.byId.get(item.foodId) : undefined) ??
    index.byName.get(item.name)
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

/**
 * 211 正常份量（2026-12-27 用户截图核实）：抽一顿标题只显示三种
 * 菜名（主食+成品菜+另配蔬菜），明细食材克数按 211 正常份量，
 * 不能放大凑热量。此前套餐按热量预算缩放，每样蔬菜上限 250g，
 * 四样蔬菜合计 890g、鸡腿 180g 硬凑 640kcal。现在：蔬菜总量
 * 午餐 ≤250g/晚餐 ≤200g（成品菜配菜与另配蔬菜合计，按原比例
 * 分摊）、瓜果 ≤150g、肉鱼虾总量午餐 ≤150g/晚餐 ≤110g、主食
 * 饭面午餐 ≤150g（低碳 ≤110g）/晚餐 ≤120g、薯芋玉米 ≤200/150g。
 * 热量不够预算时只在上述正常份量上限内把主食/肉补到上限，
 * 仍不够就如实低于预算，不再放大任何一样。
 */
/** 份量上限随每日热量目标缩放：1400 为基准，目标高的人主食/肉
 *  正常份量本来就更大，目标低则收紧。蔬菜/瓜果上限不缩放，
 *  不靠堆蔬菜凑热量（用户截图的 890g 蔬菜不再出现）。 */
function goalFactor(settings: Settings): number {
  return Math.min(1.4, Math.max(0.85, settings.calorieGoal / 1400));
}

function stapleCapGrams(name: string, mealType: MealType, settings: Settings): number {
  const f = goalFactor(settings);
  if (name.includes("燕麦片")) return Math.round(50 * f);
  if (name.includes("全麦面包") || name.includes("馒头")) return Math.round(90 * f);
  if (name.includes("粥")) return Math.min(300, Math.round(250 * f));
  if (name.includes("粉丝")) return Math.round(50 * f);
  if (name.includes("饺子皮")) return Math.round(90 * f);
  if (name.includes("魔芋")) return 200;
  if (/土豆|山药|玉米|红薯|紫薯|南瓜|芋头|莲藕/.test(name)) {
    return Math.round((mealType === "dinner" ? 170 : 220) * f);
  }
  if (mealType === "dinner") return Math.round(130 * f);
  if (mealType === "lunch") return Math.round((settings.preference === "lowCarb" ? 125 : 160) * f);
  return Math.round(150 * f);
}

function normalizePortionGrams(
  raw: { food: Food; grams: number }[],
  settings: Settings,
  mealType: MealType,
  // 新抽/新加入的餐单可在 211 上限内补主食/肉；修复存量餐单只封顶。
  fillToCap: boolean,
): number[] {
  const grams = raw.map((r) => r.grams);
  const capGroup = (match: (r: { food: Food }) => boolean, cap: number) => {
    const idx = raw.map((r, i) => (match(r) ? i : -1)).filter((i) => i >= 0);
    const total = idx.reduce((a, i) => a + (grams[i] ?? 0), 0);
    if (total > cap && total > 0) {
      for (const i of idx) grams[i] = Math.max(10, ((grams[i] ?? 0) * cap) / total);
    }
  };
  const f = goalFactor(settings);
  const meatCap = Math.round((mealType === "dinner" ? 120 : mealType === "snack" ? 100 : 160) * f);
  capGroup(
    (r) => r.food.category === "蔬菜" && !isFruit(r.food.name),
    mealType === "lunch" ? 250 : 200,
  );
  capGroup((r) => isFruit(r.food.name), 150);
  capGroup((r) => isMeatProtein(r.food.name), meatCap);
  // 双主食合计封顶：玉米+藜麦饭、南瓜+燕麦这类一顿两份主食，
  // 合计不超过其中一份的上限，不再两份都按整份给。
  const stapleIdx = raw.map((r, i) => (r.food.category === "主食" ? i : -1)).filter((i) => i >= 0);
  if (stapleIdx.length > 1) {
    const stapleGroupCap = Math.max(
      ...stapleIdx.map((i) => stapleCapGrams((raw[i] as { food: Food }).food.name, mealType, settings)),
    );
    capGroup((r) => r.food.category === "主食", stapleGroupCap);
  }
  raw.forEach((r, i) => {
    if (r.food.category === "主食") {
      grams[i] = Math.min(grams[i] ?? 0, stapleCapGrams(r.food.name, mealType, settings));
    } else if (r.food.name.includes("鸡蛋") || r.food.name.includes("鹌鹑蛋")) {
      grams[i] = Math.min(grams[i] ?? 0, 100);
    } else if (r.food.name.includes("豆腐")) {
      grams[i] = Math.min(grams[i] ?? 0, 200);
    } else if (r.food.category === "坚果") {
      grams[i] = Math.min(grams[i] ?? 0, 25);
    }
    // 干货/小份配菜封顶：虾米虾皮紫菜银耳这类按小份，不补成主荤。
    const SMALL_CAPS: [string, number][] = [
      ["虾米", 25], ["虾皮", 25], ["紫菜", 20], ["银耳", 30],
      ["火腿", 60], ["香肠", 60], ["腊", 60], ["白芝麻", 15],
      ["枸杞", 20], ["柠檬", 80],
    ];
    const small = SMALL_CAPS.find(([key]) => r.food.name.includes(key));
    if (small) grams[i] = Math.min(grams[i] ?? 0, small[1]);
  });
  if (fillToCap) {
    // 每餐都在 211 上限内补足到预算（此前只补午晚餐，早餐 263kcal
    // 对 480 预算、加餐中位 79 对 160 都不补）。只补差额、不整组
    // 顶到上限，低目标时不 overshoot。
    const target = mealBudget(settings, mealType);
    const kcalOf = (i: number) => {
      const r = raw[i] as { food: Food };
      return r.food.grams > 0 ? (r.food.kcal / r.food.grams) * (grams[i] ?? 0) : 0;
    };
    const kcalNow = () => raw.reduce((a, _r, i) => a + kcalOf(i), 0);
    const fillGroup = (
      match: (r: { food: Food }) => boolean,
      capOf: (r: { food: Food }) => number,
      groupCap?: number,
    ) => {
      const need = target - kcalNow();
      if (need <= 0) return;
      const idx = raw.map((r, i) => (match(r) ? i : -1)).filter((i) => i >= 0);
      const total = idx.reduce((a, i) => a + (grams[i] ?? 0), 0);
      const groupKcal = idx.reduce((a, i) => a + kcalOf(i), 0);
      const capTotal = Math.min(
        groupCap ?? Number.POSITIVE_INFINITY,
        idx.reduce((a, i) => a + capOf(raw[i] as { food: Food }), 0),
      );
      if (total <= 0 || total >= capTotal || groupKcal <= 0) return;
      const ratio = Math.min(capTotal / total, 1 + need / groupKcal);
      for (const i of idx) {
        const r = raw[i] as { food: Food };
        grams[i] = Math.min(capOf(r), (grams[i] ?? 0) * ratio);
      }
    };
    const stapleGroupCap =
      stapleIdx.length > 0
        ? Math.max(
            ...stapleIdx.map((i) => stapleCapGrams((raw[i] as { food: Food }).food.name, mealType, settings)),
          )
        : undefined;
    const fillStaple = () =>
      fillGroup(
        (r) => r.food.category === "主食" && !/粉丝|饺子皮|魔芋/.test(r.food.name),
        (r) => stapleCapGrams(r.food.name, mealType, settings),
        stapleGroupCap,
      );
    const fillMeat = () =>
      fillGroup(
        (r) =>
          isMeatProtein(r.food.name) &&
          !/虾米|虾皮|火腿|香肠|腊/.test(r.food.name),
        () => meatCap,
        meatCap,
      );
    // 蛋/豆制品/奶豆浆也可在上限内补（早餐酸奶 60g、午晚千张豆干），
    // 小份干货火腿香肠只补到小份上限。
    const proteinCapOf = (r: { food: Food }): number => {
      const name = r.food.name;
      if (/鸡蛋|鹌鹑蛋/.test(name)) return 100;
      if (/豆浆/.test(name)) return 300;
      if (/牛奶|燕麦奶|椰子水|拿铁/.test(name)) return 250;
      if (/酸奶/.test(name)) return 200;
      if (/豆腐/.test(name)) return 200;
      if (/豆干|香干/.test(name)) return 110;
      if (/千张/.test(name)) return 90;
      if (/火腿|香肠|腊/.test(name)) return 60;
      if (/奶酪|蛋白粉/.test(name)) return 30;
      return Math.round(150 * f);
    };
    const fillProtein = () =>
      fillGroup(
        (r) => r.food.category === "蛋白质" && !isMeatProtein(r.food.name) && !/虾米|虾皮/.test(r.food.name),
        proteinCapOf,
      );
    const fillNut = () => fillGroup((r) => r.food.category === "坚果", () => 25);
    // 高蛋白/低碳先补蛋白，均衡先补主食；都只补到上限为止。
    if (settings.preference === "balanced" && mealType !== "snack") {
      fillStaple();
      fillMeat();
      fillProtein();
    } else {
      fillMeat();
      fillProtein();
      fillStaple();
    }
    fillNut();
  }
  // 蛋白类食材总量封顶（肉+蛋+豆制品合计，奶饮豆浆不计）：成品菜
  // 已有千张/豆腐/鸡蛋时补的肉不再整份叠上去，211 蛋白只占四分之一。
  capGroup(
    (r) =>
      r.food.category === "蛋白质" &&
      !/豆浆|牛奶|酸奶|燕麦奶|椰子水|拿铁|奶酪|蛋白粉/.test(r.food.name),
    Math.round((mealType === "lunch" ? 240 : mealType === "dinner" ? 200 : 180) * f),
  );
  return grams.map((g) => Math.max(5, Math.round(g / 5) * 5));
}

function mealItemsFromPortions(
  raw: { food: Food; grams: number }[],
  settings: Settings,
  mealType: MealType,
  fillToCap: boolean,
): MealItem[] {
  const grams = normalizePortionGrams(raw, settings, mealType, fillToCap);
  return raw.map((r, i) => {
    const g = grams[i] ?? r.grams;
    const ratio = r.food.grams > 0 ? g / r.food.grams : 1;
    return {
      foodId: r.food.id,
      name: r.food.name,
      category: r.food.category,
      emoji: r.food.emoji,
      grams: g,
      kcal: Math.round(r.food.kcal * ratio),
      protein: round1(r.food.protein * ratio),
      carbs: round1(r.food.carbs * ratio),
      fat: round1(r.food.fat * ratio),
      fiber: round1(r.food.fiber * ratio),
    };
  });
}

/** 套餐转一顿餐单：原样（2026-12-28 用户定）。套餐里有什么、
 *  多少克，餐单就是什么、多少克，不加食材、不改克数、不缩放
 *  凑热量，营养也用套餐存的数值，今日/一周/抽一顿与套餐库
 *  完全对得上。任一在用食材不存在或未启用时整套不可用，
 *  直接返回 null（见 comboUnavailableReason）。 */
function comboToMeal(combo: Combo, foods: Food[], _settings: Settings): Meal | null {
  if (comboUnavailableReason(combo, foods) !== null) return null;
  const active = combo.items.filter((i) => i.state === "normal");
  if (active.length < 1) return null;
  const items: MealItem[] = [];
  for (const item of active) {
    const food = resolveComboFood(item, foods);
    if (!food) return null;
    items.push({
      foodId: food.id,
      name: item.name,
      ...(item.label ? { label: item.label } : {}),
      ...(item.qty ? { qty: item.qty } : {}),
      category: item.category,
      emoji: food.emoji,
      grams: item.grams,
      kcal: item.kcal,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
      fiber: item.fiber,
    });
  }
  return {
    mealType: combo.mealType,
    comboName: combo.name,
    ...(combo.id > 0 ? { comboId: combo.id } : {}),
    items,
    ...totalsOf(items),
  };
}

function comboEligible(combo: Combo, foods: Food[], settings: Settings, _usage: Map<number, number>): boolean {
  const active = combo.items.filter((i) => i.state === "normal");
  // 硬规则一（系统套餐）：固定公式完整一顿——碳水+蛋白成品菜+
  // 另配蔬菜，午晚餐含肉鱼虾、加餐选 1 种，缺样整套不生成。
  // 客户自己上传的菜不卡公式、也不补齐：原样进随机组合。
  // 重复次数不在这里硬卡（套餐少时允许重复），只在打分里惩罚。
  if (combo.isPreset && !comboStructureOk(combo.items, combo.mealType, combo.name)) return false;
  if (active.length === 0) return false;
  // 硬规则二：任一在用食材不存在或未启用，整套不推荐/不生成。
  if (comboUnavailableReason(combo, foods) !== null) return false;
  if (combo.isPreset) {
    // 豆不叠豆；豆浆是饮品位，与豆干/豆腐同餐（如馒头豆干豆浆）不算叠。
    if (active.filter((i) => isBeanish(i.name) && !i.name.includes("豆浆")).length > 1) return false;
    if (active.some((i) => isSauce(i.name) || isInstantSubstitute(i.name))) return false;
  }
  return active.every((item) => {
    const food = resolveComboFood(item, foods);
    if (!food || !food.enabled) return false;
    if (food.preference === "dislike" || food.preference === "unavailable") return false;
    if (food.tags.some((t) => settings.excludeTags.includes(t))) return false;
    return true;
  });
}

/**
 * 联动硬规则（2026-12-28 用户定）：我的套餐有变动，前面联动的
 * 都要改。新增/删除/调整（菜名、量、热量、图片、餐次）后，
 * 今日、一周、换一换、买菜清单立即按当前我的套餐重算；
 * 已安排的餐引用已删/已改套餐时同步更新或重新安排，不留旧
 * 数据；套餐为空下游为空（没有就没有，不拿系统内容凑）。
 * 抽一顿/冰箱直接读当前套餐列表，天然联动；这里管已排餐单。
 * 手动加进今日的餐（无套餐引用）是用户当顿的决定，不动；
 * 从食谱页加入的餐引用食谱，食谱还在就不动、删了才重排。
 */
interface PlanSyncInput {
  foods: Food[];
  settings: Settings;
  pool: Combo[];
  week: Week | null;
  today: Today | null;
  monday: string | null;
  recipesImported: boolean;
  removedRecipeIds: Set<string>;
}

function reconcilePlans(input: PlanSyncInput): {
  week: Week | null;
  today: Today | null;
  missing: string | null;
  changed: boolean;
} {
  const { foods, settings, pool } = input;
  const before = JSON.stringify({ week: input.week, today: input.today });
  let missing: string | null = null;

  const isRecipeMeal = (meal: Meal): boolean => {
    if (meal.comboId !== undefined || !meal.comboName || !input.recipesImported) return false;
    const def = RECIPES.find((d) => d[1] === meal.comboName && d[2] === meal.mealType);
    return def !== undefined && !input.removedRecipeIds.has(def[0]);
  };

  // 一餐对回当前套餐：对得上就整顿换成套餐现值（菜名/量/热量
  // 逐字一致）；对不上（已删、改了餐次、食材不可用）就从当前
  // 套餐里重抽这一餐，没有可用套餐就空着并明说缺哪餐。
  const reconcileMeal = (
    meal: Meal,
    dayMeals: Meal[],
    usage: Map<number, number>,
  ): Meal | null => {
    if (!meal.comboName && meal.comboId === undefined) return meal;
    const combo =
      (meal.comboId !== undefined ? pool.find((c) => c.id === meal.comboId) : undefined) ??
      (meal.comboId === undefined
        ? pool.find((c) => c.mealType === meal.mealType && c.name === meal.comboName)
        : undefined);
    if (combo && combo.mealType === meal.mealType) {
      const synced = comboToMeal(combo, foods, settings);
      if (synced) return synced;
    } else if (!combo && isRecipeMeal(meal)) {
      return meal;
    }
    const avoidComboNames = new Set(
      dayMeals
        .filter((m) => m !== meal && m.comboName)
        .map((m) => m.comboName as string),
    );
    const drawn = drawMeal(foods, settings, meal.mealType, usage, [], pool, "", false, {
      avoidComboNames,
    });
    if (!drawn.meal && !missing) missing = drawn.missing;
    return drawn.meal;
  };

  const reconcileDayMeals = (meals: Meal[], usage: Map<number, number>): Meal[] => {
    const out: Meal[] = [];
    for (const meal of meals) {
      const next = reconcileMeal(meal, meals, usage);
      if (next) out.push(next);
    }
    // 缺的餐次补上：套餐新增后，之前空着的早/午/晚立即有餐；
    // 这一餐没有可用套餐就空着（没有就没有）。
    for (const mealType of mealTypesFor(settings)) {
      if (out.some((m) => m.mealType === mealType)) continue;
      const avoidComboNames = new Set(
        out.filter((m) => m.comboName).map((m) => m.comboName as string),
      );
      const drawn = drawMeal(foods, settings, mealType, usage, [], pool, "", false, {
        avoidComboNames,
      });
      if (drawn.meal) out.push(drawn.meal);
      else if (!missing) missing = drawn.missing;
    }
    return sortMeals(out);
  };

  // 一周：套餐为空时整周清空；有套餐但周计划不存在（此前池子
  // 空/生成失败）时建骨架逐餐填，能填哪餐填哪餐。
  let week: Week | null = input.week;
  if (pool.length === 0) {
    const hasComboMeal = week?.days.some((d) =>
      d.meals.some((m) => m.comboName || m.comboId !== undefined),
    );
    if (week && hasComboMeal) {
      const days = week.days.map((day) =>
        buildDay(
          day.dayLabel,
          day.meals.filter((m) => !m.comboName && m.comboId === undefined),
        ),
      );
      week = days.some((d) => d.meals.length > 0)
        ? { generatedAt: week.generatedAt, days }
        : null;
    }
  } else {
    if (!week) {
      week = {
        generatedAt: new Date().toISOString(),
        days: DAY_LABELS.map((label) => buildDay(label, [])),
      };
    }
    const usage = usageFromWeek(week);
    const days = week.days.map((day) =>
      buildDay(day.dayLabel, reconcileDayMeals(day.meals, usage)),
    );
    week = days.some((d) => d.meals.length > 0)
      ? { generatedAt: week.generatedAt, days }
      : null;
  }

  // 今日：与本周某天同一份餐单时直接跟随一周那天，避免两边
  // 重抽出不同的餐；独立餐单（手动改过）单独对回套餐。
  let today: Today | null = input.today;
  if (today) {
    const dayIndex =
      input.monday !== null
        ? Math.round(
            (Date.parse(`${today.date}T00:00:00Z`) -
              Date.parse(`${input.monday}T00:00:00Z`)) /
              86400000,
          )
        : -1;
    const weekDay =
      dayIndex >= 0 && dayIndex < 7 ? input.week?.days[dayIndex] : undefined;
    const sameAsWeekDay =
      weekDay !== undefined &&
      JSON.stringify(weekDay.meals) === JSON.stringify(today.meals);
    if (sameAsWeekDay || today.meals.length === 0) {
      const meals = week?.days[dayIndex]?.meals ?? [];
      today = { date: today.date, meals };
    } else if (pool.length === 0) {
      today = {
        date: today.date,
        meals: today.meals.filter((m) => !m.comboName && m.comboId === undefined),
      };
    } else {
      today = {
        date: today.date,
        meals: reconcileDayMeals(today.meals, usageFromWeek(week)),
      };
    }
  }

  const changed = JSON.stringify({ week, today }) !== before;
  return { week, today, missing, changed };
}

/** 套餐增删改后立即联动已排餐单并落盘（今日/一周/买菜清单）。 */
async function syncPlansAfterComboChange(ctx: Ctx): Promise<void> {
  const [foods, settings, combosAll, systemImport, week, today, monday, removedRecipeIds] =
    await Promise.all([
      loadFoods(ctx),
      loadSettings(ctx),
      loadCombos(ctx),
      loadSystemImport(ctx),
      loadWeek(ctx),
      loadToday(ctx),
      kvGet(ctx, "week_monday"),
      loadRemovedRecipeIds(ctx),
    ]);
  const result = reconcilePlans({
    foods,
    settings,
    pool: visibleCombos(combosAll, systemImport),
    week,
    today,
    monday,
    recipesImported: systemImport.recipes,
    removedRecipeIds,
  });
  if (!result.changed) return;
  await kvSet(ctx, "week", result.week ? JSON.stringify(result.week) : "");
  if (result.today) await kvSet(ctx, "today", JSON.stringify(result.today));
  await kvSet(ctx, "shopping_checked", JSON.stringify([]));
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

function mondayOf(date: string, weekdayIndex: number): string {
  const dt = new Date(`${date}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() - weekdayIndex);
  return dt.toISOString().slice(0, 10);
}

function isRealDate(value: string): boolean {
  const [y = 0, m = 0, d = 0] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Ensure seeded library + a first week plan + today's meals exist.
 *
 * 食材库定版固定（2026-12-27 用户定）：四区 165 种为最终版。除全新安装
 * 首次种子、用户手动点「恢复默认食物库」、营养数据核查的一次性修正
 * （applyNutritionAuditV1，只改未被用户动过的旧默认数值）、以及小红书
 * 三批缺食材的一次性补齐（applyXhsFoodsV1/V2/V3，只补没有同名的）外，
 * 服务端不再自动增删、改名或迁移食材——用户手动添加的保留、手动
 * 删除的（包括默认食材）不会被塞回来，启用状态与三态偏好也不被改动。
 */
/**
 * 一次性清理旧版整表误导入（2026-12-27 用户反馈导入后界面乱）：
 * 旧解析把整张食谱表塞成一套，未匹配食材里混着「早餐」「Day」
 * 「优质碳水优质蛋白纤维素」和食谱标题。非系统套餐里这类
 * 垃圾未匹配 ≥3 样的整套删除；正常自建/收藏套餐不动。
 */
async function cleanupBrokenTableImportV1(ctx: Ctx): Promise<void> {
  if (await kvGet(ctx, "broken_table_import_v1")) return;
  const junk =
    /^(早餐|午餐|晚餐|加餐|早饭|午饭|晚饭|中餐|day|优质碳水|优质蛋白|纤维素|膳食纤维|运动)$|食谱|餐单|菜单|优质碳水优质蛋白/i;
  const combos = await loadCombos(ctx);
  const broken = combos.filter(
    (c) =>
      !c.isPreset &&
      c.items.filter((i) => i.foodId === null && junk.test(i.name)).length >= 3,
  );
  if (broken.length > 0) {
    const db = ctx.db<typeof schema>();
    await db
      .delete(schema.combos)
      .where(inArray(schema.combos.id, broken.map((c) => c.id)));
  }
  await kvSet(ctx, "broken_table_import_v1", "1");
}

async function ensureState(
  ctx: Ctx,
  clientDate: string,
  weekdayIndex: number,
): Promise<{
  foods: Food[]; settings: Settings; week: Week | null; today: Today | null;
  missing: string | null; combos: Combo[]; generationCombos: Combo[];
  systemImport: SystemImport; systemRecipeTotal: number; systemComboTotal: number;
}> {
  const seeded = await kvGet(ctx, "seeded");
  if (!seeded) {
    // 只在食材表为空时种入定版 165 种；表里已有食材（用户数据）绝不叠加。
    const existing = await loadFoods(ctx);
    if (existing.length === 0) await seedDefaults(ctx);
    await kvSet(ctx, "seeded", "1");
  }
  await applyNutritionAuditV1(ctx);
  await applyXhsFoodsV1(ctx);
  await applyXhsFoodsV2(ctx);
  await applyXhsFoodsV3(ctx);
  const foods = await loadFoods(ctx);
  await seedPresetCombos(ctx, foods);
  await syncDefaultCombos60(ctx, foods);
  await syncRecipeCombosV1(ctx, foods);
  await syncRecipeCombosV2(ctx, foods);
  await syncCombosFormulaV3(ctx, foods);
  await syncBreakfastFruitV1(ctx, foods);
  await syncAllRecipeCombosV1(ctx, foods);
  await syncAllRecipeCombosV2(ctx, foods);
  await syncBreakfastExpandV1(ctx, foods);
  await syncOneDishV1(ctx);
  await cleanupBrokenTableImportV1(ctx);
  // 系统内容默认不导入：同步逻辑照常把系统套餐备齐在库里隐藏，
  // 客户导入后原样显示；生成与返回只用客户看得见的内容。
  let combosAll = await loadCombos(ctx);
  const systemImport = await loadSystemImport(ctx);
  const generationCombos = await buildGenerationPool(ctx, foods, combosAll, systemImport);
  const settings = await loadSettings(ctx);
  let week = await loadWeek(ctx);
  let missing: string | null = null;
  // 周计划锚定本周一：跨周打开自动生成新一周（此前无锚点，旧菜单
  // 会被当成本周一直沿用，买菜勾选也不清）。存量无锚点时先记当前
  // 周一、不重抽，避免升级当天把用户菜单换掉。
  const monday = mondayOf(clientDate, weekdayIndex);
  const weekMonday = await kvGet(ctx, "week_monday");
  if (week && weekMonday && weekMonday !== monday) {
    const generated = generateWeek(foods, settings, generationCombos);
    if (generated.week) {
      week = generated.week;
      await kvSet(ctx, "week", JSON.stringify(week));
      await kvSet(ctx, "week_monday", monday);
      await kvSet(ctx, "shopping_checked", JSON.stringify([]));
      const dayMeals = week.days[weekdayIndex]?.meals ?? [];
      await kvSet(ctx, "today", JSON.stringify({ date: clientDate, meals: dayMeals }));
    } else {
      missing = generated.missing;
    }
  } else if (!weekMonday) {
    await kvSet(ctx, "week_monday", monday);
  }
  if (!week) {
    const generated = generateWeek(foods, settings, generationCombos);
    if (generated.week) {
      week = generated.week;
      await kvSet(ctx, "week", JSON.stringify(week));
      await kvSet(ctx, "week_monday", monday);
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
  // 联动套餐库（一次性）：旧一周计划是食材拼凑的（无套餐名），
  // 整周从全拼套餐重抽；今日同理换成新一周的今天。之后一周/今日/
  // 抽一顿生成都走 drawMeal 的套餐库抽取。
  if (!(await kvGet(ctx, "combo_link_v2"))) {
    const weekNeedsRelink = week?.days.some((d) =>
      d.meals.some((m) => {
        if (!m.comboName) return true;
        const def = oneDishDef(m.comboName, m.mealType);
        if (!def) return false;
        const dishNames = new Set(def[8].map(([n]) => n));
        return m.items.some((i) => !dishNames.has(i.name));
      }),
    );
    if (week && weekNeedsRelink) {
      const generated = generateWeek(foods, settings, generationCombos);
      if (generated.week) {
        week = generated.week;
        await kvSet(ctx, "week", JSON.stringify(week));
        const dayMeals = week.days[weekdayIndex]?.meals ?? [];
        if (today && dayMeals.length > 0 && today.meals.some((m) => !m.comboName)) {
          today = { date: today.date, meals: dayMeals };
          await kvSet(ctx, "today", JSON.stringify(today));
        }
      }
    }
    await kvSet(ctx, "combo_link_v2", "1");
  }
  // 焖菜全归晚餐（一次性）：午餐焖菜套餐改晚餐，一周/今日午餐
  // 排了焖菜的只重抽那一顿。
  const braised = await syncBraisedDinnerV1(ctx, foods, settings, week, today, combosAll);
  week = braised.week;
  today = braised.today;
  // 每餐 3 样升级（一次性）：预置套餐与已存计划原地裁剪缩放，之后
  // 新抽的餐单由 drawMeal 的 3 样结构直接生成。
  const upgraded = await upgradeThreeItems(ctx, foods, settings, week, today, combosAll);
  week = upgraded.week;
  today = upgraded.today;
  combosAll = upgraded.combos;
  const portioned = await syncPortion211V1(ctx, foods, settings, week, today, combosAll);
  week = portioned.week;
  today = portioned.today;
  combosAll = portioned.combos;
  const filled = await syncCalorieFillV1(ctx, foods, settings, week, today, combosAll);
  week = filled.week;
  today = filled.today;
  combosAll = filled.combos;
  // 默认不导入的联动清理：已排一周/今日里若有未导入的系统菜
  // （升级前排的、或上面一次性同步重抽带进来的），整周按客户
  // 内容重排——只用客户自己的套餐，还没有就按食材科学搭配。
  // 只导入食谱时午/晚餐食谱菜可以留，早餐/加餐系统套餐不行。
  // 系统套餐已全部删除、只剩客户套餐时同理：旧系统餐单不留，
  // 按客户套餐重排（套餐为空时不重排，前面界面显示空状态引导，
  // 餐单数据保留）。
  const noPresetCombos = combosAll.every((c) => !c.isPreset);
  if (
    week &&
    visibleCombos(combosAll, systemImport).length > 0 &&
    (!systemImport.combos || noPresetCombos)
  ) {
    const customKeys = new Set(
      combosAll.filter((c) => !c.isPreset).map((c) => systemComboKey(c.mealType, c.name)),
    );
    const presetKeys = new Set(
      combosAll.filter((c) => c.isPreset).map((c) => systemComboKey(c.mealType, c.name)),
    );
    const recipeKeys = new Set(RECIPES.map((d) => systemComboKey(d[2], d[1])));
    const isSystemMeal = (meal: Meal): boolean => {
      if (!meal.comboName) return false;
      const key = systemComboKey(meal.mealType, meal.comboName);
      if (customKeys.has(key)) return false;
      if (noPresetCombos && systemImport.combos) return true;
      if (systemImport.recipes && recipeKeys.has(key)) return false;
      return presetKeys.has(key) || recipeKeys.has(key);
    };
    const weekHasSystem = week.days.some((d) => d.meals.some(isSystemMeal));
    const todayHasSystem = today?.meals.some(isSystemMeal) ?? false;
    if (weekHasSystem || todayHasSystem) {
      const pool = await buildGenerationPool(ctx, foods, combosAll, systemImport);
      const generated = generateWeek(foods, settings, pool);
      if (generated.week) {
        week = generated.week;
        await kvSet(ctx, "week", JSON.stringify(week));
        await kvSet(ctx, "week_monday", monday);
        await kvSet(ctx, "shopping_checked", JSON.stringify([]));
        const dayMeals = week.days[weekdayIndex]?.meals ?? [];
        today = { date: clientDate, meals: dayMeals };
        await kvSet(ctx, "today", JSON.stringify(today));
      } else {
        missing = generated.missing;
      }
    }
  }
  // 系统套餐删光、只剩客户套餐时：旧餐单若没有一顿来自客户套餐
  // （系统内容/食材拼凑排的），按客户套餐整周重排一次；套餐池
  // 签名记 kv，避免每次打开都重排。套餐为空时清签名、不重排，
  // 前面界面显示空状态引导，餐单数据保留。
  {
    const customCombos = combosAll.filter((c) => !c.isPreset);
    const signature = customCombos.map((c) => c.id).sort((x, y) => x - y).join(",");
    if (customCombos.length === 0) {
      if (await kvGet(ctx, "week_pool_signature")) await kvSet(ctx, "week_pool_signature", "");
    } else if (noPresetCombos && week) {
      const stored = await kvGet(ctx, "week_pool_signature");
      if (stored !== signature) {
        const customKeys = new Set(
          customCombos.map((c) => systemComboKey(c.mealType, c.name)),
        );
        const weekFromCustom = week.days.some((d) =>
          d.meals.some(
            (m) => m.comboName && customKeys.has(systemComboKey(m.mealType, m.comboName)),
          ),
        );
        if (!weekFromCustom) {
          const pool = await buildGenerationPool(ctx, foods, combosAll, systemImport);
          const generated = generateWeek(foods, settings, pool);
          if (generated.week) {
            week = generated.week;
            await kvSet(ctx, "week", JSON.stringify(week));
            await kvSet(ctx, "week_monday", monday);
            await kvSet(ctx, "shopping_checked", JSON.stringify([]));
            const dayMeals = week.days[weekdayIndex]?.meals ?? [];
            today = { date: clientDate, meals: dayMeals };
            await kvSet(ctx, "today", JSON.stringify(today));
          }
        }
        await kvSet(ctx, "week_pool_signature", signature);
      }
    }
  }
  // 只从套餐原样随机（一次性修复，2026-12-28 用户定）：存量
  // 一周/今日若有餐对不上套餐库（系统拼凑的餐、被加了食材或
  // 改了克数的餐、带周一前缀的旧套餐名），整周按套餐原样重排，
  // 今日换成新一周的今天。套餐缺餐次生成不了时清空餐单并明说
  // 缺哪餐，不留拼凑餐单冒充。之后生成都走套餐原样抽取，
  // 手动调整不再被这里覆盖。
  if (!(await kvGet(ctx, "exact_combo_v1"))) {
    const visible = visibleCombos(combosAll, systemImport);
    const mealMatchesCombo = (meal: Meal): boolean => {
      if (!meal.comboName) return false;
      const combo = visible.find(
        (c) => c.mealType === meal.mealType && c.name === meal.comboName,
      );
      if (!combo) return false;
      const comboItems = combo.items
        .filter((i) => i.state === "normal")
        .map((i) => `${i.name}:${i.grams}`)
        .sort()
        .join("|");
      const mealItems = meal.items
        .map((i) => `${i.name}:${i.grams}`)
        .sort()
        .join("|");
      return comboItems === mealItems;
    };
    const weekMismatch =
      week?.days.some((d) => d.meals.some((m) => !mealMatchesCombo(m))) ?? false;
    const todayMismatch =
      today?.meals.some((m) => !mealMatchesCombo(m)) ?? false;
    if ((weekMismatch || todayMismatch) && visible.length > 0) {
      const pool = await buildGenerationPool(ctx, foods, combosAll, systemImport);
      const generated = generateWeek(foods, settings, pool);
      if (generated.week) {
        week = generated.week;
        await kvSet(ctx, "week", JSON.stringify(week));
        await kvSet(ctx, "week_monday", monday);
        await kvSet(ctx, "shopping_checked", JSON.stringify([]));
        const dayMeals = week.days[weekdayIndex]?.meals ?? [];
        today = { date: clientDate, meals: dayMeals };
        await kvSet(ctx, "today", JSON.stringify(today));
      } else {
        week = null;
        today = { date: clientDate, meals: [] };
        await kvSet(ctx, "week", "");
        await kvSet(ctx, "today", JSON.stringify(today));
        missing = generated.missing;
      }
    }
    await kvSet(ctx, "exact_combo_v1", "1");
  }
  // 联动硬规则（2026-12-28 用户定）：每次打开都把已排今日/一周
  // 对回当前我的套餐——改过的同步现值，删掉的重新安排，缺的
  // 餐次有套餐就补上，套餐为空下游为空。不留旧数据。
  {
    const reconciled = reconcilePlans({
      foods,
      settings,
      pool: visibleCombos(combosAll, systemImport),
      week,
      today,
      monday,
      recipesImported: systemImport.recipes,
      removedRecipeIds: await loadRemovedRecipeIds(ctx),
    });
    if (reconciled.changed) {
      week = reconciled.week;
      today = reconciled.today;
      await kvSet(ctx, "week", week ? JSON.stringify(week) : "");
      if (today) await kvSet(ctx, "today", JSON.stringify(today));
      await kvSet(ctx, "shopping_checked", JSON.stringify([]));
    }
    if (!missing && reconciled.missing && visibleCombos(combosAll, systemImport).length > 0) {
      missing = reconciled.missing;
    }
  }
  const removedComboCount = (await loadRemovedCombos(ctx)).length;
  return {
    foods, settings, week, today, missing,
    combos: visibleCombos(combosAll, systemImport),
    generationCombos,
    systemImport,
    systemRecipeTotal: RECIPES.length,
    systemComboTotal: combosAll.filter((c) => c.isPreset).length + removedComboCount,
  };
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
function mealItemFromFood(food: Food, grams: number = food.grams, label?: string, qty?: string): MealItem {
  const ratio = food.grams > 0 ? grams / food.grams : 1;
  return {
    foodId: food.id,
    name: food.name,
    ...(label && label !== food.name ? { label } : {}),
    ...(qty ? { qty } : {}),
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


// ---------- 粘贴文字识别（单套 / 食谱表）----------
// 只粘贴文字：单套如「糙米饭120g+香煎鸡胸100g+西兰花200g」，
// 食谱表如整周表格（周一早餐…午餐…晚餐…，或一天一行三餐分列），
// 自动识别成多套。文字里的网址不识别、不抓取，直接忽略。
const COMBO_TEXT_ALIASES: Record<string, string> = {
  "香煎鸡胸": "鸡胸肉", "煎鸡胸": "鸡胸肉", "鸡胸": "鸡胸肉", "西红柿": "番茄",
  "小番茄": "圣女果", "水煮蛋": "鸡蛋", "蒸鸡蛋": "鸡蛋", "煎蛋": "鸡蛋",
  "白灼虾": "虾仁", "煎虾仁": "虾仁", "清蒸鲈鱼": "鲈鱼", "蒸鲈鱼": "鲈鱼",
  "卤牛肉": "瘦牛肉", "煎牛肉": "瘦牛肉", "牛排": "瘦牛肉", "牛肉": "瘦牛肉",
  "鸡腿": "鸡腿肉（去皮）", "蒸红薯": "红薯", "番薯": "红薯", "地瓜": "红薯",
  "蒸土豆": "土豆", "马铃薯": "土豆", "煮玉米": "玉米", "蒸玉米": "玉米",
  "杂粮饭": "藜麦饭", "燕麦片": "燕麦片（干）", "燕麦": "燕麦片（干）",
  "纯牛奶": "牛奶", "酸奶": "无糖酸奶", "豆浆": "豆浆（无糖）",
  "菜心": "油菜", "青菜": "油菜", "米饭": "白米饭", "白饭": "白米饭",
  "香菇": "菌菇（香菇鲜）", "蘑菇": "菌菇（香菇鲜）", "豆腐": "老豆腐",
  "北豆腐": "老豆腐", "南豆腐": "嫩豆腐", "木棉豆腐": "老豆腐",
  "虾": "虾仁", "鱼肉": "鳕鱼", "鸡肉": "鸡胸肉", "鸡丝": "鸡胸肉", "猪肉": "瘦猪肉",
  "全麦吐司": "全麦面包", "吐司": "全麦面包", "面包": "全麦面包",
  "坚果": "杏仁", "水果": "苹果", "蔬菜": "西兰花", "绿叶菜": "菠菜",
  "凉拌鸡丝": "鸡胸肉", "去皮鸡腿": "鸡腿肉（去皮）", "绿豆芽": "豆芽",
  "煮鸡蛋": "鸡蛋", "水果黄瓜": "黄瓜", "水煮生菜": "生菜", "清炒绿豆芽": "豆芽",
};

const CN_NUM: Record<string, number> = {
  "半": 0.5, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4,
  "五": 5, "六": 6, "七": 7, "八": 8, "九": 9, "十": 10,
};

/** 食谱表大字排版常把餐次写成「早 餐」「运 动」，注后也常带空格：
 * 先并回去，后面的餐次分段/运动段跳过/注清理才认得。 */
function normalizeMealWords(text: string): string {
  return text
    .replace(/(早|午|晚|加)\s+餐/g, "$1餐")
    .replace(/运\s+动/g, "运动")
    .replace(/注\s*[:：]/g, "注：");
}

/** 个数说法写回人话：0.5个 -> 半个，1.5个 -> 1个半，2根 -> 2根。 */
function formatCountQty(n: number, unit: string): string {
  if (n === 0.5) return `半${unit}`;
  if (Number.isInteger(n)) return `${n}${unit}`;
  const whole = Math.floor(n);
  if (n - whole === 0.5 && whole >= 1) return `${whole}${unit}半`;
  return `${n}${unit}`;
}

/** 整样食物按克数推的具体量（与客户端显示同口径）：鸡蛋50g=1个、
 * 玉米/黄瓜150g=1根、土豆90g=半个、去皮鸡腿130g=1根。 */
function derivedCountQty(item: { name: string; label?: string; grams: number }): string | undefined {
  const label = item.label ?? "";
  const rules: { ok: boolean; unitGrams: number; unit: string }[] = [
    { ok: item.name === "鸡蛋" && (label === "" || /^(煮鸡蛋|水煮蛋|蒸蛋|煮蛋|鸡蛋)$/.test(label)), unitGrams: 50, unit: "个" },
    { ok: item.name === "玉米" && (label === "" || /^(煮玉米|蒸玉米|玉米)$/.test(label)), unitGrams: 150, unit: "根" },
    { ok: item.name === "黄瓜" && (label === "" || /^(水果黄瓜|黄瓜)$/.test(label)), unitGrams: 150, unit: "根" },
    { ok: item.name === "土豆" && (label === "" || /^(蒸土豆|煮土豆|土豆)$/.test(label)), unitGrams: 180, unit: "个" },
    { ok: (item.name === "红薯" || item.name === "紫薯") && (label === "" || /^(蒸红薯|蒸紫薯|红薯|紫薯)$/.test(label)), unitGrams: 150, unit: "个" },
    { ok: item.name === "鸡腿肉（去皮）" && (label === "" || /^(去皮鸡腿|鸡腿)$/.test(label)), unitGrams: 130, unit: "根" },
  ];
  for (const rule of rules) {
    if (!rule.ok) continue;
    const count = item.grams / rule.unitGrams;
    if (count >= 0.5 && Math.abs(count * 2 - Math.round(count * 2)) < 0.01) {
      return formatCountQty(Math.round(count * 2) / 2, rule.unit);
    }
  }
  return undefined;
}

/** 把一段食材文字拆成套餐食材：按 +、顿号、逗号、空格分样，
 *  克数/个数/拳掌捧都认，食材名按别名与包含关系匹配食物库。 */
function parseComboTextItems(
  text: string,
  foods: Food[],
): { items: ComboItem[]; unmatched: string[]; suggestedName: string | null } {
  const aliases = COMBO_TEXT_ALIASES;
  // 食谱表噪音先清掉：网址、时间段、注：…、优质碳水/蛋白/纤维素
  // 标签、Day1 表头、星期词（周一这种识别词不需要，不进菜名）、
  // 运动段（运动不是吃的，整段不要）。
  let cleaned = normalizeMealWords(text)
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/www\.\S+/gi, " ")
    .split(/运动|锻炼/)[0] ?? text;
  cleaned = cleaned
    .replace(/\d{1,2}[:：]\d{2}\s*[-~—至]\s*\d{1,2}[:：]\d{2}/g, " ")
    .replace(/\d{1,2}[:：]\d{2}/g, " ")
    .replace(/注[:：]\s*[^\s\t+＋,，、;；|｜]*/g, " ")
    .replace(/优质碳水|优质蛋白|膳食纤维|纤维素/g, " ")
    .replace(/[Dd]ay\s*[1-7]/g, " ")
    .replace(/周[一二三四五六日天]|星期[一二三四五六日天]|第[一二三四五六七1-7]天/g, " ");
  let suggestedName: string | null = null;
  const titleMatch = cleaned.match(/【([^】]{2,30})】/);
  if (titleMatch?.[1]) {
    suggestedName = titleMatch[1].trim();
    cleaned = cleaned.replace(titleMatch[0], " ");
  }
  // 菜名（食材+食材）/ 菜名：食材+食材——菜名是名字不是食材，
  // 不能和第一样食材合并误认（如番茄牛肉饭（米饭100g+牛肉120g））。
  const parenMatch = cleaned.trim().match(/^([^（(]{2,30})[（(]([^）)]+)[）)]\s*(.*)$/s);
  if (parenMatch?.[1] && parenMatch[2] && /[+＋、]|\d+\s*(?:g|克|个|ml)/i.test(parenMatch[2])) {
    suggestedName = suggestedName ?? parenMatch[1].trim().replace(/^(早餐|午餐|晚餐|加餐)[:：]?/, "");
    cleaned = parenMatch[3]?.trim() ? `${parenMatch[2]}+${parenMatch[3]}` : parenMatch[2];
  } else {
    const colonMatch = cleaned.trim().match(/^([^：:\d+＋,，、]{2,30})[：:](.+)$/s);
    if (colonMatch?.[1] && colonMatch[2] && /[+＋、]|\d+\s*(?:g|克|个|ml)/i.test(colonMatch[2])) {
      const title = colonMatch[1].trim();
      if (!/^(早餐|午餐|晚餐|加餐|主食|蛋白质|蛋白|蔬菜|蔬果)$/.test(title)) {
        suggestedName = suggestedName ?? title;
        cleaned = colonMatch[2];
      }
    }
  }
  // 中文数字+量词先换成阿拉伯数字（一拳->1拳、半个->0.5个）。
  cleaned = cleaned.replace(
    /([半一二两三四五六七八九十])\s*(拳头|拳|掌心|掌|捧|个|只|根|片|杯|瓶|碗|把|份|块|条)/g,
    (_m, num: string, unit: string) => `${CN_NUM[num] ?? 1}${unit}`,
  );
  // 食材连写没分隔也要拆开（煮玉米1根煮鸡蛋1个水果黄瓜1根、
  // 糙米饭60g凉拌鸡丝160g清炒绿豆芽250g）：在克数/个数后面
  // 紧跟下一道菜名处断开，不然整串只认出一样。
  cleaned = cleaned
    .replace(
      /(\d+(?:\.\d+)?\s*(?:g|克|ml|毫升|个|只|根|片|杯|瓶|碗|把|份|块|条))(?=(?![装的])[\u4e00-\u9fa5])/gi,
      "$1+",
    )
    .replace(/([\u4e00-\u9fa5]\d{2,}(?:\.\d+)?)(?=[\u4e00-\u9fa5])/g, "$1+");
  const rawParts = cleaned.split(/[+＋,，、;；\n|｜/／·•]/).map((t) => t.trim()).filter(Boolean);
  const parts: string[] = [];
  for (const raw of rawParts) {
    const tokens = raw.split(/\s+/).filter(Boolean);
    let current = "";
    for (const token of tokens) {
      const isAmount = /^\d+(?:\.\d+)?\s*(?:g|克|ml|毫升|个|只|根|片|杯|瓶|碗|把|拳头|拳|掌心|掌|捧|份|块|条)?$/i.test(token);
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
      if (food) Object.assign(existing, itemFromFood(food, totalGrams, existing.label));
      else {
        existing.grams = totalGrams;
        delete existing.qty;
      }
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
    const handMatch = part.match(/(\d+(?:\.\d+)?)\s*(拳头|拳|掌心|掌|捧)/);
    const countMatch = part.match(/(\d+(?:\.\d+)?)\s*(个|只|根|片|杯|瓶|碗|把|份|块|条)/);
    const bareMatch = !gramMatch && !countMatch && !handMatch ? part.match(/(\d+(?:\.\d+)?)\s*$/) : null;
    const namePart = part
      .replace(/\d+(?:\.\d+)?\s*(?:g|克|ml|毫升|个|只|根|片|杯|瓶|碗|把|拳头|拳|掌心|掌|捧|份|块|条)?/gi, "")
      .replace(/^[^\u4e00-\u9fa5a-zA-Z]+|[^\u4e00-\u9fa5a-zA-Z]+$/g, "")
      // 分类前缀去掉（主食：糙米饭），但水果黄瓜这类菜名不能削。
      .replace(/^(主食|蛋白质|蛋白|蔬菜|蔬果|肉类|碳水)[:：]/, "")
      .replace(/^(主食|蛋白质|蔬菜|蔬果)(?=[\u4e00-\u9fa5]{2,})/, (m, _g, offset: number, whole: string) =>
        whole.length > m.length + 1 ? "" : m,
      )
      .trim();
    if (!namePart) continue;
    // 表头/标签/运动说法不是食材，静默跳过，不进套餐也不报未匹配
    // （此前整表粘贴会把「早餐」「Day」「优质碳水优质蛋白纤维素」
    // 当未匹配食材塞进一套，界面就乱了）。
    if (
      /^(早餐|午餐|晚餐|加餐|早饭|午饭|晚饭|中餐|下午茶|夜宵|碳水|蛋白|蛋白质|主食|蔬菜|蔬果|水果|肉类|运动|有氧|无氧|慢跑|平板支撑|注|day)$/i.test(namePart) ||
      /食谱|餐单|菜单|分钟|有氧|无氧|晨跑|夜跑|根据自身|平板支撑/.test(namePart)
    ) {
      continue;
    }
    let food = foods.find((f) => f.name === namePart);
    if (!food && aliases[namePart]) food = foods.find((f) => f.name === aliases[namePart]);
    if (!food) {
      // 包含匹配按命中长度比：糙米饭（食材名）胜米饭（别名），
      // 水果黄瓜里黄瓜胜水果（别名）；同长取位置靠后的
      // （清炒绿豆芽里豆芽胜绿豆）。
      const foodHit = foods
        .filter((f) => namePart.includes(f.name))
        .sort(
          (a, b) =>
            b.name.length - a.name.length ||
            namePart.indexOf(b.name) - namePart.indexOf(a.name),
        )[0];
      const aliasKey = Object.keys(aliases)
        .filter((k) => namePart.includes(k))
        .sort((a, b) => b.length - a.length || namePart.indexOf(b) - namePart.indexOf(a))[0];
      if (foodHit && (!aliasKey || foodHit.name.length >= aliasKey.length)) {
        food = foodHit;
      } else if (aliasKey) {
        food = foods.find((f) => f.name === aliases[aliasKey]);
      }
      if (!food) {
        food = foods
          .filter((f) => f.name.includes(namePart))
          .sort((a, b) => a.name.length - b.name.length)[0];
      }
    }
    if (!food) {
      unmatched.push(part);
      pushItem({
        foodId: null, name: namePart, category: "未匹配",
        ...(countMatch ? { qty: formatCountQty(Number(countMatch[1]), countMatch[2] ?? "个") } : {}),
        grams: gramMatch ? Number(gramMatch[1]) : bareMatch ? Number(bareMatch[1]) : 100,
        kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, state: "normal",
      });
      continue;
    }
    let grams = food.grams;
    if (gramMatch) grams = Number(gramMatch[1]);
    else if (handMatch) {
      const n = Number(handMatch[1]);
      const unit = handMatch[2] ?? "拳";
      // 普通人食谱表的份量说法：一拳主食约100g、一掌心肉约120g、一捧蔬菜约200g。
      grams = n * (unit.startsWith("掌") ? 120 : unit === "捧" ? 200 : 100);
    } else if (countMatch) {
      const n = Number(countMatch[1]);
      grams = food.name === "鸡蛋" ? n * 50 : food.name === "玉米" ? n * 150 : n * food.grams;
    } else if (bareMatch) {
      grams = Number(bareMatch[1]);
    }
    if (!(grams > 0)) grams = food.grams;
    // label 保留原文菜名（凉拌鸡丝/清炒绿豆芽/去皮鸡腿），
    // name 是匹配到的食材，显示与配图按菜名来；原文写了个数
    // （1根/1个/半个）就把具体量存下来，显示逐字带量。
    const qty = countMatch
      ? formatCountQty(Number(countMatch[1]), countMatch[2] ?? "个")
      : handMatch
        ? formatCountQty(Number(handMatch[1]), handMatch[2] ?? "拳")
        : undefined;
    pushItem(itemFromFood(food, Math.min(2000, grams), namePart, qty));
  }
  return { items, unmatched, suggestedName };
}

interface ComboDraft {
  name: string;
  mealType: MealType;
  items: ComboItem[];
  unmatched: string[];
}

const MEAL_WORDS: [RegExp, MealType][] = [
  [/早餐|早饭|早上/, "breakfast"],
  [/午餐|中餐|午饭|中午/, "lunch"],
  [/晚餐|晚饭|晚上/, "dinner"],
  [/加餐|下午茶|夜宵/, "snack"],
];
const DAY_WORD = /(周[一二三四五六日天]|星期[一二三四五六日天]|第[一二三四五六七1-7]天|[Dd]ay\s*[1-7])/;

/**
 * 食谱表识别：整周表格粘贴进来，按餐次段落拆早/午/晚。
 * 认三种排版：一行一餐（周一早餐：…）、餐次一行+食材一行
 * （早餐 / 煮玉米1根 煮鸡蛋1个 水果黄瓜1根 / 优质碳水 优质蛋白
 * 纤维素）、一天一行三餐分列（周一 | 早餐内容 | 午餐内容 | 晚餐内容）。
 * 表头（Day1…Day7、优质碳水/蛋白/纤维素）、注：…、时间段、
 * 运动段都跳过，不当食材。每餐拆成一套，没认出的行单独报。
 */
function parseComboTableText(
  text: string,
  foods: Food[],
): { combos: ComboDraft[]; unmatchedLines: string[] } {
  const combos: ComboDraft[] = [];
  const unmatchedLines: string[] = [];
  let currentDay = "";
  let currentMeal: MealType | null = null;
  let inExercise = false;
  const seen = new Set<string>();
  // 同一餐的食材可能分几行（餐次一行、食材一行、标签一行），
  // 先按段落攒起来，最后每段出一套；中间隔了别的餐才算新段。
  const segments: { day: string; mealType: MealType; bodies: string[] }[] = [];
  const addBody = (mealType: MealType, body: string) => {
    const last = segments[segments.length - 1];
    if (last && last.mealType === mealType && last.day === currentDay) {
      last.bodies.push(body);
    } else {
      segments.push({ day: currentDay, mealType, bodies: [body] });
    }
    currentMeal = mealType;
  };

  const addCombo = (_day: string, mealType: MealType, body: string) => {
    const parsed = parseComboTextItems(body, foods);
    const matched = parsed.items.filter((i) => i.foodId !== null);
    if (matched.length === 0) return false;
    // 套餐名就是这一顿的菜名：每样原名拼起来（煮玉米+煮鸡蛋+
    // 水果黄瓜、糙米饭+凉拌鸡丝+清炒绿豆芽），不带星期餐次
    // （周一这种识别词不需要，2026-12-28 用户定）。原文给了
    // 菜名标题才用标题。同一套在表里出现多次只留一套。
    const dishName =
      parsed.suggestedName && !/食谱|餐单|菜单|day/i.test(parsed.suggestedName)
        ? cleanComboName(parsed.suggestedName)
        : null;
    const parts = matched.map(
      (i) => i.label ?? i.name.replace(/（[^）]*）/g, ""),
    );
    const name = (dishName || parts.join("+")).slice(0, 40).replace(/\+$/, "");
    const signature = `${mealType}:${name}:${matched.map((i) => `${i.name}${i.grams}`).sort().join("|")}`;
    if (seen.has(signature)) return true;
    seen.add(signature);
    if (combos.length < 60) {
      combos.push({ name, mealType, items: parsed.items, unmatched: parsed.unmatched });
    }
    return true;
  };

  // 一段文字清掉表噪音后还剩不剩食材内容。
  const cleanNoise = (s: string) =>
    (s.split(/运动|锻炼/)[0] ?? "")
      .replace(/\d{1,2}[:：]\d{2}\s*[-~—至]\s*\d{1,2}[:：]\d{2}/g, " ")
      .replace(/\d{1,2}[:：]\d{2}/g, " ")
      .replace(/注[:：]\s*[^\s\t+＋,，、;；|｜]*/g, " ")
      .replace(/优质碳水|优质蛋白|膳食纤维|纤维素/g, " ")
      .replace(/[Dd]ay\s*[1-7]/g, " ")
      .replace(/[+＋|｜\t\s:：\-—·•]+/g, " ")
      .trim();
  const isNoiseCell = (cell: string) => cleanNoise(cell) === "";

  const lines = normalizeMealWords(text)
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/www\.\S+/gi, " ")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const rawLine of lines) {
    const line = rawLine.replace(/^[-*•·]\s*|^\d+[.、)]\s*/, "").trim();
    if (!line) continue;
    const mealHits: { index: number; mealType: MealType; label: string }[] = [];
    for (const [re, mealType] of MEAL_WORDS) {
      const global = new RegExp(re.source, "g");
      let m: RegExpExecArray | null;
      while ((m = global.exec(line)) !== null) {
        mealHits.push({ index: m.index, mealType, label: m[0] });
      }
    }
    mealHits.sort((a, b) => a.index - b.index);

    // 运动段：整段跳过，直到下一餐出现。
    if (/运动|锻炼|健身/.test(line) && mealHits.length === 0) {
      inExercise = true;
      currentMeal = null;
      continue;
    }
    if (inExercise && mealHits.length === 0) continue;
    if (mealHits.length > 0) inExercise = false;

    // 表头行：Day1 Day2 … Day7 一排天数是列头，不是某一天。
    const dayTokens = line.match(new RegExp(DAY_WORD.source, "g")) ?? [];
    if (dayTokens.length >= 2 && mealHits.length === 0) continue;
    if (dayTokens.length === 1 && dayTokens[0]) {
      currentDay = dayTokens[0]
        .replace("星期", "周")
        .replace("周天", "周日")
        .replace(/^[Dd]ay\s*([1-7])$/, "第$1天");
    }
    // 标题行 / 纯标签行跳过（适合普通人的减脂食谱、优质碳水…）。
    if (mealHits.length === 0 && /(食谱|餐单|菜单)/.test(line) && !/\d+\s*(?:g|克|个|根)/i.test(line)) continue;
    if (/餐次/.test(line) && /主食|蛋白|蔬菜|食谱|菜单/.test(line)) continue;
    if (mealHits.length === 0 && isNoiseCell(line.replace(DAY_WORD, ""))) continue;

    if (mealHits.length > 0) {
      let any = false;
      mealHits.forEach((hit, i) => {
        const start = hit.index + hit.label.length;
        const end = i + 1 < mealHits.length ? (mealHits[i + 1]?.index ?? line.length) : line.length;
        const body = line.slice(start, end).replace(/^[\s:：|｜\-—+＋]+/, "").trim();
        // 餐次行本身没食材（早餐 + +）只定餐次，食材在下一行。
        if (body && cleanNoise(body) !== "") {
          addBody(hit.mealType, body);
          any = true;
        } else {
          currentMeal = hit.mealType;
          any = true;
        }
      });
      if (any) continue;
      unmatchedLines.push(rawLine);
      continue;
    }

    // 没有餐次的一行：先按格子拆，噪音格（注/时间/标签）扔掉。
    const cells = line
      .split(/[|｜\t]/)
      .map((c) => c.trim())
      .filter(
        (c) =>
          c !== "" &&
          // 纯天数格保留（一天一行三餐分列靠它认），其余噪音格扔掉。
          (!isNoiseCell(c.replace(DAY_WORD, "")) || DAY_WORD.test(c)),
      );
    const dayCell = cells[0] !== undefined && DAY_WORD.test(cells[0]) && cleanNoise(cells[0].replace(DAY_WORD, "")) === "";
    const bodyCells = dayCell ? cells.slice(1) : cells;
    if (bodyCells.length === 0) continue;

    // 一天一行、三餐分列：带天数格，或没定餐次且每格本身是
    // 多食材一餐。带天数的分列行优先于上一餐的餐次段落。
    const multiItemCells = bodyCells.filter((c) => /[+＋、]/.test(c)).length;
    if (bodyCells.length >= 3 && (dayCell || (!currentMeal && multiItemCells >= 2))) {
      const order: MealType[] = ["breakfast", "lunch", "dinner", "snack"];
      bodyCells.slice(0, 4).forEach((cell, i) => {
        const mealType = order[i] ?? "lunch";
        segments.push({ day: currentDay, mealType, bodies: [cell] });
      });
      currentMeal = null;
      continue;
    }
    if (currentMeal) {
      // 餐次已定：这一行几格是同一顿的碳水/蛋白/纤维素三列，
      // 合成一套，不是一格一餐。
      addBody(currentMeal, bodyCells.join("+"));
      continue;
    }
    // 单套粘贴：没写餐次按午餐认。
    addBody("lunch", bodyCells.join("+"));
  }

  for (const segment of segments) {
    if (!addCombo(segment.day, segment.mealType, segment.bodies.join("+"))) {
      unmatchedLines.push(segment.bodies.join(" "));
    }
  }
  return { combos, unmatchedLines };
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
  // 已删除的系统食谱/套餐（删了不回来，可在食谱/套餐页恢复）。
  removedRecipes: z.array(
    z.object({ id: z.string(), name: z.string(), mealType: mealTypeEnum }),
  ),
  removedCombos: z.array(
    z.object({ name: z.string(), source: z.string(), mealType: mealTypeEnum }),
  ),
  // 系统内容导入状态：默认都不导入，导入后才显示并参与生成。
  systemImport: z.object({
    recipes: z.boolean(),
    combos: z.boolean(),
    recipeTotal: z.number(),
    comboTotal: z.number(),
  }),
  shoppingChecked: z.array(z.string()),
  weight: weightSchema,
  appearance: z.enum(["aurora", "cream", "plain"]),
  fridge: z.array(z.string()),
  feedback: z.array(
    z.object({ id: z.number(), text: z.string(), createdAt: z.string() }),
  ),
});

type FeedbackItem = { id: number; text: string; createdAt: string };

async function loadFeedback(ctx: Ctx): Promise<FeedbackItem[]> {
  const raw = await kvGet(ctx, "feedback_items");
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is FeedbackItem =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as FeedbackItem).id === "number" &&
        typeof (x as FeedbackItem).text === "string" &&
        typeof (x as FeedbackItem).createdAt === "string",
    );
  } catch {
    return [];
  }
}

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
      const removedRecipeIds = await loadRemovedRecipeIds(ctx);
      // 未导入时不报「已删除」：那是还没导入，不是删掉的。
      const removedRecipes = base.systemImport.recipes
        ? RECIPES.filter((d) => removedRecipeIds.has(d[0])).map((d) => ({
            id: d[0],
            name: d[1],
            mealType: d[2],
          }))
        : [];
      const removedCombos = base.systemImport.combos
        ? (await loadRemovedCombos(ctx)).map((s) => ({
            name: s.name,
            source: s.source,
            mealType: s.mealType,
          }))
        : [];
      const { generationCombos: _generationCombos, systemRecipeTotal, systemComboTotal, ...rest } = base;
      void _generationCombos;
      return {
        ...rest,
        recipes: base.systemImport.recipes ? buildRecipes(base.foods, removedRecipeIds) : [],
        removedRecipes,
        removedCombos,
        systemImport: {
          recipes: base.systemImport.recipes,
          combos: base.systemImport.combos,
          recipeTotal: systemRecipeTotal,
          comboTotal: systemComboTotal,
        },
        shoppingChecked,
        weight: await loadWeight(ctx),
        appearance,
        fridge,
        feedback: await loadFeedback(ctx),
      };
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
    description: "Randomly generates a fresh one-week meal plan only from combos in the combo library (customer combos first), exactly as saved with no foods added and no grams changed.",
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
      const combos = await loadGenerationPool(ctx, foods);
      const generated = generateWeek(foods, args.settings, combos);
      // Only persist the new settings once generation succeeds, so a failed
      // generate does not leave settings and the old menu out of sync.
      if (generated.week) {
        await kvSet(ctx, "settings", JSON.stringify(args.settings));
        await kvSet(ctx, "week", JSON.stringify(generated.week));
        await kvSet(ctx, "week_monday", mondayOf(args.date, args.weekdayIndex));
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
        foods, settings, args.mealType, usage, [], await loadGenerationPool(ctx, foods),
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
      const combos = await loadGenerationPool(ctx, foods);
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
        state.foods, state.settings, args.mealType, usage, [], state.generationCombos,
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
          state.foods, state.settings, old.mealType, usage, [], state.generationCombos,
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
    description: "Randomly draws one meal for the chosen meal type only from combos in the combo library, exactly as saved; locked foods restrict to combos containing them.",
    request: z.object({
      mealType: mealTypeEnum,
      // 一顿明细可达 7 样以上，锁定/避开上限须盖住整顿（此前锁 4 样
      // 再抽就被 schema 拒掉）。
      lockedFoodIds: z.array(z.number().int()).max(12).default([]),
      avoidFoodIds: z.array(z.number().int()).max(12).default([]),
    }),
    response: z.object({ meal: mealSchema.nullable(), missing: z.string().nullable(), budget: z.number() }),
    async handler(ctx, args) {
      const [foods, settings, week] = await Promise.all([loadFoods(ctx), loadSettings(ctx), loadWeek(ctx)]);
      const avoid = args.lockedFoodIds.length > 0 ? "" : mealSignature(args.avoidFoodIds.map((foodId) => ({ foodId })));
      const result = drawMeal(foods, settings, args.mealType, usageFromWeek(week), args.lockedFoodIds, await loadGenerationPool(ctx, foods), avoid, true);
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
      // 抽完可能隔了很久才存：套餐改过就存套餐现值，套餐删了
      // 就明说重新抽，不把过期快照写进餐单（联动硬规则）。
      const currentCombo =
        (args.meal.comboId !== undefined
          ? state.combos.find((c) => c.id === args.meal.comboId)
          : undefined) ??
        (args.meal.comboId === undefined && args.meal.comboName
          ? state.combos.find(
              (c) => c.mealType === args.meal.mealType && c.name === args.meal.comboName,
            )
          : undefined);
      if (args.meal.comboId !== undefined && !currentCombo) {
        return { ok: false, missing: "这套套餐已经删了，这顿先重新抽一次再存。" };
      }
      if (currentCombo) {
        if (currentCombo.mealType !== args.meal.mealType) {
          return { ok: false, missing: "这套套餐已经改了餐次，这顿先重新抽一次再存。" };
        }
        const synced = comboToMeal(currentCombo, state.foods, state.settings);
        if (!synced) {
          return { ok: false, missing: "这套套餐暂时不可用，这顿先重新抽一次再存。" };
        }
        args.meal = synced;
      } else {
        const index = foodIndex(state.foods);
        const items: MealItem[] = [];
        for (const item of args.meal.items) {
          const food = index.byId.get(item.foodId) ?? index.byName.get(item.name);
          if (!food) {
            return { ok: false, missing: `「${item.name}」已不在食材库，这顿先重新抽一次再存。` };
          }
          if (!food.enabled) {
            return { ok: false, missing: `「${food.name}」已停用，这顿先重新抽一次再存。` };
          }
          items.push(mealItemFromFood(food, item.grams, item.label, item.qty));
        }
        args.meal = { ...args.meal, items, ...totalsOf(items) };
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
      await syncPlansAfterComboChange(ctx);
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
      const foods = await loadFoods(ctx);
      const target = foods.find((f) => f.id === args.id);
      await db.delete(schema.foods).where(eq(schema.foods.id, args.id));
      // 冰箱清单里同步去掉已删食材，免得推荐时还认它。
      if (target) {
        const raw = await kvGet(ctx, "fridge_foods");
        if (raw) {
          try {
            const parsed: unknown = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              await kvSet(
                ctx,
                "fridge_foods",
                JSON.stringify(parsed.filter((n) => n !== target.name)),
              );
            }
          } catch {
            // 清单坏了就留着，getState 会兜底为空
          }
        }
      }
      await syncPlansAfterComboChange(ctx);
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
      await syncPlansAfterComboChange(ctx);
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
      const generated = generateWeek(foods, settings, await loadGenerationPool(ctx, foods));
      await kvSet(ctx, "week_monday", mondayOf(args.date, args.weekdayIndex));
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
      await syncPlansAfterComboChange(ctx);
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
      // 改名/改营养同步到套餐与已排餐单的快照，冰箱清单改名跟随，
      // 不然列表还显示旧名旧热量、冰箱认不出新名。
      const updated: Food = {
        ...current,
        name: args.name,
        category: zoneCategoryOrThrow(args.category),
        grams: args.grams,
        kcal: args.kcal,
        protein: args.protein,
        carbs: args.carbs,
        fat: args.fat,
        fiber: args.fiber,
        meals: args.meals,
      };
      for (const combo of await loadCombos(ctx)) {
        if (!combo.items.some((i) => i.foodId === args.id)) continue;
        const items = combo.items.map((i) =>
          i.foodId === args.id ? { ...itemFromFood(updated, i.grams, i.label, i.qty), state: i.state } : i,
        );
        await db
          .update(schema.combos)
          .set({ items: JSON.stringify(items) })
          .where(eq(schema.combos.id, combo.id));
      }
      const fixMeal = (meal: Meal): Meal => {
        if (!meal.items.some((i) => i.foodId === args.id)) return meal;
        const items = meal.items.map((i) =>
          i.foodId === args.id ? mealItemFromFood(updated, i.grams, i.label, i.qty) : i,
        );
        return { ...meal, items, ...totalsOf(items) };
      };
      const week = await loadWeek(ctx);
      if (week) {
        await kvSet(
          ctx,
          "week",
          JSON.stringify({
            ...week,
            days: week.days.map((day) => buildDay(day.dayLabel, sortMeals(day.meals.map(fixMeal)))),
          }),
        );
      }
      const today = await loadToday(ctx);
      if (today && today.meals.length > 0) {
        await kvSet(
          ctx,
          "today",
          JSON.stringify({ ...today, meals: sortMeals(today.meals.map(fixMeal)) }),
        );
      }
      if (current.name !== args.name) {
        const raw = await kvGet(ctx, "fridge_foods");
        if (raw) {
          try {
            const parsed: unknown = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              await kvSet(
                ctx,
                "fridge_foods",
                JSON.stringify(parsed.map((n) => (n === current.name ? args.name : n))),
              );
            }
          } catch {
            // 清单坏了就留着，getState 会兜底为空
          }
        }
      }
      await syncPlansAfterComboChange(ctx);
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
      if (!combo || (combo.isPreset && !(await loadSystemImport(ctx)).combos)) {
        return { ok: false, message: "这套套餐不存在了" };
      }
      if (combo.items.some((i) => i.foodId === food.id)) {
        return { ok: false, message: `「${combo.name}」里已经有${food.name}了` };
      }
      // 套餐是整顿食材（成品菜内部多样），上限与编辑套餐一致 12 样；
      // 此前按「3 样」卡，系统套餐几乎都加不进任何食材。
      if (combo.items.length >= 12) {
        return { ok: false, message: `「${combo.name}」已经有 12 样食材了，先删掉几样再加` };
      }
      const items = [...combo.items, itemFromFood(food, food.grams)];
      const db = ctx.db<typeof schema>();
      await db.update(schema.combos).set({ items: JSON.stringify(items) }).where(eq(schema.combos.id, combo.id));
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      return { ok: true, message: `已把${food.name}加入套餐「${combo.name}」` };
    },
  }),

  parseComboText: defineAction({
    description: "Parses pasted recipe text like 糙米饭120g+香煎鸡胸100g+西兰花200g into matched combo draft items. Text only; URLs in the text are ignored, never fetched.",
    request: z.object({ text: z.string().trim().min(1).max(2000) }),
    response: z.object({
      items: z.array(comboItemSchema),
      unmatched: z.array(z.string()),
      suggestedName: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const foods = await loadFoods(ctx);
      return parseComboTextItems(args.text, foods);
    },
  }),

  parseComboTable: defineAction({
    description: "Parses pasted meal-plan table text (早餐/午餐/晚餐 rows, weekday/Day markers ignored, or one day per row with meals in columns) into multiple combo drafts named by their dishes, ready to import. Text only; URLs are ignored.",
    request: z.object({ text: z.string().trim().min(1).max(12000) }),
    response: z.object({
      combos: z.array(
        z.object({
          name: z.string(),
          mealType: mealTypeEnum,
          items: z.array(comboItemSchema),
          unmatched: z.array(z.string()),
        }),
      ),
      unmatchedLines: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const foods = await loadFoods(ctx);
      return parseComboTableText(args.text, foods);
    },
  }),

  parseComboImage: defineAction({
    description: "Recognizes fat-loss meals from uploaded images (screenshots, meal-plan tables, or dish photos) into combo drafts ready to confirm and save. Grams not written in the image are estimated for one person.",
    request: z.object({
      images: z
        .array(
          z.object({
            dataBase64: z.string().min(1).max(6_000_000),
            mimeType: z.enum(["image/jpeg", "image/png"]),
          }),
        )
        .min(1)
        .max(4),
    }),
    response: z.object({
      combos: z.array(
        z.object({
          name: z.string(),
          mealType: mealTypeEnum,
          items: z.array(comboItemSchema),
          unmatched: z.array(z.string()),
        }),
      ),
      unmatchedLines: z.array(z.string()),
      summary: z.string(),
    }),
    async handler(ctx, args) {
      const foods = await loadFoods(ctx);
      const foodNames = foods.map((f) => f.name).join("、");
      const result = await ctx.inference.complete(
        [
          "看图片，识别里面的减脂餐，整理成可以导入套餐库的餐单文字。",
          "图片可能是：抖音/小红书截图、整周食谱表照片、或一盘成品菜的照片。",
          "规则：",
          "1. 每顿饭一行，格式「午餐：糙米饭60g+凉拌鸡丝160g+清炒绿豆芽250g」。只写餐次（早餐/午餐/晚餐/加餐），不要写星期、Day、日期、时间段；没写餐次按内容判断，判断不了写午餐。食谱表顶部 Day1…Day7 是列头，图里只展示一天就只列这一天的早午晚，不要把 Day 写进餐单。",
          "2. 截图和食谱表：把图里能看清的每一顿都列出来，不要漏，不要自己补图里没有的餐，也不要把运动、注：…、优质碳水/优质蛋白/纤维素标签列进来。每顿的每样食物分开写、用 + 连接，不要把两样合并成一个名字（如凉拌鸡丝和清炒绿豆芽是两样，不能写成鸡胸肉豆芽）。",
          "2.1 食谱表版式（如顶部 Day1…Day7、下面早餐/午餐/晚餐/运动四行，每行三列食物+优质碳水/优质蛋白/纤维素标签）：图里展示哪一天就只拆那一天，早餐一行拆一套、午餐一行拆一套、晚餐一行拆一套，共三套；每行的三列是同一顿的三样，不要把三列拆成三顿，也不要把上下行合并。运动行整行不要。",
          "3. 菜名照抄图里写的原样，不要改成光食材名：凉拌鸡丝不要改鸡胸肉，清炒绿豆芽不要改豆芽，去皮鸡腿不要改鸡腿肉，煮玉米、煮鸡蛋、水果黄瓜、蒸土豆、水煮生菜都照抄。图里写了克数/个数就照抄（60g、160g、250g、1根、1个、半个）；没写克数的按一人份减脂餐估算克数（主食熟重75–150g、肉鱼虾100–150g、蔬菜150–250g、鸡蛋1个）。",
          "4. 成品菜照片：认出盘子里每样食物，估算一人份克数，列成一顿；认不准的不要编，只列看得清的。",
          "5. 图里没写菜名、需要你自己命名的食材，尽量用这些名字（对得上的就用原名）：",
          foodNames,
          "6. 只写菜名和克数，不要做法步骤、不要热量、不要解释。调味料（油盐酱醋葱姜蒜辣椒）不要列。",
          "7. summary 用一句话说明识别到了什么；图里没有食物或看不清时 text 留空，summary 说明原因。",
        ].join("\n"),
        {
          schema: z.object({
            text: z.string().max(12000),
            summary: z.string().max(300),
          }),
          images: args.images.map((image, i) => ({
            dataBase64: image.dataBase64,
            mimeType: image.mimeType,
            filename: `meal-${i + 1}.${image.mimeType === "image/png" ? "png" : "jpg"}`,
          })),
          timeout_secs: 180,
        },
      );
      if (!result.text.trim()) {
        return { combos: [], unmatchedLines: [], summary: result.summary };
      }
      const parsed = parseComboTableText(result.text, foods);
      return { ...parsed, summary: result.summary };
    },
  }),

  importCombos: defineAction({
    description: "Bulk-imports parsed combo drafts (e.g. from a pasted meal-plan table) into 我的套餐 as personal combos, skipping exact duplicates already saved.",
    request: z.object({
      combos: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(40),
            source: z.string().trim().min(1).max(20).default("食谱表导入"),
            mealType: mealTypeEnum,
            items: z.array(comboItemSchema).min(1).max(12),
          }),
        )
        .min(1)
        .max(60),
    }),
    response: z.object({ ok: z.boolean(), imported: z.number(), skipped: z.number(), message: z.string() }),
    async handler(ctx, args) {
      const foods = await loadFoods(ctx);
      const index = foodIndex(foods);
      const existing = await loadCombos(ctx);
      const signatureOf = (mealType: MealType, name: string, items: ComboItem[]) =>
        `${mealType}:${name}:${items.filter((i) => i.state === "normal").map((i) => i.name).sort().join("|")}`;
      const seen = new Set(existing.map((c) => signatureOf(c.mealType, c.name, c.items)));
      const db = ctx.db<typeof schema>();
      let imported = 0;
      let skipped = 0;
      for (const draft of args.combos) {
        const items = draft.items.map((i) => {
          const food =
            (i.foodId !== null ? index.byId.get(i.foodId) : undefined) ?? index.byName.get(i.name);
          if (food) return { ...itemFromFood(food, i.grams, i.label, i.qty), state: i.state };
          const category = normalizeCategory(i.category);
          return { ...i, category: isMiscBean(i.name) && category === "蛋白质" ? "主食" : category };
        });
        const draftName = cleanComboName(draft.name) || draft.name;
        const signature = signatureOf(draft.mealType, draftName, items);
        if (seen.has(signature)) {
          skipped++;
          continue;
        }
        seen.add(signature);
        await db.insert(schema.combos).values({
          name: draftName, source: draft.source, mealType: draft.mealType,
          items: JSON.stringify(items), isPreset: 0,
        });
        imported++;
      }
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      return {
        ok: imported > 0,
        imported,
        skipped,
        message:
          imported > 0
            ? `已导入 ${imported} 套到我的套餐${skipped > 0 ? `，${skipped} 套已存在跳过` : ""}，今日/一周/抽一顿会从里面选`
            : "这些套餐已经都在我的套餐里了，没有重复导入",
      };
    },
  }),

  importSystemContent: defineAction({
    description: "Imports the system recipes and/or system combos the user selected; until imported they stay hidden and out of today/week/draw/fridge. Either one can be imported alone.",
    request: z.object({
      recipes: z.boolean(),
      combos: z.boolean(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      weekdayIndex: z.number().int().min(0).max(6),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      if (!args.recipes && !args.combos) {
        return { ok: false, message: "先选一样要导入的，系统食谱或系统套餐" };
      }
      // 先确保系统套餐已备齐在库里（未导入时隐藏），导入即显示。
      const state = await ensureState(ctx, args.date, args.weekdayIndex);
      const parts: string[] = [];
      // 导入即整套进来：之前去除过的记录清掉，导入后删的才算数、
      // 删了不再自动回来（恢复走食谱/套餐页的去除恢复入口）。
      if (args.recipes && !state.systemImport.recipes) {
        await saveRemovedRecipeIds(ctx, new Set());
        await kvSet(ctx, "system_recipes_imported", "1");
        parts.push(`系统食谱 ${state.systemRecipeTotal} 道`);
      }
      if (args.combos && !state.systemImport.combos) {
        await restoreRemovedCombos(ctx, () => true);
        await kvSet(ctx, "system_combos_imported", "1");
        parts.push(`系统套餐 ${state.systemComboTotal} 套`);
      }
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      return {
        ok: true,
        message:
          parts.length > 0
            ? `已导入${parts.join("和")}，今日/一周/抽一顿会从里面选；不想要的随时可删，删了不再自动回来`
            : "选的已经导入过了",
      };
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
      // 已匹配食材按库里现值重算营养/名字/区域，不存客户端快照；
      // 未匹配的保留原样（热量未计，列表会标不可用）。
      const foods = await loadFoods(ctx);
      const index = foodIndex(foods);
      // 改了克数却带着旧的具体量（鸡蛋50g改100g还写1个）时
      // 旧量作废，按新克数显示，不留旧量。
      const existingCombo =
        args.id !== null
          ? (await loadCombos(ctx)).find((c) => c.id === args.id)
          : undefined;
      const items = args.items.map((i) => {
        const food =
          (i.foodId !== null ? index.byId.get(i.foodId) : undefined) ?? index.byName.get(i.name);
        const old = existingCombo?.items.find(
          (o) => o.foodId === i.foodId && o.label === i.label && o.name === i.name,
        );
        const qty =
          old &&
          old.grams !== i.grams &&
          (old.qty === i.qty || derivedCountQty(old) === i.qty)
            ? undefined
            : i.qty;
        if (food) return { ...itemFromFood(food, i.grams, i.label, qty), state: i.state };
        const category = normalizeCategory(i.category);
        const { qty: _droppedQty, ...rest } = i;
        return {
          ...rest,
          ...(qty ? { qty } : {}),
          category: isMiscBean(i.name) && category === "蛋白质" ? "主食" : category,
        };
      });
      if (args.id !== null) {
        await db.update(schema.combos)
          .set({ name: cleanComboName(args.name) || args.name, source: args.source, mealType: args.mealType, items: JSON.stringify(items) })
          .where(eq(schema.combos.id, args.id));
        await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
        return { id: args.id };
      }
      const [inserted] = await db.insert(schema.combos).values({
        name: cleanComboName(args.name) || args.name, source: args.source, mealType: args.mealType,
        items: JSON.stringify(items), isPreset: 0,
      }).returning({ id: schema.combos.id });
      if (!inserted) throw new Error("保存套餐失败，再试一次");
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  deleteCombo: defineAction({
    description: "Deletes one saved combo; a system (preset) combo is snapshotted first so it stays deleted and can be restored from the combos page.",
    request: z.object({ id: z.number().int() }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const combos = await loadCombos(ctx);
      const combo = combos.find((c) => c.id === args.id);
      if (!combo) return { ok: false, message: "这套套餐不存在了" };
      if (combo.isPreset && !(await loadSystemImport(ctx)).combos) {
        return { ok: false, message: "系统套餐还没导入，先在食物库导入或自己添加" };
      }
      if (combo.isPreset) {
        await removePresetCombos(ctx, [combo]);
        await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
        return { ok: true, message: `系统套餐「${combo.name}」已删除，不会再回来，可在套餐页恢复` };
      }
      const db = ctx.db<typeof schema>();
      await db.delete(schema.combos).where(eq(schema.combos.id, args.id));
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      return { ok: true, message: "套餐已删除" };
    },
  }),

  deleteSystemRecipe: defineAction({
    description: "Deletes one system recipe and its matching system combo; both stay deleted (not re-seeded) and can be restored from the recipe page. Personal/favorited combos are untouched.",
    request: z.object({ recipeId: z.string().trim().min(1).max(20) }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const def = RECIPES.find((d) => d[0] === args.recipeId);
      if (!def) return { ok: false, message: "这道食谱不存在了" };
      if (!(await loadSystemImport(ctx)).recipes) {
        return { ok: false, message: "系统食谱还没导入，先在食物库导入或自己添加" };
      }
      const removedIds = await loadRemovedRecipeIds(ctx);
      if (removedIds.has(def[0])) return { ok: false, message: `「${def[1]}」已经删过了` };
      removedIds.add(def[0]);
      await saveRemovedRecipeIds(ctx, removedIds);
      const combos = await loadCombos(ctx);
      const matching = combos.filter(
        (c) => c.isPreset && c.name === def[1] && c.mealType === def[2],
      );
      const removedCombos = await removePresetCombos(ctx, matching);
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      return {
        ok: true,
        message:
          removedCombos > 0
            ? `「${def[1]}」和对应系统套餐已删除，不会再回来，可在食谱页恢复`
            : `「${def[1]}」已删除，不会再回来，可在食谱页恢复`,
      };
    },
  }),

  removeAllSystemRecipes: defineAction({
    description: "Removes every system recipe and the matching lunch/dinner system combos; breakfast/snack combos and personal combos stay. Restorable from the recipe page.",
    request: z.object({}),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx) {
      if (!(await loadSystemImport(ctx)).recipes) {
        return { ok: false, message: "系统食谱还没导入，不用去除" };
      }
      const removedIds = await loadRemovedRecipeIds(ctx);
      const before = removedIds.size;
      for (const def of RECIPES) removedIds.add(def[0]);
      await saveRemovedRecipeIds(ctx, removedIds);
      const recipeKeys = new Set(RECIPES.map((d) => systemComboKey(d[2], d[1])));
      const combos = await loadCombos(ctx);
      const matching = combos.filter(
        (c) => c.isPreset && recipeKeys.has(systemComboKey(c.mealType, c.name)),
      );
      const removedCombos = await removePresetCombos(ctx, matching);
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      return {
        ok: true,
        message: `系统食谱已全部去除（${removedIds.size - before} 道新删、对应套餐 ${removedCombos} 套），不会再回来，可在食谱页恢复`,
      };
    },
  }),

  removeAllSystemCombos: defineAction({
    description: "Removes every system (preset) combo, snapshotting each so none come back and all can be restored; recipes and personal combos stay.",
    request: z.object({}),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx) {
      if (!(await loadSystemImport(ctx)).combos) {
        return { ok: false, message: "系统套餐还没导入，不用去除" };
      }
      const combos = await loadCombos(ctx);
      const removed = await removePresetCombos(ctx, combos);
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      return {
        ok: true,
        message:
          removed > 0
            ? `系统套餐已全部去除（${removed} 套），不会再回来，可在套餐页恢复`
            : "已经没有系统套餐了",
      };
    },
  }),

  restoreSystemRecipe: defineAction({
    description: "Restores one deleted system recipe together with its matching deleted system combo, if any.",
    request: z.object({ recipeId: z.string().trim().min(1).max(20) }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const def = RECIPES.find((d) => d[0] === args.recipeId);
      if (!def) return { ok: false, message: "这道食谱不存在了" };
      if (!(await loadSystemImport(ctx)).recipes) {
        return { ok: false, message: "系统食谱还没导入，先导入再恢复" };
      }
      const removedIds = await loadRemovedRecipeIds(ctx);
      const wasRemoved = removedIds.delete(def[0]);
      if (wasRemoved) await saveRemovedRecipeIds(ctx, removedIds);
      const restoredCombos = await restoreRemovedCombos(
        ctx,
        (s) => s.name === def[1] && s.mealType === def[2],
      );
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      if (!wasRemoved && restoredCombos === 0) {
        return { ok: false, message: `「${def[1]}」不在已删除里` };
      }
      return {
        ok: true,
        message:
          restoredCombos > 0
            ? `「${def[1]}」和对应套餐已恢复`
            : `「${def[1]}」已恢复`,
      };
    },
  }),

  restoreSystemCombo: defineAction({
    description: "Restores one deleted system combo from its snapshot, together with its matching system recipe if that was deleted too.",
    request: z.object({ name: z.string().trim().min(1).max(60), mealType: mealTypeEnum }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      if (!(await loadSystemImport(ctx)).combos) {
        return { ok: false, message: "系统套餐还没导入，先导入再恢复" };
      }
      const restored = await restoreRemovedCombos(
        ctx,
        (s) => s.name === args.name && s.mealType === args.mealType,
      );
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      return restored > 0
        ? { ok: true, message: `系统套餐「${args.name}」已恢复` }
        : { ok: false, message: "这套不在已删除里" };
    },
  }),

  restoreAllSystemContent: defineAction({
    description: "Restores all deleted system recipes (with their combos) or all deleted system combos, depending on scope.",
    request: z.object({ scope: z.enum(["recipes", "combos"]) }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const imported = await loadSystemImport(ctx);
      if (args.scope === "recipes" && !imported.recipes) {
        return { ok: false, message: "系统食谱还没导入，先导入再恢复" };
      }
      if (args.scope === "combos" && !imported.combos) {
        return { ok: false, message: "系统套餐还没导入，先导入再恢复" };
      }
      if (args.scope === "recipes") {
        const removedIds = await loadRemovedRecipeIds(ctx);
        const count = removedIds.size;
        await saveRemovedRecipeIds(ctx, new Set());
        const recipeKeys = new Set(RECIPES.map((d) => systemComboKey(d[2], d[1])));
        const restoredCombos = await restoreRemovedCombos(ctx, (s) =>
          recipeKeys.has(systemComboKey(s.mealType, s.name)),
        );
        await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
        return {
          ok: true,
          message:
            count > 0 || restoredCombos > 0
              ? `系统食谱已全部恢复（${count} 道、对应套餐 ${restoredCombos} 套）`
              : "没有已删除的系统食谱",
        };
      }
      const restored = await restoreRemovedCombos(ctx, () => true);
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      return {
        ok: true,
        message: restored > 0 ? `系统套餐已全部恢复（${restored} 套）` : "没有已删除的系统套餐",
      };
    },
  }),

  applyCombo: defineAction({
    description: "Puts a whole combo into today or a chosen week day exactly as saved in the combo library (same foods, same grams, nothing added or rescaled).",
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
      // 原样加入（2026-12-28 用户定）：套餐里有什么、多少克就
      // 加入什么、多少克，不补主食蔬菜、不改克数。
      const effectiveCombo: Combo = combo;
      const unavailable = comboUnavailableReason(effectiveCombo, state.foods);
      if (unavailable !== null) {
        return {
          ok: false,
          missing: `这套暂不可用：${unavailable}。先在食材库启用，或把这样食材替换/划掉。`,
          kcal: 0,
        };
      }
      const missingSlots = comboMissingSlots(combo.items, combo.mealType, combo.name);
      if (missingSlots.length > 0 && combo.isPreset) {
        return {
          ok: false,
          missing: `这套还缺${missingSlots.join("、")}，按固定公式补齐碳水+肉鱼虾成品菜+蔬菜再加入。`,
          kcal: 0,
        };
      }
      const meal = comboToMeal(effectiveCombo, state.foods, state.settings);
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
    description: "Puts a recipe dish plus its staple into today or a chosen week day at normal 211 portions; blocked when any ingredient is missing or disabled.",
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
      if (!(await loadSystemImport(ctx)).recipes) {
        return { ok: false, missing: "系统食谱还没导入，先在食物库导入或自己添加。", kcal: 0 };
      }
      if ((await loadRemovedRecipeIds(ctx)).has(def[0])) {
        return { ok: false, missing: "这道系统食谱已删除，先在食谱页恢复再加入。", kcal: 0 };
      }
      const state = await ensureState(ctx, args.date, args.weekdayIndex);
      // 成品菜算蛋白一道菜不拆，另配主食和蔬菜；无肉的菜补一份肉鱼虾。
      const items = completeComboItems(recipeComboItems(def, state.foods), def[2], state.foods, def[1], true);
      const unavailable = recipeUnavailableReason(items, state.foods);
      if (unavailable !== null) {
        return { ok: false, missing: `这道暂不推荐：${unavailable}。先在食材库启用再加入。`, kcal: 0 };
      }
      const pseudo: Combo = {
        id: 0, name: def[1], source: "食谱", mealType: def[2], items, isPreset: false, imageRecipeId: def[0], autoImageKey: null,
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
      if (!(await loadSystemImport(ctx)).recipes) {
        return { ok: false, exists: false, message: "系统食谱还没导入，先在食物库导入或自己添加" };
      }
      if ((await loadRemovedRecipeIds(ctx)).has(def[0])) {
        return { ok: false, exists: false, message: "这道系统食谱已删除，先在食谱页恢复再收藏" };
      }
      const foods = await loadFoods(ctx);
      const items = completeComboItems(recipeComboItems(def, foods), def[2], foods, def[1], true);
      const unavailable = recipeUnavailableReason(items, foods);
      if (unavailable !== null) {
        return { ok: false, exists: false, message: `这道暂不推荐：${unavailable}，先在食材库启用` };
      }
      const combos = await loadVisibleCombos(ctx);
      // 导入套餐后 439 道食谱已全部拼成套餐在我的套餐里，同名同餐次即已在，不重复收藏。
      const existing = combos.find((c) => c.name === def[1] && c.mealType === def[2]);
      if (existing) return { ok: true, exists: true, message: `「${def[1]}」已在我的套餐里` };
      const db = ctx.db<typeof schema>();
      await db.insert(schema.combos).values({
        name: def[1], source: "食谱收藏", mealType: def[2],
        items: JSON.stringify(items), isPreset: 0,
      });
      await syncPlansAfterComboChange(ctx);
      ctx.invalidateQueries();
      return { ok: true, exists: false, message: `已收藏「${def[1]}」到我的套餐，可划掉替换混搭` };
    },
  }),

  splitComboToPool: defineAction({
    description: "Adds a combo's matched foods into the personal pool: enables them in the food library.",
    request: z.object({ id: z.number().int() }),
    response: z.object({ ok: z.boolean(), count: z.number() }),
    async handler(ctx, args) {
      const combos = await loadVisibleCombos(ctx);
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
      await syncPlansAfterComboChange(ctx);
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

  submitFeedback: defineAction({
    description: "Saves a help-and-feedback note the user wrote on the 我的 page so it stays listed there.",
    request: z.object({ text: z.string().trim().min(1).max(500) }),
    response: z.object({
      feedback: z.array(
        z.object({ id: z.number(), text: z.string(), createdAt: z.string() }),
      ),
    }),
    async handler(ctx, args) {
      const items = await loadFeedback(ctx);
      const next = [
        { id: Date.now(), text: args.text, createdAt: new Date().toISOString() },
        ...items,
      ].slice(0, 50);
      await kvSet(ctx, "feedback_items", JSON.stringify(next));
      ctx.invalidateQueries();
      return { feedback: next };
    },
  }),

  deleteFeedback: defineAction({
    description: "Deletes one saved help-and-feedback note by id.",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({
      feedback: z.array(
        z.object({ id: z.number(), text: z.string(), createdAt: z.string() }),
      ),
    }),
    async handler(ctx, args) {
      const next = (await loadFeedback(ctx)).filter((x) => x.id !== args.id);
      await kvSet(ctx, "feedback_items", JSON.stringify(next));
      ctx.invalidateQueries();
      return { feedback: next };
    },
  }),

} satisfies ActionsModule;
