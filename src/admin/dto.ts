import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { TableShape, TableStatus, ZoneKind } from '@prisma/client';

// --- залы ----------------------------------------------------------------

export class CreateHallDto {
  @ApiProperty({ example: 'Второй этаж' })
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name: string;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  floor?: number;

  @ApiPropertyOptional({ example: 345, description: 'Ширина системы координат зала' })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(50)
  width?: number;

  @ApiPropertyOptional({ example: 486 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(50)
  height?: number;
}

export class UpdateHallDto extends CreateHallDto {
  @ApiPropertyOptional({
    description:
      'Внутренность <svg>: стены, колонны, всё нарисованное от руки. ' +
      'Столы и зоны сюда не кладём — они структурные и кликабельные.',
    example: '<path d="M0 0 L345 0" stroke="#ccc" stroke-width="3"/>',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200000)
  backgroundSvg?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  declare name: string;
}

// --- элементы плана ------------------------------------------------------

export class LayoutZoneDto {
  @ApiPropertyOptional({ description: 'Есть — обновляем, нет — создаём' })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiProperty({ enum: ZoneKind })
  @IsEnum(ZoneKind)
  kind: ZoneKind;

  @ApiProperty({ example: 'Бар' })
  @IsString()
  @MaxLength(40)
  label: string;

  @ApiProperty({ example: 14 }) @IsNumber() x: number;
  @ApiProperty({ example: 14 }) @IsNumber() y: number;
  @ApiProperty({ example: 118 }) @IsNumber() width: number;
  @ApiProperty({ example: 26 }) @IsNumber() height: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsNumber()
  rotation?: number;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class LayoutTableDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  id?: string;

  @ApiProperty({ example: 6 })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  number: number;

  @ApiProperty({ enum: TableShape })
  @IsEnum(TableShape)
  shape: TableShape;

  @ApiProperty({ example: 178 }) @IsNumber() x: number;
  @ApiProperty({ example: 196 }) @IsNumber() y: number;

  @ApiPropertyOptional({ example: 92 })
  @IsOptional() @IsNumber() width?: number;

  @ApiPropertyOptional({ example: 50 })
  @IsOptional() @IsNumber() height?: number;

  @ApiPropertyOptional({ example: 0, description: 'Поворот в градусах' })
  @IsOptional() @IsNumber() rotation?: number;

  @ApiPropertyOptional({ example: 6, description: 'Сколько стульев рисовать' })
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(0) seats?: number;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(1) minGuests?: number;

  @ApiProperty({ example: 6 })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  maxGuests: number;

  @ApiProperty({ example: 'у окна · диван' })
  @IsString()
  @MaxLength(60)
  feature: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional() @IsBoolean() isVip?: boolean;

  @ApiPropertyOptional({ example: 5000, description: 'Свой депозит; null — берём из заведения' })
  @IsOptional() @Transform(({ value }) => (value === null ? null : Number(value))) @IsInt() deposit?: number | null;

  @ApiPropertyOptional({ enum: TableStatus })
  @IsOptional() @IsEnum(TableStatus) status?: TableStatus;
}

/**
 * Редактор сохраняет весь холст целиком: что прислали — то и есть план.
 * Пропавшие элементы удаляются, но столы с будущими бронями удалить нельзя.
 */
export class SaveLayoutDto {
  @ApiPropertyOptional({ description: 'Фон: стены и прочая графика' })
  @IsOptional()
  @IsString()
  @MaxLength(200000)
  backgroundSvg?: string;

  @ApiPropertyOptional({ example: 345 })
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(50) width?: number;

  @ApiPropertyOptional({ example: 486 })
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() @Min(50) height?: number;

  @ApiProperty({ type: [LayoutZoneDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LayoutZoneDto)
  zones: LayoutZoneDto[];

  @ApiProperty({ type: [LayoutTableDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LayoutTableDto)
  tables: LayoutTableDto[];
}

export class TableStatusDto {
  @ApiProperty({ enum: TableStatus, example: 'CLOSED' })
  @IsEnum(TableStatus)
  status: TableStatus;
}

// --- меню ----------------------------------------------------------------

export class MenuCategoryDto {
  @ApiProperty({ example: 'Горячее' })
  @IsString() @MinLength(2) @MaxLength(60) name: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() sortOrder?: number;

  @ApiPropertyOptional({ example: true })
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class MenuItemDto {
  @ApiProperty({ example: 'Бешбармак' })
  @IsString() @MinLength(2) @MaxLength(120) name: string;

  @ApiPropertyOptional({ example: 'Конина, домашняя лапша, сорпа' })
  @IsOptional() @IsString() @MaxLength(500) description?: string;

  @ApiProperty({ example: 5900, description: 'Цена в тенге, целыми' })
  @Transform(({ value }) => Number(value))
  @IsInt() @Min(0) price: number;

  @ApiPropertyOptional({ example: '450 г' })
  @IsOptional() @IsString() @MaxLength(30) portion?: string;

  @ApiPropertyOptional({ example: ['халяль', 'хит'] })
  @IsOptional() @IsArray() @IsString({ each: true }) marks?: string[];

  @ApiPropertyOptional()
  @IsOptional() @IsString() photoUrl?: string;

  @ApiPropertyOptional({ example: 'food' })
  @IsOptional() @IsString() illustrationKey?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional() @IsBoolean() isAvailable?: boolean;

  @ApiPropertyOptional({ example: 0 })
  @IsOptional() @Transform(({ value }) => Number(value)) @IsInt() sortOrder?: number;

  @ApiPropertyOptional({ description: 'Обязателен при создании позиции' })
  @IsOptional() @IsString() categoryId?: string;
}

// --- брони ---------------------------------------------------------------

export class AdminBookingsQueryDto {
  @ApiPropertyOptional({ example: '2026-08-20', description: 'По умолчанию сегодня' })
  @IsOptional() @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;

  @ApiPropertyOptional({ example: 'PENDING' })
  @IsOptional() @IsString() status?: string;
}

export class RejectDto {
  @ApiPropertyOptional({ example: 'В это время зал занят под банкет' })
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

export class MoveBookingDto {
  @ApiProperty({ description: 'Куда пересаживаем' })
  @IsString() tableId: string;
}
