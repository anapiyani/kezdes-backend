import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ReviewsService {
  constructor(private prisma: PrismaService) {}

  async list(slug: string) {
    const venue = await this.prisma.venue.findUnique({
      where: { slug },
      select: { id: true, rating: true, reviewCount: true },
    });
    if (!venue) throw new NotFoundException('Заведение не найдено');

    const reviews = await this.prisma.review.findMany({
      where: { venueId: venue.id },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    // Histogram powers the 5→1 bars on the reviews tab.
    const breakdown = [5, 4, 3, 2, 1].map((stars) => ({
      stars,
      count: reviews.filter((r) => r.rating === stars).length,
    }));

    return {
      rating: venue.rating,
      reviewCount: venue.reviewCount,
      breakdown,
      items: reviews.map((r) => ({
        id: r.id,
        rating: r.rating,
        text: r.text,
        createdAt: r.createdAt,
        authorName: r.user.name ?? 'Гость',
        /// Initials for the avatar circle.
        authorInitials: (r.user.name ?? 'Г')
          .split(' ')
          .slice(0, 2)
          .map((w) => w[0]?.toUpperCase() ?? '')
          .join(''),
      })),
    };
  }

  /**
   * One review per guest per venue — a second POST edits the first.
   * The venue's average is recomputed from real reviews only; the seeded
   * `reviewCount` stays as the historical number shown on the card.
   */
  async upsert(userId: string, slug: string, rating: number, text?: string) {
    if (rating < 1 || rating > 5) {
      throw new BadRequestException('Оценка от 1 до 5');
    }
    const venue = await this.prisma.venue.findUnique({ where: { slug } });
    if (!venue) throw new NotFoundException('Заведение не найдено');

    const review = await this.prisma.review.upsert({
      where: { userId_venueId: { userId, venueId: venue.id } },
      update: { rating, text },
      create: { userId, venueId: venue.id, rating, text },
    });

    const agg = await this.prisma.review.aggregate({
      where: { venueId: venue.id },
      _avg: { rating: true },
      _count: true,
    });
    if (agg._count > 0 && agg._avg.rating != null) {
      await this.prisma.venue.update({
        where: { id: venue.id },
        data: { rating: Math.round(agg._avg.rating * 10) / 10 },
      });
    }
    return review;
  }
}
