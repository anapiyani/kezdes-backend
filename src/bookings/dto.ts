import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  Max,
} from 'class-validator';
import { BookingStatus, DepositStatus } from '@prisma/client';

export class CreateBookingDto {
  @ApiPropertyOptional({
    description:
      'Удержание, полученное в POST /holds. Своё удержание не мешает брони, ' +
      'чужое — блокирует.',
  })
  @IsOptional()
  @IsString()
  holdId?: string;

  @ApiProperty({ description: 'id стола из /halls/{id}/plan' })
  @IsString()
  tableId: string;

  @ApiProperty({ example: '2026-08-17' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Дата в формате YYYY-MM-DD' })
  date: string;

  @ApiProperty({ example: '20:00', description: 'Бронь на 2 часа от этого времени' })
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'Время в формате HH:mm' })
  time: string;

  @ApiProperty({ example: 2, minimum: 1, maximum: 20 })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(20)
  guests: number;

  @ApiPropertyOptional({ example: 'День рождения, нужен детский стул' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  comment?: string;
}

export class RepeatBookingDto {
  @ApiProperty({ example: '2026-08-22' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Дата в формате YYYY-MM-DD' })
  date: string;

  @ApiProperty({ example: '20:00' })
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'Время в формате HH:mm' })
  time: string;
}

export class RejectBookingDto {
  @ApiPropertyOptional({
    example: 'В это время зал занят под банкет',
    description: 'Гость увидит причину',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

// --- ответы, только для документации ---

export class BookingResponse {
  @ApiProperty() id: string;
  @ApiProperty({ example: 'KZ-4821', description: 'Показывают на входе' })
  code: string;
  @ApiProperty({ example: 2 }) guests: number;
  @ApiProperty({ example: '2026-08-17T15:00:00.000Z', description: 'UTC' })
  startsAt: string;
  @ApiProperty({ example: '2026-08-17T17:00:00.000Z' }) endsAt: string;
  @ApiProperty({ enum: BookingStatus, example: 'PENDING' })
  status: BookingStatus;
  @ApiProperty({ example: 3000 }) deposit: number;
  @ApiProperty({ enum: DepositStatus, example: 'HELD' })
  depositStatus: DepositStatus;
  @ApiProperty({ nullable: true }) comment: string | null;
  @ApiProperty({ nullable: true, description: 'Причина отказа заведения' })
  rejectReason: string | null;
  @ApiProperty({
    example: { id: 'cmsw…', slug: 'bahandi', name: 'Bahandi', address: 'ул. Достык 5', photoKey: 'rest' },
  })
  venue: Record<string, unknown>;
  @ApiProperty({
    example: {
      id: 'cmsw…',
      number: 6,
      feature: 'у окна · диван',
      isVip: false,
      maxGuests: 6,
      hall: { id: 'cmsw…', name: 'Основной зал' },
    },
  })
  table: Record<string, unknown>;
}

export class MyBookingsResponse {
  @ApiProperty({
    type: [BookingResponse],
    description: 'PENDING и CONFIRMED, у которых ещё не прошло время',
  })
  active: BookingResponse[];

  @ApiProperty({ type: [BookingResponse] })
  past: BookingResponse[];
}
