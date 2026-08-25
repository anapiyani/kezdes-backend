import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { StaffRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export const ROLES_KEY = 'staffRoles';
/** @Roles('OWNER','MANAGER') поверх метода. Без него хватает любой роли. */
export const Roles = (...roles: StaffRole[]) => SetMetadata(ROLES_KEY, roles);

/**
 * Пускает, только если текущий пользователь числится сотрудником заведения
 * из параметра `:slug`. Роль проверяется, если она указана через @Roles.
 *
 * Ставится ПОСЛЕ JwtAuthGuard: тот кладёт пользователя в request.user.
 */
@Injectable()
export class VenueStaffGuard implements CanActivate {
  constructor(
    private prisma: PrismaService,
    private reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const user = req.user;
    if (!user) throw new UnauthorizedException();

    const slug = req.params.slug;
    if (!slug) throw new ForbiddenException('В маршруте нет заведения');

    const venue = await this.prisma.venue.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (!venue) throw new ForbiddenException('Заведение не найдено');

    const staff = await this.prisma.venueStaff.findUnique({
      where: { userId_venueId: { userId: user.id, venueId: venue.id } },
    });
    if (!staff) {
      throw new ForbiddenException('Вы не сотрудник этого заведения');
    }

    const required = this.reflector.getAllAndOverride<StaffRole[]>(ROLES_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (required?.length && !required.includes(staff.role)) {
      throw new ForbiddenException(`Нужна роль: ${required.join(' или ')}`);
    }

    // Прокидываем дальше, чтобы сервисы не искали заведение второй раз.
    req.venue = venue;
    req.staffRole = staff.role;
    return true;
  }
}
