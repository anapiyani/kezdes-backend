import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { OptionalJwtGuard } from '../auth/optional-jwt.guard';
import {
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { VenuesService } from './venues.service';
import {
  HallPlanResponse,
  SlotQueryDto,
  VenueListQueryDto,
  VenueListResponse,
} from './dto';

@ApiTags('Заведения')
@Controller()
export class VenuesController {
  constructor(private venues: VenuesService) {}

  @Get('cities')
  @ApiOperation({ summary: 'Города — пока только Астана' })
  cities() {
    return this.venues.cities();
  }

  @Get('tags')
  @ApiOperation({
    summary: 'Справочник тегов',
    description: 'Кухня, удобства и атмосфера — из них собираются фильтры поиска.',
  })
  tags() {
    return this.venues.tags();
  }

  @Get('venues')
  @ApiOperation({
    summary: 'Каталог и поиск — экраны 04 и 05',
    description:
      'Считает свободные столы на запрошенный слот. `freeTables` учитывает и занятость, ' +
      'и вместимость: стол на двоих не попадёт в выдачу при `guests=4`.',
  })
  @ApiOkResponse({ type: VenueListResponse })
  list(@Query() q: VenueListQueryDto) {
    return this.venues.list(q);
  }

  @Get('venues/:slug')
  @ApiOperation({
    summary: 'Карточка заведения — экран 06',
    description: 'В `halls[]` лежат id залов — их скармливать в /halls/{id}/plan.',
  })
  @ApiParam({ name: 'slug', example: 'bahandi' })
  @ApiNotFoundResponse({ description: 'Заведение не найдено' })
  @UseGuards(OptionalJwtGuard)
  @ApiBearerAuth('access-token')
  detail(
    @Param('slug') slug: string,
    @Query() q: SlotQueryDto,
    @Req() req: { user?: { id: string } },
  ) {
    // Signed in adds `isFavorite`; guests get the same card without it.
    return this.venues.detail(slug, q, req.user?.id);
  }

  @Get('halls/:id/plan')
  @ApiOperation({
    summary: 'План зала — экран 07',
    description:
      'Геометрия зала и состояние каждого стола на слот. Координаты в системе ' +
      'зала (`hall.width` × `hall.height`, у Bahandi 345 × 486) — фронт рисует один в один.',
  })
  @ApiParam({ name: 'id', description: 'id зала из /venues/{slug}' })
  @ApiOkResponse({ type: HallPlanResponse })
  @ApiNotFoundResponse({ description: 'Зал не найден' })
  plan(@Param('id') id: string, @Query() q: SlotQueryDto) {
    return this.venues.plan(id, q);
  }
}
