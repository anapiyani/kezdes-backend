import {
  Body, Controller, Delete, Get, Param, Post, Put, Query, Req, UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth, ApiConflictResponse, ApiOperation, ApiParam, ApiTags,
} from '@nestjs/swagger';
import { StaffRole } from '@prisma/client';
import { CurrentUser, JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles, VenueStaffGuard } from '../admin/staff.guard';
import { FloorPlanService } from './floorplan.service';
import { CombinationsService } from './combinations.service';
import { AuditService } from './audit.service';
import {
  CombinationDto, ImportPlanDto, PublishDto, SaveDraftDto, TableBlockDto, ValidateDto,
} from './dto';

type StaffReq = { venue: { id: string } };

/**
 * Конструктор плана зала — кабинет заведения.
 *
 * Роли: смотреть может любой сотрудник, менять и публиковать — управляющий
 * и владелец. Хостес план не трогает: её работа — брони.
 */
@ApiTags('Конструктор плана зала')
@ApiBearerAuth('access-token')
@Controller('admin/venues/:slug/halls/:hallId/plan')
@UseGuards(JwtAuthGuard, VenueStaffGuard)
@ApiParam({ name: 'slug', example: 'qazaq-gourmet' })
@ApiParam({ name: 'hallId' })
export class FloorPlanController {
  constructor(
    private plan: FloorPlanService,
    private combinations: CombinationsService,
    private audit: AuditService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Черновик схемы',
    description:
      'Открывает редактор. Если черновика ещё нет, он собирается из уже ' +
      'заведённых столов и зон — пустой холст выглядел бы как потеря данных.',
  })
  draft(@Req() req: StaffReq, @Param('hallId') hallId: string) {
    return this.plan.draft(req.venue.id, hallId);
  }

  @Put()
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiOperation({
    summary: 'Сохранить черновик',
    description:
      'Optimistic concurrency: присылайте revision, который вы читали. ' +
      'Гость этого не увидит — он смотрит опубликованную версию.',
  })
  @ApiConflictResponse({ description: 'Схему изменили параллельно (code: revision-conflict)' })
  save(
    @Req() req: StaffReq,
    @Param('hallId') hallId: string,
    @Body() dto: SaveDraftDto,
    @CurrentUser() u: { id: string },
  ) {
    return this.plan.saveDraft(req.venue.id, hallId, u.id, dto);
  }

  @Post('validate')
  @ApiOperation({
    summary: 'Проверить схему',
    description:
      'Ошибки блокируют публикацию, предупреждения — нет. У каждой записи ' +
      'есть objectId: редактор выделяет объект и центрирует на нём холст.',
  })
  validate(@Req() req: StaffReq, @Param('hallId') hallId: string, @Body() dto: ValidateDto) {
    return this.plan.validate(req.venue.id, hallId, dto.canvas);
  }

  @Post('publish')
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiOperation({
    summary: 'Опубликовать',
    description:
      'Проверка → неизменяемый снимок → синхронизация столов и зон, всё в одной ' +
      'транзакции. Столы, пропавшие из схемы, уходят в архив, а не удаляются: ' +
      'у них может быть прошлая бронь. Стол с будущей бронью публикацию остановит.',
  })
  @ApiConflictResponse({ description: 'У исчезнувших столов есть будущие брони' })
  publish(
    @Req() req: StaffReq,
    @Param('hallId') hallId: string,
    @Body() dto: PublishDto,
    @CurrentUser() u: { id: string },
  ) {
    return this.plan.publish(req.venue.id, hallId, u.id, dto.comment);
  }

  @Get('versions')
  @ApiOperation({ summary: 'История публикаций' })
  versions(@Req() req: StaffReq, @Param('hallId') hallId: string) {
    return this.plan.versions(req.venue.id, hallId);
  }

  @Get('versions/:number')
  @ApiOperation({ summary: 'Одна версия целиком' })
  version(
    @Req() req: StaffReq,
    @Param('hallId') hallId: string,
    @Param('number') number: string,
  ) {
    return this.plan.version(req.venue.id, hallId, Number(number));
  }

  @Post('versions/:number/restore')
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiOperation({
    summary: 'Вернуть версию',
    description:
      'Старая версия становится ЧЕРНОВИКОМ, а не публикацией: у админа ' +
      'остаётся шаг «посмотреть и опубликовать».',
  })
  restore(
    @Req() req: StaffReq,
    @Param('hallId') hallId: string,
    @Param('number') number: string,
    @CurrentUser() u: { id: string },
  ) {
    return this.plan.restore(req.venue.id, hallId, u.id, Number(number));
  }

  @Get('export')
  @ApiOperation({ summary: 'Выгрузить схему JSON' })
  export(@Req() req: StaffReq, @Param('hallId') hallId: string) {
    return this.plan.export(req.venue.id, hallId);
  }

  @Post('import')
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiOperation({
    summary: 'Загрузить схему JSON',
    description:
      'Затирает черновик, публикацию не трогает. Все id столов и зон ' +
      'сбрасываются: файл мог приехать из другого зала.',
  })
  import(
    @Req() req: StaffReq,
    @Param('hallId') hallId: string,
    @Body() dto: ImportPlanDto,
    @CurrentUser() u: { id: string },
  ) {
    return this.plan.import(req.venue.id, hallId, u.id, dto);
  }

  // --- сборки столов ------------------------------------------------------

  @Get('combinations')
  @ApiOperation({ summary: 'Сборки столов' })
  listCombinations(@Req() req: StaffReq, @Param('hallId') hallId: string) {
    return this.combinations.list(req.venue.id, hallId);
  }

  @Put('combinations')
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiOperation({
    summary: 'Создать или изменить сборку',
    description:
      'Автоматически столы не объединяются никогда: соседство на схеме ещё ' +
      'не значит, что их можно сдвинуть.',
  })
  saveCombination(
    @Req() req: StaffReq,
    @Param('hallId') hallId: string,
    @Body() dto: CombinationDto,
    @CurrentUser() u: { id: string },
  ) {
    return this.combinations.upsert(req.venue.id, hallId, u.id, dto);
  }

  @Delete('combinations/:id')
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiOperation({ summary: 'Удалить сборку' })
  deleteCombination(
    @Req() req: StaffReq,
    @Param('hallId') hallId: string,
    @Param('id') id: string,
    @CurrentUser() u: { id: string },
  ) {
    return this.combinations.remove(req.venue.id, hallId, u.id, id);
  }

  // --- блокировки ---------------------------------------------------------

  @Get('blocks')
  @ApiOperation({ summary: 'Действующие и будущие блокировки' })
  blocks(
    @Req() req: StaffReq,
    @Param('hallId') hallId: string,
    @Query('from') from?: string,
  ) {
    return this.combinations.blocks(req.venue.id, hallId, from);
  }

  @Get('audit')
  @ApiOperation({ summary: 'Кто и что менял в схеме' })
  auditLog(
    @Req() req: StaffReq,
    @Param('hallId') hallId: string,
    @Query('limit') limit?: string,
  ) {
    return this.audit.list(req.venue.id, { hallId, limit: limit ? Number(limit) : undefined });
  }
}

/**
 * Блокировки живут на уровне заведения, а не зала: закрыть стол проще
 * по его id, чем помнить, в каком он зале.
 */
@ApiTags('Конструктор плана зала')
@ApiBearerAuth('access-token')
@Controller('admin/venues/:slug/tables')
@UseGuards(JwtAuthGuard, VenueStaffGuard)
@ApiParam({ name: 'slug' })
export class TableBlocksController {
  constructor(private combinations: CombinationsService) {}

  @Post('blocks')
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiOperation({
    summary: 'Закрыть стол на время',
    description: 'Ремонт, банкет, техпауза. Если на это время есть брони — 409 со списком.',
  })
  block(@Req() req: StaffReq, @Body() dto: TableBlockDto, @CurrentUser() u: { id: string }) {
    return this.combinations.block(req.venue.id, u.id, dto);
  }

  @Delete('blocks/:id')
  @Roles(StaffRole.OWNER, StaffRole.MANAGER)
  @ApiOperation({ summary: 'Снять блокировку' })
  unblock(@Req() req: StaffReq, @Param('id') id: string, @CurrentUser() u: { id: string }) {
    return this.combinations.unblock(req.venue.id, u.id, id);
  }
}
