import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { MenuService } from './menu.service';

@ApiTags('Меню')
@Controller('venues')
export class MenuController {
  constructor(private menu: MenuService) {}

  @Get(':slug/menu')
  @ApiOperation({
    summary: 'Меню заведения — вкладка «Меню» на экране 06',
    description: 'Только активные разделы и доступные позиции.',
  })
  @ApiParam({ name: 'slug', example: 'bahandi' })
  menuOf(@Param('slug') slug: string) {
    return this.menu.publicMenu(slug);
  }
}
