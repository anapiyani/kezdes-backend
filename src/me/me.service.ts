import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AddPaymentMethodDto, UpdateSettingsDto, WatchTableDto } from './dto';

@Injectable()
export class MeService {
  constructor(private prisma: PrismaService) {}

  // --- настройки ---------------------------------------------------------

  async settings(userId: string) {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { city: true },
    });
    if (!u) throw new NotFoundException();
    return {
      language: u.language,
      city: u.city ? { slug: u.city.slug, name: u.city.name } : null,
      notifications: {
        bookingUpdates: u.notifyBookingUpdates,
        reminders: u.notifyReminders,
        tableFreed: u.notifyTableFreed,
        promos: u.notifyPromos,
      },
    };
  }

  async updateSettings(userId: string, dto: UpdateSettingsDto) {
    let cityId: string | undefined;
    if (dto.city) {
      const city = await this.prisma.city.findUnique({ where: { slug: dto.city } });
      if (!city) throw new BadRequestException('Такого города нет');
      cityId = city.id;
    }
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        language: dto.language,
        cityId,
        notifyBookingUpdates: dto.notifyBookingUpdates,
        notifyReminders: dto.notifyReminders,
        notifyTableFreed: dto.notifyTableFreed,
        notifyPromos: dto.notifyPromos,
      },
    });
    return this.settings(userId);
  }

  // --- любимые заведения -------------------------------------------------

  async favoriteVenues(userId: string) {
    const rows = await this.prisma.favoriteVenue.findMany({
      where: { userId },
      include: { venue: { include: { city: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.venue.id,
      slug: r.venue.slug,
      name: r.venue.name,
      category: r.venue.category,
      district: r.venue.district,
      address: r.venue.address,
      rating: r.venue.rating,
      avgCheck: r.venue.avgCheck,
      photoKey: r.venue.photoKey,
      addedAt: r.createdAt,
    }));
  }

  async addFavoriteVenue(userId: string, slug: string) {
    const venue = await this.prisma.venue.findUnique({ where: { slug } });
    if (!venue) throw new NotFoundException('Заведение не найдено');
    await this.prisma.favoriteVenue.upsert({
      where: { userId_venueId: { userId, venueId: venue.id } },
      update: {},
      create: { userId, venueId: venue.id },
    });
    return { ok: true, slug };
  }

  async removeFavoriteVenue(userId: string, slug: string) {
    const venue = await this.prisma.venue.findUnique({ where: { slug } });
    if (!venue) throw new NotFoundException('Заведение не найдено');
    await this.prisma.favoriteVenue.deleteMany({ where: { userId, venueId: venue.id } });
    return { ok: true };
  }

  // --- любимые столы -----------------------------------------------------

  async favoriteTables(userId: string) {
    const rows = await this.prisma.favoriteTable.findMany({
      where: { userId },
      include: { table: { include: { hall: { include: { venue: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      tableId: r.table.id,
      number: r.table.number,
      label: String(r.table.number).padStart(2, '0'),
      feature: r.table.feature,
      isVip: r.table.isVip,
      maxGuests: r.table.maxGuests,
      hall: { id: r.table.hall.id, name: r.table.hall.name },
      venue: {
        slug: r.table.hall.venue.slug,
        name: r.table.hall.venue.name,
        photoKey: r.table.hall.venue.photoKey,
      },
      addedAt: r.createdAt,
    }));
  }

  async addFavoriteTable(userId: string, tableId: string) {
    const table = await this.prisma.table.findUnique({ where: { id: tableId } });
    if (!table) throw new NotFoundException('Стол не найден');
    await this.prisma.favoriteTable.upsert({
      where: { userId_tableId: { userId, tableId } },
      update: {},
      create: { userId, tableId },
    });
    return { ok: true, tableId };
  }

  async removeFavoriteTable(userId: string, tableId: string) {
    await this.prisma.favoriteTable.deleteMany({ where: { userId, tableId } });
    return { ok: true };
  }

  // --- слежение за столом ------------------------------------------------

  async watchTable(userId: string, tableId: string, dto: WatchTableDto) {
    const table = await this.prisma.table.findUnique({ where: { id: tableId } });
    if (!table) throw new NotFoundException('Стол не найден');
    const date = new Date(`${dto.date}T00:00:00.000Z`);
    const watch = await this.prisma.tableWatch.upsert({
      where: {
        userId_tableId_date_time: { userId, tableId, date, time: dto.time },
      },
      update: { guests: dto.guests ?? 2, notifiedAt: null },
      create: { userId, tableId, date, time: dto.time, guests: dto.guests ?? 2 },
    });
    return watch;
  }

  async myWatches(userId: string) {
    return this.prisma.tableWatch.findMany({
      where: { userId, notifiedAt: null },
      include: { table: { include: { hall: { include: { venue: true } } } } },
      orderBy: { date: 'asc' },
    });
  }

  async unwatch(userId: string, id: string) {
    await this.prisma.tableWatch.deleteMany({ where: { id, userId } });
    return { ok: true };
  }

  // --- способы оплаты ----------------------------------------------------

  async paymentMethods(userId: string) {
    const rows = await this.prisma.paymentMethod.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    // Токен наружу не отдаём никогда.
    return rows.map((p) => ({
      id: p.id,
      provider: p.provider,
      brand: p.brand,
      last4: p.last4,
      mask: `•••• ${p.last4}`,
      expMonth: p.expMonth,
      expYear: p.expYear,
      isDefault: p.isDefault,
    }));
  }

  async addPaymentMethod(userId: string, dto: AddPaymentMethodDto) {
    const count = await this.prisma.paymentMethod.count({ where: { userId } });
    const pm = await this.prisma.paymentMethod.create({
      data: { ...dto, userId, isDefault: count === 0 },
    });
    return { id: pm.id, mask: `•••• ${pm.last4}`, isDefault: pm.isDefault };
  }

  async setDefaultPaymentMethod(userId: string, id: string) {
    const pm = await this.prisma.paymentMethod.findFirst({ where: { id, userId } });
    if (!pm) throw new NotFoundException('Карта не найдена');
    await this.prisma.$transaction([
      this.prisma.paymentMethod.updateMany({
        where: { userId },
        data: { isDefault: false },
      }),
      this.prisma.paymentMethod.update({
        where: { id },
        data: { isDefault: true },
      }),
    ]);
    return this.paymentMethods(userId);
  }

  async removePaymentMethod(userId: string, id: string) {
    const pm = await this.prisma.paymentMethod.findFirst({ where: { id, userId } });
    if (!pm) throw new NotFoundException('Карта не найдена');
    await this.prisma.paymentMethod.delete({ where: { id } });
    // Если удалили основную — назначаем следующую.
    if (pm.isDefault) {
      const next = await this.prisma.paymentMethod.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      });
      if (next) {
        await this.prisma.paymentMethod.update({
          where: { id: next.id },
          data: { isDefault: true },
        });
      }
    }
    return { ok: true };
  }

  // --- сводка для экрана профиля ----------------------------------------

  async summary(userId: string) {
    const [bookings, venues, tables, unread] = await Promise.all([
      this.prisma.booking.count({ where: { userId } }),
      this.prisma.favoriteVenue.count({ where: { userId } }),
      this.prisma.favoriteTable.count({ where: { userId } }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { bookings, favoriteVenues: venues, favoriteTables: tables, unreadNotifications: unread };
  }
}
