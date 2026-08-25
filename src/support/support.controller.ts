import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SupportService } from './support.service';
import { SupportRequestDto } from '../me/dto';
import { CurrentUser, JwtAuthGuard } from '../auth/jwt-auth.guard';

@ApiTags('Помощь')
@Controller('support')
export class SupportController {
  constructor(private support: SupportService) {}

  @Get('faq')
  @ApiOperation({ summary: 'Частые вопросы — экран «Помощь»' })
  faq(@Query('topic') topic?: string) {
    return this.support.faq(topic);
  }

  @Post('requests')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Написать в поддержку' })
  create(@CurrentUser() u: { id: string }, @Body() dto: SupportRequestDto) {
    return this.support.createRequest(u.id, dto);
  }

  @Get('requests')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('access-token')
  @ApiOperation({ summary: 'Мои обращения' })
  mine(@CurrentUser() u: { id: string }) {
    return this.support.myRequests(u.id);
  }
}
