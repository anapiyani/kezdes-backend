#!/bin/sh
set -e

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
