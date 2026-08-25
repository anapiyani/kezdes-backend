import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { BookingsService } from './bookings.service';
import {
  BookingResponse,
  CreateBookingDto,
  MyBookingsResponse,
  RepeatBookingDto,
} from './dto';
import { CurrentUser, JwtAuthGuard } from '../auth/jwt-auth.guard';

@ApiTags('Брони')
@Controller('bookings')
export class BookingsController {
  constructor(private bookings: BookingsService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Отправить бронь — экраны 08 → 09',
    description:
      'Уходит в `PENDING`, не в `CONFIRMED`: подтверждает администратор заведения. ' +
      'Депозит ставится в `HELD` — оплаты пока нет.',
  })
  @ApiOkResponse({ type: BookingResponse })
  @ApiConflictResponse({
    description:
      'Стол занят. Учитывается 15-минутный буфер на уборку: бронь до 22:00 ' +
      'блокирует попытку на 21:50, но 22:15 уже проходит.',
  })
  @ApiBadRequestResponse({
    description: 'Время в прошлом или компания не влезает по вместимости стола',
  })
  create(@CurrentUser() user: { id: string }, @Body() dto: CreateBookingDto) {
    return this.bookings.create(user.id, dto);
  }

  @Get('my')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Мои брони — экран 12' })
  @ApiOkResponse({ type: MyBookingsResponse })
  my(@CurrentUser() user: { id: string }) {
    return this.bookings.my(user.id);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Бронь целиком — экран 11' })
  @ApiOkResponse({ type: BookingResponse })
  one(@CurrentUser() user: { id: string }, @Param('id') id: string) {
    return this.bookings.one(user.id, id);
  }

  @Post(':id/cancel')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Отменить бронь',
    description: 'Стол освобождается сразу, депозит уходит в `REFUNDED`.',
  })
  @ApiOkResponse({ type: BookingResponse })
  cancel(@CurrentUser() user: { id: string }, @Param('id') id: string) {
    return this.bookings.cancel(user.id, id);
  }

  @Post(':id/repeat')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Забронировать снова — кнопка на прошедшей брони',
    description: 'Тот же стол и то же число гостей, новые дата и время.',
  })
  @ApiOkResponse({ type: BookingResponse })
  repeat(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
    @Body() dto: RepeatBookingDto,
  ) {
    return this.bookings.repeat(user.id, id, dto.date, dto.time);
  }
}
