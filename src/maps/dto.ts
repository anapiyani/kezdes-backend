import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, IsString, Max, MinLength, Min } from 'class-validator';

export class GeocodeQueryDto {
  @ApiProperty({ example: 'проспект Мангилик Ел 20' })
  @IsString()
  @MinLength(3)
  q: string;

  @ApiPropertyOptional({ example: 'Астана', default: 'Астана' })
  @IsOptional()
  @IsString()
  city?: string;
}

export class ReverseQueryDto {
  @ApiProperty({ example: 51.1284 })
  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat: number;

  @ApiProperty({ example: 71.4306 })
  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng: number;
}

export class MapConfigResponse {
  @ApiProperty({ example: 'openfreemap' })
  provider: string;

  @ApiProperty({ example: false, description: 'Ключ не нужен — в этом весь смысл' })
  requiresApiKey: boolean;

  @ApiProperty({
    example: {
      liberty: 'https://tiles.openfreemap.org/styles/liberty',
      positron: 'https://tiles.openfreemap.org/styles/positron',
      bright: 'https://tiles.openfreemap.org/styles/bright',
      dark: 'https://tiles.openfreemap.org/styles/dark',
      fiord: 'https://tiles.openfreemap.org/styles/fiord',
    },
  })
  styles: Record<string, string>;

  @ApiProperty({ example: 'https://tiles.openfreemap.org/styles/liberty' })
  defaultStyle: string;

  @ApiProperty({
    example: 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap',
    description: 'Показывать обязательно. MapLibre подставляет сам.',
  })
  attribution: string;

  @ApiProperty({ example: { lat: 51.1284, lng: 71.4306, zoom: 12 } })
  defaultCenter: { lat: number; lng: number; zoom: number };

  @ApiProperty({
    example: { flutter: 'maplibre_gl', web: 'maplibre-gl', ios: 'MapLibre' },
    description: 'Чем это рисовать на клиенте',
  })
  sdk: Record<string, string>;
}

export class GeocodeResultDto {
  @ApiProperty({ example: 'Мангилик Ел, Астана, Казахстан' }) displayName: string;
  @ApiProperty({ example: 51.0898 }) lat: number;
  @ApiProperty({ example: 71.4176 }) lng: number;
  @ApiProperty({ nullable: true, example: 'проспект Мангилик Ел' }) street: string | null;
  @ApiProperty({ nullable: true, example: '20' }) building: string | null;
  @ApiProperty({ nullable: true, example: 'Есильский район' }) district: string | null;
  @ApiProperty({ nullable: true, example: 'Астана' }) city: string | null;
  @ApiProperty({ nullable: true, example: 'way' }) osmType: string | null;
  @ApiProperty({ nullable: true, example: '123456789' }) osmId: string | null;
}

export class RouteQueryDto {
  @ApiProperty({ example: 51.1240 })
  @Transform(({ value }) => Number(value)) @IsNumber() @Min(-90) @Max(90)
  fromLat: number;

  @ApiProperty({ example: 71.4290 })
  @Transform(({ value }) => Number(value)) @IsNumber() @Min(-180) @Max(180)
  fromLng: number;

  @ApiProperty({ example: 51.1279 })
  @Transform(({ value }) => Number(value)) @IsNumber() @Min(-90) @Max(90)
  toLat: number;

  @ApiProperty({ example: 71.4223 })
  @Transform(({ value }) => Number(value)) @IsNumber() @Min(-180) @Max(180)
  toLng: number;

  @ApiPropertyOptional({ enum: ['walking', 'driving'], default: 'walking' })
  @IsOptional()
  @IsIn(['walking', 'driving'])
  mode?: 'walking' | 'driving';
}
