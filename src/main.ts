import { join } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Демо-клиент: телефон + кабинет заведения на живом API.
  app.useStaticAssets(join(__dirname, '..', 'public'));

  app.setGlobalPrefix('api');
  app.enableCors({ origin: true, credentials: true });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('Kezdes API')
    .setDescription(
      [
        'Бронирование конкретного столика по плану зала.',
        '',
        '**Как попробовать целиком:**',
        '1. `POST /auth/request-code` — код придёт прямо в ответе полем `devCode` (в деве он всегда `0000`).',
        '2. `POST /auth/verify` — забрать `accessToken`, нажать **Authorize** сверху и вставить его.',
        '3. `GET /venues` — каталог. Взять `slug`.',
        '4. `GET /venues/{slug}` — карточка, взять `halls[0].id`.',
        '5. `GET /halls/{id}/plan` — план зала, взять `id` свободного стола.',
        '6. `POST /bookings` — бронь уходит в `PENDING`.',
        '7. `POST /bookings/{id}/confirm` — за администратора заведения.',
        '',
        'Время везде локальное казахстанское (UTC+5), в базе — UTC.',
      ].join('\n'),
    )
    .setVersion('0.1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'access-token',
    )
    .addTag('Авторизация', 'Экраны 02, 03 и профиль')
    .addTag('Заведения', 'Экраны 04, 05, 06 и план зала 07')
    .addTag('Брони', 'Экраны 08–12')
    .addTag('Кабинет заведения', 'Заглушки без авторизации — закрыть до прода')
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document, {
    jsonDocumentUrl: 'docs/json',
    swaggerOptions: { persistAuthorization: true, tagsSorter: 'alpha' },
    customSiteTitle: 'Kezdes API',
  });

  // Хостинги проверяют живость по HTTP и убивают контейнер, если он молчит.
  app.getHttpAdapter().get('/health', (_req: unknown, res: any) =>
    res.json({ ok: true, uptime: Math.round(process.uptime()) }),
  );

  const port = Number(process.env.PORT ?? 3000);
  // 0.0.0.0, а не localhost: внутри контейнера localhost — это сам контейнер,
  // и снаружи до него никто не достучится.
  await app.listen(port, '0.0.0.0');
  const log = new Logger('Kezdes');
  log.log(`Демо    http://localhost:${port}/`);
  log.log(`API     http://localhost:${port}/api`);
  log.log(`Swagger http://localhost:${port}/docs`);
}

bootstrap();
