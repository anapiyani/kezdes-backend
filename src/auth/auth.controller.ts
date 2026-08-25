import { Body, Controller, Get, Patch, Post, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import {
  RequestCodeDto,
  RequestCodeResponse,
  UpdateProfileDto,
  UserResponse,
  VerifyCodeDto,
  VerifyCodeResponse,
} from './dto';
import { CurrentUser, JwtAuthGuard } from './jwt-auth.guard';

@ApiTags('Авторизация')
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Post('request-code')
  @ApiOperation({
    summary: 'Запросить код — экран 02',
    description:
      'Пока SMS-шлюза нет, код возвращается прямо в ответе полем `devCode`. ' +
      'Имя пользователя здесь намеренно НЕ отдаётся: иначе перебором номеров ' +
      'можно выгрузить базу имён. Оно приходит только после verify.',
  })
  @ApiOkResponse({ type: RequestCodeResponse })
  requestCode(@Body() dto: RequestCodeDto) {
    return this.auth.requestCode(dto.phone);
  }

  @Post('verify')
  @ApiOperation({
    summary: 'Проверить код и войти — экран 03',
    description:
      'Возвращает токен и профиль. Если `needsProfile: true` — показать экран с именем.',
  })
  @ApiOkResponse({ type: VerifyCodeResponse })
  @ApiUnauthorizedResponse({ description: 'Код неверный, истёк или исчерпаны попытки' })
  verify(@Body() dto: VerifyCodeDto) {
    return this.auth.verifyCode(dto.phone, dto.code);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Мой профиль — экран 13' })
  @ApiOkResponse({ type: UserResponse })
  me(@CurrentUser() user: { id: string }) {
    return this.auth.me(user.id);
  }

  @Patch('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Сохранить имя — экран «Как тебя зовут»',
    description: 'Показывается после первого входа, когда needsProfile: true.',
  })
  @ApiOkResponse({ type: UserResponse })
  updateProfile(
    @CurrentUser() user: { id: string },
    @Body() dto: UpdateProfileDto,
  ) {
    return this.auth.updateProfile(user.id, dto.name);
  }
}
