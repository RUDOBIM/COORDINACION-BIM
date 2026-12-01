/** Ubicación de proyectos (OpenStreetMap / Nominatim) y clima del emplazamiento (Open-Meteo). Sin claves. */

export interface GeoResult {
  lat: number;
  lng: number;
  label: string;
}

/** Busca una dirección y devuelve su ubicación (o null si no la encuentra). */
export async function geocode(address: string): Promise<GeoResult | null> {
  const q = address.trim();
  if (!q) return null;
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=es&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error('No se pudo consultar el mapa (' + r.status + ')');
  const j = (await r.json()) as { lat: string; lon: string; display_name: string }[];
  if (!j.length) return null;
  return { lat: +j[0].lat, lng: +j[0].lon, label: j[0].display_name };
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
