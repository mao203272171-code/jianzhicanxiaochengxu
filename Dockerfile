# 减脂餐小程序 — 独立运行镜像（Bun）。
# 构建：docker build -t jianzhicanxiaochengxu .（或 docker compose up --build）
# 数据库不进镜像：走 /data 卷，配置走 .env / 环境变量。

FROM oven/bun:1 AS build
WORKDIR /app
COPY standalone/package.json standalone/bun.lock ./standalone/
RUN cd standalone && bun install --frozen-lockfile
COPY . .
RUN cd standalone && bun run build

FROM oven/bun:1 AS runtime
WORKDIR /app
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/standalone/dist ./standalone/dist
COPY --from=build /app/standalone/dist-server ./standalone/dist-server
COPY --from=build /app/.env.example ./.env.example

ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_PATH=/data/app.db

VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD bun -e "fetch('http://localhost:3000/healthz').then(r => { if (!r.ok) process.exit(1) }).catch(() => process.exit(1))"
CMD ["bun", "standalone/dist-server/server.js"]
