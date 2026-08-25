import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { StaffRole } from '@prisma/client';
import { JwtAuthGuard, CurrentUser } from '../auth/jwt-auth.guard';
import { Roles, VenueStaffGuard } from './staff.guard';
import { FloorPlanService } from './floorplan.service';
import { MenuAdminService } from './menu-admin.service';
import { BookingsAdminService } from './bookings-admin.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdminBookingsQueryDto,
  CreateHallDto,
  MenuCategoryDto,
  MenuItemDto,
  MoveBookingDto,
  RejectDto,
  TableStatusDto,
  UpdateHallDto,
} from './dto';

type Req = { venue: { id: string }; staffRole: StaffRole };

@ApiTags('Кабинет заведения')
@ApiBearerAuth('access-token')
@Controller('admin')
export class AdminController {
  constructor(
    private prisma: PrismaService,
    private plan: FloorPlanService,
    private menu: MenuAdminService,
    private bookings: BookingsAdminService,
  ) {}

  @Get('venues')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Мои заведения — где я числюсь сотрудником' })
  async myVenues(@CurrentUser() u: { id: string }) {
    const rows = await this.prisma.venueStaff.findMany({
      where: { userId: u.id },
      include: { venue: { select: { slug: true, name: true, photoKey: true } } },
    });
    return rows.map((r) => ({ ...r.venue, role: r.role }));
  }

  // --- план зала ---------------------------------------------------------

  @Get('venues/:slug/halls')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @ApiParam({ name: 'slug', example: 'bahandi' })
  @ApiOperation({ summary: 'Залы заведения' })
  halls(@Req() req: Req) {
    return this.plan.halls(req.venue.id);
  }

  @Post('venues/:slug/halls')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Создать зал' })
  createHall(@Req() req: Req, @Body() dto: CreateHallDto) {
    return this.plan.createHall(req.venue.id, dto);
  }

  // План зала переехал в конструктор: GET/PUT/POST
  // /admin/venues/:slug/halls/:hallId/plan[...]. Здесь редактор жил, пока
  // писал прямо в Table и Zone — то есть менял то, что гость видит,
  // прямо во время перетаскивания стола.

  @Patch('venues/:slug/halls/:hallId')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Переименовать зал, изменить размер холста или фон' })
  updateHall(
    @Req() req: Req,
    @Param('hallId') hallId: string,
    @Body() dto: UpdateHallDto,
  ) {
    return this.plan.updateHall(req.venue.id, hallId, dto);
  }

  @Delete('venues/:slug/halls/:hallId')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @Roles(StaffRole.OWNER)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Удалить зал' })
  deleteHall(@Req() req: Req, @Param('hallId') hallId: string) {
    return this.plan.deleteHall(req.venue.id, hallId);
  }

  @Patch('venues/:slug/tables/:tableId/status')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @ApiParam({ name: 'slug' })
  @ApiOperation({
    summary: 'Закрыть или открыть стол',
    description: 'Сломался кондиционер, свели столы под банкет — стол уходит из выдачи.',
  })
  tableStatus(
    @Req() req: Req,
    @Param('tableId') tableId: string,
    @Body() dto: TableStatusDto,
  ) {
    return this.plan.setTableStatus(req.venue.id, tableId, dto.status);
  }

  // --- меню --------------------------------------------------------------

  @Get('venues/:slug/menu')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Меню целиком, включая скрытое' })
  fullMenu(@Req() req: Req) {
    return this.menu.fullMenu(req.venue.id);
  }

  @Post('venues/:slug/menu/categories')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Добавить раздел меню' })
  createCategory(@Req() req: Req, @Body() dto: MenuCategoryDto) {
    return this.menu.createCategory(req.venue.id, dto);
  }

  @Patch('venues/:slug/menu/categories/:id')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Изменить раздел' })
  updateCategory(@Req() req: Req, @Param('id') id: string, @Body() dto: MenuCategoryDto) {
    return this.menu.updateCategory(req.venue.id, id, dto);
  }

  @Delete('venues/:slug/menu/categories/:id')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Удалить раздел вместе с позициями' })
  deleteCategory(@Req() req: Req, @Param('id') id: string) {
    return this.menu.deleteCategory(req.venue.id, id);
  }

  @Post('venues/:slug/menu/items')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Добавить блюдо' })
  createItem(@Req() req: Req, @Body() dto: MenuItemDto) {
    return this.menu.createItem(req.venue.id, dto);
  }

  @Patch('venues/:slug/menu/items/:id')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @ApiParam({ name: 'slug' })
  @ApiOperation({
    summary: 'Изменить блюдо',
    description: 'Хостес тоже может — чтобы снять стоп-лист прямо в зале.',
  })
  updateItem(@Req() req: Req, @Param('id') id: string, @Body() dto: MenuItemDto) {
    return this.menu.updateItem(req.venue.id, id, dto);
  }

  @Delete('venues/:slug/menu/items/:id')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Удалить блюдо' })
  deleteItem(@Req() req: Req, @Param('id') id: string) {
    return this.menu.deleteItem(req.venue.id, id);
  }

  // --- брони -------------------------------------------------------------

  @Get('venues/:slug/bookings/queue')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Очередь на подтверждение — главный экран кабинета' })
  queue(@Req() req: Req) {
    return this.bookings.queue(req.venue.id);
  }

  @Get('venues/:slug/bookings')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Брони на день — календарь зала' })
  byDate(@Req() req: Req, @Query() q: AdminBookingsQueryDto) {
    return this.bookings.byDate(req.venue.id, q.date, q.status);
  }

  @Post('venues/:slug/bookings/:id/confirm')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Подтвердить бронь — гостю уходит уведомление' })
  confirm(@Req() req: Req, @Param('id') id: string) {
    return this.bookings.confirm(req.venue.id, id);
  }

  @Post('venues/:slug/bookings/:id/reject')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @ApiParam({ name: 'slug' })
  @ApiOperation({
    summary: 'Отклонить бронь',
    description: 'Депозит возвращается, а тем, кто ждал этот стол, уходит уведомление.',
  })
  reject(@Req() req: Req, @Param('id') id: string, @Body() dto: RejectDto) {
    return this.bookings.reject(req.venue.id, id, dto.reason);
  }

  @Post('venues/:slug/bookings/:id/move')
  @UseGuards(JwtAuthGuard, VenueStaffGuard)
  @ApiParam({ name: 'slug' })
  @ApiOperation({ summary: 'Пересадить за другой стол' })
  move(@Req() req: Req, @Param('id') id: string, @Body() dto: MoveBookingDto) {
    return this.bookings.move(req.venue.id, id, dto.tableId);
  }
}
