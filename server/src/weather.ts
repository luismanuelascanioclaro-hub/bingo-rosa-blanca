import type { WeatherInfo } from '@kimo/shared';

const WMO_CODES: Record<number, string> = {
  0: 'Despejado',
  1: 'Mayormente despejado',
  2: 'Parcialmente nublado',
  3: 'Nublado',
  45: 'Neblina',
  48: 'Niebla densa',
  51: 'Llovizna ligera',
  53: 'Llovizna moderada',
  55: 'Llovizna fuerte',
  61: 'Lluvia ligera',
  63: 'Lluvia moderada',
  65: 'Lluvia fuerte',
  80: 'Chubascos ligeros',
  81: 'Chubascos moderados',
  82: 'Chubascos fuertes',
  95: 'Tormenta eléctrica',
};

let cachedWeather: WeatherInfo | null = null;
let cachedAt = 0;
let currentCity = process.env.KIMO_CITY || 'Ocaña';

export async function getWeather(cityOverride?: string, force = false): Promise<WeatherInfo | null> {
  const targetCity = (cityOverride || currentCity).trim() || 'Ocaña';
  const now = Date.now();

  if (
    !force &&
    cachedWeather &&
    targetCity.toLowerCase() === currentCity.toLowerCase() &&
    now - cachedAt < 15 * 60 * 1000
  ) {
    return cachedWeather;
  }

  try {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      targetCity
    )}&count=1&language=es&format=json`;
    const geoRes = await fetch(geoUrl);
    if (!geoRes.ok) return cachedWeather;

    const geoData = (await geoRes.json()) as {
      results?: Array<{ name: string; country?: string; latitude: number; longitude: number }>;
    };
    const place = geoData.results?.[0];
    if (!place) return cachedWeather;

    const wxUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      `&current=temperature_2m,weather_code,wind_speed_10m&timezone=auto`;
    const wxRes = await fetch(wxUrl);
    if (!wxRes.ok) return cachedWeather;

    const wxData = (await wxRes.json()) as {
      current?: { temperature_2m: number; weather_code: number; wind_speed_10m: number };
    };
    if (!wxData.current) return cachedWeather;

    currentCity = place.name;
    cachedWeather = {
      city: place.country ? `${place.name}, ${place.country}` : place.name,
      tempC: Math.round(wxData.current.temperature_2m),
      condition: WMO_CODES[wxData.current.weather_code] ?? 'Variable',
      windKmh: Math.round(wxData.current.wind_speed_10m),
      updatedAt: new Date().toISOString(),
    };
    cachedAt = now;
    return cachedWeather;
  } catch (err) {
    console.error('[KIMO Weather] Error consultando clima:', err);
    return cachedWeather;
  }
}

export function getCachedWeather(): WeatherInfo | null {
  return cachedWeather;
}
