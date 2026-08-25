import { BookingStatus, Prisma } from '@prisma/client';

/** Стандартная длительность брони, минут. Позже переедет в настройки заведения. */
export const SLOT_MINUTES = 120;

/**
 * Буфер на уборку и подготовку стола между гостями, минут.
 */
export const TURNAROUND_MINUTES = 15;

export const BLOCKING_STATUSES: BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
];

const KZ_OFFSET = '+05:00';

export function buildWindow(
  date: string,
  time: string,
  minutes: number = SLOT_MINUTES,
): { startsAt: Date; endsAt: Date } {
  const startsAt = new Date(`${date}T${time}:00${KZ_OFFSET}`);
  if (Number.isNaN(startsAt.getTime())) {
    throw new Error(`Не разобрал дату и время: ${date} ${time}`);
  }
  const endsAt = new Date(startsAt.getTime() + minutes * 60_000);
  return { startsAt, endsAt };
}

export function overlapWhere(
  startsAt: Date,
  endsAt: Date,
): Prisma.BookingWhereInput {
  const startMinusTurnaround = new Date(
    startsAt.getTime() - TURNAROUND_MINUTES * 60_000,
  );
  return {
    status: { in: BLOCKING_STATUSES },
    startsAt: { lt: endsAt },
    endsAt: { gt: startMinusTurnaround },
  };
}

export function generateBookingCode(): string {
  return `KZ-${Math.floor(1000 + Math.random() * 9000)}`;
}

export function todayInKz(now: Date = new Date()): string {
  return new Date(now.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
}

// --- выбор слота ----------------------------------------------------------

/**
 * За сколько минимум бронируют, минут. Бизнес-правило, а не техническое:
 * час — реальный запас, чтобы заведение успело ответить, а гость доехать.
 * Если окажется, что люди бронируют «на сейчас», уменьшить до 30.
 */
export const MIN_LEAD_MINUTES = 60;

/** Шаг сетки времени, минут. */
export const SLOT_STEP_MINUTES = 30;

/** Границы, в которые вообще имеет смысл предлагать бронь. */
const EARLIEST_HOUR = 10;
const LATEST_HOUR = 23;

/** Текущее локальное время Казахстана в минутах от полуночи. */
function nowMinutesKz(now: Date): number {
  const kz = new Date(now.getTime() + 5 * 3600_000);
  return kz.getUTCHours() * 60 + kz.getUTCMinutes();
}

function toHHMM(minutes: number): string {
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Время, которое имеет смысл предложить по умолчанию.
 *
 * Раньше здесь стояло жёстко «20:00» — красиво на макете, но бессмысленно:
 * в час дня человеку предлагали вечер, а в одиннадцать вечера — время,
 * которое уже прошло.
 *
 * Правило: ближайшие полчаса минимум через полтора часа от текущего момента.
 * Если попадаем в глухие часы (ночь и раннее утро) — предлагаем сегодняшний
 * обед. Если день уже кончился — завтрашний вечер.
 */
export function suggestedSlot(now: Date = new Date()): { date: string; time: string } {
  const today = todayInKz(now);
  const nowMin = nowMinutesKz(now);

  // Округляем вверх до получаса с запасом на подготовку.
  const raw = nowMin + MIN_LEAD_MINUTES;
  const rounded = Math.ceil(raw / SLOT_STEP_MINUTES) * SLOT_STEP_MINUTES;

  // Ночь и раннее утро: бронировать на 6 утра никто не станет.
  if (rounded < EARLIEST_HOUR * 60) {
    return { date: today, time: `${String(EARLIEST_HOUR).padStart(2, '0')}:00` };
  }
  // День закончился — предлагаем завтрашний вечер.
  if (rounded > LATEST_HOUR * 60) {
    return { date: addDays(today, 1), time: '19:00' };
  }
  return { date: today, time: toHHMM(rounded) };
}

/**
 * Сетка времени на выбранную дату.
 * Прошедшие получасовки помечаем `past` — клиент их гасит, а не прячет,
 * чтобы сетка не «прыгала» при смене даты.
 */
export function slotGrid(
  date: string,
  now: Date = new Date(),
): Array<{ time: string; past: boolean }> {
  const isToday = date === todayInKz(now);
  const earliestUsable = nowMinutesKz(now) + MIN_LEAD_MINUTES;

  const out: Array<{ time: string; past: boolean }> = [];
  for (let m = EARLIEST_HOUR * 60; m <= LATEST_HOUR * 60; m += SLOT_STEP_MINUTES) {
    out.push({ time: toHHMM(m), past: isToday && m < earliestUsable });
  }
  return out;
}

/** Ближайшие дни для выбора даты. */
export function dateOptions(
  days = 14,
  now: Date = new Date(),
): Array<{ date: string; label: string; weekday: string }> {
  const today = todayInKz(now);
  const names = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const months = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн',
                  'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i);
    const d = new Date(`${date}T12:00:00Z`);
    const label =
      i === 0 ? 'Сегодня' :
      i === 1 ? 'Завтра' :
      `${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
    return { date, label, weekday: names[d.getUTCDay()] };
  });
}
