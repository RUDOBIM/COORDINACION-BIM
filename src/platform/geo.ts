/** Ubicación de proyectos (OpenStreetMap / Nominatim) y clima del emplazamiento (Open-Meteo). Sin claves. */

export interface GeoResult {
  lat: number;
  lng: number;
  label: string;
}

/** Coordenadas escritas a mano o un enlace de Google Maps («19.39, -99.18», «…/@19.39,-99.18,17z»). */
export function parseCoords(text: string): GeoResult | null {
  const t = text.trim();
  const m = t.match(/@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/) || t.match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)$/) || t.match(/[?&](?:q|ll|query)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = +m[1], lng = +m[2];
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, label: 'Coordenadas ' + lat.toFixed(6) + ', ' + lng.toFixed(6) };
}

async function nominatim(q: string): Promise<GeoResult | null> {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=es&q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' } });
  if (!r.ok) return null;
  const j = (await r.json()) as { lat: string; lon: string; display_name: string }[];
  return j.length ? { lat: +j[0].lat, lng: +j[0].lon, label: j[0].display_name } : null;
}

async function photon(q: string): Promise<GeoResult | null> {
  const r = await fetch(`https://photon.komoot.io/api/?limit=1&q=${encodeURIComponent(q)}`);
  if (!r.ok) return null;
  const f = (await r.json()).features?.[0];
  if (!f) return null;
  const p = f.properties ?? {};
  const label = [p.name, p.street && p.housenumber ? p.street + ' ' + p.housenumber : p.street, p.district, p.city, p.state, p.postcode, p.country].filter(Boolean).join(', ');
  return { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], label };
}

/**
 * Busca una dirección y devuelve su ubicación (o null). Acepta también coordenadas o un enlace de Google Maps.
 * Prueba OpenStreetMap (Nominatim), luego Photon (búsqueda aproximada) y por último versiones más cortas
 * de la dirección (sin calle → colonia/ciudad/estado).
 */
export async function geocode(address: string): Promise<GeoResult | null> {
  const q = address.trim();
  if (!q) return null;
  const c = parseCoords(q);
  if (c) return c;
  const tries: (() => Promise<GeoResult | null>)[] = [() => nominatim(q), () => photon(q)];
  const parts = q.split(',').map((x) => x.trim()).filter(Boolean);
  for (let i = 1; i < parts.length; i++) {
    const sub = parts.slice(i).join(', ');
    if (/^\d{5}$/.test(parts[i])) tries.push(() => nominatim(parts[i] + ', México'));
    tries.push(() => nominatim(sub));
  }
  for (const t of tries) {
    try {
      const r = await t();
      if (r) return r;
    } catch {
      /* siguiente intento */
    }
  }
  return null;
}

export interface Weather {
  temp: number;
  code: number;
  wind: number;
  humidity: number;
  days: { date: string; code: number; max: number; min: number; rain: number }[];
}

const cache = new Map<string, { t: number; w: Weather }>();

/** Clima actual y de los próximos 5 días (°C, km/h). Se guarda 15 min en memoria. */
export async function weatherAt(lat: number, lng: number): Promise<Weather> {
  const k = lat.toFixed(3) + ',' + lng.toFixed(3);
  const c = cache.get(k);
  if (c && Date.now() - c.t < 15 * 60 * 1000) return c.w;
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    '&current=temperature_2m,weather_code,wind_speed_10m,relative_humidity_2m' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=5';
  const r = await fetch(url);
  if (!r.ok) throw new Error('No se pudo consultar el clima');
  const j = await r.json();
  const w: Weather = {
    temp: j.current.temperature_2m,
    code: j.current.weather_code,
    wind: j.current.wind_speed_10m,
    humidity: j.current.relative_humidity_2m,
    days: (j.daily.time as string[]).map((d, i) => ({
      date: d,
      code: j.daily.weather_code[i],
      max: j.daily.temperature_2m_max[i],
      min: j.daily.temperature_2m_min[i],
      rain: j.daily.precipitation_probability_max?.[i] ?? 0,
    })),
  };
  cache.set(k, { t: Date.now(), w });
  return w;
}

/** Descripción del código de clima WMO. */
export function weatherText(code: number): string {
  if (code === 0) return 'Despejado';
  if (code <= 2) return 'Parcialmente nublado';
  if (code === 3) return 'Nublado';
  if (code <= 48) return 'Niebla';
  if (code <= 57) return 'Llovizna';
  if (code <= 67) return 'Lluvia';
  if (code <= 77) return 'Nieve';
  if (code <= 82) return 'Chubascos';
  if (code <= 86) return 'Nevadas';
  return 'Tormenta';
}
