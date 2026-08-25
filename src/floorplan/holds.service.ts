import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AvailabilityService } from './availability.service';
import { buildWindow, SLOT_MINUTES } from '../common/booking-window';
import { CreateHoldDto } from './dto';

/** Сколько живёт удержание. Достаточно заполнить форму и не больше. */
export const HOLD_MINUTES = 8;

/**
 * Временное удержание стола.
 *
 * Без него два человека, ткнувшие в один стол в одну секунду, оба дойдут
 * до конца формы — и второй получит отказ, уже введя имя и телефон.
 * Удержание переносит этот отказ на самое начало, где он не обиден.
 *
 * Гонка закрывается advisory-локом внутри транзакции: Postgres пускает
 * в критическую секцию по одному, ключ — id стола. Обычный SELECT-then-INSERT
 * здесь не работает, между чтением и записью помещается второй запрос.
 */
@Injectable()
export class HoldsService {
  constructor(
    private prisma: PrismaService,
    private availability: AvailabilityService,
  ) {}

  async create(dto: CreateHoldDto, actor: { userId?: string; sessionKey?: string }) {
    if (!dto.tableId && !dto.combinationId) {
      throw new BadRequestException('Нужен tableId или combinationId');
    }
    if (dto.tableId && dto.combinationId) {
      throw new BadRequestException('Либо стол, либо сборка — не оба сразу');
    }
    if (!actor.userId && !actor.sessionKey) {
      throw new BadRequestException('Нужен вход или ключ сессии');
    }

    // Повтор с тем же ключом возвращает то же удержание: сеть теряет ответы,
    // а палец жмёт кнопку дважды. Второе удержание на тот же стол выглядело бы
    // для гостя как «стол занял кто-то другой» — им же самим.
    if (dto.idempotencyKey) {
      const existing = await this.prisma.tableHold.findUnique({
        where: { idempotencyKey: dto.idempotencyKey },
      });
      if (existing) return this.view(existing);
    }

    // Несуществующий стол — это ошибка запроса, а не «занято». Иначе клиент
    // будет показывать «стол уже заняли» на опечатку в id.
    if (dto.tableId) {
      const exists = await this.prisma.table.count({ where: { id: dto.tableId } });
      if (!exists) throw new NotFoundException('Стол не найден');
    }

    const { startsAt, endsAt } = buildWindow(dto.date, dto.time, dto.durationMinutes ?? SLOT_MINUTES);
    const expiresAt = new Date(Date.now() + HOLD_MINUTES * 60_000);

    const hold = await this.prisma.$transaction(async (tx) => {
      const lockKey = dto.tableId ?? dto.combinationId!;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

      const reason = dto.tableId
        ? await this.availability.isTableFree(dto.tableId, startsAt, endsAt, dto.guests, { tx })
        : await this.availability.isCombinationFree(dto.combinationId!, startsAt, endsAt, dto.guests, { tx });

      if (reason) {
        throw new ConflictException({
          message: MESSAGES[reason] ?? 'Стол недоступен',
          code: reason,
        });
      }

      return tx.tableHold.create({
        data: {
          tableId: dto.tableId ?? null,
          combinationId: dto.combinationId ?? null,
          userId: actor.userId ?? null,
          sessionKey: actor.userId ? null : (actor.sessionKey ?? null),
          guests: dto.guests,
          startsAt, endsAt, expiresAt,
          idempotencyKey: dto.idempotencyKey ?? null,
        },
      });
    });

    return this.view(hold);
  }

  async get(id: string, actor: { userId?: string; sessionKey?: string }) {
    const hold = await this.own(id, actor);
    return this.view(hold);
  }

  /**
   * Продление с потолком: суммарно стол держится не дольше двух сроков.
   *
   * Без потолка удержание превращается в бесплатную бронь — можно держать
   * стол весь вечер, ничего не подтверждая, и это чужой сорванный вечер.
   */
  async extend(id: string, actor: { userId?: string; sessionKey?: string }) {
    const hold = await this.own(id, actor);
    if (hold.status !== 'ACTIVE' || hold.expiresAt <= new Date()) {
      throw new ConflictException({ message: 'Удержание уже истекло', code: 'expired' });
    }
    const limit = new Date(hold.createdAt.getTime() + 2 * HOLD_MINUTES * 60_000);
    if (hold.expiresAt >= limit || Date.now() >= limit.getTime()) {
      throw new ConflictException({
        message: 'Дольше держать стол нельзя — оформите бронь',
        code: 'extend-limit',
      });
    }
    const updated = await this.prisma.tableHold.update({
      where: { id },
      data: { expiresAt: new Date(Math.min(Date.now() + HOLD_MINUTES * 60_000, limit.getTime())) },
    });
    return this.view(updated);
  }

  /** Отмена идемпотентна: повторный вызов — не ошибка, стол и так свободен. */
  async release(id: string, actor: { userId?: string; sessionKey?: string }) {
    const hold = await this.own(id, actor);
    if (hold.status === 'ACTIVE') {
      await this.prisma.tableHold.update({
        where: { id },
        data: { status: 'RELEASED' },
      });
    }
    return { ok: true };
  }

  /**
   * Превращение удержания в бронь. Вызывается из бронирования: сам факт
   * удержания брони не создаёт — гость ещё может передумать.
   */
  async consume(id: string, userId: string) {
    const hold = await this.prisma.tableHold.findUnique({ where: { id } });
    if (!hold) throw new NotFoundException('Удержание не найдено');
    if (hold.status !== 'ACTIVE' || hold.expiresAt <= new Date()) {
      throw new ConflictException({ message: 'Время удержания вышло', code: 'expired' });
    }
    await this.prisma.tableHold.update({
      where: { id },
      data: { status: 'CONVERTED', userId },
    });
    return hold;
  }

  /** Помечает протухшие. Доступность их и так не учитывает — это уборка. */
  async sweep() {
    const { count } = await this.prisma.tableHold.updateMany({
      where: { status: 'ACTIVE', expiresAt: { lte: new Date() } },
      data: { status: 'EXPIRED' },
    });
    return { expired: count };
  }

  private async own(id: string, actor: { userId?: string; sessionKey?: string }) {
    const hold = await this.prisma.tableHold.findUnique({ where: { id } });
    if (!hold) throw new NotFoundException('Удержание не найдено');
    const mine =
      (actor.userId && hold.userId === actor.userId) ||
      (actor.sessionKey && hold.sessionKey === actor.sessionKey);
    // Чужое удержание не отдаём и не отменяем: иначе стол можно освободить
    // у кого угодно, зная только id.
    if (!mine) throw new NotFoundException('Удержание не найдено');
    return hold;
  }

  private view(hold: {
    id: string; tableId: string | null; combinationId: string | null;
    guests: number; startsAt: Date; endsAt: Date; expiresAt: Date; status: string;
  }) {
    return {
      holdId: hold.id,
      tableId: hold.tableId,
      combinationId: hold.combinationId,
      guests: hold.guests,
      startsAt: hold.startsAt,
      endsAt: hold.endsAt,
      expiresAt: hold.expiresAt,
      secondsLeft: Math.max(0, Math.round((hold.expiresAt.getTime() - Date.now()) / 1000)),
      status: hold.status,
    };
  }
}

const MESSAGES: Record<string, string> = {
  booked: 'Этот стол только что забронировали',
  held: 'Стол сейчас держит другой гость',
  blocked: 'Стол закрыт заведением на это время',
  closed: 'Стол закрыт',
  archived: 'Стола больше нет в схеме',
  offline: 'Этот стол не бронируется онлайн',
  'too-small': 'За этим столом меньше мест, чем нужно',
  'too-large': 'Этот стол рассчитан на большую компанию',
  'lead-time': 'Слишком поздно — бронируйте заранее',
  horizon: 'Так далеко вперёд заведение не бронирует',
};
