# Kezdes API — образ для любого хостинга, который умеет Docker.
#
# Две стадии: в первой ставим всё и собираем, во второй остаются только
# продакшн-зависимости. Так образ не тащит с собой TypeScript и Nest CLI.
FROM node:22-slim AS build

# Prisma под Debian нужен openssl, иначе движок не запускается.
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY prisma ./prisma
RUN npx prisma generate
COPY tsconfig*.json nest-cli.json ./
COPY src ./src
RUN npm run build

# ---------------------------------------------------------------------------

FROM node:22-slim AS runner

RUN apt-get update && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
WORKDIR /app

COPY package*.json ./
# tsx остаётся: им запускается сид, а сид нужен при первом развёртывании.
RUN npm ci --omit=dev && npm install tsx@4 --no-save

COPY prisma ./prisma
RUN npx prisma generate

# Сид импортирует общие правила из src (окно брони, слоты) — без исходников
# он падает на первом же старте с пустой базой.
COPY src ./src
COPY tsconfig*.json ./

COPY --from=build /app/dist ./dist
# Фотографии заведений и конструктор зала раздаются тем же сервером.
COPY public ./public
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh

EXPOSE 3000
CMD ["./docker-entrypoint.sh"]
