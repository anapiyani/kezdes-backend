import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BookingStatus, DepositStatus, NotificationKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { buildWindow, overlapWhere, todayInKz } from '../common/booking-window';

const INCLUDE = {
  user: { select: { id: true, name: true, phone: true } },
  table: { select: { id: true, number: true, feature: true, isVip: true } },
  venue: { select: { slug: true, name: true } },
} as const;

@Injectable()
export class BookingsAdminService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
  ) {}

  /** Календарь на день: всё, что происходит в зале. */
  async byDate(venueId: string, date?: string, status?: string) {
    const day = date ?? todayInKz();
    const from = new Date(`${day}T00:00:00+05:00`);
    const to = new Date(from.getTime() + 24 * 3600_000);

    const bookings = await this.prisma.booking.findMany({
      where: {
        venueId,
        startsAt: { gte: from, lt: to },
        ...(status ? { status: status as BookingStatus } : {}),
      },
      include: INCLUDE,
      orderBy: { startsAt: 'asc' },
    });

    const counts = bookings.reduce<Record<string, number>>((acc, b) => {
      acc[b.status] = (acc[b.status] ?? 0) + 1;
      return acc;
    }, {});
    return { date: day, total: bookings.length, counts, bookings };
  }

  /** Очередь: то, что ждёт ответа. Главный экран кабинета. */
  async queue(venueId: string) {
    return this.prisma.booking.findMany({
      where: { venueId, status: BookingStatus.PENDING },
      include: INCLUDE,
      orderBy: { createdAt: 'asc' },
    });
  }

  private async own(venueId: string, id: string) {
    const b = await this.prisma.booking.findFirst({ where: { id, venueId } });
    if (!b) throw new NotFoundException('Бронь не найдена');
    return b;
  }

  async confirm(venueId: string, id: string) {
    const b = await this.own(venueId, id);
    if (b.status !== BookingStatus.PENDING) {
      throw new BadRequestException('Бронь уже обработана');
    }
    const updated = await this.prisma.booking.update({
      where: { id },
      data: {
        status: BookingStatus.CONFIRMED,
        confirmedAt: new Date(),
        depositStatus: DepositStatus.PAID,
      },
      include: INCLUDE,
    });
    await this.notifications.push({
      userId: updated.userId,
      kind: NotificationKind.BOOKING_CONFIRMED,
      title: `Стол №${updated.table.number} ваш`,
      body: `${updated.venue.name} подтвердил бронь. Код ${updated.code}.`,
      bookingId: updated.id,
      venueId,
    });
    return updated;
  }

  async reject(venueId: string, id: string, reason?: string) {
    const b = await this.own(venueId, id);
    if (b.status !== BookingStatus.PENDING) {
      throw new BadRequestException('Бронь уже обработана');
    }
    const updated = await this.prisma.booking.update({
      where: { id },
      data: {
        status: BookingStatus.REJECTED,
        rejectedAt: new Date(),
        rejectReason: reason,
        depositStatus: DepositStatus.REFUNDED,
      },
      include: INCLUDE,
    });
    await this.notifications.push({
      userId: updated.userId,
      kind: NotificationKind.BOOKING_REJECTED,
      title: 'Бронь отклонена',
      body: reason
        ? `${updated.venue.name}: ${reason}. Депозит вернём полностью.`
        : `${updated.venue.name} не смог принять бронь. Депозит вернём полностью.`,
      bookingId: updated.id,
      venueId,
    });
    await this.notifyWatchers(updated.tableId, updated.startsAt);
    return updated;
  }

  /**
   * Перенос гостя за другой стол — обычная история: свели столы,
   * сломался кондиционер, пришли не вчетвером, а вшестером.
   */
  async move(venueId: string, id: string, tableId: string) {
    const b = await this.own(venueId, id);
    if (b.status === BookingStatus.CANCELLED || b.status === BookingStatus.REJECTED) {
      throw new BadRequestException('Эту бронь уже нельзя переносить');
    }
    const target = await this.prisma.table.findFirst({
      where: { id: tableId, hall: { venueId } },
    });
    if (!target) throw new NotFoundException('Стол не найден');
    if (target.status === 'CLOSED') throw new ConflictException('Стол закрыт');
    if (b.guests > target.maxGuests || b.guests < target.minGuests) {
      throw new BadRequestException(
        `Стол №${target.number} рассчитан на ${target.minGuests}–${target.maxGuests} гостей`,
      );
    }

    const clash = await this.prisma.booking.findFirst({
      where: {
        tableId,
        id: { not: id },
        ...overlapWhere(b.startsAt, b.endsAt),
      },
      select: { code: true },
    });
    if (clash) throw new ConflictException(`Стол занят бронью ${clash.code}`);

    const oldTableId = b.tableId;
    const updated = await this.prisma.booking.update({
      where: { id },
      data: { tableId },
      include: INCLUDE,
    });
    await this.notifications.push({
      userId: updated.userId,
      kind: NotificationKind.SYSTEM,
      title: 'Стол изменён',
      body: `${updated.venue.name} пересадил вас за стол №${target.number}.`,
      bookingId: updated.id,
      venueId,
    });
    await this.notifyWatchers(oldTableId, updated.startsAt);
    return updated;
  }

  /** Кто-то ждал этот стол — сообщаем, что он освободился. */
  private async notifyWatchers(tableId: string, startsAt: Date) {
    const day = new Date(startsAt.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
    const watches = await this.prisma.tableWatch.findMany({
      where: { tableId, notifiedAt: null, date: new Date(`${day}T00:00:00.000Z`) },
      include: { table: { include: { hall: { include: { venue: true } } } } },
    });
    for (const w of watches) {
      const { startsAt: s, endsAt: e } = buildWindow(day, w.time);
      const stillBusy = await this.prisma.booking.findFirst({
        where: { tableId, ...overlapWhere(s, e) },
        select: { id: true },
      });
      if (stillBusy) continue;

      await this.notifications.push({
        userId: w.userId,
        kind: NotificationKind.TABLE_FREED,
        title: `Стол №${w.table.number} освободился`,
        body: `${w.table.hall.venue.name}, ${day} в ${w.time}. Успейте забронировать.`,
        venueId: w.table.hall.venueId,
      });
      await this.prisma.tableWatch.update({
        where: { id: w.id },
        data: { notifiedAt: new Date() },
      });
    }
  }
}
