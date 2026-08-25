import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { MenuCategoryDto, MenuItemDto } from './dto';

@Injectable()
export class MenuAdminService {
  constructor(private prisma: PrismaService) {}

  /** Полное меню, включая скрытое и недоступное — это кабинет. */
  async fullMenu(venueId: string) {
    return this.prisma.menuCategory.findMany({
      where: { venueId },
      orderBy: { sortOrder: 'asc' },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
  }

  async createCategory(venueId: string, dto: MenuCategoryDto) {
    return this.prisma.menuCategory.create({ data: { ...dto, venueId } });
  }

  async updateCategory(venueId: string, id: string, dto: MenuCategoryDto) {
    const c = await this.prisma.menuCategory.findFirst({ where: { id, venueId } });
    if (!c) throw new NotFoundException('Раздел не найден');
    return this.prisma.menuCategory.update({ where: { id }, data: dto });
  }

  async deleteCategory(venueId: string, id: string) {
    const c = await this.prisma.menuCategory.findFirst({ where: { id, venueId } });
    if (!c) throw new NotFoundException('Раздел не найден');
    // Позиции внутри уедут каскадом — это ожидаемо для раздела меню.
    await this.prisma.menuCategory.delete({ where: { id } });
    return { ok: true };
  }

  async createItem(venueId: string, dto: MenuItemDto) {
    if (!dto.categoryId) throw new BadRequestException('Нужен categoryId');
    const cat = await this.prisma.menuCategory.findFirst({
      where: { id: dto.categoryId, venueId },
    });
    if (!cat) throw new NotFoundException('Раздел не найден');
    return this.prisma.menuItem.create({
      data: { ...dto, categoryId: cat.id, venueId },
    });
  }

  async updateItem(venueId: string, id: string, dto: MenuItemDto) {
    const item = await this.prisma.menuItem.findFirst({ where: { id, venueId } });
    if (!item) throw new NotFoundException('Позиция не найдена');
    if (dto.categoryId) {
      const cat = await this.prisma.menuCategory.findFirst({
        where: { id: dto.categoryId, venueId },
      });
      if (!cat) throw new NotFoundException('Раздел не найден');
    }
    return this.prisma.menuItem.update({ where: { id }, data: dto });
  }

  async deleteItem(venueId: string, id: string) {
    const item = await this.prisma.menuItem.findFirst({ where: { id, venueId } });
    if (!item) throw new NotFoundException('Позиция не найдена');
    await this.prisma.menuItem.delete({ where: { id } });
    return { ok: true };
  }
}
