import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { buildWindow, overlapWhere, suggestedSlot } from '../common/booking-window';
import { distanceKm, formatDistance, openState } from '../common/geo';

/**
 * «Мне нужен столик сегодня в 20:00 на двоих» — и получить список заведений,
 * где такой стол реально свободен. Это то, во что сервис должен превратиться:
 * агрегатор свободных мест, а не справочник заведений.
 */
@Injectable()
export class SearchService {
  constructor(private prisma: PrismaService) {}

  async freeTables(q: {
    date?: string;
    time?: string;
    guests?: number;
    city?: string;
    lat?: number;
    lng?: number;
    limit?: number;
  }) {
    const suggested = suggestedSlot();
    const date = q.date ?? suggested.date;
    const time = q.time ?? suggested.time;
    const guests = q.guests ?? 2;
    const { startsAt, endsAt } = buildWindow(date, time);

    // Все столы, куда компания влезает по вместимости.
    const tables = await this.prisma.table.findMany({
      where: {
        status: 'ACTIVE',
        minGuests: { lte: guests },
        maxGuests: { gte: guests },
        hall: {
          venue: {
            isPublished: true,
            ...(q.city ? { city: { slug: q.city } } : {}),
          },
        },
      },
      include: {
        hall: {
          include: {
            venue: {
              include: {
                city: true,
                workingHours: true,
                photos: {
                  where: { kind: { not: 'TABLE' } },
                  orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
                  take: 1,
                },
              },
            },
          },
        },
      },
    });

    // Один запрос на занятость вместо N по заведениям.
    const busyRows = await this.prisma.booking.findMany({
      where: {
        tableId: { in: tables.map((t) => t.id) },
        ...overlapWhere(startsAt, endsAt),
      },
      select: { tableId: true },
    });
    const busy = new Set(busyRows.map((b) => b.tableId));

    const byVenue = new Map<string, any>();
    for (const t of tables) {
      if (busy.has(t.id)) continue;
      const v = t.hall.venue;
      if (!byVenue.has(v.id)) {
        const geo =
          q.lat != null && q.lng != null
            ? (() => {
                const km = distanceKm(q.lat!, q.lng!, v.lat, v.lng);
                return {
                  distanceKm: Math.round(km * 100) / 100,
                  distanceLabel: formatDistance(km),
                };
              })()
            : { distanceKm: null, distanceLabel: null };

        byVenue.set(v.id, {
          venue: {
            id: v.id,
            slug: v.slug,
            name: v.name,
            category: v.category,
            district: v.district,
            address: v.address,
            rating: v.rating,
            avgCheck: v.avgCheck,
            priceLevel: v.priceLevel,
            deposit: v.deposit,
            photoKey: v.photoKey,
            coverPhoto: v.photos[0]
              ? { url: v.photos[0].url, illustrationKey: v.photos[0].illustrationKey }
              : null,
            lat: v.lat,
            lng: v.lng,
            ...geo,
            ...openState(v.workingHours),
          },
          freeTables: [] as any[],
        });
      }
      byVenue.get(v.id).freeTables.push({
        id: t.id,
        number: t.number,
        label: String(t.number).padStart(2, '0'),
        shape: t.shape,
        feature: t.feature,
        isVip: t.isVip,
        maxGuests: t.maxGuests,
        deposit: t.deposit ?? v.deposit,
        hallId: t.hall.id,
        hallName: t.hall.name,
      });
    }

    let items = [...byVenue.values()];
    // Открытые в это время — выше. Потом ближе, потом с большим выбором столов.
    items.sort((a, b) => {
      if (a.venue.isOpenNow !== b.venue.isOpenNow) return a.venue.isOpenNow ? -1 : 1;
      if (a.venue.distanceKm != null && b.venue.distanceKm != null) {
        return a.venue.distanceKm - b.venue.distanceKm;
      }
      return b.freeTables.length - a.freeTables.length;
    });

    for (const it of items) {
      it.freeTablesTotal = it.freeTables.length;
      it.freeTables = it.freeTables.sort((x: any, y: any) => x.number - y.number).slice(0, 6);
    }
    if (q.limit) items = items.slice(0, q.limit);

    return {
      slot: { date, time, guests },
      venuesFound: items.length,
      tablesFound: items.reduce((s, i) => s + i.freeTablesTotal, 0),
      items,
    };
  }
}
