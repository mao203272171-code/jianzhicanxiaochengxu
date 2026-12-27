// 早餐/加餐套餐实物成品图（2026-12-27 用户定：套餐列表实物图）。
// 食谱库只午/晚餐，早餐/加餐套餐无对应食谱图，按套餐名逐套找真实
// 实拍图（图片搜索），裁方图转 webp 存本地；来源见仓库根
// combo-image-sources.json。午/晚餐套餐用食谱成品图，不在此表。
// 自建套餐不在表内时显示图标占位，不拿别家图冒充。
import c01 from "./assets/combos/c01.webp"; // breakfast:水煮蛋
import c02 from "./assets/combos/c02.webp"; // breakfast:燕麦鸡蛋碗
import c03 from "./assets/combos/c03.webp"; // breakfast:番茄鸡蛋饼
import c04 from "./assets/combos/c04.webp"; // breakfast:番茄鸡蛋荞麦面
import c05 from "./assets/combos/c05.webp"; // breakfast:红薯配豆浆
import c06 from "./assets/combos/c06.webp"; // breakfast:玉米配鸡蛋
import c07 from "./assets/combos/c07.webp"; // breakfast:杂粮粥配豆干
import c08 from "./assets/combos/c08.webp"; // breakfast:紫薯酸奶碗
import c09 from "./assets/combos/c09.webp"; // breakfast:小米虾仁粥
import c10 from "./assets/combos/c10.webp"; // breakfast:全麦三明治
import c11 from "./assets/combos/c11.webp"; // breakfast:南瓜蒸蛋
import c12 from "./assets/combos/c12.webp"; // breakfast:芋头豆浆
import c13 from "./assets/combos/c13.webp"; // breakfast:燕麦香蕉碗
import c14 from "./assets/combos/c14.webp"; // breakfast:千张卷黄瓜
import c15 from "./assets/combos/c15.webp"; // breakfast:苹果酸奶
import c16 from "./assets/combos/c16.webp"; // snack:苹果
import c17 from "./assets/combos/c17.webp"; // snack:希腊酸奶
import c18 from "./assets/combos/c18.webp"; // snack:水煮蛋
import c19 from "./assets/combos/c19.webp"; // snack:毛豆
import c20 from "./assets/combos/c20.webp"; // snack:圣女果
import c21 from "./assets/combos/c21.webp"; // snack:牛奶
import c22 from "./assets/combos/c22.webp"; // snack:草莓酸奶
import c23 from "./assets/combos/c23.webp"; // snack:杏仁
import c24 from "./assets/combos/c24.webp"; // snack:黄瓜
import c25 from "./assets/combos/c25.webp"; // snack:柚子
import c26 from "./assets/combos/c26.webp"; // snack:猕猴桃
import c27 from "./assets/combos/c27.webp"; // snack:核桃牛奶
import c28 from "./assets/combos/c28.webp"; // snack:香蕉
import c29 from "./assets/combos/c29.webp"; // snack:蓝莓酸奶
import c30 from "./assets/combos/c30.webp"; // snack:豆浆

export const COMBO_IMAGES: Record<string, string> = {
  "breakfast:水煮蛋": c01,
  "breakfast:燕麦鸡蛋碗": c02,
  "breakfast:番茄鸡蛋饼": c03,
  "breakfast:番茄鸡蛋荞麦面": c04,
  "breakfast:红薯配豆浆": c05,
  "breakfast:玉米配鸡蛋": c06,
  "breakfast:杂粮粥配豆干": c07,
  "breakfast:紫薯酸奶碗": c08,
  "breakfast:小米虾仁粥": c09,
  "breakfast:全麦三明治": c10,
  "breakfast:南瓜蒸蛋": c11,
  "breakfast:芋头豆浆": c12,
  "breakfast:燕麦香蕉碗": c13,
  "breakfast:千张卷黄瓜": c14,
  "breakfast:苹果酸奶": c15,
  "snack:苹果": c16,
  "snack:希腊酸奶": c17,
  "snack:水煮蛋": c18,
  "snack:毛豆": c19,
  "snack:圣女果": c20,
  "snack:牛奶": c21,
  "snack:草莓": c22,
  "snack:杏仁": c23,
  "snack:黄瓜": c24,
  "snack:柚子": c25,
  "snack:猕猴桃": c26,
  "snack:核桃": c27,
  "snack:香蕉": c28,
  "snack:蓝莓": c29,
  "snack:豆浆": c30,
};
