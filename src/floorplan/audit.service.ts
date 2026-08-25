import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Журнал изменений схемы.
 *
 * Нужен ровно для одного разговора: «стол пропал, а я ничего не трогал».
 * Пишем только то, что меняет смысл — публикацию, восстановление, импорт,
 * блокировки, вместимость. Автосохранение черновика сюда не попадает,
 * иначе журнал за день превратится в лог мыши.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger('PlanAudit');

  constructor(private prisma: PrismaService) {}

  async log(entry: {
    venueId: string;
    hallId?: string;
    userId?: string;
    action: string;
    targetType?: string;
    targetId?: string;
    changes?: unknown;
  }) {
    try {
      await this.prisma.floorPlanAuditLog.create({
        data: {
          venueId: entry.venueId,
          hallId: entry.hallId ?? null,
          userId: entry.userId ?? null,
          action: entry.action,
          targetType: entry.targetType ?? null,
          targetId: entry.targetId ?? null,
          changes: (entry.changes ?? null) as Prisma.InputJsonValue,
        },
      });
    } catch (e) {
      // Упавший аудит не должен отменять успешную публикацию.
      this.logger.warn(`Не удалось записать «${entry.action}»: ${(e as Error).message}`);
    }
  }

  async list(venueId: string, params: { hallId?: string; limit?: number }) {
    const rows = await this.prisma.floorPlanAuditLog.findMany({
      where: { venueId, ...(params.hallId ? { hallId: params.hallId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: Math.min(params.limit ?? 50, 200),
      include: { user: { select: { name: true, phone: true } } },
    });
    return rows.map((r) => ({
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      changes: r.changes,
      at: r.createdAt,
      by: r.user?.name ?? r.user?.phone ?? 'система',
    }));
  }
}
