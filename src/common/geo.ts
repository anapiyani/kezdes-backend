/**
 * Расстояние по прямой между двумя точками, км (формула гаверсинуса).
 *
 * Это «по воздуху», не по дорогам. Для карточки «1,2 км» этого достаточно,
 * а маршрут и время в пути придут от провайдера карт, когда он появится.
 */
export function distanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const R = 6371; // радиус Земли, км
  const toRad = (d: number) => (d * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;

  return 2 * R * Math.asin(Math.sqrt(a));
}

/** «1,2 км» / «450 м» — как на карточке заведения. */
export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 100) * 10} м`;
  return `${km.toFixed(1).replace('.', ',')} км`;
}

/**
 * Открыто ли сейчас, и до скольки.
 * closesAt меньше opensAt означает закрытие после полуночи: «12:00 — 02:00».
 */
export function openState(
  hours: { weekday: number; opensAt: string; closesAt: string; isClosed: boolean }[],
  now: Date = new Date(),
): {
  isOpenNow: boolean;
  closesAt: string | null;
  opensAt: string | null;
  opensWeekday: number | null;
} {
  // Локальное время Казахстана, UTC+5 круглый год.
  const kz = new Date(now.getTime() + 5 * 3600_000);
  const minutesNow = kz.getUTCHours() * 60 + kz.getUTCMinutes();
  // getUTCDay(): 0 — воскресенье. Приводим к ISO 1..7.
  const isoToday = kz.getUTCDay() === 0 ? 7 : kz.getUTCDay();
  const isoYesterday = isoToday === 1 ? 7 : isoToday - 1;

  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };

  const today = hours.find((h) => h.weekday === isoToday);
  const yesterday = hours.find((h) => h.weekday === isoYesterday);

  // Вчерашняя смена могла перевалить за полночь и идти прямо сейчас.
  if (yesterday && !yesterday.isClosed) {
    const opens = toMin(yesterday.opensAt);
    const closes = toMin(yesterday.closesAt);
    if (closes < opens && closes !== 0 && minutesNow < closes) {
      return {
        isOpenNow: true,
        closesAt: yesterday.closesAt,
        opensAt: null,
        opensWeekday: null,
      };
    }
  }

  /** Ближайшее открытие: сегодня, если ещё не открылись, иначе следующий рабочий день. */
  const nextOpening = () => {
    for (let offset = 0; offset < 8; offset++) {
      const weekday = ((isoToday - 1 + offset) % 7) + 1;
      const day = hours.find((h) => h.weekday === weekday);
      if (!day || day.isClosed) continue;
      if (offset === 0 && toMin(day.opensAt) <= minutesNow) continue;
      return { opensAt: day.opensAt, opensWeekday: weekday };
    }
    return { opensAt: null, opensWeekday: null };
  };

  if (!today || today.isClosed) {
    return { isOpenNow: false, closesAt: null, ...nextOpening() };
  }

  const opens = toMin(today.opensAt);
  const closes = toMin(today.closesAt);
  // «00:00» — это конец суток, а не работа за полночь.
  const overnight = closes < opens && closes !== 0;
  const isOpen = overnight
    ? minutesNow >= opens || minutesNow < closes
    : minutesNow >= opens && minutesNow < (closes === 0 ? 1440 : closes);

  if (isOpen) {
    return { isOpenNow: true, closesAt: today.closesAt, opensAt: null, opensWeekday: null };
  }
  return { isOpenNow: false, closesAt: null, ...nextOpening() };
}

/** «12:00–00:00» закрывается ровно в полночь — это ещё не работа за полночь. */
export function isOvernight(opensAt: string, closesAt: string): boolean {
  return closesAt < opensAt && closesAt !== '00:00';
}
