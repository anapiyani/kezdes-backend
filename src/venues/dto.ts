import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { VenueCategory } from '@prisma/client';

/** Общие параметры брони: «когда и на скольких» — они же фильтр поиска. */
export class SlotQueryDto {
  @ApiPropertyOptional({
    example: '2026-08-17',
    description: 'YYYY-MM-DD. По умолчанию сегодня по Казахстану.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Дата в формате YYYY-MM-DD' })
  date?: string;

  @ApiPropertyOptional({
    example: '20:00',
    description: 'HH:mm, локальное время заведения. По умолчанию 20:00.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{2}:\d{2}$/, { message: 'Время в формате HH:mm' })
  time?: string;

  @ApiPropertyOptional({ example: 2, minimum: 1, maximum: 20, default: 2 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(20)
  guests?: number;

  @ApiPropertyOptional({
    example: 51.1605,
    description:
      'Где сейчас гость. Если передать вместе с lng — в ответе появится distanceKm.',
  })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional({ example: 71.4704 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;
}

export class VenueListQueryDto extends SlotQueryDto {
  @ApiPropertyOptional({ example: 'astana' })
  @IsOptional()
  @IsString()
  city?: string;

  @ApiPropertyOptional({
    example: 'bahandi',
    description: 'Free text: matches venue name, district or address.',
  })
  @IsOptional()
  @IsString()
  q?: string;

  @ApiPropertyOptional({
    enum: VenueCategory,
    description: 'Регистр не важен: lounge и LOUNGE — одно и то же',
  })
  @IsOptional()
  @Transform(({ value }) => String(value).toUpperCase())
  @IsString()
  category?: VenueCategory;

  @ApiPropertyOptional({
    example: true,
    description: 'Только заведения, где есть свободный стол в этот слот',
  })
  @IsOptional()
  @Transform(({ value }) => value === 'true' || value === true)
  onlyFree?: boolean;

  @ApiPropertyOptional({
    example: 'wifi,terrace',
    description: 'Слаги тегов через запятую: кухня, удобства, атмосфера',
  })
  @IsOptional()
  @IsString()
  tags?: string;

  @ApiPropertyOptional({ example: 3, minimum: 1, maximum: 4 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(4)
  maxPriceLevel?: number;

  @ApiPropertyOptional({
    enum: ['rating', 'distance', 'free'],
    description: 'distance работает только если переданы lat и lng',
  })
  @IsOptional()
  @IsIn(['rating', 'distance', 'free'])
  sort?: 'rating' | 'distance' | 'free';
}

// --- ответы, только для документации ---

export class SlotResponse {
  @ApiProperty({ example: '2026-08-17' }) date: string;
  @ApiProperty({ example: '20:00' }) time: string;
  @ApiProperty({ example: 2 }) guests: number;
}

export class VenueListItem {
  @ApiProperty() id: string;
  @ApiProperty({ example: 'bahandi' }) slug: string;
  @ApiProperty({ example: 'Bahandi' }) name: string;
  @ApiProperty({ enum: VenueCategory }) category: VenueCategory;
  @ApiProperty({ example: 'Есильский' }) district: string;
  @ApiProperty({ example: 'Астана' }) city: string;
  @ApiProperty({ example: 4.8 }) rating: number;
  @ApiProperty({ example: 214 }) reviewCount: number;
  @ApiProperty({ example: 12000, description: '«средний чек от», в тенге' })
  avgCheck: number;
  @ApiProperty({ example: 3000 }) deposit: number;
  @ApiProperty({
    example: 'rest',
    description: 'Ключ иллюстрации: rest | cafe | lounge | terrace | booth',
  })
  photoKey: string;
  @ApiProperty({ example: '12:00' }) openTime: string;
  @ApiProperty({ example: '02:00' }) closeTime: string;
  @ApiProperty({ example: 13 }) tablesTotal: number;
  @ApiProperty({ example: 10, description: 'Свободно в запрошенный слот' })
  freeTables: number;
}

export class VenueListResponse {
  @ApiProperty({ type: SlotResponse }) slot: SlotResponse;
  @ApiProperty({ example: 4 }) total: number;
  @ApiProperty({ type: [VenueListItem] }) items: VenueListItem[];
}

export class PlanZone {
  @ApiProperty({ example: 'BAR', enum: ['BAR', 'STAGE', 'TERRACE', 'ENTRANCE', 'WINDOWS'] })
  kind: string;
  @ApiProperty({ example: 'Бар' }) label: string;
  @ApiProperty({ example: 14 }) x: number;
  @ApiProperty({ example: 14 }) y: number;
  @ApiProperty({ example: 118 }) width: number;
  @ApiProperty({ example: 26 }) height: number;
}

export class PlanTable {
  @ApiProperty() id: string;
  @ApiProperty({ example: 6 }) number: number;
  @ApiProperty({ example: '06', description: 'Номер с ведущим нулём, как на макете' })
  label: string;
  @ApiProperty({ example: 'BOOTH', enum: ['ROUND', 'SQUARE', 'BOOTH'] })
  shape: string;
  @ApiProperty({ example: 178, description: 'Центр стола в координатах зала' })
  x: number;
  @ApiProperty({ example: 196 }) y: number;
  @ApiProperty({ example: 2 }) minGuests: number;
  @ApiProperty({ example: 6 }) maxGuests: number;
  @ApiProperty({ example: 'у окна · диван' }) feature: string;
  @ApiProperty({ example: false }) isVip: boolean;
  @ApiProperty({ example: 3000 }) deposit: number;
  @ApiProperty({
    example: 'free',
    enum: ['free', 'busy', 'vip'],
    description: 'Что рисует фронт',
  })
  state: string;
  @ApiProperty({ example: true, description: 'Компания влезает по вместимости' })
  fitsParty: boolean;
  @ApiProperty({ example: true, description: 'Свободен И влезает — стол кликабелен' })
  selectable: boolean;
}

export class HallPlanResponse {
  @ApiProperty({
    description: 'width и height — система координат, в которой заданы x/y столов и зон',
    example: {
      id: 'cmsw…',
      name: 'Основной зал',
      floor: 1,
      width: 345,
      height: 486,
      venue: { id: 'cmsw…', slug: 'bahandi', name: 'Bahandi' },
    },
  })
  hall: Record<string, unknown>;

  @ApiProperty({ type: SlotResponse }) slot: SlotResponse;
  @ApiProperty({ type: [PlanZone] }) zones: PlanZone[];
  @ApiProperty({ type: [PlanTable] }) tables: PlanTable[];
}
