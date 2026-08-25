import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class MenuService {
  constructor(private prisma: PrismaService) {}

  /** Публичное меню заведения — вкладка «Меню» на карточке. */
  async publicMenu(slug: string) {
    const venue = await this.prisma.venue.findUnique({
      where: { slug },
      select: { id: true, name: true, slug: true },
    });
    if (!venue) throw new NotFoundException('Заведение не найдено');

    const categories = await this.prisma.menuCategory.findMany({
      where: { venueId: venue.id, isActive: true },
      orderBy: { sortOrder: 'asc' },
      include: {
        items: {
          where: { isAvailable: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });

    return {
      venue,
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        items: c.items.map((i) => ({
          id: i.id,
          name: i.name,
          description: i.description,
          price: i.price,
          portion: i.portion,
          marks: i.marks,
          photoUrl: i.photoUrl,
          illustrationKey: i.illustrationKey,
        })),
      })),
      itemsTotal: categories.reduce((s, c) => s + c.items.length, 0),
    };
  }
}
