import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';

/**
 * Карты: OpenFreeMap (тайлы) + Nominatim (геокодинг).
 *
 * Тайлы — https://openfreemap.org: без ключа, без лимитов, коммерческое
 * использование разрешено, код под MIT. Атрибуция обязательна, MapLibre
 * добавляет её сам.
 *
 * ВАЖНО про Nominatim — https://operations.osmfoundation.org/policies/nominatim/
 * Публичный инстанс жёстко ограничен: не больше 1 запроса в секунду, нельзя
 * лить массово и нельзя выставлять его наружу как «свой» геокодер.
 * Поэтому здесь он используется ТОЛЬКО при заведении нового места
 * (адрес → координаты, один раз), результат сразу оседает в Venue.lat/lng.
 * Никогда не дёргать его в пользовательских запросах.
 */
@Injectable()
export class MapsService {
  private readonly logger = new Logger('Maps');
  private lastCallAt = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly cache = new Map<string, GeocodeResult[]>();

  private get baseUrl(): string {
    return process.env.NOMINATIM_URL ?? 'https://nominatim.openstreetmap.org';
  }

  /** Nominatim требует осмысленный User-Agent с контактом, иначе банит. */
  private get userAgent(): string {
    const ua = process.env.NOMINATIM_USER_AGENT;
    if (!ua) {
      throw new ServiceUnavailableException(
        'Не задан NOMINATIM_USER_AGENT — без него Nominatim блокирует запросы',
      );
    }
    return ua;
  }

  /**
   * Route between two points.
   *
   * Apple Maps has NO routing in Kazakhstan — MKDirections answers
   * «Directions Not Available» for Astana while working fine in Berlin.
   * So the map is drawn by the client, but the route is ours.
   *
   * Valhalla over OpenStreetMap: it has a real pedestrian profile, so a
   * walk follows footpaths instead of dragging you along roads with
   * U-turns, and it returns instructions already in Russian.
   *
   * The client never talks to the router directly — swapping providers or
   * self-hosting becomes an env var, not an App Store release.
   *
   * ⚠️ The default is the public FOSSGIS instance. It is donation funded
   * and fair-use: fine for development and light traffic, not for a real
   * user base. Self-host Valhalla and point ROUTER_URL at it before launch.
   */
  async route(
    from: { lat: number; lng: number },
    to: { lat: number; lng: number },
    mode: 'walking' | 'driving',
  ) {
    const base = process.env.ROUTER_URL ?? 'https://valhalla1.openstreetmap.de';
    const costing = mode === 'walking' ? 'pedestrian' : 'auto';

    let raw: any;
    try {
      const res = await fetch(`${base}/route`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': this.userAgentSafe,
        },
        body: JSON.stringify({
          locations: [
            { lat: from.lat, lon: from.lng },
            { lat: to.lat, lon: to.lng },
          ],
          costing,
          directions_options: { units: 'kilometers', language: 'ru-RU' },
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      raw = await res.json();
    } catch {
      throw new ServiceUnavailableException('Маршрутизатор недоступен');
    }

    const leg = raw?.trip?.legs?.[0];
    if (!leg) throw new NotFoundException('Маршрут не найден');

    return {
      mode,
      distanceMeters: Math.round(raw.trip.summary.length * 1000),
      durationSeconds: Math.round(raw.trip.summary.time),
      /// Valhalla has a real pedestrian profile, so nothing is guessed here.
      durationEstimated: false,
      geometry: decodePolyline6(leg.shape),
      steps: (leg.maneuvers ?? [])
        .map((m: any) => ({
          instruction: m.instruction ?? '',
          street: m.street_names?.[0] ?? null,
          distanceMeters: Math.round((m.length ?? 0) * 1000),
        }))
        .filter((m: any) => m.instruction),
    };
  }

  /** Nominatim demands a User-Agent; OSRM is happy with one too. */
  private get userAgentSafe(): string {
    return process.env.NOMINATIM_USER_AGENT ?? 'KezdesApp/0.1';
  }

  config() {
    const styles = {
      liberty: 'https://tiles.openfreemap.org/styles/liberty',
      positron: 'https://tiles.openfreemap.org/styles/positron',
      bright: 'https://tiles.openfreemap.org/styles/bright',
      dark: 'https://tiles.openfreemap.org/styles/dark',
      fiord: 'https://tiles.openfreemap.org/styles/fiord',
    };
    const key = (process.env.MAP_STYLE ?? 'liberty') as keyof typeof styles;
    return {
      provider: 'openfreemap',
      requiresApiKey: false,
      styles,
      defaultStyle: styles[key] ?? styles.liberty,
      // Атрибуция обязательна. MapLibre подставляет её сам,
      // но если рисуете свой слой — покажите эту строку руками.
      attribution: 'OpenFreeMap © OpenMapTiles Data from OpenStreetMap',
      defaultCenter: { lat: 51.1284, lng: 71.4306, zoom: 12 },
      sdk: { flutter: 'maplibre_gl', web: 'maplibre-gl', ios: 'MapLibre' },
    };
  }

  /**
   * Соблюдаем «не чаще 1 запроса в секунду»: запросы выстраиваются
   * в очередь, между ними выдерживается пауза.
   */
  private schedule<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const wait = Math.max(0, 1100 - (Date.now() - this.lastCallAt));
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.lastCallAt = Date.now();
      return fn();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async call(path: string, params: Record<string, string>) {
    const url = new URL(path, this.baseUrl);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    url.searchParams.set('format', 'jsonv2');

    const res = await fetch(url, {
      headers: { 'User-Agent': this.userAgent, 'Accept-Language': 'ru' },
    });
    if (res.status === 429) {
      throw new ServiceUnavailableException(
        'Nominatim ограничил запросы. Это ручной инструмент онбординга, не для потока.',
      );
    }
    if (!res.ok) {
      throw new ServiceUnavailableException(`Геокодер ответил ${res.status}`);
    }
    return res.json();
  }

  /** Адрес → координаты. Дёргать один раз при подключении заведения. */
  async geocode(query: string, city = 'Астана'): Promise<GeocodeResult[]> {
    const q = `${query}, ${city}, Казахстан`.trim();
    const cached = this.cache.get(q);
    if (cached) return cached;

    const raw = (await this.schedule(() =>
      this.call('/search', { q, limit: '5', addressdetails: '1' }),
    )) as any[];

    if (!Array.isArray(raw)) throw new BadRequestException('Неожиданный ответ геокодера');

    const results: GeocodeResult[] = raw.map((r) => ({
      displayName: r.display_name,
      lat: Number(r.lat),
      lng: Number(r.lon),
      street: r.address?.road ?? null,
      building: r.address?.house_number ?? null,
      district: r.address?.city_district ?? r.address?.suburb ?? null,
      city: r.address?.city ?? r.address?.town ?? null,
      osmType: r.osm_type ?? null,
      osmId: r.osm_id ? String(r.osm_id) : null,
    }));

    this.cache.set(q, results);
    this.logger.log(`Геокодинг «${q}» → ${results.length} вариантов`);
    return results;
  }

  /** Координаты → адрес. Тоже только для онбординга. */
  async reverse(lat: number, lng: number): Promise<GeocodeResult | null> {
    const key = `${lat},${lng}`;
    const cached = this.cache.get(key);
    if (cached) return cached[0] ?? null;

    const r = (await this.schedule(() =>
      this.call('/reverse', {
        lat: String(lat),
        lon: String(lng),
        addressdetails: '1',
      }),
    )) as any;

    if (!r || r.error) return null;
    const result: GeocodeResult = {
      displayName: r.display_name,
      lat: Number(r.lat),
      lng: Number(r.lon),
      street: r.address?.road ?? null,
      building: r.address?.house_number ?? null,
      district: r.address?.city_district ?? r.address?.suburb ?? null,
      city: r.address?.city ?? r.address?.town ?? null,
      osmType: r.osm_type ?? null,
      osmId: r.osm_id ? String(r.osm_id) : null,
    };
    this.cache.set(key, [result]);
    return result;
  }
}

export type GeocodeResult = {
  displayName: string;
  lat: number;
  lng: number;
  street: string | null;
  building: string | null;
  district: string | null;
  city: string | null;
  osmType: string | null;
  osmId: string | null;
};


/**
 * Valhalla encodes the route shape as a polyline with 6 decimals of
 * precision — the classic Google algorithm, one digit finer.
 */
function decodePolyline6(encoded: string): Array<{ lat: number; lng: number }> {
  const points: Array<{ lat: number; lng: number }> = [];
  let index = 0, lat = 0, lng = 0;

  while (index < encoded.length) {
    for (const axis of ['lat', 'lng'] as const) {
      let result = 0, shift = 0, byte: number;
      do {
        byte = encoded.charCodeAt(index++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 'lat') lat += delta;
      else lng += delta;
    }
    points.push({ lat: lat / 1e6, lng: lng / 1e6 });
  }
  return points;
}
