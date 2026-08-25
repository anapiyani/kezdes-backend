import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { MapsService } from './maps.service';
import {
  GeocodeQueryDto,
  GeocodeResultDto,
  MapConfigResponse,
  ReverseQueryDto,
  RouteQueryDto,
} from './dto';
import { AdminGuard } from '../common/admin.guard';

@ApiTags('Карты')
@Controller('maps')
export class MapsController {
  constructor(private maps: MapsService) {}

  @Get('config')
  @ApiOperation({
    summary: 'Настройки карты для клиента',
    description:
      'Тайлы — OpenFreeMap: без ключа, без лимитов, коммерческое использование ' +
      'разрешено. Клиент рисует их через MapLibre и не хардкодит URL стиля.',
  })
  @ApiOkResponse({ type: MapConfigResponse })
  config() {
    return this.maps.config();
  }

  @Get('route')
  @ApiOperation({
    summary: 'Маршрут от гостя до заведения',
    description:
      'Apple Maps НЕ строит маршруты в Казахстане — MKDirections отвечает ' +
      '«Directions Not Available». Поэтому карта остаётся MapKit, а маршрут ' +
      'считает OSRM по данным OpenStreetMap. Возвращаем готовую линию из ' +
      '[lat, lng], расстояние, время и шаги по-русски.\n\n' +
      '⚠️ По умолчанию используется публичный демо-сервер OSRM: он только ' +
      'для разработки и умеет лишь автомобильный профиль. Пешее время мы ' +
      'считаем сами и помечаем `durationEstimated: true`. Для прода — свой ' +
      'OSRM с пешим профилем через ROUTER_URL.',
  })
  route(@Query() q: RouteQueryDto) {
    return this.maps.route(
      { lat: q.fromLat, lng: q.fromLng },
      { lat: q.toLat, lng: q.toLng },
      q.mode ?? 'walking',
    );
  }

  @Get('geocode')
  @UseGuards(AdminGuard)
  @ApiHeader({ name: 'x-admin-token', required: true })
  @ApiOperation({
    summary: '⚠️ Адрес → координаты. Только для подключения заведения.',
    description:
      'Публичный Nominatim: не больше 1 запроса в секунду, массово лить нельзя. ' +
      'Политика: https://operations.osmfoundation.org/policies/nominatim/ — ' +
      'дёргать один раз при заведении места, результат сохранять в Venue.lat/lng. ' +
      'В пользовательских запросах не использовать никогда.',
  })
  @ApiOkResponse({ type: [GeocodeResultDto] })
  @ApiUnauthorizedResponse({ description: 'Нет или неверный x-admin-token' })
  geocode(@Query() q: GeocodeQueryDto) {
    return this.maps.geocode(q.q, q.city);
  }

  @Get('reverse')
  @UseGuards(AdminGuard)
  @ApiHeader({ name: 'x-admin-token', required: true })
  @ApiOperation({
    summary: '⚠️ Координаты → адрес. Только для подключения заведения.',
    description: 'Те же ограничения Nominatim, что и у /geocode.',
  })
  @ApiOkResponse({ type: GeocodeResultDto })
  reverse(@Query() q: ReverseQueryDto) {
    return this.maps.reverse(q.lat, q.lng);
  }
}
