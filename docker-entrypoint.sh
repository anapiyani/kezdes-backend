#!/bin/sh
set -e

# Самая частая ошибка первого развёртывания: в переменные хостинга уезжает
# адрес базы с ноутбука. Prisma в этом случае честно пытается достучаться
# до localhost внутри контейнера и падает с P1001, из которого непонятно,
# что чинить. Поэтому объясняем сразу.
if [ -z "$DATABASE_URL" ]; then
  echo "✗ DATABASE_URL не задан."
  echo "  Render: скопируйте Internal Database URL у сервиса Postgres"
  echo "  и вставьте в Environment веб-сервиса."
  exit 1
fi
case "$DATABASE_URL" in
  *localhost*|*127.0.0.1*)
    echo "✗ DATABASE_URL указывает на localhost — это база на вашем ноутбуке,"
    echo "  из контейнера её не видно."
    echo "  Нужен адрес базы хостинга: у Postgres на Render это"
    echo "  Connections → Internal Database URL (начинается с postgresql://"
    echo "  и содержит имя хоста вида dpg-xxxxx)."
    exit 1
    ;;
esac

# Миграции накатываются на каждом старте: это единственный момент, когда
# схема базы точно совпадает с кодом, который сейчас поедет в бой.
echo "→ Применяю миграции"
npx prisma migrate deploy

# Сид — только по явному флагу и только в пустую базу. Иначе каждый деплой
# затирал бы реальные брони демо-данными.
if [ "$SEED_ON_BOOT" = "true" ]; then
  VENUES=$(node -e "
    const { PrismaClient } = require('@prisma/client');
    new PrismaClient().venue.count()
      .then(n => { console.log(n); process.exit(0); })
      .catch(() => { console.log(0); process.exit(0); });
  ")
  if [ "$VENUES" = "0" ]; then
    echo "→ База пустая, засеваю"
    npx tsx prisma/seed.ts
  else
    echo "→ В базе уже $VENUES заведений, сид пропускаю"
  fi
fi

echo "→ Старт"
exec node dist/main.js
