import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { MeService } from './me.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AddPaymentMethodDto, UpdateSettingsDto, WatchTableDto } from './dto';
import { CurrentUser, JwtAuthGuard } from '../auth/jwt-auth.guard';

type U = { id: string };

@ApiTags('Профиль')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('me')
export class MeController {
  constructor(
    private me: MeService,
    private notifications: NotificationsService,
  ) {}

  @Get('summary')
  @ApiOperation({ summary: 'Цифры для экрана профиля: брони, избранное, непрочитанные' })
  summary(@CurrentUser() u: U) {
    return this.me.summary(u.id);
  }

  @Get('settings')
  @ApiOperation({ summary: 'Настройки: язык, город, уведомления' })
  settings(@CurrentUser() u: U) {
    return this.me.settings(u.id);
  }

  @Patch('settings')
  @ApiOperation({ summary: 'Изменить настройки' })
  updateSettings(@CurrentUser() u: U, @Body() dto: UpdateSettingsDto) {
    return this.me.updateSettings(u.id, dto);
  }

  // --- избранное ---------------------------------------------------------

  @Get('favorites/venues')
  @ApiOperation({ summary: 'Любимые заведения' })
  favoriteVenues(@CurrentUser() u: U) {
    return this.me.favoriteVenues(u.id);
  }

  @Post('favorites/venues/:slug')
  @ApiOperation({ summary: 'Добавить заведение в любимые' })
  addFavoriteVenue(@CurrentUser() u: U, @Param('slug') slug: string) {
    return this.me.addFavoriteVenue(u.id, slug);
  }

  @Delete('favorites/venues/:slug')
  @ApiOperation({ summary: 'Убрать из любимых' })
  removeFavoriteVenue(@CurrentUser() u: U, @Param('slug') slug: string) {
    return this.me.removeFavoriteVenue(u.id, slug);
  }

  @Get('favorites/tables')
  @ApiOperation({
    summary: 'Любимые столы',
    description: 'Главная фишка: гость возвращается не в заведение, а за свой стол.',
  })
  favoriteTables(@CurrentUser() u: U) {
    return this.me.favoriteTables(u.id);
  }

  @Post('favorites/tables/:tableId')
  @ApiOperation({ summary: 'Добавить стол в любимые' })
  addFavoriteTable(@CurrentUser() u: U, @Param('tableId') tableId: string) {
    return this.me.addFavoriteTable(u.id, tableId);
  }

  @Delete('favorites/tables/:tableId')
  @ApiOperation({ summary: 'Убрать стол из любимых' })
  removeFavoriteTable(@CurrentUser() u: U, @Param('tableId') tableId: string) {
    return this.me.removeFavoriteTable(u.id, tableId);
  }

  // --- слежение за столом ------------------------------------------------

  @Post('watches/:tableId')
  @ApiOperation({
    summary: 'Сообщить, если стол освободится',
    description:
      'Гость хочет конкретный стол, а он занят. Подписываемся — когда бронь ' +
      'отменят или отклонят, придёт уведомление.',
  })
  watch(
    @CurrentUser() u: U,
    @Param('tableId') tableId: string,
    @Body() dto: WatchTableDto,
  ) {
    return this.me.watchTable(u.id, tableId, dto);
  }

  @Get('watches')
  @ApiOperation({ summary: 'За какими столами слежу' })
  watches(@CurrentUser() u: U) {
    return this.me.myWatches(u.id);
  }

  @Delete('watches/:id')
  @ApiOperation({ summary: 'Перестать следить' })
  unwatch(@CurrentUser() u: U, @Param('id') id: string) {
    return this.me.unwatch(u.id, id);
  }

  // --- уведомления -------------------------------------------------------

  @Get('notifications')
  @ApiOperation({ summary: 'Уведомления' })
  notificationsList(@CurrentUser() u: U, @Query('unread') unread?: string) {
    return this.notifications.list(u.id, unread === 'true');
  }

  @Post('notifications/read-all')
  @ApiOperation({ summary: 'Прочитать все' })
  readAll(@CurrentUser() u: U) {
    return this.notifications.markAllRead(u.id);
  }

  @Post('notifications/:id/read')
  @ApiOperation({ summary: 'Прочитать одно' })
  read(@CurrentUser() u: U, @Param('id') id: string) {
    return this.notifications.markRead(u.id, id);
  }

  // --- способы оплаты ----------------------------------------------------

  @Get('payment-methods')
  @ApiOperation({
    summary: 'Сохранённые карты',
    description: 'Только маска «•••• 4417». Токен эквайера наружу не отдаётся.',
  })
  paymentMethods(@CurrentUser() u: U) {
    return this.me.paymentMethods(u.id);
  }

  @Post('payment-methods')
  @ApiOperation({
    summary: 'Привязать карту',
    description:
      '⚠️ Номер карты сюда НЕ передаётся. Карту вводит виджет эквайера, ' +
      'он возвращает токен и маску — их и присылаем. Иначе это PCI DSS.',
  })
  addPaymentMethod(@CurrentUser() u: U, @Body() dto: AddPaymentMethodDto) {
    return this.me.addPaymentMethod(u.id, dto);
  }

  @Post('payment-methods/:id/default')
  @ApiOperation({ summary: 'Сделать картой по умолчанию' })
  setDefault(@CurrentUser() u: U, @Param('id') id: string) {
    return this.me.setDefaultPaymentMethod(u.id, id);
  }

  @Delete('payment-methods/:id')
  @ApiOperation({ summary: 'Удалить карту' })
  removePaymentMethod(@CurrentUser() u: U, @Param('id') id: string) {
    return this.me.removePaymentMethod(u.id, id);
  }
}
