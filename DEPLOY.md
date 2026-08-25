# Развернуть бэкенд

Цель: приложение работает, когда ноутбук закрыт.

Готово и проверено: `Dockerfile`, `docker-entrypoint.sh` (миграции на старте,
сид только в пустую базу), `/health`, конфиги для Railway, Fly и Render.
Контейнер прогнан на чистой базе: накатил схему, засеял 5 заведений, отдал
план зала, фотографии, конструктор и Swagger.

Чего я сделать не могу: завести аккаунт и привязать карту. Это ваш логин
и ваши платёжные данные.

---

## Railway (выбранный путь)

### 1. Запушить код

Коммит уже сделан. Создайте **приватный** репозиторий на github.com
(приватный — потому что в `ios/Kezdes-Info.plist` лежит ключ Google Maps)
и выполните:

```bash
cd /Users/anapiyanurkeldi/Developer/qayda
git remote add origin https://github.com/<ваш-логин>/kezdes.git
git push -u origin master
```

### 2. Создать проект в Railway

На [railway.app](https://railway.app) войти через GitHub, затем
**New Project → Deploy from GitHub repo → kezdes**.

### 3. Указать, где лежит бэкенд

Репозиторий монорепный: в нём и сервер, и приложение. Railway по умолчанию
смотрит в корень и не найдёт там `Dockerfile`.

**Settings → Source → Root Directory** → `backend`

Билдер подхватится сам из `backend/railway.json` — сборка по Dockerfile,
проверка живости по `/health`.

### 4. Добавить базу

В том же проекте: **New → Database → Add PostgreSQL**.

### 5. Переменные окружения

**Variables** у сервиса (не у базы):

| Переменная | Значение |
|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` — ссылка на соседний сервис, Railway подставит сам |
| `JWT_SECRET` | случайная строка: `openssl rand -hex 32` |
| `JWT_EXPIRES_IN` | `30d` |
| `AUTH_DEV_MODE` | `true` |
| `AUTH_DEV_CODE` | `0000` |
| `SEED_ON_BOOT` | `true` |
| `NOMINATIM_USER_AGENT` | `KezdesApp/0.1 (ваша-почта)` |
| `ROUTER_URL` | `https://valhalla1.openstreetmap.de` |
| `ADMIN_TOKEN` | `openssl rand -hex 16` |

`PORT` задавать не надо: Railway подставляет свой, сервер его читает.

### 6. Адрес

**Settings → Networking → Generate Domain**. Получится что-то вроде
`kezdes-api-production.up.railway.app`. Проверить:

```bash
curl https://<ваш-домен>/health
curl https://<ваш-домен>/api/venues | head -c 200
```

### 7. Переключить приложение

Один адрес в [ios/Kezdes-Info.plist](../ios/Kezdes-Info.plist):

```xml
<key>KezdesAPIHost</key>
<string>https://<ваш-домен></string>
```

Пересобрать — приложение работает откуда угодно. Блок
`NSAppTransportSecurity` после переезда на https можно удалить: он был
нужен только ради http на localhost.

Пришлите домен — подставлю и проверю на симуляторе.

---

---

## Render — если деплоите туда

Проще всего **New → Blueprint**: Render прочитает `render.yaml`, сам создаст
Postgres и подставит `DATABASE_URL`. Если сервис создан вручную
(**New → Web Service**), базу и связь нужно завести руками:

1. **New → PostgreSQL**, регион тот же, что у веб-сервиса. Разные регионы
   не видят друг друга по внутренней сети.
2. У созданной базы: **Connections → Internal Database URL**, скопировать.
3. У веб-сервиса: **Environment → Add Environment Variable** →
   `DATABASE_URL` = скопированная строка.

Строку из `.env.example` туда вставлять нельзя: там `localhost`, то есть
база на ноутбуке. Контейнер на хостинге до неё не достучится и упадёт
с `P1001: Can't reach database server`.

Остальные переменные — те же, что в таблице для Railway выше.


## Сколько это стоит

У Railway нет бесплатного тарифа для постоянно работающих сервисов:
пробные $5, дальше Hobby — $5 в месяц плюс расход. Сервер и база такого
размера съедают примерно $5–10 в месяц. Сервис не засыпает — этим Railway
и лучше бесплатного Render.

---

## Запасной вариант — Fly.io (без GitHub, деплой с ноутбука)

```bash
brew install flyctl
fly auth signup            # или fly auth login
cd /Users/anapiyanurkeldi/Developer/qayda/backend

fly launch --no-deploy --copy-config
fly postgres create --name kezdes-db --region fra
fly postgres attach kezdes-db          # пропишет DATABASE_URL

fly secrets set \
  JWT_SECRET="$(openssl rand -hex 32)" \
  JWT_EXPIRES_IN=30d \
  AUTH_DEV_MODE=true \
  AUTH_DEV_CODE=0000 \
  SEED_ON_BOOT=true \
  ADMIN_TOKEN="$(openssl rand -hex 16)" \
  NOMINATIM_USER_AGENT="KezdesApp/0.1 (anapiyanurkeldi@gmail.com)"

fly deploy
fly open /health
```

Fly просит карту даже на бесплатных лимитах. Машина засыпает в простое
и просыпается за пару секунд — заметно приятнее, чем на Render.

---

## Что важно понимать про безопасность

`AUTH_DEV_MODE=true` означает, что код подтверждения всегда `0000` и
приходит прямо в ответе API. На публичном адресе это значит: **кто угодно,
зная ссылку, войдёт под любым номером телефона** — включая номера
сотрудников заведений, а у них доступ к конструктору зала и броням.

Для демо, о котором знают три человека, это приемлемо. Перед тем как
показывать приложение реальным гостям или заведениям, нужно:

1. подключить SMS-шлюз (Mobizon, SMSC — оба работают по Казахстану);
2. выставить `AUTH_DEV_MODE=false`;
3. закрыть `/docs` или спрятать за паролем.

`ADMIN_TOKEN` генерируется случайным — он открывает геокодинг, не более.

## Что переживёт перезапуск, а что нет

- **База** — да, это отдельный сервис.
- **Фотографии заведений** — да, они лежат в образе (`backend/public/photos`,
  7.7 МБ) и едут вместе с кодом.
- **Файлы, загруженные через приложение** — нет, такого функционала пока
  и нет. Когда появится загрузка фото столов, понадобится S3-совместимое
  хранилище: диск контейнера умирает вместе с контейнером.
