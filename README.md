# 减脂餐小程序 Fat-Loss Meal Planner

自定义随机生成一周减脂餐：标准食材库 / 食谱库 / 套餐库三库结合，
食材分主食、蛋白质、蔬菜、坚果四区，每个人可自定义爱吃 / 不爱吃 / 买不到，
生成时自动避开。含今日三餐、一周计划与买菜清单、随机抽一顿、食谱专区
（午餐 / 晚餐、实物成品图、汤类归晚餐）、我的套餐、体重记录、营养依据。

营养数值按《中国居民膳食指南（2022）》与《中国食物成分表》代表值估算，
仅供参考。食谱图片来源见 `recipe-image-sources.json`。

## 独立运行（不用 Muse）

前置：Bun 1.x（https://bun.sh）。

```bash
git clone https://github.com/mao203272171-code/jianzhicanxiaochengxu.git
cd jianzhicanxiaochengxu/standalone
bun install --frozen-lockfile
bun run start
```

打开 http://localhost:3000 。首次启动自动按 `drizzle/` 迁移建空库
（默认 `data/app.db`）并写入默认食材 / 食谱 / 套餐。健康检查：`/healthz`。

配置（可选）：复制 `.env.example` 为 `.env`，可改 `PORT` / `HOST` /
`DATABASE_PATH`。没有密钥配置。

## Docker

```bash
docker compose up -d --build
```

打开 http://localhost:3000 ，数据持久化在 `./data`。

## 目录

- `client/` 前端源码（React + Tailwind）
- `server/` 服务端 actions 与表结构
- `drizzle/` 数据库迁移（空库建表）
- `standalone/` 独立运行层（本地 / Docker 共用，含 SDK 兼容垫片）
- `bun.lock` / `standalone/bun.lock` 依赖锁定

食谱与套餐实物图在仓库里以 `client/src/assets/{recipes,combos}/*.webp.b64` 文本形式存放
（上传通道只支持 UTF-8 文件），构建时由 `standalone/src/decode-assets.ts`
自动解码还原为 `.webp`，无需手动处理。

数据库文件、个人数据、密钥、`node_modules`、构建产物不入库：
克隆后按上面步骤即可完整复现，个人数据只存在自己机器的 `data/` 里。

## License

MIT，见 `LICENSE`。
