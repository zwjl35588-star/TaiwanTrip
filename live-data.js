// Shared by the toolbox and the itinerary. Loading this file sends no requests.
const taipeiCalendar = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' });
const taipeiClock = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: 'long', day: 'numeric',
  weekday: 'long', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
const WEATHER_LOCATIONS = [
  { name: '台北', lat: 25.033, lng: 121.565 },
  { name: '九份', lat: 25.109, lng: 121.845 },
  { name: '台中', lat: 24.147, lng: 120.673 },
  { name: '日月潭', lat: 23.865, lng: 120.916 },
  { name: '阿里山', lat: 23.511, lng: 120.803 },
  { name: '台南', lat: 22.999, lng: 120.212 },
];

const HOUR_MS = 3_600_000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const positiveNumber = value => Number.isFinite(value) && value > 0;

async function fetchTimedJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// Keep an in-memory copy when browser storage is unavailable. Concurrent opens share one request.
function createLiveResource(key, valid, isFresh, fetchSnapshot) {
  let snapshot = loadLocalData(key);
  let pending;

  return async function update(display) {
    const saved = valid(snapshot) ? snapshot : null;
    if (navigator.onLine === false) return display('offline', saved);
    if (saved && isFresh(saved)) return display('fresh', saved);
    display('loading', saved);
    pending ??= Promise.resolve().then(fetchSnapshot).then(result => {
      saveLocalData(key, result);
      snapshot = result;
      return result;
    }).finally(() => { pending = null; });
    let result;
    try {
      result = await pending;
    } catch {
      return display('offline', saved);
    }
    display('fresh', result);
  };
}

function createFxResource(currencyCodes) {
  function invertRates(raw, getKey) {
    const rates = { TWD: 1 };
    for (const code of currencyCodes) {
      if (code === 'TWD') continue;
      const quote = raw?.[getKey(code)];
      if (!positiveNumber(quote) || !positiveNumber(1 / quote)) throw new Error('Invalid exchange rate');
      rates[code] = 1 / quote;
    }
    return rates;
  }

  async function getRates() {
    const primary = 'https://open.er-api.com/v6/latest/TWD';
    try {
      const data = await fetchTimedJson(primary);
      if (data?.result !== 'success' || data.base_code !== 'TWD') throw new Error('Invalid TWD quote');
      const rates = invertRates(data.rates, code => code);
      const fetchedAt = Date.now();
      const updated = positiveNumber(data.time_last_update_unix) ? new Date(data.time_last_update_unix * 1000) : null;
      return {
        rates, fetchedAt, source: 'exchange-rate-api',
        updatedDate: updated && Number.isFinite(updated.getTime()) ? taipeiCalendar.format(updated) : taipeiCalendar.format(fetchedAt),
        nextUpdateAt: positiveNumber(data.time_next_update_unix) ? data.time_next_update_unix * 1000 : null,
      };
    } catch {
      const data = await fetchTimedJson('https://latest.currency-api.pages.dev/v1/currencies/twd.min.json');
      const fetchedAt = Date.now();
      return {
        rates: invertRates(data?.twd, code => code.toLowerCase()),
        fetchedAt, source: 'currency-api',
        updatedDate: DATE_PATTERN.test(data?.date) ? data.date : taipeiCalendar.format(fetchedAt),
        nextUpdateAt: null,
      };
    }
  }

  return createLiveResource(
    'tw_fx_rates_cache_v1',
    data => positiveNumber(data?.fetchedAt) && DATE_PATTERN.test(data.updatedDate)
      && data.rates?.TWD === 1 && currencyCodes.every(code => positiveNumber(data.rates?.[code])),
    data => Date.now() < (positiveNumber(data.nextUpdateAt) ? data.nextUpdateAt : data.fetchedAt + 24 * HOUR_MS),
    getRates,
  );
}

function validWeatherDay(day) {
  return DATE_PATTERN.test(day?.date) && Number.isInteger(day.code) && day.code >= 0
    && Number.isFinite(day.min) && Number.isFinite(day.max) && day.min <= day.max
    && Number.isFinite(day.rain) && day.rain >= 0 && day.rain <= 100;
}

function weatherForToday(snapshot) {
  const today = taipeiCalendar.format();
  const days = snapshot?.forecasts?.map(forecast => forecast.find(day => day.date === today));
  return days?.every(Boolean) ? days : null;
}

function createWeatherResource() {
  async function getForecasts() {
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({
      latitude: WEATHER_LOCATIONS.map(({ lat }) => lat.toFixed(3)).join(','),
      longitude: WEATHER_LOCATIONS.map(({ lng }) => lng.toFixed(3)).join(','),
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      timezone: 'Asia/Taipei', forecast_days: 2,
    });
    const data = await fetchTimedJson(url);
    if (!Array.isArray(data) || data.length !== WEATHER_LOCATIONS.length) throw new Error('Missing weather locations');
    const forecasts = data.map(({ daily }) => {
      if (!Array.isArray(daily?.time)) throw new Error('Missing forecast dates');
      return daily.time.map((date, index) => ({
        date, code: daily.weather_code?.[index],
        min: daily.temperature_2m_min?.[index], max: daily.temperature_2m_max?.[index],
        rain: daily.precipitation_probability_max?.[index],
      })).filter(validWeatherDay);
    });
    const snapshot = { fetchedAt: Date.now(), forecasts };
    if (!weatherForToday(snapshot)) throw new Error('Missing forecasts for the current Taiwan date');
    return snapshot;
  }

  return createLiveResource(
    'tw_weather_cache_v1',
    data => positiveNumber(data?.fetchedAt) && Array.isArray(data.forecasts)
      && data.forecasts.length === WEATHER_LOCATIONS.length
      && data.forecasts.every(days => Array.isArray(days) && days.every(validWeatherDay)),
    data => Date.now() - data.fetchedAt < 6 * HOUR_MS && Boolean(weatherForToday(data)),
    getForecasts,
  );
}

const WMO_WEATHER = new Map([
  [0, ['☀️', '晴']], [1, ['🌤️', '大致晴朗']], [2, ['⛅', '局部多云']], [3, ['☁️', '阴']],
  ...[45, 48].map(code => [code, ['🌫️', '雾']]),
  ...[51, 53, 55].map(code => [code, ['🌦️', '毛毛雨']]),
  ...[56, 57, 66, 67].map(code => [code, ['🌧️', '冻雨']]),
  [61, ['🌧️', '小雨']], [63, ['🌧️', '中雨']], [65, ['🌧️', '大雨']],
  ...[71, 73, 75, 77].map(code => [code, ['❄️', '降雪']]),
  [80, ['🌦️', '阵雨']], [81, ['🌧️', '中等阵雨']], [82, ['🌧️', '强阵雨']],
  ...[85, 86].map(code => [code, ['🌨️', '阵雪']]),
  [95, ['⛈️', '雷雨']], [96, ['⛈️', '雷雨夹冰雹']], [99, ['⛈️', '强雷雨夹冰雹']],
]);

function weatherAdvice([taipei, jiufen, , , alishan, tainan]) {
  const tips = [];
  if (alishan.min <= 10) tips.push(`阿里山最低约 ${alishan.min}°C，看日出带厚羽绒或防风外套`);
  if (taipei.rain >= 50 || jiufen.rain >= 50) {
    const rainyStops = [taipei.rain >= 50 && '台北', jiufen.rain >= 50 && '九份'].filter(Boolean).join('、');
    tips.push(`${rainyStops}降雨概率较高，备折叠伞和防滑鞋`);
  }
  if (tips.length) return `${tips.join('。')}。`;
  const difference = Math.round(tainan.max - alishan.min);
  return difference >= 8
    ? `台南白天最高与阿里山清晨最低相差约 ${difference}°C，建议叠穿，方便加减衣物。`
    : '山区早晚比白天凉，建议带件轻便外套。';
}

// NOAA solar calculations (Meeus), using Taiwan local calendar dates and a fixed UTC+8 offset.
// https://gml.noaa.gov/grad/solcalc/calcdetails.html
function solarEventMinutes(date, lat, lng, morning, zenith = 90.833) {
  const toRadians = degrees => degrees * Math.PI / 180;
  const toDegrees = radians => radians * 180 / Math.PI;
  const localMidnightJD = date.getTime() / 86_400_000 + 2440587.5 - 8 / 24;
  const latitude = toRadians(lat);

  // Re-evaluate the Sun's position at the estimated event time.
  let minutes = morning ? 360 : 1080;
  for (let pass = 0; pass < 2; pass++) {
    const t = (localMidnightJD + minutes / 1440 - 2451545) / 36525;
    const meanLongitude = toRadians((280.46646 + t * (36000.76983 + 0.0003032 * t)) % 360);
    const anomaly = toRadians(357.52911 + t * (35999.05029 - 0.0001537 * t));
    const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
    const centre = Math.sin(anomaly) * (1.914602 - t * (0.004817 + 0.000014 * t))
      + Math.sin(2 * anomaly) * (0.019993 - 0.000101 * t) + Math.sin(3 * anomaly) * 0.000289;
    const omega = toRadians(125.04 - 1934.136 * t);
    const sunLongitude = meanLongitude + toRadians(centre - 0.00569 - 0.00478 * Math.sin(omega));
    const meanObliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - 0.001813 * t))) / 60) / 60;
    const obliquity = toRadians(meanObliquity + 0.00256 * Math.cos(omega));
    const declination = Math.asin(Math.sin(obliquity) * Math.sin(sunLongitude));
    const y = Math.tan(obliquity / 2) ** 2;
    const equationOfTime = 4 * toDegrees(y * Math.sin(2 * meanLongitude) - 2 * eccentricity * Math.sin(anomaly)
      + 4 * eccentricity * y * Math.sin(anomaly) * Math.cos(2 * meanLongitude)
      - y ** 2 / 2 * Math.sin(4 * meanLongitude) - 1.25 * eccentricity ** 2 * Math.sin(2 * anomaly));
    const cosHourAngle = (Math.cos(toRadians(zenith)) - Math.sin(latitude) * Math.sin(declination))
      / (Math.cos(latitude) * Math.cos(declination));
    if (Math.abs(cosHourAngle) > 1) return null;
    const hourAngle = toDegrees(Math.acos(cosHourAngle));
    minutes = 720 - 4 * (lng + (morning ? hourAngle : -hourAngle)) - equationOfTime + 8 * 60;
  }
  return Number.isFinite(minutes) ? Math.round(minutes) : null;
}

function formatSolarTime(minutes) {
  const localMinutes = (minutes % 1440 + 1440) % 1440;
  return `${String(Math.floor(localMinutes / 60)).padStart(2, '0')}:${String(localMinutes % 60).padStart(2, '0')}`;
}
