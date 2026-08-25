import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TURNAROUND_MINUTES, overlapWhere } from '../common/booking-window';

/**
 * Почему стол недоступен. Код машинный: клиент сам решает, как это сказать
 * человеку, и мы никогда не отдаём наружу, ЧЬЯ там бронь.
 */
export type UnavailableReason =
  | 'booked' // занят чужой бронью
  | 'held' // кто-то держит прямо сейчас
  | 'blocked' // ручная блокировка заведения
  | 'closed' // стол закрыт админом
  | 'archived'
  | 'offline' // не отдаётся в онлайн-бронирование
  | 'too-small'
  | 'too-large'
  | 'lead-time' // слишком поздно бронировать
  | 'horizon'; // слишком далеко вперёд

export type TableAvailability = {
  tableId: string;
  available: boolean;
  reason: UnavailableReason | null;
};

/**
 * Единая точка правды о доступности.
 *
 * Ей пользуются и схема зала, и удержание, и создание брони. Смысл в том,
 * чтобы правило «занят» было записано ОДИН раз: пока проверок было три,
 * они неизбежно разъезжались.
 */
@Injectable()
export class AvailabilityService {
  constructor(private prisma: PrismaService) {}

  /**
   * Состояние каждого стола зала на интервал.
   *
   * Один проход по четырём источникам занятости: брони, удержания,
   * блокировки и правила самого стола.
   */
  async forHall(
    hallId: string,
    startsAt: Date,
    endsAt: Date,
    guests: number,
    options: { ignoreHoldId?: string } = {},
  ): Promise<Map<string, TableAvailability>> {
    const tables = await this.prisma.table.findMany({
      where: { hallId },
      select: {
        id: true, minGuests: true, maxGuests: true, extraSeats: true,
        status: true, archivedAt: true, onlineBookable: true,
        minLeadMinutes: true, maxHorizonDays: true,
      },
    });
    const ids = tables.map((t) => t.id);
    const [booked, held, blocked] = await Promise.all([
      this.bookedIds(ids, startsAt, endsAt),
      this.heldIds(ids, startsAt, endsAt, options.ignoreHoldId),
      this.blockedIds(ids, startsAt, endsAt),
    ]);

    const now = new Date();
    const result = new Map<string, TableAvailability>();
    for (const t of tables) {
      const reason = this.reasonFor(t, { booked, held, blocked }, startsAt, guests, now);
      result.set(t.id, { tableId: t.id, available: reason === null, reason });
    }
    return result;
  }

  /** Свободен ли конкретный стол. Используется перед удержанием и бронью. */
  async isTableFree(
    tableId: string,
    startsAt: Date,
    endsAt: Date,
    guests: number,
    options: { ignoreHoldId?: string; tx?: Prisma.TransactionClient } = {},
  ): Promise<UnavailableReason | null> {
    const db = options.tx ?? this.prisma;
    const table = await db.table.findUnique({
      where: { id: tableId },
      select: {
        id: true, minGuests: true, maxGuests: true, extraSeats: true,
        status: true, archivedAt: true, onlineBookable: true,
        minLeadMinutes: true, maxHorizonDays: true,
      },
    });
    if (!table) return 'archived';

    const [booked, held, blocked] = await Promise.all([
      this.bookedIds([tableId], startsAt, endsAt, db),
      this.heldIds([tableId], startsAt, endsAt, options.ignoreHoldId, db),
      this.blockedIds([tableId], startsAt, endsAt, db),
    ]);
    return this.reasonFor(table, { booked, held, blocked }, startsAt, guests, new Date());
  }

  /**
   * Сборка свободна, только если свободны ВСЕ входящие столы.
   *
   * Плюс время на сдвиг столов: сборку нельзя занять впритык к предыдущему
   * гостю, иначе официанты будут двигать мебель у него над головой.
   */
  async isCombinationFree(
    combinationId: string,
    startsAt: Date,
    endsAt: Date,
    guests: number,
    options: { ignoreHoldId?: string; tx?: Prisma.TransactionClient } = {},
  ): Promise<UnavailableReason | null> {
    const db = options.tx ?? this.prisma;
    const combination = await db.tableCombination.findUnique({
      where: { id: combinationId },
      include: { items: { select: { tableId: true } } },
    });
    if (!combination || !combination.isActive) return 'closed';
    if (!combination.onlineBookable) return 'offline';
    if (guests < combination.minGuests) return 'too-large';
    if (guests > combination.maxGuests) return 'too-small';

    const prep = combination.prepMinutes * 60_000;
    const from = new Date(startsAt.getTime() - prep);
    const to = new Date(endsAt.getTime() + prep);

    for (const item of combination.items) {
      const reason = await this.isTableFree(item.tableId, from, to, combination.minGuests, {
        ...options,
        tx: db,
      });
      if (reason && reason !== 'too-small' && reason !== 'too-large') return reason;
    }
    return null;
  }

  /** Сборки, ставшие недоступными из-за брони одного из своих столов. */
  async combinationsBlockedBy(tableIds: string[], tx?: Prisma.TransactionClient) {
    const db = tx ?? this.prisma;
    const items = await db.tableCombinationItem.findMany({
      where: { tableId: { in: tableIds } },
      select: { combinationId: true },
    });
    return [...new Set(items.map((i) => i.combinationId))];
  }

  // --- источники занятости -------------------------------------------------

  private async bookedIds(
    tableIds: string[], startsAt: Date, endsAt: Date, db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    if (!tableIds.length) return new Set<string>();
    const rows = await db.booking.findMany({
      where: { tableId: { in: tableIds }, ...overlapWhere(startsAt, endsAt) },
      select: { tableId: true },
    });
    return new Set(rows.map((r) => r.tableId));
  }

  /**
   * Удержания считаются занятостью, пока не истекли. Просроченные не чистим
   * заранее: сравнение с now дешевле фонового job-а и не врёт между запусками.
   */
  private async heldIds(
    tableIds: string[], startsAt: Date, endsAt: Date, ignoreHoldId?: string,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    if (!tableIds.length) return new Set<string>();
    const turnaround = new Date(startsAt.getTime() - TURNAROUND_MINUTES * 60_000);
    const rows = await db.tableHold.findMany({
      where: {
        tableId: { in: tableIds },
        status: 'ACTIVE',
        expiresAt: { gt: new Date() },
        startsAt: { lt: endsAt },
        endsAt: { gt: turnaround },
        ...(ignoreHoldId ? { id: { not: ignoreHoldId } } : {}),
      },
      select: { tableId: true },
    });
    return new Set(rows.map((r) => r.tableId!).filter(Boolean));
  }

  private async blockedIds(
    tableIds: string[], startsAt: Date, endsAt: Date,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    if (!tableIds.length) return new Set<string>();
    const rows = await db.tableBlock.findMany({
      where: {
        tableId: { in: tableIds },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
      select: { tableId: true },
    });
    return new Set(rows.map((r) => r.tableId));
  }

  /**
   * Порядок проверок = порядок, в котором это объясняют гостю.
   * «Стол закрыт» полезнее, чем «слишком мал», даже если верно и то и другое.
   */
  private reasonFor(
    table: {
      id: string; minGuests: number; maxGuests: number; extraSeats: number;
      status: string; archivedAt: Date | null; onlineBookable: boolean;
      minLeadMinutes: number | null; maxHorizonDays: number | null;
    },
    sets: { booked: Set<string>; held: Set<string>; blocked: Set<string> },
    startsAt: Date,
    guests: number,
    now: Date,
  ): UnavailableReason | null {
    if (table.archivedAt) return 'archived';
    if (table.status !== 'ACTIVE') return 'closed';
    if (!table.onlineBookable) return 'offline';
    if (sets.blocked.has(table.id)) return 'blocked';
    if (sets.booked.has(table.id)) return 'booked';
    if (sets.held.has(table.id)) return 'held';

    if (guests < table.minGuests) return 'too-large';
    if (guests > table.maxGuests + table.extraSeats) return 'too-small';

    const leadMinutes = (startsAt.getTime() - now.getTime()) / 60_000;
    if (table.minLeadMinutes != null && leadMinutes < table.minLeadMinutes) return 'lead-time';
    if (table.maxHorizonDays != null && leadMinutes / (60 * 24) > table.maxHorizonDays) {
      return 'horizon';
    }
    return null;
  }
}
