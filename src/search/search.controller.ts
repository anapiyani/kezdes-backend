import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { SearchService } from './search.service';
import { FreeTablesQueryDto } from './dto';
import {
  dateOptions,
  slotGrid,
  suggestedSlot,
  SLOT_MINUTES,
  MIN_LEAD_MINUTES,
} from '../common/booking-window';

@ApiTags('Поиск свободных столов')
@Controller('search')
export class SearchController {
  constructor(private search: SearchService) {}

  @Get('free-tables')
  @ApiOperation({
    summary: 'Кнопка «Показать свободные столы» на главной',
    description:
      '«Нужен столик сегодня в 20:00 на двоих» → список заведений, где такой ' +
      'стол реально свободен, с конкретными столами. Сортировка: сначала ' +
      'открытые сейчас, потом ближайшие. Это ядро идеи агрегатора свободных мест.',
  })
  freeTables(@Query() q: FreeTablesQueryDto) {
    return this.search.freeTables(q);
  }

  @Get('slots')
  @ApiOperation({
    summary: 'Что подставить в «когда и на скольких»',
    description:
      'Возвращает предложенный слот и сетку для пикеров. Время по умолчанию ' +
      'считается от текущего момента: ближайшие полчаса минимум через ' +
      `${MIN_LEAD_MINUTES} минут. Ночью предлагаем сегодняшний обед, ` +
      'после закрытия — завтрашний вечер. Прошедшие получасовки помечены `past`.',
  })
  @ApiQuery({ name: 'date', required: false, example: '2026-08-24' })
  slots(@Query('date') date?: string) {
    const suggested = suggestedSlot();
    const forDate = date ?? suggested.date;
    return {
      suggested: { ...suggested, guests: 2 },
      durationMinutes: SLOT_MINUTES,
      leadMinutes: MIN_LEAD_MINUTES,
      dates: dateOptions(),
      times: slotGrid(forDate),
      guestOptions: Array.from({ length: 12 }, (_, i) => i + 1),
    };
  }
}
