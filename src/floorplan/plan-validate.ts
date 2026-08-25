import {
  ARCHITECTURE_KINDS,
  OBJECT_KINDS,
  PlanCanvas,
  PlanObject,
  TABLE_SHAPES,
  ZONE_KINDS,
  seatsOf,
} from './plan-format';

/**
 * Проверка схемы перед публикацией.
 *
 * Делится надвое намеренно. Ошибка — то, из-за чего гость получит сломанный
 * экран или бронь без смысла: стол без номера, вместимость наоборот, ссылка
 * в никуда. Такое публиковать нельзя. Предупреждение — то, что выглядит
 * подозрительно, но работать будет: стол за пределами холста, зона без
 * столов. Их админ видит и решает сам, иначе редактор превращается
 * в спор с формой.
 *
 * У каждой записи есть objectId: редактор по нему выделяет объект
 * и центрирует холст.
 */
export type PlanIssue = {
  level: 'error' | 'warning';
  code: string;
  message: string;
  objectId?: string;
};

export type ValidationResult = {
  ok: boolean;
  errors: PlanIssue[];
  warnings: PlanIssue[];
  stats: { objects: number; tables: number; zones: number; seats: number };
};

const MAX_OBJECTS = 5000;

export function validateCanvas(canvas: PlanCanvas): ValidationResult {
  const issues: PlanIssue[] = [];
  const err = (code: string, message: string, objectId?: string) =>
    issues.push({ level: 'error', code, message, objectId });
  const warn = (code: string, message: string, objectId?: string) =>
    issues.push({ level: 'warning', code, message, objectId });

  const objects: PlanObject[] = Array.isArray(canvas?.objects) ? canvas.objects : [];

  if (!Number.isFinite(canvas?.width) || !Number.isFinite(canvas?.height) ||
      canvas.width <= 0 || canvas.height <= 0) {
    err('canvas.size', 'У холста нет размеров');
  }
  if (objects.length > MAX_OBJECTS) {
    err('canvas.too-many', `Слишком много объектов: ${objects.length}, максимум ${MAX_OBJECTS}`);
  }

  const ids = new Set<string>();
  const zoneIds = new Set<string>();
  const numbers = new Map<number, string[]>();
  let tableCount = 0;
  let zoneCount = 0;
  let seatCount = 0;

  for (const o of objects) {
    if (!o?.id) { err('object.id', 'У объекта нет id'); continue; }
    if (ids.has(o.id)) err('object.duplicate-id', `id ${o.id} встречается дважды`, o.id);
    ids.add(o.id);

    if (!OBJECT_KINDS.includes(o.kind)) {
      err('object.kind', `Неизвестный тип объекта: ${o.kind}`, o.id);
      continue;
    }

    for (const field of ['x', 'y', 'width', 'height'] as const) {
      if (!Number.isFinite(o[field])) {
        err('object.geometry', `Повреждённая геометрия: ${field}`, o.id);
      }
    }
    if (o.width <= 0 || o.height <= 0) {
      err('object.geometry', 'Нулевой или отрицательный размер', o.id);
    }

    // Полностью за краем — почти всегда забытый объект, но публиковать не мешаем.
    if (Number.isFinite(canvas.width) && outside(o, canvas)) {
      warn('object.outside', `${label(o)} целиком за пределами холста`, o.id);
    }

    if (o.kind === 'zone') {
      zoneCount++;
      zoneIds.add(o.id);
      const z = o.zone;
      if (!z) { err('zone.data', 'У зоны нет данных', o.id); continue; }
      if (!z.label?.trim()) err('zone.label', 'Зона без названия', o.id);
      if (!ZONE_KINDS.includes(z.kind)) err('zone.kind', `Неизвестный тип зоны: ${z.kind}`, o.id);
    }

    if (o.kind === 'table') {
      tableCount++;
      const t = o.table;
      if (!t) { err('table.data', 'У стола нет данных', o.id); continue; }

      if (!Number.isInteger(t.number) || t.number <= 0) {
        err('table.number', 'У стола нет номера', o.id);
      } else {
        numbers.set(t.number, [...(numbers.get(t.number) ?? []), o.id]);
      }
      if (!TABLE_SHAPES.includes(t.shape)) {
        err('table.shape', `Неизвестная форма стола: ${t.shape}`, o.id);
      }
      if (!Number.isInteger(t.maxGuests) || t.maxGuests <= 0) {
        err('table.capacity', `Стол ${t.number}: не задана вместимость`, o.id);
      } else if (!Number.isInteger(t.minGuests) || t.minGuests <= 0) {
        err('table.capacity', `Стол ${t.number}: минимум гостей должен быть больше нуля`, o.id);
      } else if (t.minGuests > t.maxGuests) {
        err('table.capacity',
          `Стол ${t.number}: минимум гостей больше максимума (${t.minGuests} > ${t.maxGuests})`, o.id);
      }
      if (!t.feature?.trim()) {
        warn('table.feature', `Стол ${t.number}: не сказано, чем он хорош`, o.id);
      }
      seatCount += seatsOf(o).length;
    }
  }

  // Ссылки столов на зоны проверяем вторым проходом: зона может лежать
  // в массиве после стола.
  for (const o of objects) {
    const ref = o.table?.zoneObjectId;
    if (ref && !zoneIds.has(ref)) {
      err('table.zone-missing', `${label(o)} ссылается на несуществующую зону`, o.id);
    }
  }

  for (const [number, owners] of numbers) {
    if (owners.length > 1) {
      err('table.duplicate-number',
        `Номер ${number} у ${owners.length} столов — гость не поймёт, куда идти`, owners[1]);
    }
  }

  const bookable = objects.filter((o) => o.kind === 'table');
  if (bookable.length === 0) {
    err('plan.empty', 'В схеме нет ни одного стола — бронировать нечего');
  }

  const architecture = objects.filter((o) => ARCHITECTURE_KINDS.includes(o.kind));
  if (architecture.some((o) => (o.kind === 'wall') && (!o.points || o.points.length < 2))) {
    warn('wall.points', 'Есть стена без ломаной — она не нарисуется');
  }

  const errors = issues.filter((i) => i.level === 'error');
  const warnings = issues.filter((i) => i.level === 'warning');
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: { objects: objects.length, tables: tableCount, zones: zoneCount, seats: seatCount },
  };
}

function outside(o: PlanObject, canvas: PlanCanvas) {
  const half = Math.max(o.width, o.height) / 2;
  return (
    o.x + half < 0 || o.y + half < 0 ||
    o.x - half > canvas.width || o.y - half > canvas.height
  );
}

function label(o: PlanObject) {
  if (o.kind === 'table' && o.table?.number) return `Стол ${o.table.number}`;
  return o.name?.trim() || o.kind;
}
