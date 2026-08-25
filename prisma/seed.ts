/**
 * Seed for Kezdes — Astana.
 *
 * Venues, categories and tags are REAL, supplied by the founder.
 * Photos are REAL, shot at the venues and served from backend/public/photos.
 *
 * Still placeholder, and marked as such below:
 *  - addresses and coordinates for two venues OSM doesn't know
 *  - phone numbers
 *  - menus and reviews (the features need rows to render)
 *  - the floor plan geometry, until someone measures the rooms
 */
import {
  PrismaClient,
  VenueCategory,
  TableShape,
  ZoneKind,
  BookingStatus,
  DepositStatus,
  TagKind,
  PhotoKind,
  MapProvider,
  StaffRole,
  NotificationKind,
} from '@prisma/client';
import { buildWindow, todayInKz } from '../src/common/booking-window';

const prisma = new PrismaClient();

/** Photo paths stay relative so they work on a phone, not just localhost. */
const photo = (slug: string, n: number) => `/photos/${slug}-${n}.jpg`;

const TAGS: Array<[string, string, TagKind]> = [
  ['kazakh', 'Казахская', TagKind.CUISINE],
  ['european', 'Европейская', TagKind.CUISINE],
  ['italian', 'Итальянская', TagKind.CUISINE],
  ['asian', 'Азиатская', TagKind.CUISINE],
  ['oriental', 'Восточная', TagKind.CUISINE],
  ['wifi', 'Wi-Fi', TagKind.AMENITY],
  ['parking', 'Парковка', TagKind.AMENITY],
  ['terrace', 'Терраса', TagKind.AMENITY],
  ['banquet', 'Банкетный зал', TagKind.AMENITY],
  ['halal', 'Халяль', TagKind.AMENITY],
  ['kids', 'Детская комната', TagKind.AMENITY],
  ['hookah', 'Кальян', TagKind.AMENITY],
  ['live-music', 'Живая музыка', TagKind.AMENITY],
  ['business', 'Деловые встречи', TagKind.ATMOSPHERE],
  ['date', 'Для свиданий', TagKind.ATMOSPHERE],
  ['view', 'С видом', TagKind.ATMOSPHERE],
  ['family', 'Семейное', TagKind.ATMOSPHERE],
  ['party', 'Шумное', TagKind.ATMOSPHERE],
];

function week(schedule: Array<[string, string]>) {
  return schedule.map(([opensAt, closesAt], i) => ({
    weekday: i + 1, opensAt, closesAt, isClosed: false,
  }));
}
const same = (o: string, c: string): Array<[string, string]> =>
  Array.from({ length: 7 }, () => [o, c] as [string, string]);

function mapRefs(name: string, lat: number, lng: number) {
  return [
    { provider: MapProvider.TWO_GIS, externalId: null,
      url: `https://2gis.kz/astana/search/${encodeURIComponent(name)}` },
    { provider: MapProvider.GOOGLE, externalId: null,
      url: `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` },
    { provider: MapProvider.YANDEX, externalId: null,
      url: `https://yandex.kz/maps/?pt=${lng},${lat}&z=17&l=map` },
  ];
}

type VenueSpec = {
  slug: string;
  name: string;
  category: VenueCategory;
  /** Shown to guests when one enum value isn't the whole truth. */
  categoryNote?: string;
  description: string;
  street: string;
  building: string;
  district: string;
  lat: number;
  lng: number;
  /** false when the address is still a guess and needs confirming. */
  addressConfirmed: boolean;
  entranceNote?: string;
  floorNote?: string;
  avgCheck: number;
  avgCheckTo: number;
  priceLevel: number;
  deposit: number;
  open: string;
  close: string;
  tags: string[];
  /** [photo number, kind] in display order — interiors first, so covers work. */
  photos: Array<[number, PhotoKind]>;
};

const VENUES: VenueSpec[] = [
  {
    slug: 'qazaq-gourmet',
    name: 'Qazaq Gourmet',
    category: VenueCategory.RESTAURANT,
    description:
      'Казахская кухня в современной подаче: мраморная посадка, открытая кухня и дегустационное меню по вечерам.',
    // Geocoded from OpenStreetMap.
    street: 'проспект Мангилик Ел', building: '29', district: 'Есиль',
    lat: 51.1081, lng: 71.4302, addressConfirmed: true,
    floorNote: '1 этаж',
    avgCheck: 14000, avgCheckTo: 26000, priceLevel: 4, deposit: 5000,
    open: '12:00', close: '01:00',
    tags: ['asian', 'european', 'italian', 'kazakh',
           'wifi', 'banquet', 'kids', 'parking', 'terrace', 'halal',
           'business', 'date', 'view', 'family'],
    photos: [[1, PhotoKind.INTERIOR], [2, PhotoKind.INTERIOR],
             [3, PhotoKind.FOOD], [4, PhotoKind.FOOD]],
  },
  {
    slug: 'sky-lounge',
    name: 'Sky Lounge',
    category: VenueCategory.LOUNGE,
    // The venue is both — the schema holds one, so the nuance lives here.
    categoryNote: 'Лаундж-бар и ресторан',
    description:
      'Панорамный лаундж-бар и ресторан: вид на город во всю стену, кальяны и авторские коктейли.',
    // ⚠️ PLACEHOLDER: OpenStreetMap has no entry for this venue.
    street: 'проспект Туран', building: '37', district: 'Есиль',
    lat: 51.1328, lng: 71.4015, addressConfirmed: false,
    floorNote: 'Верхний этаж',
    avgCheck: 15000, avgCheckTo: 30000, priceLevel: 4, deposit: 5000,
    open: '16:00', close: '03:00',
    tags: ['asian', 'european', 'italian',
           'wifi', 'banquet', 'hookah', 'live-music', 'parking', 'terrace', 'halal',
           'business', 'date', 'view', 'family', 'party'],
    photos: [[1, PhotoKind.INTERIOR], [3, PhotoKind.INTERIOR],
             [4, PhotoKind.INTERIOR], [2, PhotoKind.FOOD]],
  },
  {
    slug: 'auyl',
    name: 'Auyl',
    category: VenueCategory.RESTAURANT,
    description:
      'Национальная кухня в юртах: живой очаг, домбра по вечерам и большие столы для семьи.',
    // Geocoded from OpenStreetMap; building number not in OSM.
    street: 'улица Кунаева', building: '2', district: 'Есиль',
    lat: 51.1300, lng: 71.4422, addressConfirmed: false,
    entranceNote: 'Через двор, ориентир — юрты у парковки',
    avgCheck: 9000, avgCheckTo: 18000, priceLevel: 3, deposit: 3000,
    open: '11:00', close: '00:00',
    tags: ['asian', 'oriental', 'kazakh',
           'wifi', 'banquet', 'live-music', 'parking', 'halal', 'kids',
           'business', 'date', 'view', 'family'],
    photos: [[1, PhotoKind.INTERIOR], [2, PhotoKind.INTERIOR], [3, PhotoKind.INTERIOR],
             [4, PhotoKind.FOOD], [5, PhotoKind.FOOD], [6, PhotoKind.FOOD]],
  },
  {
    slug: 'nedelka',
    name: 'Nedelka',
    category: VenueCategory.CAFE,
    description:
      'Кафе с завтраками весь день, спешалти-кофе и тихим залом, где удобно работать.',
    // ⚠️ PLACEHOLDER: OpenStreetMap has no entry for this venue.
    street: 'улица Сыганак', building: '18', district: 'Есиль',
    lat: 51.1181, lng: 71.4098, addressConfirmed: false,
    entranceNote: 'Вход из внутреннего двора',
    avgCheck: 4500, avgCheckTo: 9000, priceLevel: 2, deposit: 2000,
    open: '08:00', close: '22:00',
    tags: ['european',
           'wifi', 'parking', 'terrace', 'halal',
           'business', 'date', 'view'],
    photos: [[4, PhotoKind.INTERIOR], [5, PhotoKind.INTERIOR], [6, PhotoKind.INTERIOR],
             [1, PhotoKind.FOOD], [2, PhotoKind.FOOD], [3, PhotoKind.FOOD]],
  },
  {
    slug: 'del-papa',
    name: 'Del Papa',
    category: VenueCategory.RESTAURANT,
    description:
      'Итальянский ресторан: своя паста, печь на дровах и зал с зеленью под потолком.',
    // Geocoded from OpenStreetMap; building number not in OSM.
    street: 'проспект Республики', building: '52', district: 'Байконур',
    lat: 51.1603, lng: 71.4295, addressConfirmed: false,
    avgCheck: 8000, avgCheckTo: 16000, priceLevel: 3, deposit: 3000,
    open: '10:00', close: '23:00',
    tags: ['italian',
           'wifi', 'banquet', 'parking', 'terrace', 'halal',
           'business', 'date', 'view', 'family'],
    photos: [[1, PhotoKind.INTERIOR], [3, PhotoKind.INTERIOR], [4, PhotoKind.INTERIOR],
             [5, PhotoKind.INTERIOR], [6, PhotoKind.INTERIOR],
             [2, PhotoKind.FOOD], [7, PhotoKind.FOOD], [8, PhotoKind.FOOD]],
  },
];

/** Floor plan from the design mock. Placeholder until the room is measured. */
const TABLES: Array<{
  number: number; x: number; y: number; shape: TableShape;
  min: number; max: number; feature: string; vip?: boolean; deposit?: number;
}> = [
  { number: 1, x: 74, y: 104, shape: 'ROUND', min: 1, max: 2, feature: 'у окна' },
  { number: 2, x: 160, y: 104, shape: 'SQUARE', min: 1, max: 4, feature: 'у окна' },
  { number: 3, x: 246, y: 104, shape: 'SQUARE', min: 1, max: 4, feature: 'у сцены' },
  { number: 4, x: 312, y: 104, shape: 'ROUND', min: 1, max: 2, feature: 'у сцены' },
  { number: 5, x: 74, y: 196, shape: 'SQUARE', min: 1, max: 4, feature: 'у окна' },
  { number: 6, x: 178, y: 196, shape: 'BOOTH', min: 2, max: 6, feature: 'у окна · диван' },
  { number: 7, x: 290, y: 196, shape: 'ROUND', min: 1, max: 2, feature: 'центр зала' },
  { number: 8, x: 80, y: 290, shape: 'SQUARE', min: 1, max: 4, feature: 'центр зала' },
  { number: 9, x: 180, y: 290, shape: 'ROUND', min: 1, max: 2, feature: 'центр зала' },
  { number: 10, x: 280, y: 290, shape: 'SQUARE', min: 1, max: 4, feature: 'центр зала' },
  { number: 11, x: 74, y: 378, shape: 'ROUND', min: 1, max: 2, feature: 'терраса' },
  { number: 12, x: 186, y: 378, shape: 'BOOTH', min: 2, max: 6, feature: 'VIP · терраса', vip: true, deposit: 8000 },
  { number: 13, x: 296, y: 378, shape: 'ROUND', min: 1, max: 2, feature: 'терраса' },
];

/**
 * Зоны. x/y — ЦЕНТР, как у столов.
 *
 * Раньше здесь лежал левый верхний угол, как в SVG-макете, а рисовали их
 * по центру — бар с террасой уезжали за край зала. Одна система координат
 * на все объекты плана, иначе редактор и клиент расходятся.
 */
const ZONES: Array<{ kind: ZoneKind; label: string; x: number; y: number; width: number; height: number }> = [
  { kind: 'BAR', label: 'Бар', x: 73, y: 27, width: 118, height: 26 },
  { kind: 'STAGE', label: 'Сцена', x: 268, y: 29, width: 126, height: 30 },
  { kind: 'TERRACE', label: 'Терраса', x: 172.5, y: 447, width: 317, height: 46 },
  { kind: 'ENTRANCE', label: 'Вход', x: 333, y: 274, width: 14, height: 52 },
  { kind: 'WINDOWS', label: 'Окна', x: 7.5, y: 220, width: 5, height: 300 },
];

/** Demo menus — the tab needs rows. Replace with the real card per venue. */
const MENUS: Record<string, Array<[string, Array<[string, number, string, string[], string?]>]>> = {
  'qazaq-gourmet': [
    ['Сет', [['Дегустационный сет', 24000, '7 подач', ['хит'], 'Меню шефа, подаётся на стол целиком']]],
    ['Основные', [
      ['Томлёная конина', 9800, '280 г', ['халяль']],
      ['Судак с полбой', 8400, '260 г', []],
      ['Бешбармак', 7600, '450 г', ['халяль', 'хит']],
    ]],
    ['Десерты', [['Курт-мороженое', 3200, '120 г', ['хит']]]],
  ],
  'sky-lounge': [
    ['Коктейли', [
      ['Астана Сауэр', 3900, '250 мл', ['хит'], 'Виски, облепиха, лимон'],
      ['Дым над водой', 4200, '200 мл', [], 'Мескаль, ананас, дым'],
    ]],
    ['Кальяны', [['Классический', 8000, '', []], ['На грейпфруте', 11000, '', ['хит']]]],
    ['Закуски', [['Сырная тарелка', 7500, '300 г', []], ['Тигровые креветки', 9800, '220 г', []]]],
  ],
  auyl: [
    ['Национальная кухня', [
      ['Бешбармак по-домашнему', 6800, '500 г', ['халяль', 'хит']],
      ['Куырдак из баранины', 5200, '320 г', ['халяль']],
      ['Баурсаки', 1200, '10 шт', ['вегетарианское']],
    ]],
    ['С огня', [['Шашлык из баранины', 4900, '250 г', ['халяль']], ['Казы на углях', 6500, '200 г', ['халяль']]]],
    ['Напитки', [['Кумыс', 1600, '0,3 л', []], ['Чай в чайнике', 2200, '1 л', []]]],
  ],
  nedelka: [
    ['Завтраки', [
      ['Сырники', 2900, '220 г', ['хит'], 'Со сметаной и ягодным соусом'],
      ['Шакшука', 3400, '300 г', ['вегетарианское']],
    ]],
    ['Кофе', [['Спешалти фильтр', 1800, '250 мл', ['хит']], ['Капучино', 1600, '250 мл', []]]],
    ['Еда', [['Клаб-сэндвич', 3600, '320 г', []], ['Авокадо-тост', 3200, '220 г', ['вегетарианское']]]],
  ],
  'del-papa': [
    ['Паста', [
      ['Карбонара', 4600, '320 г', ['хит']],
      ['Качо э пепе', 4200, '300 г', ['вегетарианское']],
      ['Паста с морепродуктами', 6200, '340 г', []],
    ]],
    ['Пицца', [['Маргарита', 3800, '30 см', ['вегетарианское']], ['Пепперони', 4600, '30 см', ['хит']]]],
    ['Десерты', [['Тирамису', 2900, '150 г', ['хит']]]],
  ],
};

const FAQ: Array<[string, string, string]> = [
  ['booking', 'Почему бронь не подтверждается сразу?',
   'Каждую бронь смотрит администратор заведения — так он контролирует реальную посадку. Обычно ответ приходит за 15 минут.'],
  ['booking', 'Можно ли выбрать конкретный стол?',
   'Да, в этом весь смысл. Открываете план зала и выбираете место: у окна, у сцены, на террасе.'],
  ['booking', 'Что если я опоздаю?',
   'Стол держат 20 минут после начала брони. Если опаздываете сильнее — позвоните в заведение.'],
  ['deposit', 'Депозит — это плата за бронь?',
   'Нет. Депозит входит в ваш счёт. Заказали на 30 000 ₸ — доплачиваете 27 000 ₸ на месте.'],
  ['deposit', 'Вернут ли депозит при отказе?',
   'Да, полностью. Если заведение отклонило бронь или вы отменили заранее — деньги возвращаются.'],
  ['account', 'Не приходит код из SMS',
   'Проверьте номер и подождите минуту. Если не пришёл — запросите повторно или напишите в поддержку.'],
  ['venue', 'Как подключить своё заведение?',
   'Напишите нам. Мы приедем, сделаем обмеры и бесплатно нарисуем цифровой план вашего зала.'],
];

/** Demo reviews — the tab needs rows until real guests write their own. */
const REVIEW_AUTHORS = [
  'Алия Жумабек', 'Дархан Сериков', 'Мадина Абенова', 'Тимур Ким',
  'Асель Нурлан', 'Ержан Токаев', 'Камила Оспан', 'Санжар Ибраев',
];
const REVIEW_TEXTS: Array<[number, string]> = [
  [5, 'Сели у окна, как и выбирали в приложении. Кухня отличная, вернёмся.'],
  [5, 'Бронь подтвердили за пять минут, стол ждал. Всё как обещали.'],
  [4, 'Вкусно, но шумновато вечером в пятницу.'],
  [5, 'Наконец-то можно выбрать конкретный стол, а не «на двоих куда посадят».'],
  [4, 'Хорошее место, депозит вошёл в счёт без вопросов.'],
  [3, 'Еда понравилась, обслуживание медленное.'],
  [5, 'Терраса отличная. Бронировали за час, всё сработало.'],
  [4, 'Уютно, приду ещё. Парковку найти сложно.'],
];

async function main() {
  await prisma.review.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.tableWatch.deleteMany();
  await prisma.favoriteTable.deleteMany();
  await prisma.favoriteVenue.deleteMany();
  await prisma.paymentMethod.deleteMany();
  await prisma.supportRequest.deleteMany();
  await prisma.faqEntry.deleteMany();
  await prisma.menuItem.deleteMany();
  await prisma.menuCategory.deleteMany();
  await prisma.venueStaff.deleteMany();
  await prisma.booking.deleteMany();
  await prisma.venuePhoto.deleteMany();
  await prisma.zone.deleteMany();
  await prisma.table.deleteMany();
  await prisma.hall.deleteMany();
  await prisma.workingHours.deleteMany();
  await prisma.specialDay.deleteMany();
  await prisma.venueMapRef.deleteMany();
  await prisma.venue.deleteMany();
  await prisma.tag.deleteMany();
  await prisma.city.deleteMany();
  await prisma.otpCode.deleteMany();
  await prisma.user.deleteMany();

  const astana = await prisma.city.create({
    data: { slug: 'astana', name: 'Астана', lat: 51.1284, lng: 71.4306, timezone: 'Asia/Almaty' },
  });

  await prisma.tag.createMany({
    data: TAGS.map(([slug, name, kind]) => ({ slug, name, kind })),
  });

  const created = [];
  for (const [i, v] of VENUES.entries()) {
    const venue = await prisma.venue.create({
      data: {
        slug: v.slug,
        name: v.name,
        category: v.category,
        description: v.categoryNote
          ? `${v.categoryNote}. ${v.description}`
          : v.description,
        address: `${v.street} ${v.building}`,
        street: v.street,
        building: v.building,
        district: v.district,
        floorNote: v.floorNote ?? null,
        entranceNote: v.entranceNote ?? null,
        lat: v.lat,
        lng: v.lng,
        // ⚠️ Placeholder until the venue confirms it.
        phone: `+7717255${String(1000 + i).slice(1)}`,
        instagram: `https://instagram.com/${v.slug}`,
        avgCheck: v.avgCheck,
        avgCheckTo: v.avgCheckTo,
        priceLevel: v.priceLevel,
        deposit: v.deposit,
        bookingRules:
          `Депозит ${v.deposit.toLocaleString('ru-RU')} ₸ входит в счёт. ` +
          'Бронь держим 20 минут после указанного времени.',
        cancellationHours: 2,
        confirmTimeoutMinutes: 15,
        rating: 0,
        reviewCount: 0,
        photoKey: v.slug,
        cityId: astana.id,
        tags: { connect: v.tags.map((slug) => ({ slug })) },
        workingHours: { create: week(same(v.open, v.close)) },
        mapRefs: { create: mapRefs(v.name, v.lat, v.lng) },
        photos: {
          create: v.photos.map(([n, kind], order) => ({
            kind,
            url: photo(v.slug, n),
            illustrationKey: null,
            width: 1400,
            height: 1400,
            sortOrder: order,
          })),
        },
      },
    });
    created.push(venue);
  }

  const flagship = created.find((v) => v.slug === 'qazaq-gourmet')!;

  // Full plan for the flagship; a simple grid everywhere else until measured.
  const hall = await prisma.hall.create({
    data: { name: 'Основной зал', floor: 1, width: 345, height: 486, venueId: flagship.id },
  });
  await prisma.zone.createMany({ data: ZONES.map((z) => ({ ...z, hallId: hall.id })) });
  await prisma.table.createMany({
    data: TABLES.map((t) => ({
      number: t.number, shape: t.shape, x: t.x, y: t.y,
      width: t.shape === 'ROUND' ? 46 : t.shape === 'BOOTH' ? 60 : 40,
      height: t.shape === 'ROUND' ? 46 : t.shape === 'BOOTH' ? 32 : 40,
      seats: t.max, minGuests: t.min, maxGuests: t.max,
      feature: t.feature, isVip: t.vip ?? false, deposit: t.deposit ?? null,
      hallId: hall.id,
    })),
  });

  async function simpleHall(venueId: string, count: number) {
    const h = await prisma.hall.create({ data: { name: 'Основной зал', venueId } });
    await prisma.zone.createMany({
      data: ZONES.filter((z) => z.kind === 'BAR' || z.kind === 'ENTRANCE')
        .map((z) => ({ ...z, hallId: h.id })),
    });
    const rows = Math.ceil(count / 3);
    await prisma.table.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        number: i + 1,
        shape: (i % 3 === 0 ? 'ROUND' : 'SQUARE') as TableShape,
        x: 86 + (i % 3) * 86,
        y: 110 + Math.floor(i / 3) * (330 / Math.max(rows - 1, 1)),
        minGuests: 1, maxGuests: i % 3 === 0 ? 2 : 4,
        feature: i % 3 === 0 ? 'у окна' : 'центр зала',
        hallId: h.id,
      })),
    });
    return h;
  }

  const sizes: Record<string, number> = {
    'sky-lounge': 12, auyl: 16, nedelka: 11, 'del-papa': 14,
  };
  for (const v of created) {
    if (v.slug === 'qazaq-gourmet') continue;
    await simpleHall(v.id, sizes[v.slug] ?? 10);
  }

  // Menus.
  let menuItems = 0;
  for (const venue of created) {
    for (const [ci, [catName, items]] of (MENUS[venue.slug] ?? []).entries()) {
      const cat = await prisma.menuCategory.create({
        data: { name: catName, sortOrder: ci, venueId: venue.id },
      });
      for (const [ii, it] of items.entries()) {
        const [name, price, portion, marks, description] = it;
        await prisma.menuItem.create({
          data: {
            name, price, portion: portion || null, marks,
            description: description ?? null,
            // Dish photos come from the venue's own food shots.
            photoUrl: photo(venue.slug, ((ii + 1) % 4) + 1),
            sortOrder: ii, categoryId: cat.id, venueId: venue.id,
          },
        });
        menuItems++;
      }
    }
  }

  await prisma.faqEntry.createMany({
    data: FAQ.map(([topic, question, answer], i) => ({ topic, question, answer, sortOrder: i })),
  });

  // People.
  const demo = await prisma.user.create({
    data: { phone: '+77010000001', name: 'Айгерим Сатпаева', cityId: astana.id },
  });
  const owner = await prisma.user.create({
    data: { phone: '+77010000002', name: 'Ерлан Абишев', cityId: astana.id },
  });
  await prisma.venueStaff.create({
    data: { userId: owner.id, venueId: flagship.id, role: StaffRole.OWNER },
  });
  for (const v of created.filter((x) => x.id !== flagship.id)) {
    await prisma.venueStaff.create({
      data: { userId: owner.id, venueId: v.id, role: StaffRole.MANAGER },
    });
  }

  const reviewers = [];
  for (const [i, name] of REVIEW_AUTHORS.entries()) {
    reviewers.push(await prisma.user.create({
      data: { phone: `+7702000000${i}`, name, cityId: astana.id },
    }));
  }
  let reviewCount = 0;
  for (const venue of created) {
    const n = 4 + (venue.name.length % 3);
    for (let i = 0; i < n; i++) {
      const [rating, text] = REVIEW_TEXTS[(venue.name.length + i * 3) % REVIEW_TEXTS.length];
      await prisma.review.create({
        data: {
          userId: reviewers[(i + venue.name.length) % reviewers.length].id,
          venueId: venue.id, rating, text,
        },
      });
      reviewCount++;
    }
  }
  // Ratings come from the reviews rather than being made up.
  for (const venue of created) {
    const agg = await prisma.review.aggregate({
      where: { venueId: venue.id }, _avg: { rating: true }, _count: true,
    });
    await prisma.venue.update({
      where: { id: venue.id },
      data: {
        rating: Math.round((agg._avg.rating ?? 0) * 10) / 10,
        reviewCount: agg._count,
      },
    });
  }

  // Occupancy so availability isn't uniformly empty.
  const date = todayInKz();
  let code = 1000;
  for (const venue of created) {
    const tables = await prisma.table.findMany({
      where: { hall: { venueId: venue.id } }, orderBy: { number: 'asc' },
    });
    const busy = Math.floor(tables.length * 0.35);
    for (const t of tables.slice(0, busy)) {
      const { startsAt, endsAt } = buildWindow(date, '20:00');
      await prisma.booking.create({
        data: {
          code: `KZ-${code++}`, userId: demo.id, tableId: t.id, venueId: venue.id,
          guests: 2, startsAt, endsAt, status: BookingStatus.CONFIRMED,
          deposit: t.deposit ?? venue.deposit, depositStatus: DepositStatus.PAID,
          confirmedAt: new Date(),
        },
      });
    }
  }

  await prisma.favoriteVenue.createMany({
    data: [flagship.id, created[2].id].map((venueId) => ({ userId: demo.id, venueId })),
  });
  const t6 = await prisma.table.findFirst({ where: { hallId: hall.id, number: 6 } });
  const t12 = await prisma.table.findFirst({ where: { hallId: hall.id, number: 12 } });
  await prisma.favoriteTable.createMany({
    data: [t6!.id, t12!.id].map((tableId) => ({ userId: demo.id, tableId })),
  });
  await prisma.paymentMethod.create({
    data: {
      userId: demo.id, provider: 'kaspi', brand: 'visa', last4: '4417',
      expMonth: 11, expYear: 2029, token: 'tok_demo_not_a_real_card', isDefault: true,
    },
  });
  // Demo notifications so the bell and the list have something to show.
  const notifications: Array<[NotificationKind, string, string, number]> = [
    [NotificationKind.BOOKING_CONFIRMED, `Стол №6 ваш`,
     `${flagship.name} подтвердил бронь. Покажите код KZ-1006 на входе.`, 25],
    [NotificationKind.BOOKING_REMINDER, 'Бронь сегодня в 20:00',
     `${created[2].name}, стол №4 на 2 гостей. Стол держим 20 минут.`, 90],
    [NotificationKind.TABLE_FREED, 'Стол №12 освободился',
     `${flagship.name}: VIP на террасе снова свободен на сегодня.`, 200],
    [NotificationKind.BOOKING_REJECTED, 'Бронь отклонена',
     `${created[1].name}: в это время зал занят под банкет. Депозит вернём полностью.`, 1500],
    [NotificationKind.SYSTEM, 'Добро пожаловать в Kezdes',
     'Выбирайте не заведение, а конкретный стол.', 4000],
  ];
  for (const [kind, title, body, minutesAgo] of notifications) {
    await prisma.notification.create({
      data: {
        userId: demo.id, kind, title, body,
        venueId: flagship.id,
        readAt: minutesAgo > 300 ? new Date() : null,
        createdAt: new Date(Date.now() - minutesAgo * 60_000),
      },
    });
  }

  const photos = await prisma.venuePhoto.count();
  const tables = await prisma.table.count();
  const unconfirmed = VENUES.filter((v) => !v.addressConfirmed).map((v) => v.name);

  console.log('Готово:');
  console.log(`  заведений  ${created.length}: ${created.map((v) => v.name).join(', ')}`);
  console.log(`  фото       ${photos} настоящих`);
  console.log(`  тегов      ${TAGS.length}`);
  console.log(`  столов     ${tables} (${TABLES.length} с планом у ${flagship.name})`);
  console.log(`  меню       ${menuItems} позиций`);
  console.log(`  отзывы     ${reviewCount}, рейтинги посчитаны из них`);
  console.log(`  гость      +77010000001 · сотрудник +77010000002 · код 0000`);
  console.log('');
  console.log(`  ⚠️ адреса требуют подтверждения: ${unconfirmed.join(', ')}`);
  console.log(`  ⚠️ телефоны и план зала — заглушки`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
