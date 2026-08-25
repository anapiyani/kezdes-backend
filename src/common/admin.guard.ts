import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

/**
 * Простейшая защита операций онбординга по заголовку `x-admin-token`.
 *
 * Это не роли и не полноценная авторизация сотрудников заведения — заглушка
 * до появления кабинета. Но она нужна уже сейчас: за этими ручками стоит
 * публичный Nominatim с жёстким лимитом, и открывать их наружу нельзя.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const expected = process.env.ADMIN_TOKEN;
    if (!expected) {
      throw new UnauthorizedException('ADMIN_TOKEN не задан на сервере');
    }
    const got = ctx.switchToHttp().getRequest().headers['x-admin-token'];
    if (got !== expected) {
      throw new UnauthorizedException('Нужен заголовок x-admin-token');
    }
    return true;
  }
}
