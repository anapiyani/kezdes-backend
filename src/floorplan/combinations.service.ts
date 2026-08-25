import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from './audit.service';
import { CombinationDto, TableBlockDto } from './dto';

/**
 * Сборки столов и ручные блокировки.
 *
 * Сборки не считаются автоматически. Соседние по координатам столы вовсе
 * не обязаны сдвигаться: между ними может быть колонна, разные высоты,
 * или зал просто не разрешает. Поэтому комбинации заводит человек,
 * а система лишь следит, чтобы один физический стол не уехал в две брони.
 */
@Injectable()
export class CombinationsService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  async list(venueId: string, hallId: string) {
    await this.hall(venueId, hallId);
    const rows = await this.prisma.tableCombination.findMany({
      where: { hallId },
      orderBy: { name: 'asc' },
      include: {
        items: { include: { table: { select: { id: true, number: true, maxGuests: true, archivedAt: true } } } },
      },
    });
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      minGuests: c.minGuests,
      maxGuests: c.maxGuests,
      prepMinutes: c.prepMinutes,
      onlineBookable: c.onlineBookable,
      isActive: c.isActive,
      deposit: c.deposit,
      tables: c.items.map((i) => i.table.number).sort((a, b) => a - b),
      // Архивный стол внутри сборки — тихая поломка: сборка вроде есть,
      // а посадить некуда. Показываем её явно.
      hasArchivedTable: c.items.some((i) => i.table.archivedAt !== null),
    }));
  }

  async upsert(venueId: string, hallId: string, userId: string, dto: CombinationDto) {
    await this.hall(venueId, hallId);

    if (dto.tableIds.length < 2) {
      throw new BadRequestException('Сборка — это минимум два стола');
    }
    if (new Set(dto.tableIds).size !== dto.tableIds.length) {
      throw new BadRequestException('Один и тот же стол указан дважды');
    }
    if (dto.minGuests > dto.maxGuests) {
      throw new BadRequestException('Минимум гостей больше максимума');
    }

    const tables = await this.prisma.table.findMany({
      where: { id: { in: dto.tableIds }, hallId },
      select: { id: true, number: true, archivedAt: true },
    });
    if (tables.length !== dto.tableIds.length) {
      throw new BadRequestException('Не все столы найдены в этом зале');
    }
    const archived = tables.filter((t) => t.archivedAt);
    if (archived.length) {
      throw new BadRequestException(
        `Столы в архиве нельзя объединять: ${archived.map((t) => t.number).join(', ')}`,
      );
    }

    const combination = await this.prisma.$transaction(async (tx) => {
      const data = {
        name: dto.name.trim(),
        minGuests: dto.minGuests,
        maxGuests: dto.maxGuests,
        prepMinutes: dto.prepMinutes ?? 0,
        onlineBookable: dto.onlineBookable ?? true,
        isActive: dto.isActive ?? true,
        deposit: dto.deposit ?? null,
        hallId,
      };
      const row = dto.id
        ? await tx.tableCombination.update({ where: { id: dto.id }, data })
        : await tx.tableCombination.create({ data });

      await tx.tableCombinationItem.deleteMany({ where: { combinationId: row.id } });
      await tx.tableCombinationItem.createMany({
        data: dto.tableIds.map((tableId) => ({ combinationId: row.id, tableId })),
      });
      return row;
    });

    await this.audit.log({
      venueId, hallId, userId,
      action: dto.id ? 'combination.update' : 'combination.create',
      targetType: 'combination', targetId: combination.id,
      changes: { name: combination.name, tables: tables.map((t) => t.number) },
    });
    return combination;
  }

  async remove(venueId: string, hallId: string, userId: string, id: string) {
    await this.hall(venueId, hallId);
    const combination = await this.prisma.tableCombination.findFirst({ where: { id, hallId } });
    if (!combination) throw new NotFoundException('Сборка не найдена');

    const held = await this.prisma.tableHold.count({
      where: { combinationId: id, status: 'ACTIVE', expiresAt: { gt: new Date() } },
    });
    if (held) throw new ConflictException('Сборку прямо сейчас держит гость');

    await this.prisma.tableCombination.delete({ where: { id } });
    await this.audit.log({
      venueId, hallId, userId,
      action: 'combination.delete',
      targetType: 'combination', targetId: id,
      changes: { name: combination.name },
    });
    return { ok: true };
  }

  // --- блокировки ---------------------------------------------------------

  /**
   * Блокировка — это «здесь нельзя», за которым не стоит гость: ремонт,
   * банкет, техническая пауза. От брони отличается тем, что её нельзя
   * подтвердить или отменить со стороны гостя.
   */
  async block(venueId: string, userId: string, dto: TableBlockDto) {
    const table = await this.prisma.table.findFirst({
      where: { id: dto.tableId, hall: { venueId } },
      select: { id: true, number: true, hallId: true },
    });
    if (!table) throw new NotFoundException('Стол не найден');

    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (!(startsAt < endsAt)) {
      throw new BadRequestException('Конец блокировки раньше начала');
    }

    const guests = await this.prisma.booking.findMany({
      where: {
        tableId: table.id,
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
      select: { code: true, startsAt: true },
    });
    if (guests.length) {
      // Блокировать стол с живой бронью можно, но вслепую — нет:
      // кто-то придёт и сядет некуда.
      throw new ConflictException({
        message: `На стол ${table.number} в это время уже есть брони`,
        code: 'block-conflicts-bookings',
        bookings: guests.map((g) => g.code),
      });
    }

    const block = await this.prisma.tableBlock.create({
      data: {
        tableId: table.id,
        startsAt, endsAt,
        reason: dto.reason.trim(),
        createdById: userId,
      },
    });
    await this.audit.log({
      venueId, hallId: table.hallId, userId,
      action: 'table.block',
      targetType: 'table', targetId: table.id,
      changes: { number: table.number, from: startsAt, to: endsAt, reason: block.reason },
    });
    return block;
  }

  async unblock(venueId: string, userId: string, blockId: string) {
    const block = await this.prisma.tableBlock.findFirst({
      where: { id: blockId, table: { hall: { venueId } } },
      include: { table: { select: { number: true, hallId: true } } },
    });
    if (!block) throw new NotFoundException('Блокировка не найдена');
    await this.prisma.tableBlock.delete({ where: { id: blockId } });
    await this.audit.log({
      venueId, hallId: block.table.hallId, userId,
      action: 'table.unblock',
      targetType: 'table', targetId: block.tableId,
      changes: { number: block.table.number },
    });
    return { ok: true };
  }

  async blocks(venueId: string, hallId: string, from?: string) {
    await this.hall(venueId, hallId);
    const since = from ? new Date(from) : new Date();
    return this.prisma.tableBlock.findMany({
      where: { table: { hallId }, endsAt: { gte: since } },
      orderBy: { startsAt: 'asc' },
      include: { table: { select: { number: true } } },
    });
  }

  private async hall(venueId: string, hallId: string) {
    const hall = await this.prisma.hall.findFirst({ where: { id: hallId, venueId } });
    if (!hall) throw new NotFoundException('Зал не найден у этого заведения');
    return hall;
  }
}
