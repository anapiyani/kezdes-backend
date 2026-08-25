import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { ReviewsService } from './reviews.service';
import { CreateReviewDto } from './dto';
import { CurrentUser, JwtAuthGuard } from '../auth/jwt-auth.guard';

@ApiTags('Отзывы')
@Controller('venues')
export class ReviewsController {
  constructor(private reviews: ReviewsService) {}

  @Get(':slug/reviews')
  @ApiOperation({
    summary: 'Отзывы заведения',
    description: 'Плюс разбивка по звёздам для полосок 5→1.',
  })
  @ApiParam({ name: 'slug', example: 'bahandi' })
  list(@Param('slug') slug: string) {
    return this.reviews.list(slug);
  }

  @Post(':slug/reviews')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({
    summary: 'Оставить или изменить отзыв',
    description: 'Один отзыв на гостя: повторный запрос редактирует прежний.',
  })
  create(
    @CurrentUser() u: { id: string },
    @Param('slug') slug: string,
    @Body() dto: CreateReviewDto,
  ) {
    return this.reviews.upsert(u.id, slug, dto.rating, dto.text);
  }
}
