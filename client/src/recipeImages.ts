// 食谱成品菜实拍图：439 道每道一张真实成品图，与服务端食谱 id 一一对应。
// 小红书原帖图片在未登录状态下无法取得（短链打开为登录墙），按用户要求
// 全部换别家实物成品图：经图片搜索逐道找对应菜的实拍，下载后裁方图、
// 锐化优化转 webp 存本地；逐张验图，不对版/带字/水印/拼图的已换图。
// 来源清单见仓库根 recipe-image-sources.json。不要用插画或类别示意图替代。
import l01 from "./assets/recipes/l01.webp"; // 番茄炒蛋
import l02 from "./assets/recipes/l02.webp"; // 虾仁豆腐焖蛋
import l03 from "./assets/recipes/l03.webp"; // 彩椒炒牛肉
import l04 from "./assets/recipes/l04.webp"; // 西兰花炒鸡胸
import l05 from "./assets/recipes/l05.webp"; // 清蒸鲈鱼
import l06 from "./assets/recipes/l06.webp"; // 芹菜炒里脊
import l09 from "./assets/recipes/l09.webp"; // 蒜蓉西兰花配虾
import l10 from "./assets/recipes/l10.webp"; // 木耳炒鸡蛋
import l11 from "./assets/recipes/l11.webp"; // 香菇炖鸡胸
import l12 from "./assets/recipes/l12.webp"; // 凉拌手撕鸡
import l13 from "./assets/recipes/l13.webp"; // 茄子蒸豆干
import l14 from "./assets/recipes/l14.webp"; // 四季豆炒瘦肉
import d01 from "./assets/recipes/d01.webp"; // 冬瓜口蘑汤
import d02 from "./assets/recipes/d02.webp"; // 金针菇蒸鸡腿
import d03 from "./assets/recipes/d03.webp"; // 清蒸鳕鱼
import d04 from "./assets/recipes/d04.webp"; // 白菜虾仁汤
import d05 from "./assets/recipes/d05.webp"; // 菠菜豆腐汤
import d06 from "./assets/recipes/d06.webp"; // 凉拌黄瓜鸡丝
import d07 from "./assets/recipes/d07.webp"; // 番茄炖牛里脊
import d08 from "./assets/recipes/d08.webp"; // 豆芽炒鸡蛋
import d09 from "./assets/recipes/d09.webp"; // 油菜炒香菇
import d10 from "./assets/recipes/d10.webp"; // 鲫鱼豆腐汤
import d11 from "./assets/recipes/d11.webp"; // 芦笋炒虾仁
import d12 from "./assets/recipes/d12.webp"; // 包菜炒鸡蛋
import d13 from "./assets/recipes/d13.webp"; // 茄子拌豆干
import d14 from "./assets/recipes/d14.webp"; // 蛤蜊冬瓜汤
import d15 from "./assets/recipes/d15.webp"; // 空心菜炒瘦肉
import l07 from "./assets/recipes/l07.webp"; // 冬瓜炖鸡腿
import l08 from "./assets/recipes/l08.webp"; // 白菜炖豆腐
import l15 from "./assets/recipes/l15.webp"; // 海带豆腐汤
import x001 from "./assets/recipes/x001.webp"; // 生菜牛肉蛋炒饭
import x002 from "./assets/recipes/x002.webp"; // 虾仁蔬菜蛋炒饭
import x003 from "./assets/recipes/x003.webp"; // 酸黄瓜牛肉炒饭
import x004 from "./assets/recipes/x004.webp"; // 彩椒牛肉蛋炒饭
import x005 from "./assets/recipes/x005.webp"; // 辣椒炒鸡蛋
import x006 from "./assets/recipes/x006.webp"; // 芹菜炒鸡胸肉
import x007 from "./assets/recipes/x007.webp"; // 木耳炒肉
import x008 from "./assets/recipes/x008.webp"; // 牛肉炒豆芽
import x009 from "./assets/recipes/x009.webp"; // 西葫芦虾仁炒蛋
import x010 from "./assets/recipes/x010.webp"; // 香菇胡萝卜炒鸡片
import x011 from "./assets/recipes/x011.webp"; // 番茄土豆炖鸡腿
import x012 from "./assets/recipes/x012.webp"; // 蒜香芦笋牛肉
import x013 from "./assets/recipes/x013.webp"; // 黄瓜木耳炒蛋
import x014 from "./assets/recipes/x014.webp"; // 清蒸鳕鱼豆腐
import x015 from "./assets/recipes/x015.webp"; // 彩椒口蘑鸡丁
import x016 from "./assets/recipes/x016.webp"; // 西兰花胡萝卜炒虾仁
import x017 from "./assets/recipes/x017.webp"; // 青椒牛肉
import x018 from "./assets/recipes/x018.webp"; // 香菇滑鸡
import x019 from "./assets/recipes/x019.webp"; // 土豆炖牛腩
import x020 from "./assets/recipes/x020.webp"; // 木耳炒山药
import x021 from "./assets/recipes/x021.webp"; // 番茄炖鸡腿肉
import x022 from "./assets/recipes/x022.webp"; // 虾仁炒鸡蛋
import x023 from "./assets/recipes/x023.webp"; // 虾仁蒸蛋
import x024 from "./assets/recipes/x024.webp"; // 番茄豆腐汤
import x025 from "./assets/recipes/x025.webp"; // 丝瓜鸡蛋汤
import x026 from "./assets/recipes/x026.webp"; // 白菜豆腐肉丸汤
import x027 from "./assets/recipes/x027.webp"; // 土豆泥鸡蛋生菜沙拉
import x028 from "./assets/recipes/x028.webp"; // 生菜拌荷包蛋
import x029 from "./assets/recipes/x029.webp"; // 番茄牛肉鸡蛋
import x030 from "./assets/recipes/x030.webp"; // 金针菇番茄豆腐
import x031 from "./assets/recipes/x031.webp"; // 无水蒸虾
import x032 from "./assets/recipes/x032.webp"; // 菠菜炒鸡蛋
import x033 from "./assets/recipes/x033.webp"; // 西兰花炒肉
import x034 from "./assets/recipes/x034.webp"; // 芹菜炒香干
import x035 from "./assets/recipes/x035.webp"; // 莴笋炒肉丝
import x036 from "./assets/recipes/x036.webp"; // 青椒炒猪肝
import x037 from "./assets/recipes/x037.webp"; // 芦笋煎三文鱼
import x038 from "./assets/recipes/x038.webp"; // 花菜炒鸡肉
import x039 from "./assets/recipes/x039.webp"; // 鸡肉炒西葫芦
import x040 from "./assets/recipes/x040.webp"; // 黄瓜炒虾仁
import x041 from "./assets/recipes/x041.webp"; // 凉拌黄瓜
import x042 from "./assets/recipes/x042.webp"; // 番茄炒牛肉
import x043 from "./assets/recipes/x043.webp"; // 蒜蓉西兰花
import x044 from "./assets/recipes/x044.webp"; // 黄瓜炒鸡蛋
import x045 from "./assets/recipes/x045.webp"; // 蒜蓉油麦菜
import x046 from "./assets/recipes/x046.webp"; // 清蒸鲈鱼配荷兰豆
import x047 from "./assets/recipes/x047.webp"; // 牛肉炒菠菜
import x048 from "./assets/recipes/x048.webp"; // 清蒸鲈鱼配菠菜
import x049 from "./assets/recipes/x049.webp"; // 肉片炒荷兰豆
import x050 from "./assets/recipes/x050.webp"; // 芹菜炒牛肉
import x051 from "./assets/recipes/x051.webp"; // 青椒香煎鱼
import x052 from "./assets/recipes/x052.webp"; // 虾仁炒油麦菜
import x053 from "./assets/recipes/x053.webp"; // 猪肉炒油麦菜
import x054 from "./assets/recipes/x054.webp"; // 猪肉炒菜心
import x055 from "./assets/recipes/x055.webp"; // 口蘑炒牛肉
import x056 from "./assets/recipes/x056.webp"; // 胡萝卜炒肉片
import x057 from "./assets/recipes/x057.webp"; // 鸡肉炒豆苗
import x058 from "./assets/recipes/x058.webp"; // 猪肉炒菠菜
import x059 from "./assets/recipes/x059.webp"; // 彩椒炒鸡丁
import x060 from "./assets/recipes/x060.webp"; // 牛肉炒芥蓝
import x061 from "./assets/recipes/x061.webp"; // 口蘑煎鱼肉
import x062 from "./assets/recipes/x062.webp"; // 酸汤鱼肉炖豆腐
import x063 from "./assets/recipes/x063.webp"; // 清炒四季豆
import x064 from "./assets/recipes/x064.webp"; // 清炒菠菜
import x065 from "./assets/recipes/x065.webp"; // 蒜蓉娃娃菜
import x066 from "./assets/recipes/x066.webp"; // 香煎鸡胸肉
import x067 from "./assets/recipes/x067.webp"; // 麻婆豆腐（低脂）
import x068 from "./assets/recipes/x068.webp"; // 山药萝卜蒸排骨
import x069 from "./assets/recipes/x069.webp"; // 豆芽炒海蜇
import x070 from "./assets/recipes/x070.webp"; // 娃娃菜炒鸡腿肉
import x071 from "./assets/recipes/x071.webp"; // 青椒炒扇贝肉
import x072 from "./assets/recipes/x072.webp"; // 金针菇炒瘦肉
import x073 from "./assets/recipes/x073.webp"; // 虾米萝卜丝
import x074 from "./assets/recipes/x074.webp"; // 芹菜炒虾仁
import x075 from "./assets/recipes/x075.webp"; // 丝瓜蒸肉丸
import x076 from "./assets/recipes/x076.webp"; // 清炒豆苗
import x077 from "./assets/recipes/x077.webp"; // 豆角炒肉末
import x078 from "./assets/recipes/x078.webp"; // 冬瓜炒花甲
import x079 from "./assets/recipes/x079.webp"; // 番茄炖豆腐
import x080 from "./assets/recipes/x080.webp"; // 海带炖排骨
import x081 from "./assets/recipes/x081.webp"; // 黄瓜炒肉片
import x082 from "./assets/recipes/x082.webp"; // 蘑菇炒猪肉
import x083 from "./assets/recipes/x083.webp"; // 黄瓜拌豆腐皮
import x084 from "./assets/recipes/x084.webp"; // 鱼肉炖萝卜
import x085 from "./assets/recipes/x085.webp"; // 虾仁炒荷兰豆
import x086 from "./assets/recipes/x086.webp"; // 鳕鱼煎芦笋
import x087 from "./assets/recipes/x087.webp"; // 蒜蓉空心菜
import x088 from "./assets/recipes/x088.webp"; // 青椒炒花甲
import x089 from "./assets/recipes/x089.webp"; // 腐竹焖鸭肉
import x090 from "./assets/recipes/x090.webp"; // 丝瓜炒虾仁
import x091 from "./assets/recipes/x091.webp"; // 白萝卜排骨汤
import x092 from "./assets/recipes/x092.webp"; // 虫草花蒸鸡肉
import x093 from "./assets/recipes/x093.webp"; // 苦瓜炒鸡蛋
import x094 from "./assets/recipes/x094.webp"; // 丝瓜炒蛏子
import x095 from "./assets/recipes/x095.webp"; // 胡萝卜蒸肉饼
import x096 from "./assets/recipes/x096.webp"; // 西葫芦炒鸡蛋
import x097 from "./assets/recipes/x097.webp"; // 彩椒炒瘦肉
import x098 from "./assets/recipes/x098.webp"; // 蒜炒荷兰豆
import x099 from "./assets/recipes/x099.webp"; // 萝卜玉米炒鸡丁
import x100 from "./assets/recipes/x100.webp"; // 木耳炒鸡肉
import x101 from "./assets/recipes/x101.webp"; // 卤鸡腿
import x102 from "./assets/recipes/x102.webp"; // 洋葱炒牛肉
import x103 from "./assets/recipes/x103.webp"; // 冬瓜焖鸭肉
import x104 from "./assets/recipes/x104.webp"; // 香椿炒鸡蛋
import x105 from "./assets/recipes/x105.webp"; // 丝瓜蒸牛肉
import x106 from "./assets/recipes/x106.webp"; // 南瓜蒸排骨
import x107 from "./assets/recipes/x107.webp"; // 香菇焖鸡翅
import x108 from "./assets/recipes/x108.webp"; // 香煎带鱼
import x109 from "./assets/recipes/x109.webp"; // 丝瓜炒鸡蛋
import x110 from "./assets/recipes/x110.webp"; // 干锅花菜
import x111 from "./assets/recipes/x111.webp"; // 青椒炒肉
import x112 from "./assets/recipes/x112.webp"; // 香辣鱿鱼
import x113 from "./assets/recipes/x113.webp"; // 虾仁鸡蛋炒包菜
import x114 from "./assets/recipes/x114.webp"; // 包菜鸡蛋炒胡萝卜丝
import x115 from "./assets/recipes/x115.webp"; // 鸡胸肉黄瓜炒蛋
import x116 from "./assets/recipes/x116.webp"; // 孜然土豆鸡胸肉
import x117 from "./assets/recipes/x117.webp"; // 青椒豆芽炒鸡蛋火腿
import x118 from "./assets/recipes/x118.webp"; // 口蘑豆苗牛肉汤
import x119 from "./assets/recipes/x119.webp"; // 番茄虾滑饺子皮面
import x120 from "./assets/recipes/x120.webp"; // 捞汁大虾
import x121 from "./assets/recipes/x121.webp"; // 白菜牛肉汤
import x122 from "./assets/recipes/x122.webp"; // 凉拌平菇
import x123 from "./assets/recipes/x123.webp"; // 凉拌金针菇黄瓜鸡蛋
import x124 from "./assets/recipes/x124.webp"; // 丝瓜豆腐鸡蛋汤
import x125 from "./assets/recipes/x125.webp"; // 娃娃菜豆腐鸡蛋汤
import x126 from "./assets/recipes/x126.webp"; // 凉拌金针菇生菜鸡蛋
import x127 from "./assets/recipes/x127.webp"; // 凉拌黄瓜豆腐
import x128 from "./assets/recipes/x128.webp"; // 凉拌黄瓜大虾
import x129 from "./assets/recipes/x129.webp"; // 香菇烧萝卜
import x130 from "./assets/recipes/x130.webp"; // 杏鲍菇炒牛肉
import x131 from "./assets/recipes/x131.webp"; // 芦笋口蘑炒虾仁
import x132 from "./assets/recipes/x132.webp"; // 西兰花炒牛肉粒
import x133 from "./assets/recipes/x133.webp"; // 凉拌鸡胸肉
import x134 from "./assets/recipes/x134.webp"; // 照烧鸡腿肉
import x135 from "./assets/recipes/x135.webp"; // 虾仁滑蛋
import x136 from "./assets/recipes/x136.webp"; // 清炒藕片
import x137 from "./assets/recipes/x137.webp"; // 蒜蓉炒虾仁
import x138 from "./assets/recipes/x138.webp"; // 玉米胡萝卜炒鸡丁
import x139 from "./assets/recipes/x139.webp"; // 虾仁豆腐汤
import x140 from "./assets/recipes/x140.webp"; // 蒜香烤南瓜
import x141 from "./assets/recipes/x141.webp"; // 藜麦鸡胸肉沙拉
import x142 from "./assets/recipes/x142.webp"; // 牛油果鸡胸沙拉
import x143 from "./assets/recipes/x143.webp"; // 清蒸龙利鱼
import x144 from "./assets/recipes/x144.webp"; // 虾仁烧豆腐
import x145 from "./assets/recipes/x145.webp"; // 木耳炒藕片
import x146 from "./assets/recipes/x146.webp"; // 酱香鸡蛋
import x147 from "./assets/recipes/x147.webp"; // 牛肉炒时蔬
import x148 from "./assets/recipes/x148.webp"; // 毛豆炒鸡丁
import x149 from "./assets/recipes/x149.webp"; // 玉米香菇鸡丁
import x150 from "./assets/recipes/x150.webp"; // 番茄炖牛腩
import x151 from "./assets/recipes/x151.webp"; // 蒜蓉粉丝虾
import x152 from "./assets/recipes/x152.webp"; // 紫菜豆腐汤
import x153 from "./assets/recipes/x153.webp"; // 荷兰豆炒口蘑
import x154 from "./assets/recipes/x154.webp"; // 紫薯燕麦粥
import x155 from "./assets/recipes/x155.webp"; // 柠檬煎鳕鱼
import x156 from "./assets/recipes/x156.webp"; // 香菇烧豆腐
import x157 from "./assets/recipes/x157.webp"; // 低脂蒸鸡腿
import x158 from "./assets/recipes/x158.webp"; // 番茄鱼片汤
import x159 from "./assets/recipes/x159.webp"; // 时蔬炒虾仁
import x160 from "./assets/recipes/x160.webp"; // 金针菇牛肉卷
import x161 from "./assets/recipes/x161.webp"; // 南瓜炖鸡肉
import x162 from "./assets/recipes/x162.webp"; // 金枪鱼蔬菜沙拉
import x163 from "./assets/recipes/x163.webp"; // 银耳百合羹
import x164 from "./assets/recipes/x164.webp"; // 红薯炒鸡蛋
import x165 from "./assets/recipes/x165.webp"; // 香菇炒牛肉
import x166 from "./assets/recipes/x166.webp"; // 花菜炒鸡蛋
import x167 from "./assets/recipes/x167.webp"; // 凉拌豆芽菜
import x168 from "./assets/recipes/x168.webp"; // 鸡肉菌菇汤
import x169 from "./assets/recipes/x169.webp"; // 菠菜炒豆腐
import x170 from "./assets/recipes/x170.webp"; // 茄子炒肉末
import y001 from "./assets/recipes/y001.webp"; // 裙带菜豆腐汤
import y002 from "./assets/recipes/y002.webp"; // 番茄魔芋结汤
import y003 from "./assets/recipes/y003.webp"; // 冬瓜虾滑汤
import y004 from "./assets/recipes/y004.webp"; // 丝瓜白玉菇汤
import y005 from "./assets/recipes/y005.webp"; // 白菜油豆腐汤
import y006 from "./assets/recipes/y006.webp"; // 黄豆芽牛肉汤
import y007 from "./assets/recipes/y007.webp"; // 番茄鸡蛋滑牛肉
import y008 from "./assets/recipes/y008.webp"; // 青花鱼西兰苔饭
import y009 from "./assets/recipes/y009.webp"; // 韭菜炒虾仁
import y010 from "./assets/recipes/y010.webp"; // 秋葵炒鸡胸
import y011 from "./assets/recipes/y011.webp"; // 紫甘蓝鸡丝拌饭
import y012 from "./assets/recipes/y012.webp"; // 巴沙鱼番茄焖菜
import y013 from "./assets/recipes/y013.webp"; // 糯米笋炒牛肉
import y014 from "./assets/recipes/y014.webp"; // 凉拌秋葵
import y015 from "./assets/recipes/y015.webp"; // 韭菜炒鸡蛋
import y016 from "./assets/recipes/y016.webp"; // 蒜蓉豌豆尖
import y017 from "./assets/recipes/y017.webp"; // 白灼西兰苔
import y018 from "./assets/recipes/y018.webp"; // 凉拌裙带菜
import y019 from "./assets/recipes/y019.webp"; // 蒜蓉上海青
import y020 from "./assets/recipes/y020.webp"; // 清炒白玉菇
import y021 from "./assets/recipes/y021.webp"; // 鹿茸菇炒青椒
import y022 from "./assets/recipes/y022.webp"; // 凉拌紫甘蓝
import y023 from "./assets/recipes/y023.webp"; // 豌豆尖炒虾仁
import y024 from "./assets/recipes/y024.webp"; // 海鲜菇炒牛肉
import y025 from "./assets/recipes/y025.webp"; // 上海青炒香菇
import y026 from "./assets/recipes/y026.webp"; // 秋葵蒸蛋
import y027 from "./assets/recipes/y027.webp"; // 韭菜炒豆干
import y028 from "./assets/recipes/y028.webp"; // 黄豆芽炒瘦肉
import y029 from "./assets/recipes/y029.webp"; // 油豆腐焖白菜
import y030 from "./assets/recipes/y030.webp"; // 西兰苔炒虾仁
import y031 from "./assets/recipes/y031.webp"; // 鹿茸菇鸡汤
import y032 from "./assets/recipes/y032.webp"; // 裙带菜虾滑汤
import y033 from "./assets/recipes/y033.webp"; // 番茄巴沙鱼汤
import y034 from "./assets/recipes/y034.webp"; // 白玉菇豆腐汤
import y035 from "./assets/recipes/y035.webp"; // 糯米笋排骨汤
import y036 from "./assets/recipes/y036.webp"; // 海鲜菇冬瓜汤
import y037 from "./assets/recipes/y037.webp"; // 豌豆尖鸡蛋汤
import y038 from "./assets/recipes/y038.webp"; // 紫甘蓝番茄汤
import y039 from "./assets/recipes/y039.webp"; // 水油焖西兰花鸡胸
import y040 from "./assets/recipes/y040.webp"; // 水油焖包菜鸡蛋
import y041 from "./assets/recipes/y041.webp"; // 水油焖秋葵虾仁
import y042 from "./assets/recipes/y042.webp"; // 水油焖西兰苔牛肉
import y043 from "./assets/recipes/y043.webp"; // 水油焖娃娃菜鸡腿
import y044 from "./assets/recipes/y044.webp"; // 水油焖上海青豆腐
import y045 from "./assets/recipes/y045.webp"; // 水油焖白玉菇鸡胸
import y046 from "./assets/recipes/y046.webp"; // 水油焖海鲜菇牛肉
import y047 from "./assets/recipes/y047.webp"; // 水油焖鹿茸菇鸡腿
import y048 from "./assets/recipes/y048.webp"; // 水油焖糯米笋瘦肉
import y049 from "./assets/recipes/y049.webp"; // 水油焖紫甘蓝鸡胸
import y050 from "./assets/recipes/y050.webp"; // 水油焖韭菜鸡蛋
import y051 from "./assets/recipes/y051.webp"; // 水油焖豌豆尖虾仁
import y052 from "./assets/recipes/y052.webp"; // 水油焖裙带菜豆腐
import y053 from "./assets/recipes/y053.webp"; // 水油焖魔芋结牛肉
import y054 from "./assets/recipes/y054.webp"; // 水油焖油豆腐白菜
import y055 from "./assets/recipes/y055.webp"; // 水油焖黄豆芽瘦肉
import y056 from "./assets/recipes/y056.webp"; // 水油焖青花鱼西兰花
import y057 from "./assets/recipes/y057.webp"; // 水油焖巴沙鱼番茄
import y058 from "./assets/recipes/y058.webp"; // 水油焖冬瓜虾滑
import y059 from "./assets/recipes/y059.webp"; // 水油焖丝瓜鸡蛋
import y060 from "./assets/recipes/y060.webp"; // 水油焖茄子豆干
import y061 from "./assets/recipes/y061.webp"; // 水油焖四季豆鸡胸
import y062 from "./assets/recipes/y062.webp"; // 水油焖荷兰豆虾仁
import y063 from "./assets/recipes/y063.webp"; // 水油焖油麦菜牛肉
import y064 from "./assets/recipes/y064.webp"; // 水油焖空心菜瘦肉
import y065 from "./assets/recipes/y065.webp"; // 水油焖芥蓝牛肉
import y066 from "./assets/recipes/y066.webp"; // 水油焖菜心鸡胸
import y067 from "./assets/recipes/y067.webp"; // 水油焖豆苗虾仁
import y068 from "./assets/recipes/y068.webp"; // 水油焖莴笋瘦肉
import y069 from "./assets/recipes/y069.webp"; // 家常青椒炒蛋
import y070 from "./assets/recipes/y070.webp"; // 家常上海青炒肉
import y071 from "./assets/recipes/y071.webp"; // 家常秋葵炒蛋
import y072 from "./assets/recipes/y072.webp"; // 家常韭菜炒河虾
import y073 from "./assets/recipes/y073.webp"; // 家常白玉菇炒蛋
import y074 from "./assets/recipes/y074.webp"; // 家常糯米笋炒肉
import y075 from "./assets/recipes/y075.webp"; // 家常紫甘蓝炒蛋
import y076 from "./assets/recipes/y076.webp"; // 家常西兰苔炒肉
import y077 from "./assets/recipes/y077.webp"; // 家常海鲜菇豆腐煲
import y078 from "./assets/recipes/y078.webp"; // 番茄牛肉饭
import z001 from "./assets/recipes/z001.webp"; // 低脂麻婆豆腐牛肉饭
import z002 from "./assets/recipes/z002.webp"; // 鱼香鸡丝茄子饭
import z003 from "./assets/recipes/z003.webp"; // 低脂宫保鸡丁饭
import z004 from "./assets/recipes/z004.webp"; // 少油水煮牛肉饭
import z005 from "./assets/recipes/z005.webp"; // 藤椒鸡腿肉菜心饭
import z006 from "./assets/recipes/z006.webp"; // 酸辣番茄鱼片饭
import z007 from "./assets/recipes/z007.webp"; // 川香回锅鸡腿肉饭
import z008 from "./assets/recipes/z008.webp"; // 干煸四季豆牛肉饭
import z009 from "./assets/recipes/z009.webp"; // 蒜蓉粉丝蒸虾
import z010 from "./assets/recipes/z010.webp"; // 豆豉蒸排骨
import z011 from "./assets/recipes/z011.webp"; // 粉蒸牛肉
import z012 from "./assets/recipes/z012.webp"; // 剁椒蒸龙利鱼
import z013 from "./assets/recipes/z013.webp"; // 香菇蒸鸡胸肉
import z014 from "./assets/recipes/z014.webp"; // 南瓜蒸鸡腿肉
import z015 from "./assets/recipes/z015.webp"; // 山药蒸肉饼
import z016 from "./assets/recipes/z016.webp"; // 冬瓜蒸虾仁
import z017 from "./assets/recipes/z017.webp"; // 西兰花虾仁蒸蛋
import z018 from "./assets/recipes/z018.webp"; // 娃娃菜蒸鸡肉卷
import z019 from "./assets/recipes/z019.webp"; // 番茄蒸鳕鱼
import z020 from "./assets/recipes/z020.webp"; // 香菇豆腐蒸鸡蛋
import z021 from "./assets/recipes/z021.webp"; // 莲藕蒸肉丸
import z022 from "./assets/recipes/z022.webp"; // 蒜蓉蒸巴沙鱼
import z023 from "./assets/recipes/z023.webp"; // 秋葵虾滑蒸蛋
import z024 from "./assets/recipes/z024.webp"; // 白萝卜蒸牛肉
import z025 from "./assets/recipes/z025.webp"; // 丝瓜蒸虾仁豆腐
import z026 from "./assets/recipes/z026.webp"; // 白菜豆腐鸡肉丸
import z027 from "./assets/recipes/z027.webp"; // 菌菇蒸鲈鱼
import z028 from "./assets/recipes/z028.webp"; // 西葫芦蒸鸡肉饼
import z029 from "./assets/recipes/z029.webp"; // 豆腐蒸瘦肉末
import z030 from "./assets/recipes/z030.webp"; // 芋头蒸排骨
import z031 from "./assets/recipes/z031.webp"; // 生菜牛肉口蘑饭
import z032 from "./assets/recipes/z032.webp"; // 西葫芦牛肉胡萝卜饭
import z033 from "./assets/recipes/z033.webp"; // 牛肉西兰花玉米饭
import z034 from "./assets/recipes/z034.webp"; // 包菜牛肉鸡蛋饭
import z035 from "./assets/recipes/z035.webp"; // 西兰花虾仁炒口蘑
import z036 from "./assets/recipes/z036.webp"; // 洋葱青椒炒牛肉
import z037 from "./assets/recipes/z037.webp"; // 西葫芦木耳炒鸡蛋
import z038 from "./assets/recipes/z038.webp"; // 荷兰豆山药木耳小炒
import z039 from "./assets/recipes/z039.webp"; // 彩椒芦笋炒鸡胸肉丁
import z040 from "./assets/recipes/z040.webp"; // 口蘑炒鸡腿肉
import z041 from "./assets/recipes/z041.webp"; // 西兰花炒牛肉
import z042 from "./assets/recipes/z042.webp"; // 豆腐虾仁煲
import z043 from "./assets/recipes/z043.webp"; // 香菇蒸鸡蛋肉饼
import z044 from "./assets/recipes/z044.webp"; // 青椒炒里脊
import z045 from "./assets/recipes/z045.webp"; // 番茄豆皮掉秤汤
import z046 from "./assets/recipes/z046.webp"; // 菌菇豆腐虾仁鸡蛋汤
import z047 from "./assets/recipes/z047.webp"; // 紫菜虾皮荷包蛋汤
import z048 from "./assets/recipes/z048.webp"; // 生菜鸡蛋豆腐汤
import z049 from "./assets/recipes/z049.webp"; // 低卡豆腐三鲜汤
import z050 from "./assets/recipes/z050.webp"; // 冬瓜鸡肉丸子汤
import z051 from "./assets/recipes/z051.webp"; // 冬瓜口蘑鸡蛋汤
import z052 from "./assets/recipes/z052.webp"; // 番茄豆腐虾
import z053 from "./assets/recipes/z053.webp"; // 蒜香生菜鸡胸
import z054 from "./assets/recipes/z054.webp"; // 黄瓜鸡丝
import z055 from "./assets/recipes/z055.webp"; // 三文鱼配芦笋
import z056 from "./assets/recipes/z056.webp"; // 冬瓜虾仁汤
import z057 from "./assets/recipes/z057.webp"; // 西兰花炒口蘑
import z058 from "./assets/recipes/z058.webp"; // 鸡胸蔬菜沙拉
import z059 from "./assets/recipes/z059.webp"; // 木耳黄瓜鸡丝
import z060 from "./assets/recipes/z060.webp"; // 洋葱牛肉粒
import z061 from "./assets/recipes/z061.webp"; // 生菜包牛肉末
import z062 from "./assets/recipes/z062.webp"; // 番茄龙利鱼
import z063 from "./assets/recipes/z063.webp"; // 西芹百合虾仁
import z064 from "./assets/recipes/z064.webp"; // 海带鸡丝
import z065 from "./assets/recipes/z065.webp"; // 茄汁豆腐鸡丸
import z066 from "./assets/recipes/z066.webp"; // 白菜豆腐汤
import z067 from "./assets/recipes/z067.webp"; // 玉米笋炒鸡胸
import z068 from "./assets/recipes/z068.webp"; // 油麦菜牛肉片
import z069 from "./assets/recipes/z069.webp"; // 番茄蘑菇烩蛋
import z070 from "./assets/recipes/z070.webp"; // 丝瓜虾仁汤
import z071 from "./assets/recipes/z071.webp"; // 香煎豆腐青菜
import z072 from "./assets/recipes/z072.webp"; // 藜麦鸡胸能量碗
import z073 from "./assets/recipes/z073.webp"; // 鸡胸白菜卷
import z074 from "./assets/recipes/z074.webp"; // 魔芋结鸡丁
import z075 from "./assets/recipes/z075.webp"; // 西兰花鸡蛋沙拉
import z076 from "./assets/recipes/z076.webp"; // 冬瓜海带虾皮汤
import z077 from "./assets/recipes/z077.webp"; // 肉末豆腐蒸蛋
import z078 from "./assets/recipes/z078.webp"; // 彩椒口蘑炒牛肉
import z079 from "./assets/recipes/z079.webp"; // 青椒香干炒肉
import z080 from "./assets/recipes/z080.webp"; // 山药胡萝卜炖鸡
import z081 from "./assets/recipes/z081.webp"; // 莴笋木耳炒鸡蛋
import z082 from "./assets/recipes/z082.webp"; // 蒜蓉小青菜
import z083 from "./assets/recipes/z083.webp"; // 白菜香菇鸡肉丸汤
import z084 from "./assets/recipes/z084.webp"; // 西葫芦胡萝卜牛肉烩饭
import z085 from "./assets/recipes/z085.webp"; // 彩椒牛肉烩饭
import z086 from "./assets/recipes/z086.webp"; // 西兰花口蘑鸡胸烩饭
import z087 from "./assets/recipes/z087.webp"; // 包菜鸡蛋牛肉烩饭
import z088 from "./assets/recipes/z088.webp"; // 香菇蒸滑鸡
import z089 from "./assets/recipes/z089.webp"; // 菠菜鸡蛋牛肉末炒饭
import z090 from "./assets/recipes/z090.webp"; // 口蘑四季豆鸡腿肉炒饭
import z091 from "./assets/recipes/z091.webp"; // 西兰花口蘑虾仁炒饭
import z092 from "./assets/recipes/z092.webp"; // 彩椒生菜牛肉炒饭
import z093 from "./assets/recipes/z093.webp"; // 芦笋口蘑鸡腿肉炒饭
import z094 from "./assets/recipes/z094.webp"; // 豆角牛肉末炒饭
import z095 from "./assets/recipes/z095.webp"; // 葱烧鸡腿肉
import z096 from "./assets/recipes/z096.webp"; // 青椒炒千张
import z097 from "./assets/recipes/z097.webp"; // 包菜烧豆腐
import z098 from "./assets/recipes/z098.webp"; // 虾仁西兰花
import z099 from "./assets/recipes/z099.webp"; // 香菇炒小油菜
import z100 from "./assets/recipes/z100.webp"; // 土豆青椒炒鸡肉
import z101 from "./assets/recipes/z101.webp"; // 酸辣番茄鸡
import z102 from "./assets/recipes/z102.webp"; // 西兰花口蘑鸡胸肉
import z103 from "./assets/recipes/z103.webp"; // 黄瓜胡萝卜鸡肉木耳
import z104 from "./assets/recipes/z104.webp"; // 双椒鸡
import z105 from "./assets/recipes/z105.webp"; // 盐葱鸡肉
import z106 from "./assets/recipes/z106.webp"; // 烧椒鸡肉
import z107 from "./assets/recipes/z107.webp"; // 韭菜花鸡蛋炒饭
import z108 from "./assets/recipes/z108.webp"; // 秋葵炒蛋
import z109 from "./assets/recipes/z109.webp"; // 白玉菇炒蛋
import z110 from "./assets/recipes/z110.webp"; // 娃娃菜火腿肠炒蛋
import z111 from "./assets/recipes/z111.webp"; // 白菜鸡蛋焖豆腐
import z112 from "./assets/recipes/z112.webp"; // 白萝卜丝炒蛋
import z113 from "./assets/recipes/z113.webp"; // 韭菜花炒蛋
import z114 from "./assets/recipes/z114.webp"; // 白玉菇火腿肠炒蛋
import z115 from "./assets/recipes/z115.webp"; // 莴笋炒蛋
import z116 from "./assets/recipes/z116.webp"; // 豌豆苗炒蛋
import z117 from "./assets/recipes/z117.webp"; // 番茄香菇蒸牛肉
import z118 from "./assets/recipes/z118.webp"; // 山药蒸排骨
import z119 from "./assets/recipes/z119.webp"; // 娃娃菜蒸肉片
import z120 from "./assets/recipes/z120.webp"; // 肉沫蒸蛋
import z121 from "./assets/recipes/z121.webp"; // 番茄豆腐煲
import z122 from "./assets/recipes/z122.webp"; // 西葫芦蒸肉丸
import z123 from "./assets/recipes/z123.webp"; // 鲈鱼蒸蛋
import z124 from "./assets/recipes/z124.webp"; // 时蔬蒸鸡腿
import z125 from "./assets/recipes/z125.webp"; // 番茄鸡片焖西葫芦
import z126 from "./assets/recipes/z126.webp"; // 香菇豆腐煲
import z127 from "./assets/recipes/z127.webp"; // 虾仁菌菇汤菜
import z128 from "./assets/recipes/z128.webp"; // 白灼菜心
import z129 from "./assets/recipes/z129.webp"; // 蒜蓉金针菇
import z130 from "./assets/recipes/z130.webp"; // 番茄豆腐焖金针菇
import z131 from "./assets/recipes/z131.webp"; // 龙利鱼焖娃娃菜
import z132 from "./assets/recipes/z132.webp"; // 青椒牛柳
import z133 from "./assets/recipes/z133.webp"; // 丝瓜菌菇牛肉汤
import z134 from "./assets/recipes/z134.webp"; // 生菜拌牛肉
import z135 from "./assets/recipes/z135.webp"; // 潮汕牛肉汤
import z136 from "./assets/recipes/z136.webp"; // 四季豆炒牛肉
import z137 from "./assets/recipes/z137.webp"; // 牛肉滑蛋
import z138 from "./assets/recipes/z138.webp"; // 凉拌牛肉
import z139 from "./assets/recipes/z139.webp"; // 西葫芦炒牛肉
import z140 from "./assets/recipes/z140.webp"; // 包菜鸡蛋炒鸡胸肉
import z141 from "./assets/recipes/z141.webp"; // 荷兰豆炒鸡蛋
import z142 from "./assets/recipes/z142.webp"; // 包菜炒鸡腿
import z143 from "./assets/recipes/z143.webp"; // 生菜鸡蛋炒魔芋结
import z144 from "./assets/recipes/z144.webp"; // 娃娃菜炖鸡胸肉
import z145 from "./assets/recipes/z145.webp"; // 低脂素馅蒸饺
import z146 from "./assets/recipes/z146.webp"; // 菠萝牛肉粒
import z147 from "./assets/recipes/z147.webp"; // 西兰花香菇炒魔芋
import z148 from "./assets/recipes/z148.webp"; // 杏鲍菇炒蛋
import z149 from "./assets/recipes/z149.webp"; // 青椒牛肉丝
import z150 from "./assets/recipes/z150.webp"; // 香菇炒青菜
import z151 from "./assets/recipes/z151.webp"; // 凉拌鸡丝黄瓜
import z152 from "./assets/recipes/z152.webp"; // 白菜肉丸汤
import z153 from "./assets/recipes/z153.webp"; // 香煎三文鱼
import z154 from "./assets/recipes/z154.webp"; // 番茄鱼片
import z155 from "./assets/recipes/z155.webp"; // 鸡胸肉沙拉
import z156 from "./assets/recipes/z156.webp"; // 虾仁蒸蛋豆腐
import z157 from "./assets/recipes/z157.webp"; // 黑椒鸡胸肉沙拉
import z158 from "./assets/recipes/z158.webp"; // 肉末豆腐
import z159 from "./assets/recipes/z159.webp"; // 蒜蓉炒空心菜
import z160 from "./assets/recipes/z160.webp"; // 玉米毛豆炒鸡丁
import z161 from "./assets/recipes/z161.webp"; // 藕片炒木耳

export const RECIPE_IMAGES: Record<string, string> = {
  l01, l02, l03, l04, l05, l06, l09, l10,
  l11, l12, l13, l14, d01, d02, d03, d04,
  d05, d06, d07, d08, d09, d10, d11, d12,
  d13, d14, d15, l07, l08, l15, x001, x002,
  x003, x004, x005, x006, x007, x008, x009, x010,
  x011, x012, x013, x014, x015, x016, x017, x018,
  x019, x020, x021, x022, x023, x024, x025, x026,
  x027, x028, x029, x030, x031, x032, x033, x034,
  x035, x036, x037, x038, x039, x040, x041, x042,
  x043, x044, x045, x046, x047, x048, x049, x050,
  x051, x052, x053, x054, x055, x056, x057, x058,
  x059, x060, x061, x062, x063, x064, x065, x066,
  x067, x068, x069, x070, x071, x072, x073, x074,
  x075, x076, x077, x078, x079, x080, x081, x082,
  x083, x084, x085, x086, x087, x088, x089, x090,
  x091, x092, x093, x094, x095, x096, x097, x098,
  x099, x100, x101, x102, x103, x104, x105, x106,
  x107, x108, x109, x110, x111, x112, x113, x114,
  x115, x116, x117, x118, x119, x120, x121, x122,
  x123, x124, x125, x126, x127, x128, x129, x130,
  x131, x132, x133, x134, x135, x136, x137, x138,
  x139, x140, x141, x142, x143, x144, x145, x146,
  x147, x148, x149, x150, x151, x152, x153, x154,
  x155, x156, x157, x158, x159, x160, x161, x162,
  x163, x164, x165, x166, x167, x168, x169, x170,
  y001, y002, y003, y004, y005, y006, y007, y008,
  y009, y010, y011, y012, y013, y014, y015, y016,
  y017, y018, y019, y020, y021, y022, y023, y024,
  y025, y026, y027, y028, y029, y030, y031, y032,
  y033, y034, y035, y036, y037, y038, y039, y040,
  y041, y042, y043, y044, y045, y046, y047, y048,
  y049, y050, y051, y052, y053, y054, y055, y056,
  y057, y058, y059, y060, y061, y062, y063, y064,
  y065, y066, y067, y068, y069, y070, y071, y072,
  y073, y074, y075, y076, y077, y078,
  z001, z002, z003, z004, z005, z006, z007, z008,
  z009, z010, z011, z012, z013, z014, z015, z016,
  z017, z018, z019, z020, z021, z022, z023, z024,
  z025, z026, z027, z028, z029, z030, z031, z032,
  z033, z034, z035, z036, z037, z038, z039, z040,
  z041, z042, z043, z044, z045, z046, z047, z048,
  z049, z050, z051, z052, z053, z054, z055, z056,
  z057, z058, z059, z060, z061, z062, z063, z064,
  z065, z066, z067, z068, z069, z070, z071, z072,
  z073, z074, z075, z076, z077, z078, z079, z080,
  z081, z082, z083, z084, z085, z086, z087, z088,
  z089, z090, z091, z092, z093, z094, z095, z096,
  z097, z098, z099, z100, z101, z102, z103, z104,
  z105, z106, z107, z108, z109, z110, z111, z112,
  z113, z114, z115, z116, z117, z118, z119, z120,
  z121, z122, z123, z124, z125, z126, z127, z128,
  z129, z130, z131, z132, z133, z134, z135, z136,
  z137, z138, z139, z140, z141, z142, z143, z144,
  z145, z146, z147, z148, z149, z150, z151, z152,
  z153, z154, z155, z156, z157, z158, z159, z160,
  z161,
};
