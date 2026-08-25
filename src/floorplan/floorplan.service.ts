import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from './audit.service';
import {
  PLAN_SCHEMA_VERSION,
  PlanCanvas,
  PlanObject,
  emptyCanvas,
  migrateCanvas,
  seatsOf,
} from './plan-format';
import { validateCanvas } from './plan-validate';

/**
 * Конструктор плана зала.
 *
 * Главное решение здесь одно: черновик и опубликованная схема — разные вещи.
 * Админ двигает столы в черновике сколько угодно, гость всё это время видит
 * последнюю опубликованную версию. Иначе любое перетаскивание мыши меняло бы
 * то, что человек прямо сейчас бронирует.
 *
 * Публикация — единственный момент, когда JSON превращается в строки Table
 * и Zone. Делается в одной транзакции: либо схема опубликована целиком,
 * либо не изменилось ничего.
 */
@Injectable()
export class FloorPlanService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  // --- черновик -----------------------------------------------------------

  /** Черновик зала. Первое обращение создаёт его из того, что уже есть. */
  async draft(venueId: string, hallId: string) {
    const hall = await this.hall(venueId, hallId);
    let plan = await this.prisma.floorPlan.findUnique({
      where: { hallId },
      include: { publishedVersion: { select: { number: true, createdAt: true } } },
    });

    if (!plan) {
      const canvas = await this.canvasFromDatabase(hallId, hall.width, hall.height);
      plan = await this.prisma.floorPlan.create({
        data: { hallId, draft: canvas as unknown as Prisma.InputJsonValue },
        include: { publishedVersion: { select: { number: true, createdAt: true } } },
      });
    }

    return {
      hall: { id: hall.id, name: hall.name, floor: hall.floor, kind: hall.kind },
      revision: plan.revision,
      schemaVersion: plan.schemaVersion,
      updatedAt: plan.updatedAt,
      published: plan.publishedVersion
        ? { number: plan.publishedVersion.number, at: plan.publishedVersion.createdAt }
        : null,
      canvas: plan.draft as unknown as PlanCanvas,
    };
  }

  /**
   * Сохранение черновика.
   *
   * Клиент присылает revision, который он читал. Не совпал — значит схему
   * успел изменить кто-то другой, и молча затирать его работу нельзя.
   * Отвечаем 409 и отдаём актуальную схему: пусть редактор покажет разницу.
   */
  async saveDraft(
    venueId: string,
    hallId: string,
    userId: string,
    body: { revision: number; canvas: unknown },
  ) {
    await this.hall(venueId, hallId);
    const plan = await this.prisma.floorPlan.findUnique({ where: { hallId } });
    if (!plan) throw new NotFoundException('Черновик не создан — откройте схему');

    if (body.revision !== plan.revision) {
      throw new ConflictException({
        message: 'Схему изменили, пока вы редактировали',
        code: 'revision-conflict',
        yours: body.revision,
        current: plan.revision,
        canvas: plan.draft,
      });
    }

    const canvas = this.parse(body.canvas);
    const updated = await this.prisma.floorPlan.update({
      where: { hallId },
      data: {
        draft: canvas as unknown as Prisma.InputJsonValue,
        schemaVersion: PLAN_SCHEMA_VERSION,
        revision: { increment: 1 },
        updatedById: userId,
      },
    });

    // Автосохранение пишет ревизию, а не строку в аудит на каждое движение:
    // журнал должен оставаться читаемым.
    return { revision: updated.revision, updatedAt: updated.updatedAt };
  }

  /** Проверка без сохранения — кнопка «Проверить» в редакторе. */
  async validate(venueId: string, hallId: string, canvas?: unknown) {
    await this.hall(venueId, hallId);
    const source = canvas
      ? this.parse(canvas)
      : ((await this.prisma.floorPlan.findUnique({ where: { hallId } }))
          ?.draft as unknown as PlanCanvas);
    if (!source) throw new NotFoundException('Черновик не создан');
    return validateCanvas(source);
  }

  // --- публикация ---------------------------------------------------------

  /**
   * Публикация: проверка → снимок → синхронизация Table и Zone.
   *
   * Столы не удаляются, а архивируются: у стола может быть прошлая бронь,
   * и она должна остаться читаемой. Стол с будущей бронью не архивируется
   * вовсе — сначала пусть заведение разберётся с гостем.
   */
  async publish(
    venueId: string,
    hallId: string,
    userId: string,
    comment?: string,
  ) {
    const hall = await this.hall(venueId, hallId);
    const plan = await this.prisma.floorPlan.findUnique({ where: { hallId } });
    if (!plan) throw new NotFoundException('Черновик не создан');

    const canvas = plan.draft as unknown as PlanCanvas;
    const check = validateCanvas(canvas);
    if (!check.ok) {
      throw new BadRequestException({
        message: 'Схему нельзя опубликовать',
        code: 'validation-failed',
        errors: check.errors,
        warnings: check.warnings,
      });
    }

    const tableObjects = canvas.objects.filter((o) => o.kind === 'table' && o.table);
    const zoneObjects = canvas.objects.filter((o) => o.kind === 'zone' && o.zone);

    const existing = await this.prisma.table.findMany({
      where: { hallId },
      select: { id: true, number: true, archivedAt: true },
    });
    const keptIds = new Set(
      tableObjects.map((o) => o.table!.tableId).filter(Boolean) as string[],
    );
    const dropped = existing.filter((t) => !keptIds.has(t.id) && !t.archivedAt);

    if (dropped.length) {
      const blocking = await this.prisma.booking.findMany({
        where: {
          tableId: { in: dropped.map((t) => t.id) },
          status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
          startsAt: { gte: new Date() },
        },
        select: { code: true, tableId: true, startsAt: true },
      });
      if (blocking.length) {
        const numberOf = new Map(dropped.map((t) => [t.id, t.number]));
        throw new ConflictException({
          message: 'Со столов, которых больше нет в схеме, есть будущие брони',
          code: 'tables-have-bookings',
          tables: [...new Set(blocking.map((b) => numberOf.get(b.tableId)))],
          bookings: blocking.map((b) => b.code),
        });
      }
    }

    const version = await this.prisma.$transaction(async (tx) => {
      const last = await tx.floorPlanVersion.findFirst({
        where: { planId: plan.id },
        orderBy: { number: 'desc' },
        select: { number: true },
      });
      const created = await tx.floorPlanVersion.create({
        data: {
          planId: plan.id,
          number: (last?.number ?? 0) + 1,
          data: canvas as unknown as Prisma.InputJsonValue,
          schemaVersion: PLAN_SCHEMA_VERSION,
          comment: comment?.trim() || null,
          authorId: userId,
        },
      });

      // --- зоны -------------------------------------------------------------
      // Ссылку стола на зону надо превратить в настоящий zoneId, поэтому
      // сначала зоны, потом столы.
      const zoneIdByObject = new Map<string, string>();
      const keptZoneIds: string[] = [];
      for (const [i, o] of zoneObjects.entries()) {
        const z = o.zone!;
        const data = {
          kind: z.kind,
          label: z.label,
          x: o.x, y: o.y, width: o.width, height: o.height,
          rotation: o.rotation ?? 0,
          sortOrder: z.sortOrder ?? i,
          polygon: (o.points ?? null) as unknown as Prisma.InputJsonValue,
          color: z.color ?? null,
          description: z.description ?? null,
          capacity: z.capacity ?? null,
          onlineBookable: z.onlineBookable ?? true,
          deposit: z.deposit ?? null,
          serviceFee: z.serviceFee ?? null,
          minGuests: z.minGuests ?? null,
          hallId,
        };
        const row = z.zoneId
          ? await tx.zone.update({ where: { id: z.zoneId }, data })
          : await tx.zone.create({ data });
        zoneIdByObject.set(o.id, row.id);
        keptZoneIds.push(row.id);
      }
      // На зоны ничего не ссылается кроме столов, их можно чистить физически.
      await tx.zone.deleteMany({ where: { hallId, id: { notIn: keptZoneIds } } });

      // --- столы ------------------------------------------------------------
      for (const o of tableObjects) {
        const t = o.table!;
        const data = {
          number: t.number,
          shape: t.shape,
          x: o.x, y: o.y, width: o.width, height: o.height,
          rotation: o.rotation ?? 0,
          seats: seatsOf(o).length || t.maxGuests,
          minGuests: t.minGuests,
          maxGuests: t.maxGuests,
          extraSeats: t.extraSeats ?? 0,
          feature: t.feature,
          features: t.features ?? [],
          isVip: t.isVip ?? false,
          publicName: t.publicName ?? null,
          internalName: t.internalName ?? null,
          deposit: t.deposit ?? null,
          minOrder: t.minOrder ?? null,
          serviceFee: t.serviceFee ?? null,
          durationMinutes: t.durationMinutes ?? null,
          minLeadMinutes: t.minLeadMinutes ?? null,
          maxHorizonDays: t.maxHorizonDays ?? null,
          onlineBookable: t.onlineBookable ?? true,
          instantConfirm: t.instantConfirm ?? false,
          priority: t.priority ?? 0,
          description: t.description ?? null,
          internalNote: t.internalNote ?? null,
          zoneId: t.zoneObjectId ? (zoneIdByObject.get(t.zoneObjectId) ?? null) : null,
          archivedAt: null,
          hallId,
        };
        const row = t.tableId
          ? await tx.table.update({ where: { id: t.tableId }, data })
          : await tx.table.create({ data });
        t.tableId = row.id;

        // Места переписываем целиком: их немного, а diff по индексам
        // дал бы больше кода, чем пользы.
        await tx.tableSeat.deleteMany({ where: { tableId: row.id } });
        const seats = seatsOf(o);
        if (seats.length) {
          await tx.tableSeat.createMany({
            data: seats.map((s) => ({
              tableId: row.id,
              index: s.index,
              label: s.label ?? null,
              kind: s.kind ?? 'CHAIR',
              x: s.x, y: s.y,
              rotation: s.rotation ?? 0,
              isChildSeat: s.isChildSeat ?? false,
              isWheelchair: s.isWheelchair ?? false,
              isBookable: s.isBookable ?? true,
            })),
          });
        }
      }

      if (dropped.length) {
        // Архив, а не delete: прошлые брони должны остаться читаемыми.
        await tx.table.updateMany({
          where: { id: { in: dropped.map((t) => t.id) } },
          data: { archivedAt: new Date(), status: 'CLOSED' },
        });
      }

      await tx.hall.update({
        where: { id: hallId },
        data: { width: canvas.width, height: canvas.height },
      });

      // Черновик хранит уже проставленные tableId/zoneId — иначе следующая
      // публикация создала бы дубликаты столов.
      await tx.floorPlan.update({
        where: { id: plan.id },
        data: {
          publishedVersionId: created.id,
          draft: canvas as unknown as Prisma.InputJsonValue,
          revision: { increment: 1 },
          updatedById: userId,
        },
      });

      return created;
    });

    await this.audit.log({
      venueId, hallId, userId,
      action: 'plan.publish',
      targetType: 'plan', targetId: plan.id,
      changes: {
        version: version.number,
        tables: tableObjects.length,
        zones: zoneObjects.length,
        archived: dropped.map((t) => t.number),
      },
    });

    return {
      version: version.number,
      publishedAt: version.createdAt,
      archivedTables: dropped.map((t) => t.number),
      warnings: check.warnings,
      stats: check.stats,
      hall: { id: hall.id, name: hall.name },
    };
  }

  // --- версии -------------------------------------------------------------

  async versions(venueId: string, hallId: string) {
    await this.hall(venueId, hallId);
    const plan = await this.prisma.floorPlan.findUnique({
      where: { hallId },
      select: { id: true, publishedVersionId: true },
    });
    if (!plan) return [];
    const rows = await this.prisma.floorPlanVersion.findMany({
      where: { planId: plan.id },
      orderBy: { number: 'desc' },
      select: {
        id: true, number: true, comment: true, createdAt: true,
        author: { select: { name: true } },
        data: true,
      },
    });
    return rows.map((v) => {
      const canvas = v.data as unknown as PlanCanvas;
      return {
        number: v.number,
        comment: v.comment,
        createdAt: v.createdAt,
        author: v.author?.name ?? null,
        isCurrent: v.id === plan.publishedVersionId,
        tables: canvas.objects?.filter((o) => o.kind === 'table').length ?? 0,
      };
    });
  }

  async version(venueId: string, hallId: string, number: number) {
    await this.hall(venueId, hallId);
    const plan = await this.prisma.floorPlan.findUnique({ where: { hallId }, select: { id: true } });
    if (!plan) throw new NotFoundException('Схема не найдена');
    const v = await this.prisma.floorPlanVersion.findUnique({
      where: { planId_number: { planId: plan.id, number } },
    });
    if (!v) throw new NotFoundException(`Версии ${number} нет`);
    return { number: v.number, comment: v.comment, createdAt: v.createdAt, canvas: v.data };
  }

  /**
   * Восстановление: старая версия становится черновиком, а не публикацией.
   *
   * Так у админа остаётся шаг «посмотреть и опубликовать» — восстановление
   * по кнопке сразу в бой слишком легко нажать случайно.
   */
  async restore(venueId: string, hallId: string, userId: string, number: number) {
    const old = await this.version(venueId, hallId, number);
    const plan = await this.prisma.floorPlan.update({
      where: { hallId },
      data: {
        draft: old.canvas as Prisma.InputJsonValue,
        revision: { increment: 1 },
        updatedById: userId,
      },
    });
    await this.audit.log({
      venueId, hallId, userId,
      action: 'plan.restore',
      targetType: 'plan', targetId: plan.id,
      changes: { fromVersion: number },
    });
    return { revision: plan.revision, restoredFrom: number, canvas: old.canvas };
  }

  // --- импорт и экспорт ---------------------------------------------------

  async export(venueId: string, hallId: string) {
    const hall = await this.hall(venueId, hallId);
    const plan = await this.prisma.floorPlan.findUnique({ where: { hallId } });
    if (!plan) throw new NotFoundException('Черновик не создан');
    return {
      schemaVersion: PLAN_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      hall: { name: hall.name, floor: hall.floor, kind: hall.kind },
      canvas: plan.draft,
    };
  }

  /**
   * Импорт затирает черновик, но не публикацию: пока админ не нажал
   * «Опубликовать», гость ничего не заметит.
   *
   * Все id столов и зон сбрасываются: файл мог приехать из другого зала,
   * и чужой tableId увёл бы бронь не туда.
   */
  async import(venueId: string, hallId: string, userId: string, payload: any) {
    await this.hall(venueId, hallId);
    const canvas = this.parse(payload?.canvas ?? payload);

    for (const o of canvas.objects) {
      if (o.table) o.table.tableId = undefined;
      if (o.zone) o.zone.zoneId = undefined;
    }

    const check = validateCanvas(canvas);
    if (!check.ok) {
      throw new BadRequestException({
        message: 'Файл схемы не проходит проверку',
        code: 'import-invalid',
        errors: check.errors,
      });
    }

    const plan = await this.prisma.floorPlan.upsert({
      where: { hallId },
      create: { hallId, draft: canvas as unknown as Prisma.InputJsonValue, updatedById: userId },
      update: {
        draft: canvas as unknown as Prisma.InputJsonValue,
        revision: { increment: 1 },
        updatedById: userId,
      },
    });
    await this.audit.log({
      venueId, hallId, userId,
      action: 'plan.import',
      targetType: 'plan', targetId: plan.id,
      changes: check.stats,
    });
    return { revision: plan.revision, stats: check.stats, warnings: check.warnings };
  }

  // --- служебное ----------------------------------------------------------

  private async hall(venueId: string, hallId: string) {
    const hall = await this.prisma.hall.findFirst({ where: { id: hallId, venueId } });
    if (!hall) throw new NotFoundException('Зал не найден у этого заведения');
    return hall;
  }

  private parse(raw: unknown): PlanCanvas {
    if (!raw || typeof raw !== 'object') {
      throw new BadRequestException('Схема пустая или не является объектом');
    }
    let canvas: PlanCanvas;
    try {
      canvas = migrateCanvas(raw);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (!Array.isArray(canvas.objects)) {
      throw new BadRequestException('В схеме нет списка объектов');
    }
    return canvas;
  }

  /**
   * Первый черновик собирается из уже существующих столов и зон.
   *
   * Иначе заведение, у которого план завели раньше, открыло бы конструктор
   * с пустым холстом и решило, что всё пропало.
   */
  private async canvasFromDatabase(hallId: string, width: number, height: number): Promise<PlanCanvas> {
    const [zones, tables] = await Promise.all([
      this.prisma.zone.findMany({ where: { hallId }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.table.findMany({
        where: { hallId, archivedAt: null },
        orderBy: { number: 'asc' },
        include: { seatRows: { orderBy: { index: 'asc' } } },
      }),
    ]);

    const objects: PlanObject[] = [];
    const zoneObjectId = new Map<string, string>();

    for (const z of zones) {
      const id = `zone-${z.id}`;
      zoneObjectId.set(z.id, id);
      objects.push({
        id, kind: 'zone', name: z.label,
        x: z.x, y: z.y, width: z.width, height: z.height, rotation: z.rotation,
        points: (z.polygon as unknown as Array<[number, number]>) ?? undefined,
        zone: {
          zoneId: z.id, kind: z.kind, label: z.label,
          color: z.color ?? undefined,
          description: z.description ?? undefined,
          capacity: z.capacity ?? undefined,
          onlineBookable: z.onlineBookable,
          deposit: z.deposit, serviceFee: z.serviceFee, minGuests: z.minGuests,
          sortOrder: z.sortOrder,
        },
      });
    }

    for (const t of tables) {
      objects.push({
        id: `table-${t.id}`, kind: 'table', name: t.publicName ?? String(t.number),
        x: t.x, y: t.y, width: t.width, height: t.height, rotation: t.rotation,
        table: {
          tableId: t.id, number: t.number, shape: t.shape,
          publicName: t.publicName ?? undefined,
          internalName: t.internalName ?? undefined,
          minGuests: t.minGuests, maxGuests: t.maxGuests, extraSeats: t.extraSeats,
          deposit: t.deposit, minOrder: t.minOrder, serviceFee: t.serviceFee,
          durationMinutes: t.durationMinutes,
          minLeadMinutes: t.minLeadMinutes,
          maxHorizonDays: t.maxHorizonDays,
          onlineBookable: t.onlineBookable, instantConfirm: t.instantConfirm,
          priority: t.priority, isVip: t.isVip,
          feature: t.feature, features: t.features,
          description: t.description ?? undefined,
          internalNote: t.internalNote ?? undefined,
          zoneObjectId: t.zoneId ? zoneObjectId.get(t.zoneId) : undefined,
          seats: t.seatRows.length
            ? t.seatRows.map((s) => ({
                index: s.index, label: s.label ?? undefined, kind: s.kind,
                x: s.x, y: s.y, rotation: s.rotation,
                isChildSeat: s.isChildSeat, isWheelchair: s.isWheelchair,
                isBookable: s.isBookable,
              }))
            : undefined,
          seatLayout: t.seatRows.length ? undefined : { count: t.seats },
        },
      });
    }

    return { ...emptyCanvas(width, height), objects };
  }
}
