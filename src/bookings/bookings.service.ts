import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BookingStatus, DepositStatus, NotificationKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  buildWindow,
  generateBookingCode,
  overlapWhere,
} from '../common/booking-window';
import { CreateBookingDto } from './dto';
import { AvailabilityService } from '../floorplan/availability.service';
import { HoldsService } from '../floorplan/holds.service';

const BOOKING_INCLUDE = {
  venue: {
    select: { id: true, slug: true, name: true, address: true, photoKey: true },
  },
  table: {
    select: {
      id: true,
      number: true,
      feature: true,
      isVip: true,
      maxGuests: true,
      hall: { select: { id: true, name: true } },
    },
  },
} as const;

@Injectable()
export class BookingsService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private availability: AvailabilityService,
    private holds: HoldsService,
  ) {}

  /** Экран 08 → 09: гость отправляет бронь. Она уходит в PENDING, не в CONFIRMED. */
  async create(userId: string, dto: CreateBookingDto) {
    // Удержание гасим до транзакции: если бронь не создастся, лучше
    // отпустить стол, чем держать его за гостем, который ушёл с ошибкой.
    if (dto.holdId) await this.holds.consume(dto.holdId, userId);

    const { startsAt, endsAt } = buildWindow(dto.date, dto.time);

    if (startsAt.getTime() < Date.now()) {
      throw new BadRequestException('Это время уже прошло');
    }

    const table = await this.prisma.table.findUnique({
      where: { id: dto.tableId },
      include: { hall: { include: { venue: true } } },
    });
    if (!table) throw new NotFoundException('Стол не найден');
    if (table.status === 'CLOSED') {
      throw new ConflictException('Стол закрыт заведением');
    }
    if (dto.guests < table.minGuests || dto.guests > table.maxGuests) {
      throw new BadRequestException(
        `Стол №${table.number} рассчитан на ${table.minGuests}–${table.maxGuests} гостей`,
      );
    }

    const deposit = table.deposit ?? table.hall.venue.deposit;

    // Проверка занятости и вставка — в одной транзакции под advisory-локом
    // по конкретному столу. Иначе два гостя, нажавшие «Забронировать»
    // одновременно, оба пройдут проверку и получат один стол.
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${table.id}))`;

      // Своё удержание не должно мешать самому себе: гость держал стол,
      // пока заполнял форму, и теперь бронирует именно его.
      const reason = await this.availability.isTableFree(
        table.id, startsAt, endsAt, dto.guests,
        { tx, ignoreHoldId: dto.holdId },
      );
      if (reason) {
        throw new ConflictException({
          message: reason === 'held'
            ? 'Стол сейчас держит другой гость'
            : 'Этот стол только что заняли',
          code: reason,
        });
      }

      for (let attempt = 0; attempt < 5; attempt++) {
        const code = generateBookingCode();
        const taken = await tx.booking.findUnique({
          where: { code },
          select: { id: true },
        });
        if (taken) continue;

        return tx.booking.create({
          data: {
            code,
            userId,
            tableId: table.id,
            venueId: table.hall.venueId,
            guests: dto.guests,
            startsAt,
            endsAt,
            comment: dto.comment,
            deposit,
            status: BookingStatus.PENDING,
            // Оплаты ещё нет — ставим HELD, будто депозит захолдирован.
            depositStatus: DepositStatus.HELD,
          },
          include: BOOKING_INCLUDE,
        });
      }
      throw new ConflictException('Не удалось сгенерировать код брони');
    });
  }

  /** Экран 12 — мои брони. */
  async my(userId: string) {
    const bookings = await this.prisma.booking.findMany({
      where: { userId },
      include: BOOKING_INCLUDE,
      orderBy: { startsAt: 'desc' },
    });

    const isActive = (b: (typeof bookings)[number]) =>
      (b.status === BookingStatus.PENDING ||
        b.status === BookingStatus.CONFIRMED) &&
      b.endsAt.getTime() > Date.now();

    return {
      active: bookings.filter(isActive),
      past: bookings.filter((b) => !isActive(b)),
    };
  }

  async one(userId: string, id: string) {
    const booking = await this.prisma.booking.findUnique({
      where: { id },
      include: BOOKING_INCLUDE,
    });
    if (!booking) throw new NotFoundException('Бронь не найдена');
    if (booking.userId !== userId) throw new ForbiddenException();
    return booking;
  }

  async cancel(userId: string, id: string) {
    const booking = await this.one(userId, id);
    if (
      booking.status !== BookingStatus.PENDING &&
      booking.status !== BookingStatus.CONFIRMED
    ) {
      throw new BadRequestException('Эту бронь уже нельзя отменить');
    }
    const updated = await this.prisma.booking.update({
      where: { id },
      data: {
        status: BookingStatus.CANCELLED,
        cancelledAt: new Date(),
        depositStatus: DepositStatus.REFUNDED,
      },
      include: BOOKING_INCLUDE,
    });
    await this.notifications.push({
      userId,
      kind: NotificationKind.BOOKING_CANCELLED,
      title: 'Бронь отменена',
      body: `${updated.venue.name}, стол №${updated.table.number}. Депозит вернём.`,
      bookingId: updated.id,
      venueId: updated.venueId,
    });
    await this.notifyWatchers(updated.tableId, updated.startsAt);
    return updated;
  }

  /**
   * «Забронировать снова» с экрана прошедших броней — самый частый
   * сценарий возврата. Берём тот же стол, дату подставляет клиент.
   */
  async repeat(userId: string, id: string, date: string, time: string) {
    const old = await this.one(userId, id);
    return this.create(userId, {
      tableId: old.tableId,
      date,
      time,
      guests: old.guests,
    });
  }

  /** Кто-то подписался на этот стол — сообщаем, что он освободился. */
  private async notifyWatchers(tableId: string, startsAt: Date) {
    const day = new Date(startsAt.getTime() + 5 * 3600_000)
      .toISOString()
      .slice(0, 10);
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
