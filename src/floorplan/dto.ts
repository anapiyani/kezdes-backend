import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray, IsBoolean, IsInt, IsISO8601, IsNotEmpty, IsObject, IsOptional,
  IsString, Matches, Max, Min, MinLength,
} from 'class-validator';

export class SaveDraftDto {
  @ApiProperty({ example: 7, description: 'Ревизия, которую читал редактор' })
  @IsInt()
  revision: number;

  @ApiProperty({
    description: 'Холст целиком. Формат — docs/floorplan-format.md',
    example: { schemaVersion: 1, width: 345, height: 486, objects: [] },
  })
  @IsObject()
  canvas: Record<string, unknown>;
}

export class ValidateDto {
  @ApiPropertyOptional({ description: 'Проверить этот холст. Пусто — проверяем сохранённый черновик' })
  @IsOptional()
  @IsObject()
  canvas?: Record<string, unknown>;
}

export class PublishDto {
  @ApiPropertyOptional({ example: 'Добавили террасу на 6 столов' })
  @IsOptional()
  @IsString()
  comment?: string;
}

export class ImportPlanDto {
  @ApiProperty({ description: 'Содержимое экспортированного файла' })
  @IsObject()
  canvas: Record<string, unknown>;
}

export class CombinationDto {
  @ApiPropertyOptional({ description: 'Пусто — создаём новую' })
  @IsOptional() @IsString()
  id?: string;

  @ApiProperty({ example: 'Банкет 12–14' })
  @IsString() @MinLength(2)
  name: string;

  @ApiProperty({ example: ['ckt...', 'ckt...'], description: 'Минимум два стола' })
  @IsArray() @IsString({ each: true })
  tableIds: string[];

  @ApiProperty({ example: 6 })
  @IsInt() @Min(1) @Max(200)
  minGuests: number;

  @ApiProperty({ example: 12 })
  @IsInt() @Min(1) @Max(200)
  maxGuests: number;

  @ApiPropertyOptional({ example: 15, description: 'Минут на то, чтобы сдвинуть столы' })
  @IsOptional() @IsInt() @Min(0) @Max(240)
  prepMinutes?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional() @IsBoolean()
  onlineBookable?: boolean;

  @ApiPropertyOptional({ default: true })
  @IsOptional() @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ example: 20000 })
  @IsOptional() @IsInt() @Min(0)
  deposit?: number;
}

export class TableBlockDto {
  @ApiProperty()
  @IsString() @IsNotEmpty()
  tableId: string;

  @ApiProperty({ example: '2026-08-26T14:00:00+05:00' })
  @IsISO8601()
  startsAt: string;

  @ApiProperty({ example: '2026-08-26T23:00:00+05:00' })
  @IsISO8601()
  endsAt: string;

  @ApiProperty({ example: 'Свадьба, зал занят целиком' })
  @IsString() @MinLength(3)
  reason: string;
}

export class CreateHoldDto {
  @ApiPropertyOptional({ description: 'Стол. Либо он, либо combinationId' })
  @IsOptional() @IsString()
  tableId?: string;

  @ApiPropertyOptional({ description: 'Сборка столов' })
  @IsOptional() @IsString()
  combinationId?: string;

  @ApiProperty({ example: '2026-08-26' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Дата в формате ГГГГ-ММ-ДД' })
  date: string;

  @ApiProperty({ example: '19:00' })
  @Matches(/^\d{2}:\d{2}$/, { message: 'Время в формате ЧЧ:ММ' })
  time: string;

  @ApiProperty({ example: 2 })
  @Type(() => Number) @IsInt() @Min(1) @Max(50)
  guests: number;

  @ApiPropertyOptional({ example: 120 })
  @IsOptional() @Type(() => Number) @IsInt() @Min(30) @Max(600)
  durationMinutes?: number;

  @ApiPropertyOptional({
    description: 'Повтор с тем же ключом вернёт то же удержание, а не создаст второе',
  })
  @IsOptional() @IsString()
  idempotencyKey?: string;

  @ApiPropertyOptional({ description: 'Для гостя без входа' })
  @IsOptional() @IsString()
  sessionKey?: string;
}
