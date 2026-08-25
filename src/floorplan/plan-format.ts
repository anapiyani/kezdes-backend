/**
 * Формат холста конструктора.
 *
 * Холст живёт одним JSON-ом в FloorPlan.draft: так редактор сохраняет
 * состояние целиком, одним запросом, и не превращает каждое перетаскивание
 * в десяток UPDATE-ов. Но всё, на что ссылаются брони — столы и зоны —
 * при публикации раскладывается по нормальным таблицам с внешними ключами.
 *
 * Правило простое: в JSON лежит ВИД, в таблицах — СМЫСЛ.
 *
 * schemaVersion меняется, когда формат перестаёт читаться старым кодом.
 * Всё, что можно прочитать по-старому, версию не двигает.
 */

export const PLAN_SCHEMA_VERSION = 1;

/** Что вообще можно поставить на холст. */
export const OBJECT_KINDS = [
  // бронируемое
  'table',
  'zone',
  // архитектура — отдельный слой, не бронируется
  'wall',
  'door',
  'window',
  'stairs',
  'column',
  'entrance',
  'exit',
  'emergency-exit',
  // обстановка
  'bar',
  'stage',
  'dancefloor',
  'toilet',
  'wardrobe',
  'cashier',
  'kitchen',
  'sofa',
  'decor',
  'plant',
  // подписи
  'text',
  'image',
] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];

/** Архитектуру нельзя забронировать и она живёт на своём слое. */
export const ARCHITECTURE_KINDS: ObjectKind[] = [
  'wall', 'door', 'window', 'stairs', 'column',
  'entrance', 'exit', 'emergency-exit',
];

export const TABLE_SHAPES = ['ROUND', 'SQUARE', 'RECT', 'BOOTH'] as const;
export const ZONE_KINDS = ['BAR', 'STAGE', 'TERRACE', 'ENTRANCE', 'WINDOWS'] as const;

/** Общая часть любого объекта холста. */
export type PlanObject = {
  /** Локальный id внутри схемы. Стабильный между сохранениями. */
  id: string;
  kind: ObjectKind;
  name?: string;

  /** Центр объекта в координатах зала, а не в экранных пикселях. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Градусы по часовой стрелке. */
  rotation?: number;
  z?: number;

  fill?: string;
  stroke?: string;
  opacity?: number;
  hidden?: boolean;
  locked?: boolean;

  /** id группы; объекты одной группы двигаются вместе. */
  groupId?: string;

  /** Ломаная для стен и контур для зон: [[x, y], ...]. */
  points?: Array<[number, number]>;

  /** Заполнено у kind = 'table'. */
  table?: PlanTable;
  /** Заполнено у kind = 'zone'. */
  zone?: PlanZone;
  /** Заполнено у kind = 'text'. */
  text?: { value: string; size?: number; weight?: number; align?: string };
  /** Заполнено у kind = 'image'. URL, не base64. */
  image?: { url: string };
};

export type PlanTable = {
  /** id строки в таблице Table. Пусто у стола, который ещё не публиковали. */
  tableId?: string;
  number: number;
  shape: (typeof TABLE_SHAPES)[number];
  publicName?: string;
  internalName?: string;

  minGuests: number;
  maxGuests: number;
  extraSeats?: number;

  deposit?: number | null;
  minOrder?: number | null;
  serviceFee?: number | null;
  durationMinutes?: number | null;
  minLeadMinutes?: number | null;
  maxHorizonDays?: number | null;

  onlineBookable?: boolean;
  instantConfirm?: boolean;
  priority?: number;
  isVip?: boolean;

  /** Опорный признак для карточки: «у окна», «терраса», «центр зала». */
  feature: string;
  features?: string[];
  description?: string;
  internalNote?: string;

  zoneObjectId?: string;
  seats?: PlanSeat[];
  /** Стулья считаются сами по правилу; ручные лежат в seats. */
  seatLayout?: SeatLayout;
};

export type PlanSeat = {
  index: number;
  label?: string;
  kind?: 'CHAIR' | 'ARMCHAIR' | 'SOFA' | 'STOOL';
  /** Относительно центра стола. */
  x: number;
  y: number;
  rotation?: number;
  isChildSeat?: boolean;
  isWheelchair?: boolean;
  isBookable?: boolean;
};

/** Правило автораскладки стульев: пересчитывается при resize стола. */
export type SeatLayout = {
  count: number;
  /** Отступ от края столешницы. */
  gap?: number;
  /** Стороны, куда сажать. Для круглого игнорируется. */
  sides?: Array<'top' | 'right' | 'bottom' | 'left'>;
};

export type PlanZone = {
  zoneId?: string;
  kind: (typeof ZONE_KINDS)[number];
  label: string;
  color?: string;
  description?: string;
  capacity?: number;
  onlineBookable?: boolean;
  deposit?: number | null;
  serviceFee?: number | null;
  minGuests?: number | null;
  sortOrder?: number;
};

export type PlanCanvas = {
  schemaVersion: number;
  width: number;
  height: number;
  /** Шаг сетки редактора. На геометрию не влияет. */
  grid?: number;
  /** Подложка-обрисовка: ссылка на файл, никогда не base64. */
  background?: { url: string; x: number; y: number; width: number; height: number; opacity?: number; locked?: boolean } | null;
  objects: PlanObject[];
};

export function emptyCanvas(width = 345, height = 486): PlanCanvas {
  return { schemaVersion: PLAN_SCHEMA_VERSION, width, height, grid: 5, background: null, objects: [] };
}

/**
 * Приводит присланный холст к текущей версии формата.
 *
 * Пока версия одна, поэтому здесь только защита от чужого будущего:
 * файл, сохранённый более новым редактором, читать вслепую нельзя.
 */
export function migrateCanvas(raw: any): PlanCanvas {
  const version = Number(raw?.schemaVersion ?? 0);
  if (version > PLAN_SCHEMA_VERSION) {
    throw new Error(
      `Схема сохранена более новой версией редактора (${version} > ${PLAN_SCHEMA_VERSION})`,
    );
  }
  return { ...raw, schemaVersion: PLAN_SCHEMA_VERSION };
}

// ---------------------------------------------------------------------------
// Стулья
// ---------------------------------------------------------------------------

/**
 * Раскладывает стулья вокруг стола по правилу.
 *
 * Круглый — по окружности равномерно. Прямоугольный — по сторонам,
 * длинные стороны получают больше мест: за столом 200×80 шестерых сажают
 * по трое вдоль, а не по краям.
 *
 * Координаты относительные, поэтому при повороте стола пересчёт не нужен.
 */
export function layoutSeats(
  shape: PlanTable['shape'],
  width: number,
  height: number,
  layout: SeatLayout,
): PlanSeat[] {
  const count = Math.max(0, Math.min(layout.count ?? 0, 40));
  if (count === 0) return [];
  const gap = layout.gap ?? 14;

  if (shape === 'ROUND') {
    const r = Math.max(width, height) / 2 + gap;
    return Array.from({ length: count }, (_, i) => {
      const angle = (2 * Math.PI * i) / count - Math.PI / 2;
      return {
        index: i + 1,
        x: round(r * Math.cos(angle)),
        y: round(r * Math.sin(angle)),
        // Стул смотрит на стол.
        rotation: round((angle * 180) / Math.PI + 90),
        kind: 'CHAIR' as const,
        isBookable: true,
      };
    });
  }

  const sides = layout.sides?.length
    ? layout.sides
    : (['top', 'bottom', 'left', 'right'] as const).slice();

  // Делим места пропорционально длине стороны — иначе торцы забиты,
  // а вдоль пусто.
  const lengthOf = (s: string) => (s === 'top' || s === 'bottom' ? width : height);
  const total = sides.reduce((sum, s) => sum + lengthOf(s), 0);
  const quota = sides.map((s) => (count * lengthOf(s)) / total);
  const perSide = quota.map(Math.floor);
  let left = count - perSide.reduce((a, b) => a + b, 0);
  // Остаток отдаём тем сторонам, у кого дробная часть больше.
  [...quota.keys()]
    .sort((a, b) => quota[b] - Math.floor(quota[b]) - (quota[a] - Math.floor(quota[a])))
    .forEach((i) => {
      if (left > 0) { perSide[i] += 1; left -= 1; }
    });

  const seats: PlanSeat[] = [];
  let index = 1;
  sides.forEach((side, si) => {
    const n = perSide[si];
    for (let i = 0; i < n; i++) {
      // Точки по центрам равных отрезков: края не «свисают» со стола.
      const t = (i + 0.5) / n - 0.5;
      const spot =
        side === 'top' ? { x: t * width, y: -height / 2 - gap, rotation: 180 }
        : side === 'bottom' ? { x: t * width, y: height / 2 + gap, rotation: 0 }
        : side === 'left' ? { x: -width / 2 - gap, y: t * height, rotation: 90 }
        : { x: width / 2 + gap, y: t * height, rotation: 270 };
      seats.push({
        index: index++,
        x: round(spot.x),
        y: round(spot.y),
        rotation: spot.rotation,
        kind: shape === 'BOOTH' && (side === 'top' || side === 'bottom') ? 'SOFA' : 'CHAIR',
        isBookable: true,
      });
    }
  });
  return seats;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Стулья стола: ручные, если заданы, иначе посчитанные по правилу. */
export function seatsOf(object: PlanObject): PlanSeat[] {
  const t = object.table;
  if (!t) return [];
  if (t.seats?.length) return t.seats;
  if (t.seatLayout) return layoutSeats(t.shape, object.width, object.height, t.seatLayout);
  return [];
}
