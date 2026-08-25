import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { CreateHallDto, UpdateHallDto } from './dto';

@Injectable()
export class FloorPlanService {
  constructor(private prisma: PrismaService) {}

  async halls(venueId: string) {
    const halls = await this.prisma.hall.findMany({
      where: { venueId },
      orderBy: { floor: 'asc' },
      include: { _count: { select: { tables: true, zones: true } } },
    });
    return halls.map((h) => ({
      id: h.id,
      name: h.name,
      floor: h.floor,
      width: h.width,
      height: h.height,
      hasBackground: !!h.backgroundSvg,
      tables: h._count.tables,
      zones: h._count.zones,
    }));
  }

  async createHall(venueId: string, dto: CreateHallDto) {
    return this.prisma.hall.create({ data: { ...dto, venueId } });
  }

  private async ownHall(venueId: string, hallId: string) {
    const hall = await this.prisma.hall.findFirst({ where: { id: hallId, venueId } });
    if (!hall) throw new NotFoundException('Зал не найден у этого заведения');
    return hall;
  }

  async updateHall(venueId: string, hallId: string, dto: UpdateHallDto) {
    await this.ownHall(venueId, hallId);
    return this.prisma.hall.update({ where: { id: hallId }, data: dto });
  }

  async deleteHall(venueId: string, hallId: string) {
    await this.ownHall(venueId, hallId);
    const future = await this.prisma.booking.count({
      where: {
        table: { hallId },
        status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
        startsAt: { gte: new Date() },
      },
    });
    if (future > 0) {
      throw new ConflictException(
        `В зале ${future} активных броней — сначала обработайте их`,
      );
    }
    await this.prisma.hall.delete({ where: { id: hallId } });
    return { ok: true };
  }

  /** Закрыть или открыть стол, не трогая план. */
  async setTableStatus(venueId: string, tableId: string, status: 'ACTIVE' | 'CLOSED') {
    const table = await this.prisma.table.findFirst({
      where: { id: tableId, hall: { venueId } },
    });
    if (!table) throw new NotFoundException('Стол не найден');
    return this.prisma.table.update({ where: { id: tableId }, data: { status } });
  }
}
