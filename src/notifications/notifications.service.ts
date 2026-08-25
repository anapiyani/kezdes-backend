import { Injectable, Logger } from '@nestjs/common';
import { NotificationKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type Payload = {
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  bookingId?: string;
  venueId?: string;
};

/**
 * Уведомления пока только складываются в базу и показываются в приложении.
 * Пуши через FCM встанут ровно сюда же — в push(), рядом с записью в базу.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');

  constructor(private prisma: PrismaService) {}

  /** Уважает настройки пользователя: выключил — не пишем. */
  async push(p: Payload) {
    const user = await this.prisma.user.findUnique({
      where: { id: p.userId },
      select: {
        notifyBookingUpdates: true,
        notifyReminders: true,
        notifyTableFreed: true,
        notifyPromos: true,
      },
    });
    if (!user) return null;

    const allowed: Record<NotificationKind, boolean> = {
      BOOKING_CONFIRMED: user.notifyBookingUpdates,
      BOOKING_REJECTED: user.notifyBookingUpdates,
      BOOKING_CANCELLED: user.notifyBookingUpdates,
      BOOKING_REMINDER: user.notifyReminders,
      TABLE_FREED: user.notifyTableFreed,
      PROMO: user.notifyPromos,
      SYSTEM: true,
    };
    if (!allowed[p.kind]) return null;

    const n = await this.prisma.notification.create({ data: p });
    // TODO: здесь же отправка пуша через FCM по токенам устройств.
    this.logger.log(`${p.kind} → ${p.userId}: ${p.title}`);
    return n;
  }

  async list(userId: string, onlyUnread = false) {
    const items = await this.prisma.notification.findMany({
      where: { userId, ...(onlyUnread ? { readAt: null } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const unread = await this.prisma.notification.count({
      where: { userId, readAt: null },
    });
    return { unread, items };
  }

  async markRead(userId: string, id: string) {
    await this.prisma.notification.updateMany({
      where: { id, userId },
      data: { readAt: new Date() },
    });
    return { ok: true };
  }

  async markAllRead(userId: string) {
    const r = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { ok: true, updated: r.count };
  }
}
