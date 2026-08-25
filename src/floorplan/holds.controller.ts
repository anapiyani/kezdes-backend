import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth, ApiConflictResponse, ApiOperation, ApiTags,
} from '@nestjs/swagger';
import { OptionalJwtGuard } from '../auth/optional-jwt.guard';
import { CreateHoldDto } from './dto';
import { HoldsService } from './holds.service';

/**
 * Удержания — клиентская сторона конструктора.
 *
 * Работают и без входа: гость выбирает стол раньше, чем вводит телефон,
 * поэтому анонимная сессия тоже может держать стол. При создании брони
 * удержание закрепляется за пользователем.
 */
@ApiTags('Удержание стола')
@Controller('holds')
@UseGuards(OptionalJwtGuard)
@ApiBearerAuth('access-token')
export class HoldsController {
  constructor(private holds: HoldsService) {}

  @Post()
  @ApiOperation({
    summary: 'Придержать стол на время заполнения формы',
    description:
      'Backend заново проверяет доступность в транзакции под advisory-локом. ' +
      'Фронт источником истины не является никогда: два гостя, нажавшие ' +
      'одновременно, получат ровно один успех.\n\n' +
      'Повтор с тем же idempotencyKey возвращает то же удержание.',
  })
  @ApiConflictResponse({
    description: 'Стол занят. В теле — машинный code: booked | held | blocked | too-small …',
  })
  create(@Body() dto: CreateHoldDto, @Req() req: { user?: { id: string } }) {
    return this.holds.create(dto, {
      userId: req.user?.id,
      sessionKey: dto.sessionKey,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Состояние удержания и сколько секунд осталось' })
  get(@Param('id') id: string, @Req() req: { user?: { id: string }; query: { sessionKey?: string } }) {
    return this.holds.get(id, { userId: req.user?.id, sessionKey: req.query.sessionKey });
  }

  @Post(':id/extend')
  @ApiOperation({
    summary: 'Продлить',
    description: 'Один раз. Бесконечное продление — это бесплатная бронь мимо очереди.',
  })
  extend(@Param('id') id: string, @Req() req: { user?: { id: string }; query: { sessionKey?: string } }) {
    return this.holds.extend(id, { userId: req.user?.id, sessionKey: req.query.sessionKey });
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Отпустить стол', description: 'Идемпотентно.' })
  release(@Param('id') id: string, @Req() req: { user?: { id: string }; query: { sessionKey?: string } }) {
    return this.holds.release(id, { userId: req.user?.id, sessionKey: req.query.sessionKey });
  }
}
