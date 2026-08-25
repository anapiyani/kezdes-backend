import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { buildWindow, overlapWhere, suggestedSlot } from '../common/booking-window';
import { distanceKm, formatDistance, isOvernight, openState } from '../common/geo';
import { VenueListQueryDto, SlotQueryDto } from './dto';
import { AvailabilityService } from '../floorplan/availability.service';
import { VenueCategory } from '@prisma/client';

/** Слова, которыми человек называет категорию, → значения enum в базе. */
const CATEGORY_WORDS: Record<string, VenueCategory> = {
  ресторан: 'RESTAURANT',
  кафе: 'CAFE',
  лаунж: 'LOUNGE',
  бар: 'BAR',
  караоке: 'KARAOKE',
  restaurant: 'RESTAURANT',
  cafe: 'CAFE',
  lounge: 'LOUNGE',
  bar: 'BAR',
  karaoke: 'KARAOKE',
};


const DEFAULT_GUESTS = 2;

@Injectable()
export class VenuesService {
  constructor(
    private prisma: PrismaService,
    private availability: AvailabilityService,
  ) {}

  /**
   * Если клиент не задал дату и время — подставляем ближайший осмысленный слот,
   * а не фиксированные «20:00». В час дня это 14:30, в полночь — завтрашний вечер.
   */
  private slot(q: SlotQueryDto) {
    const suggested = suggestedSlot();
    const date = q.date ?? suggested.date;
    const time = q.time ?? (q.date ? suggested.time : suggested.time);
    const guests = q.guests ?? DEFAULT_GUESTS;
    return { date, time, guests, ...buildWindow(date, time) };
  }

  /** Расстояние считаем, а не храним: оно зависит от того, где стоит гость. */
  private geo(venue: { lat: number; lng: number }, q: SlotQueryDto) {
    if (q.lat == null || q.lng == null) {
      return { distanceKm: null, distanceLabel: null };
    }
    const km = distanceKm(q.lat, q.lng, venue.lat, venue.lng);
    return {
      distanceKm: Math.round(km * 100) / 100,
      distanceLabel: formatDistance(km),
    };
  }

  private async busyTableIds(
    tableIds: string[],
    startsAt: Date,
    endsAt: Date,
  ): Promise<Set<string>> {
    if (tableIds.length === 0) return new Set();
    const rows = await this.prisma.booking.findMany({
      where: { tableId: { in: tableIds }, ...overlapWhere(startsAt, endsAt) },
      select: { tableId: true },
    });
    return new Set(rows.map((r) => r.tableId));
  }

  async cities() {
    return this.prisma.city.findMany({ orderBy: { name: 'asc' } });
  }

  async tags() {
    return this.prisma.tag.findMany({
      orderBy: [{ kind: 'asc' }, { name: 'asc' }],
    });
  }

  /** Экраны 04 и 05 — каталог и результаты поиска. */
  async list(q: VenueListQueryDto) {
    const { date, time, guests, startsAt, endsAt } = this.slot(q);
    const tagSlugs = q.tags
      ?.split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const venues = await this.prisma.venue.findMany({
      where: {
        isPublished: true,
        ...(q.city ? { city: { slug: q.city } } : {}),
        ...(q.category ? { category: q.category } : {}),
        // Free text search over the fields a guest would actually type.
        //
        // «терраса», «кальян», «для свиданий» — такие же поисковые запросы,
        // как название заведения. Человек ищет не имя, а то, что ему нужно
        // вечером, поэтому теги, категория и блюда меню ищутся наравне.
        ...(q.q ? { OR: this.searchClauses(q.q) } : {}),
        ...(q.maxPriceLevel ? { priceLevel: { lte: q.maxPriceLevel } } : {}),
        ...(tagSlugs?.length
          ? { AND: tagSlugs.map((slug) => ({ tags: { some: { slug } } })) }
          : {}),
      },
      include: {
        city: true,
        tags: true,
        workingHours: true,
        // Фото конкретных столов в обложку не годятся — только общие планы.
        photos: {
          where: { kind: { not: 'TABLE' } },
          orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
          take: 1,
        },
        halls: { include: { tables: { where: { status: 'ACTIVE' } } } },
      },
    });

    const allTableIds = venues.flatMap((v) =>
      v.halls.flatMap((h) => h.tables.map((t) => t.id)),
    );
    const busy = await this.busyTableIds(allTableIds, startsAt, endsAt);

    let items = venues.map((v) => {
      const tables = v.halls.flatMap((h) => h.tables);
      const fits = tables.filter(
        (t) => t.minGuests <= guests && t.maxGuests >= guests,
      );
      const free = fits.filter((t) => !busy.has(t.id));
      const cover = v.photos[0];

      return {
        id: v.id,
        slug: v.slug,
        name: v.name,
        category: v.category,
        district: v.district,
        address: v.address,
        city: v.city.name,
        lat: v.lat,
        lng: v.lng,
        ...this.geo(v, q),
        ...openState(v.workingHours),
        rating: v.rating,
        reviewCount: v.reviewCount,
        avgCheck: v.avgCheck,
        avgCheckTo: v.avgCheckTo,
        priceLevel: v.priceLevel,
        deposit: v.deposit,
        photoKey: v.photoKey,
        coverPhoto: cover
          ? { url: cover.url, illustrationKey: cover.illustrationKey }
          : null,
        tags: v.tags.map((t) => ({ slug: t.slug, name: t.name, kind: t.kind })),
        tablesTotal: tables.length,
        freeTables: free.length,
      };
    });

    if (q.onlyFree) items = items.filter((i) => i.freeTables > 0);

    const sort = q.sort ?? 'rating';
    if (sort === 'distance' && q.lat != null && q.lng != null) {
      items.sort((a, b) => (a.distanceKm ?? 1e9) - (b.distanceKm ?? 1e9));
    } else if (sort === 'free') {
      items.sort((a, b) => b.freeTables - a.freeTables);
    } else {
      items.sort((a, b) => b.rating - a.rating);
    }

    return { slot: { date, time, guests }, sort, total: items.length, items };
  }

  /** Экран 06 — карточка заведения. */
  async detail(slug: string, q: SlotQueryDto, userId?: string) {
    const { date, time, guests, startsAt, endsAt } = this.slot(q);

    const venue = await this.prisma.venue.findUnique({
      where: { slug },
      include: {
        city: true,
        tags: true,
        workingHours: { orderBy: { weekday: 'asc' } },
        specialDays: {
          where: { date: { gte: new Date() } },
          orderBy: { date: 'asc' },
          take: 10,
        },
        mapRefs: true,
        photos: { orderBy: { sortOrder: 'asc' } },
        halls: {
          include: { tables: { where: { status: 'ACTIVE' } } },
          orderBy: { floor: 'asc' },
        },
      },
    });
    if (!venue) throw new NotFoundException('Заведение не найдено');

    const busy = await this.busyTableIds(
      venue.halls.flatMap((h) => h.tables.map((t) => t.id)),
      startsAt,
      endsAt,
    );

    // Only ask when we know who is looking.
    const isFavorite = userId
      ? (await this.prisma.favoriteVenue.count({
          where: { userId, venueId: venue.id },
        })) > 0
      : false;

    const { halls, city, workingHours, photos, mapRefs, tags, ...rest } = venue;

    return {
      ...rest,
      city: { slug: city.slug, name: city.name, timezone: city.timezone },
      slot: { date, time, guests },
      isFavorite,
      ...this.geo(venue, q),
      ...openState(workingHours),
      workingHours: workingHours.map((h) => ({
        weekday: h.weekday,
        opensAt: h.opensAt,
        closesAt: h.closesAt,
        isClosed: h.isClosed,
        // «12:00 — 02:00»: закрытие после полуночи
        overnight: isOvernight(h.opensAt, h.closesAt),
      })),
      tags: tags.map((t) => ({ slug: t.slug, name: t.name, kind: t.kind })),
      photos: photos.map((p) => ({
        id: p.id,
        kind: p.kind,
        url: p.url,
        illustrationKey: p.illustrationKey,
        width: p.width,
        height: p.height,
        tableId: p.tableId,
      })),
      photoCount: photos.length,
      // Провайдер карт не выбран — отдаём всё, что есть, фронт берёт нужное.
      mapRefs: mapRefs.map((m) => ({
        provider: m.provider,
        externalId: m.externalId,
        url: m.url,
      })),
      halls: halls.map((h) => {
        const fits = h.tables.filter(
          (t) => t.minGuests <= guests && t.maxGuests >= guests,
        );
        return {
          id: h.id,
          name: h.name,
          floor: h.floor,
          tablesTotal: h.tables.length,
          freeTables: fits.filter((t) => !busy.has(t.id)).length,
        };
      }),
    };
  }

  /** Экран 07 — план зала. Отдаём геометрию и состояние каждого стола. */
  async plan(hallId: string, q: SlotQueryDto) {
    const { date, time, guests, startsAt, endsAt } = this.slot(q);

    const hall = await this.prisma.hall.findUnique({
      where: { id: hallId },
      include: {
        venue: true,
        zones: true,
        tables: {
          orderBy: { number: 'asc' },
          include: {
            photos: { orderBy: { sortOrder: 'asc' }, take: 2 },
            seatRows: { orderBy: { index: 'asc' } },
          },
        },
      },
    });
    if (!hall) throw new NotFoundException('Зал не найден');

    // Доступность спрашиваем у общего движка: он же считает удержания,
    // ручные блокировки и правила самого стола. Своя копия правил здесь
    // рано или поздно разошлась бы с той, по которой создаётся бронь.
    const availability = await this.availability.forHall(hallId, startsAt, endsAt, guests);

    return {
      hall: {
        id: hall.id,
        name: hall.name,
        floor: hall.floor,
        width: hall.width,
        height: hall.height,
        venue: {
          id: hall.venue.id,
          slug: hall.venue.slug,
          name: hall.venue.name,
          address: hall.venue.address,
        },
      },
      slot: { date, time, guests },
      zones: hall.zones.map((z) => ({
        id: z.id,
        kind: z.kind,
        label: z.label,
        x: z.x,
        y: z.y,
        width: z.width,
        height: z.height,
        rotation: z.rotation,
        // Контур зоны не должен перехватывать клик по столу — фронт рисует
        // его подложкой, поэтому отдаём отдельно от прямоугольника.
        polygon: z.polygon,
        color: z.color,
      })),
      tables: hall.tables
        .filter((t) => !t.archivedAt)
        .map((t) => {
          const state = availability.get(t.id);
          const reason = state?.reason ?? null;
          const fitsParty = reason !== 'too-small' && reason !== 'too-large';
          const photo = t.photos[0];
          return {
            id: t.id,
            number: t.number,
            label: t.publicName ?? String(t.number).padStart(2, '0'),
            shape: t.shape,
            x: t.x,
            y: t.y,
            width: t.width,
            height: t.height,
            rotation: t.rotation,
            seats: t.seatRows.map((s) => ({ x: s.x, y: s.y, rotation: s.rotation, kind: s.kind })),
            minGuests: t.minGuests,
            maxGuests: t.maxGuests,
            feature: t.feature,
            features: t.features,
            isVip: t.isVip,
            description: t.description,
            deposit: t.deposit ?? hall.venue.deposit,
            minOrder: t.minOrder,
            photo: photo
              ? { url: photo.url, illustrationKey: photo.illustrationKey }
              : null,
            photos: t.photos.map((p) => ({
              id: p.id,
              url: p.url,
              illustrationKey: p.illustrationKey,
            })),
            // Состояние передаётся не только цветом: гость видит подпись,
            // а причина приходит машинным кодом — без чужих имён и телефонов.
            state: state?.available ? (t.isVip ? 'vip' : 'free') : 'busy',
            reason,
            fitsParty,
            selectable: state?.available ?? false,
          };
        }),
    };
  }

  /**
   * Куда смотреть при текстовом поиске.
   *
   * Категория ищется по словарю, а не по значению enum: в базе лежит
   * `LOUNGE`, а человек пишет «лаунж».
   */
  private searchClauses(text: string) {
    const q = text.trim();
    const like = { contains: q, mode: 'insensitive' as const };

    const categories = Object.entries(CATEGORY_WORDS)
      .filter(([word]) => word.startsWith(q.toLowerCase()) || q.toLowerCase().startsWith(word))
      .map(([, category]) => category);

    return [
      { name: like },
      { district: like },
      { address: like },
      { description: like },
      { tags: { some: { OR: [{ name: like }, { slug: like }] } } },
      { menuCategories: { some: { items: { some: { name: like } } } } },
      ...(categories.length ? [{ category: { in: categories } }] : []),
    ];
  }

}
