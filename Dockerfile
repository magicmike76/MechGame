# Mech Arena: the game server, also serving the built game. One container runs everything.
#   docker build -t mech-arena .
#   docker run -p 2567:2567 -v mech-data:/data mech-arena     → http://localhost:2567

FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci
COPY tsconfig.base.json ./
COPY shared shared
COPY client client
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production PORT=2567 STATS_FILE=/data/stats.json
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --omit=dev --workspace server && npm cache clean --force
COPY shared/src shared/src
COPY server/src server/src
COPY --from=build /app/client/dist client/dist
# Saved stats live in /data: mount a disk/volume there to keep them across restarts and redeploys.
# (Runs as root because hosts often mount that storage as root-only.)
RUN mkdir -p /data
EXPOSE 2567
CMD ["node", "--experimental-strip-types", "--disable-warning=ExperimentalWarning", "server/src/main.ts"]
