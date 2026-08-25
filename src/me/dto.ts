import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateSettingsDto {
  @ApiPropertyOptional({ enum: ['ru', 'kk', 'en'] })
  @IsOptional()
  @IsIn(['ru', 'kk', 'en'])
  language?: string;

  @ApiPropertyOptional({ example: 'astana', description: 'slug города' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({ description: 'Подтверждения и отказы по броням' })
  @IsOptional()
  @IsBoolean()
  notifyBookingUpdates?: boolean;

  @ApiPropertyOptional({ description: 'Напоминание за пару часов до брони' })
  @IsOptional()
  @IsBoolean()
  notifyReminders?: boolean;

  @ApiPropertyOptional({ description: 'Освободился отслеживаемый стол' })
  @IsOptional()
  @IsBoolean()
  notifyTableFreed?: boolean;

  @ApiPropertyOptional({ description: 'Акции и подборки' })
  @IsOptional()
  @IsBoolean()
  notifyPromos?: boolean;
}

/**
 * Карта добавляется ТОЛЬКО через виджет эквайера.
 * Сюда приходит уже готовый токен и маска — номер карты наш API не принимает.
 */
export class AddPaymentMethodDto {
  @ApiProperty({ example: 'kaspi', enum: ['kaspi', 'halyk', 'freedom', 'applepay'] })
  @IsIn(['kaspi', 'halyk', 'freedom', 'applepay'])
  provider: string;

  @ApiProperty({ example: 'visa', required: false })
  @IsOptional()
  @IsString()
  brand?: string;

  @ApiProperty({ example: '4417', description: 'Последние 4 цифры, для показа' })
  @IsString()
  @Matches(/^\d{4}$/, { message: 'Ровно 4 цифры' })
  last4: string;

  @ApiPropertyOptional({ example: 12, minimum: 1, maximum: 12 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(12)
  expMonth?: number;

  @ApiPropertyOptional({ example: 2029 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(2024)
  @Max(2099)
  expYear?: number;

  @ApiProperty({
    example: 'tok_live_9f2a…',
    description: 'Непрозрачный токен от эквайера. Номер карты сюда слать нельзя.',
  })
  @IsString()
  @MinLength(8)
  token: string;
}

export class WatchTableDto {
  @ApiProperty({ example: '2026-08-20' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date: string;

  @ApiProperty({ example: '20:00' })
  @IsString()
  @Matches(/^\d{2}:\d{2}$/)
  time: string;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(20)
  guests?: number;
}

export class SupportRequestDto {
  @ApiProperty({ example: 'Не пришёл код' })
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  subject: string;

  @ApiProperty({ example: 'Жду 10 минут, SMS не приходит на +7 701…' })
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  message: string;
}
