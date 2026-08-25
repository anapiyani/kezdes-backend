import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SupportRequestDto } from '../me/dto';

@Injectable()
export class SupportService {
  constructor(private prisma: PrismaService) {}

  async faq(topic?: string) {
    const items = await this.prisma.faqEntry.findMany({
      where: { isActive: true, ...(topic ? { topic } : {}) },
      orderBy: [{ topic: 'asc' }, { sortOrder: 'asc' }],
    });
    const topics = [...new Set(items.map((i) => i.topic))];
    return { topics, items };
  }

  async createRequest(userId: string, dto: SupportRequestDto) {
    return this.prisma.supportRequest.create({ data: { ...dto, userId } });
  }

  async myRequests(userId: string) {
    return this.prisma.supportRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }
}
