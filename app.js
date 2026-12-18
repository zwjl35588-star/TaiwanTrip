const GOATCOUNTER_CODE = '';
// 全站小红书攻略笔记链接，更新时保留完整分享参数。
const XHS_POST_URL = 'https://www.xiaohongshu.com/discovery/item/6b255eb2000000000f031395?source=webshare&xhsshare=pc_web&xsec_token=ABSJ02plRRrI9fS1pPwiC7BHMZRx2i36irkFjbsEMjBVQ=&xsec_source=pc_share';
const XHS_ACCOUNT_ID = '';

const PLAN_STORAGE_KEY = `tw_trip_workspace_v1:${new URL('.', window.location.href).pathname}`;
const CHECKLIST_STORAGE_KEY = 'tw_student_checklist_v1';
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const VISIT_STATUSES = { planned: '想去', visited: '已打卡', skipped: '跳过' };
// 台湾银行 2026-12-14 参考牌价。每单位外币约合的新台币，取买卖中间值。
const CURRENCIES = [
  { code: 'TWD', label: '新台币', rate: 1 },
  { code: 'CNY', label: '人民币', rate: 4.94 },
  { code: 'MYR', label: '马币', rate: 7.66 },
  { code: 'GBP', label: '英镑', rate: 42.63 },
  { code: 'USD', label: '美元', rate: 33.05 },
  { code: 'AUD', label: '澳元', rate: 21.49 },
];

let trip;
let DAY_META;
let SPOTS;
let pool;
let sourceDayMeta;
let plans;
let dayNumbers;
let scheduledSpots;
let planDays;
const planner = {
  departureDate: '', nickname: '', duration: 9, pace: 'full',
  spots: {}, additions: {}, daily: {}, edits: {}, ...loadLocalData(PLAN_STORAGE_KEY),
};
const checklistState = loadLocalData(CHECKLIST_STORAGE_KEY);
let currentDay = 'all';      // 'all' 或行程天数
let quickFilter = 'all';     // 'all' | '必去' | '夜市' | 'student'
let searchQuery = '';
let activeSpotId = null;

let map;
let markersLayer;
let routesLayer;
const markerMap = new Map();
const expandedSpots = new Set();
const unavailableSpotPhotos = new Set();
const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => htmlEntities[character]);
}

function loadLocalData(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '{}') || {};
  } catch {
    return {};
  }
}

function saveLocalData(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (error) {
    console.warn('localStorage unavailable:', error);
  }
}

function initAnalytics() {
  const code = GOATCOUNTER_CODE.trim();
  if (!code) return;
  const script = document.createElement('script');
  script.async = true;
  script.dataset.goatcounter = `https://${code}.goatcounter.com/count`;
  script.src = 'https://gc.zgo.at/count.js';
  document.head.append(script);
}

function getTripDate(day) {
  if (!planner.departureDate) return null;
  // 日期输入代表日历日期，用 UTC 运算避免浏览器时区或夏令时造成跨日。
  const date = new Date(`${planner.departureDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + Number(day) - 1);
  return date;
}

function formatTripDate(day) {
  const date = getTripDate(day);
  if (!date) return '';
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dayOfMonth = String(date.getUTCDate()).padStart(2, '0');
  return `${month}/${dayOfMonth} ${WEEKDAYS[date.getUTCDay()]}`;
}

function getDayLabel(day) {
  const date = formatTripDate(day);
  return date ? `${DAY_META[day].label} · ${date}` : DAY_META[day].label;
}

function getClosureWarning(spot) {
  if (!spot) return '';
  const weekday = getTripDate(spot.day)?.getUTCDay();
  if (weekday === undefined || !spot.openDays || spot.openDays.includes(weekday)) return '';
  const closure = spot.closureText || `${spot.name}通常不营业，建议调换行程。`;
  return `⚠️ 当天为${WEEKDAYS[weekday]}，${closure}`;
}

function renderClosureWarning(spot) {
  if (!spot.openDays) return '';
  const warning = getClosureWarning(spot);
  return `<p class="closure-warning" data-closure-spot="${escapeHtml(spot.id)}" ${warning ? '' : 'hidden'}>${escapeHtml(warning)}</p>`;
}

function renderSolarHint(spot) {
  if (!['spot-7', 'spot-11', 'spot-18'].includes(spot.id)) return '';
  const scheduledDate = getTripDate(spot.day);
  const date = scheduledDate || new Date(`${taipeiCalendar.format()}T00:00:00Z`);
  const calendarDate = date.toISOString().slice(0, 10);
  const sunrise = spot.id === 'spot-18';
  // Zhushan's eastern ridge delays first sight of the Sun. A 5° horizon
  // correction approximates the railway's published winter viewing times.
  const zenith = sunrise ? 90.833 - 5 : 90.833;
  const event = solarEventMinutes(date, spot.lat, spot.lng, sunrise, zenith);
  if (event === null) return '';
  const when = scheduledDate ? calendarDate.slice(5).replace('-', '/') : '今日参考';
  let tip = '建议提前 40 分钟占位';
  if (spot.id === 'spot-11') {
    const twilight = solarEventMinutes(date, spot.lat, spot.lng, false, 96);
    tip = `建议 ${formatSolarTime(event - 45)} 前登顶`;
    if (twilight !== null) tip += `，暮光至约 ${formatSolarTime(twilight)}，可拍蓝调`;
  }
  if (sunrise) tip = '提前查询祝山线发车时间';
  const time = formatSolarTime(event);
  const basis = sunrise ? '台湾时间，含祝山东侧山脊近似修正。请以林铁公告为准。' : '台湾时间，按标准地平线估算，实景受地形和天气影响。';
  return `<p class="solar-hint" title="${basis}">
    <span aria-hidden="true">${sunrise ? '🌅' : '🌇'}</span>
    <span>${when} ${sunrise ? '日出' : '日落'}约 <time datetime="${calendarDate}T${time}+08:00">${time}</time>，${tip}</span>
  </p>`;
}

function getVisitStatus(spotId) {
  const status = planner.spots?.[spotId]?.status;
  return Object.hasOwn(VISIT_STATUSES, status) ? status : 'planned';
}

function updateVisitPlan(spotId, changes) {
  planner.spots ??= {};
  planner.spots[spotId] = { ...planner.spots[spotId], ...changes };
  persistPlanner();
}

function updateCheckInProgress() {
  const active = getSelectedSpots();
  const visited = active.filter(spot => getVisitStatus(spot.id) === 'visited').length;
  document.getElementById('check-in-progress').textContent = `已打卡 ${visited}/${active.length}`;
}

// 生成 Google Maps 零 API 费直达链接
function getGoogleMapsUrl(spot) {
  const query = new URLSearchParams({ api: '1', query: spot.name });
  if (spot.placeId) query.set('query_place_id', spot.placeId);
  return `https://www.google.com/maps/search/?${query}`;
}

// 学生票标签样式映射
function getPolicyBadgeClass(status) {
  switch (status) {
    case 'isic':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'online_deal':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'local_only':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    default:
      return 'bg-stone-100 text-stone-700 border-stone-200';
  }
}

// 显示底部轻量 Toast
let toastTimer = null;
function showToast(message, undo) {
  const toast = document.getElementById('toast');
  const button = document.getElementById('toast-undo');
  const dialogs = document.querySelectorAll('dialog[open]:not(.onboarding-hero)');
  (dialogs[dialogs.length - 1] || document.body).append(toast);
  document.getElementById('toast-message').textContent = message;
  toast.hidden = false;
  button.hidden = !undo;
  const dismiss = () => { toast.hidden = true; button.onclick = null; };
  button.onclick = undo ? () => { dismiss(); undo(); } : null;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(dismiss, undo ? 3000 : 2400);
}

async function copyTextToClipboard(text, successMsg, feedback = showToast) {
  const selection = document.createElement('textarea');
  const openDialogs = document.querySelectorAll('dialog[open]');
  const activeDialog = openDialogs[openDialogs.length - 1];
  selection.value = text;
  selection.setAttribute('readonly', '');
  selection.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
  (activeDialog || document.body).append(selection);
  selection.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
    if (!copied && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  } finally {
    selection.remove();
  }
  if (copied) {
    feedback(successMsg || '已复制到剪贴板');
    if (feedback !== showToast) showToast(successMsg || '已复制到剪贴板');
  } else {
    const dialog = document.getElementById('clipboard-modal');
    const field = document.getElementById('clipboard-text');
    field.value = text;
    dialog.showModal();
    field.select();
  }
}

// 初始化 Leaflet 地图
function initMap() {
  map = L.map('map', {
    maxZoom: 19,
    zoomControl: false
  });
  const route = getSelectedSpots().filter(isMapSpot);
  if (route.length) {
    fitRoute(route, false);
  } else {
    map.setView([0, 0], 2);
  }

  L.control.zoom({ position: 'bottomright' }).addTo(map);
  map.attributionControl.setPrefix(false);

  const nlsc = L.tileLayer('https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}', {
    attribution: '© 內政部國土測繪中心',
    maxZoom: 19
  });
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19
  });
  const warning = document.getElementById('basemap-status');
  const mapElement = map.getContainer();

  map.on('layeradd', ({ layer }) => {
    if (layer === nlsc || layer === osm) {
      mapElement.classList.toggle('osm-basemap', layer === osm);
      warning.hidden = true;
    }
  });

  watchBasemap(nlsc, () => {
    map.removeLayer(nlsc);
    osm.addTo(map);
  }, 3);
  watchBasemap(osm, () => { warning.hidden = false; });

  const initialBasemap = trip.defaultBasemap === 'osm' ? osm : nlsc;
  initialBasemap.addTo(map);
  const basemapControl = L.control.layers({ '台湾中文电子地图': nlsc, OpenStreetMap: osm }, {}, {
    position: 'topright'
  }).addTo(map);
  const toggle = basemapControl.getContainer().querySelector('.leaflet-control-layers-toggle');
  toggle.title = '切换底图';
  toggle.setAttribute('aria-label', '切换底图');

  routesLayer = L.layerGroup().addTo(map);
  markersLayer = L.layerGroup().addTo(map);
}

function watchBasemap(layer, onUnavailable, consecutiveErrorLimit = Infinity) {
  let consecutiveErrors = 0;
  let hasLoadedTile = false;
  let timeout;

  // 等 Leaflet 更新完当前瓦片，再移除底图。
  const reportUnavailable = () => queueMicrotask(() => {
    if (map.hasLayer(layer)) onUnavailable();
  });

  layer.on('loading', () => {
    consecutiveErrors = 0;
    hasLoadedTile = false;
    clearTimeout(timeout);
    timeout = setTimeout(reportUnavailable, 10000);
  });
  layer.on('tileload', () => {
    consecutiveErrors = 0;
    hasLoadedTile = true;
    clearTimeout(timeout);
    if (map.hasLayer(layer)) document.getElementById('basemap-status').hidden = true;
  });
  layer.on('tileerror', () => {
    if (++consecutiveErrors === consecutiveErrorLimit) reportUnavailable();
  });
  layer.on('load', () => {
    clearTimeout(timeout);
    if (!hasLoadedTile) reportUnavailable();
  });
  layer.on('remove', () => clearTimeout(timeout));
}

function fitRoute(spots, animate) {
  if (!spots.length) return;
  const bounds = L.latLngBounds(spots.map(s => [s.lat, s.lng]));
  const options = { padding: [46, 46], maxZoom: 14 };
  if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    map.stop();
    map.flyToBounds(bounds, { ...options, duration: 0.65 });
  } else {
    map.fitBounds(bounds, { ...options, animate: false });
  }
}

function isMapSpot(spot) {
  return Number.isFinite(spot.lat) && Number.isFinite(spot.lng);
}

function getSelectedSpots() {
  return scheduledSpots.filter(spot => getVisitStatus(spot.id) !== 'skipped');
}

function getArrivalStop() {
  const arrivalId = planDays[0]?.arrivalId || (planner.edits[planKey()] ? 'spot-1' : null);
  if (!arrivalId) return null;
  const stops = getSelectedSpots().filter(isMapSpot);
  // The airport is kept as a unique selectable spot on the return day.
  // On generated schedules its arrival is an implicit first connection.
  if (stops[0]?.day !== 1 || !stops.some(spot => spot.id === arrivalId && spot.day === planner.duration)) return null;
  return { ...pool.get(arrivalId), day: 1, order: 0 };
}

function getFilteredSpots() {
  const query = searchQuery.trim().toLowerCase();
  return scheduledSpots.filter(spot => {
    if (currentDay !== 'all' && spot.day !== currentDay) return false;
    if (quickFilter === '必去' && !spot.must) return false;
    if (quickFilter === '夜市' && spot.category !== '夜市') return false;
    if (quickFilter === 'student' && !['isic', 'online_deal', 'local_only'].includes(spot.studentPolicy?.status)) return false;
    const haystack = [
      spot.name, spot.category, spot.address, spot.studentPolicy?.label,
      spot.studentPolicy?.detail, ...(spot.reviews?.pros || []), spot.reviews?.pitfall,
    ].join(' ').toLowerCase();
    return !query || haystack.includes(query);
  });
}

// 渲染顶部天数胶囊按钮
function renderDayPills() {
  const container = document.getElementById('day-pills-container');
  let html = `
    <button
      data-day="all"
      type="button"
      aria-pressed="${currentDay === 'all'}"
      class="day-pill shrink-0 px-3 py-1 rounded-full text-xs font-semibold transition cursor-pointer ${
        currentDay === 'all'
          ? 'bg-[#37352F] text-white shadow-sm'
          : 'bg-notionBg text-notionText border border-notionBorder hover:bg-[#ECECE8]'
      }"
    >
        全部${dayNumbers.length}天
    </button>
  `;

  for (const d of dayNumbers) {
    const meta = DAY_META[d];
    const isActive = currentDay === d;
    html += `
      <button
        data-day="${d}"
        type="button"
        aria-pressed="${isActive}"
        class="day-pill shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
          isActive
            ? 'text-white shadow-sm'
            : 'bg-white text-notionText border border-notionBorder hover:bg-notionBg'
        }"
        style="${isActive ? `background-color: ${escapeHtml(meta.color)}; border-color: ${escapeHtml(meta.color)};` : ''}"
      >
        <span class="w-2 h-2 rounded-full" style="background-color: ${isActive ? '#FFFFFF' : escapeHtml(meta.color)};"></span>
        <span>${escapeHtml(getDayLabel(d))}</span>
      </button>
    `;
  }

  container.innerHTML = html;

  container.querySelectorAll('.day-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.day;
      currentDay = val === 'all' ? 'all' : Number(val);
      activeSpotId = null;
      renderDayPills();
      renderAll(true);
    });
  });
}

// 渲染地图锚点与路线连线
function renderMap(spots, shouldFitBounds = false) {
  routesLayer.clearLayers();
  markersLayer.clearLayers();
  markerMap.clear();

  // 1. 绘制路线折线
  if (currentDay === 'all') {
    // 全程用淡色虚线串联，再按天画实线。
    const arrival = !searchQuery.trim() && quickFilter === 'all' ? getArrivalStop() : null;
    const allCoords = [...(arrival ? [arrival] : []), ...spots].map(s => [s.lat, s.lng]);
    if (allCoords.length > 1) {
      L.polyline(allCoords, {
        color: '#94A3B8',
        weight: 2,
        opacity: 0.55,
        dashArray: '6, 8'
      }).addTo(routesLayer);
    }
  }

  // 按天分组绘制彩色实线
  const byDay = {};
  spots.forEach(s => {
    if (!byDay[s.day]) byDay[s.day] = [];
    byDay[s.day].push(s);
  });
  if (currentDay === 1 && quickFilter === 'all' && !searchQuery.trim() && byDay[1]?.length) {
    const arrival = getArrivalStop();
    if (arrival) byDay[1].unshift(arrival);
  }

  Object.keys(byDay).forEach(dayNum => {
    const daySpots = byDay[dayNum];
    if (daySpots.length > 1) {
      const coords = daySpots.map(s => [s.lat, s.lng]);
      L.polyline(coords, {
        color: DAY_META[dayNum].color,
        weight: currentDay === 'all' ? 3 : 4,
        opacity: 0.85,
        lineJoin: 'round'
      }).addTo(routesLayer);
    }
  });

  // 2. 绘制自定义圆形数字锚点
  spots.forEach(spot => {
    const color = DAY_META[spot.day].color;
    const labelNum = currentDay === 'all' ? `D${spot.day}` : `${spot.order}`;
    const isActive = spot.id === activeSpotId;

    const icon = L.divIcon({
      className: 'custom-marker-wrap',
      html: `<div class="marker-pin ${isActive ? 'active' : ''} ${planner.style === 'food' && FOOD_SPOTS.has(spot.id) ? 'route-food' : ''}" data-visit-status="${getVisitStatus(spot.id)}" style="background-color: ${escapeHtml(color)}; color: #fff;">${escapeHtml(labelNum)}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -16]
    });

    const marker = L.marker([spot.lat, spot.lng], { icon, title: spot.name });
    const tooltip = document.createElement('span');
    tooltip.textContent = spot.name;
    marker.bindTooltip(tooltip, { direction: 'top', offset: [0, -15], className: 'route-tooltip' });

    // 每次打开时读取当前出发日期，避免显示旧的休馆提示。
    marker.bindPopup(() => {
      const popup = marker.getPopup();
      const size = map.getSize();
      const mapTop = map.getContainer().getBoundingClientRect().top;
      const statusBottom = document.getElementById('map-status-title').parentElement.getBoundingClientRect().bottom;
      const topPadding = Math.max(52, statusBottom - mapTop + 8);
      popup.options.minWidth = Math.max(0, Math.min(268, size.x - 32));
      popup.options.maxWidth = popup.options.minWidth;
      popup.options.autoPanPaddingTopLeft = [12, topPadding];
      popup.options.autoPanPaddingBottomRight = [12, 12];
      popup.options.maxHeight = Math.max(64, size.y - topPadding - 44);
      return popupHtmlForSpot(spot);
    }, { autoPanPadding: [12, 12] });
    marker.on('popupopen', ({ popup }) => {
      popup.getElement().onclick = event => {
        if (event.target.closest('[data-popup-details]')) selectSpot(spot.id, false, true);
      };
    });
    marker.on('click', () => {
      const sideBySide = window.matchMedia('(min-width: 1024px)').matches;
      selectSpot(spot.id, false, sideBySide);
    });

    marker.addTo(markersLayer);
    markerMap.set(spot.id, marker);
  });

  updateMapStatus(spots);
  if (shouldFitBounds) fitRoute(spots, true);
}

function renderSpotBanner(spot, heading, isPopup = false) {
  const hasPhoto = spot.image && !unavailableSpotPhotos.has(spot.image);
  const credit = spot.imageAttribution;
  const focusY = Number.isFinite(spot.imageFocusY) ? spot.imageFocusY : 50;
  const photoCredit = credit ? `
    <a href="${escapeHtml(credit.source)}" title="${escapeHtml(`${spot.imageCredit || '图源'} · ${credit.title} · ${credit.author} · 缩放并压缩为 JPEG`)}" target="_blank" rel="noopener noreferrer">图源：${escapeHtml(credit.author)}</a>
    <a href="${escapeHtml(credit.licenseUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(credit.license)}</a>
  ` : escapeHtml(spot.imageCredit || '');
  return `
    <div class="spot-banner ${isPopup ? 'spot-popup-heading' : 'spot-card-heading'} ${hasPhoto ? 'spot-banner-with-photo' : ''}" style="background: ${escapeHtml(spot.coverGradient)}; --spot-photo-focus: ${focusY}%;">
      ${hasPhoto ? `<img class="spot-banner-image" src="${escapeHtml(spot.image)}" alt="${escapeHtml(spot.name)}实景" loading="${isPopup ? 'eager' : 'lazy'}" decoding="async" />` : ''}
      ${heading}
      ${hasPhoto && photoCredit ? `<div class="spot-photo-credit">${photoCredit}</div>` : ''}
    </div>
  `;
}

function popupHtmlForSpot(spot) {
  const heading = `
    <div class="spot-banner-caption flex items-center gap-2 min-w-0">
      <span class="spot-banner-emoji text-lg">${escapeHtml(spot.emoji)}</span>
      <div class="min-w-0">
        <div class="text-[10px] font-medium opacity-90">${escapeHtml(getDayLabel(spot.day))} · ${escapeHtml(spot.category)}</div>
        <div class="spot-popup-name text-xs font-bold">${escapeHtml(spot.name)}</div>
      </div>
    </div>
  `;
  return `
    <div class="font-sans">
      ${renderClosureWarning(spot)}
      ${renderSpotBanner(spot, heading, true)}
      <div class="p-3 bg-white space-y-2">
        ${renderSolarHint(spot)}
        <div class="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium border ${getPolicyBadgeClass(spot.studentPolicy.status)}">
          ${escapeHtml(spot.studentPolicy.label)}
        </div>
        <div class="text-[11px] text-[#787774] leading-snug">
          🕒 ${escapeHtml(spot.hours)}
        </div>
        <div class="flex items-center gap-1.5 pt-1">
          <a
            href="${escapeHtml(getGoogleMapsUrl(spot))}"
            target="_blank"
            rel="noopener noreferrer"
            class="spot-popup-navigation flex-1 text-center py-1.5 px-2 rounded-lg text-[11px] font-semibold bg-[#37352F] text-white hover:bg-[#22211D] transition no-underline"
          >
            📍 Google Maps
          </a>
          <button
            type="button"
            data-popup-details
            class="py-1.5 px-2.5 rounded-lg text-[11px] font-medium bg-[#F7F7F5] text-[#37352F] border border-[#E6E6E2] hover:bg-[#ECECE8] transition cursor-pointer"
          >
            看详情
          </button>
        </div>
      </div>
    </div>
  `;
}

function updateMapStatus(spots) {
  const statusTitle = document.getElementById('map-status-title');
  const statusSub = document.getElementById('map-status-sub');
  statusSub.classList.add('hidden', 'sm:block');
  if (currentDay === 'all') {
    statusTitle.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500"></span><span>${escapeHtml(trip.routeName)} · 全部${dayNumbers.length}天</span>`;
    statusSub.textContent = `当前显示 ${spots.length} 个锚点 · 点击气泡或右侧卡片联动`;
  } else {
    const meta = DAY_META[currentDay];
    statusTitle.innerHTML = `<span class="w-2 h-2 rounded-full" style="background-color:${escapeHtml(meta.color)}"></span><span>${escapeHtml(getDayLabel(currentDay))}</span>`;
    statusSub.textContent = meta.title;
  }
}

// 渲染右侧景点卡片列表
function renderSpotsList(spots) {
  const container = document.getElementById('spot-groups');
  document.getElementById('spot-count-label').textContent = `显示 ${spots.length} 个地点`;

  const isFiltering = quickFilter !== 'all' || Boolean(searchQuery.trim());
  const previousStops = new Map();
  const lastByDay = new Map();
  const transitPrevious = new Map();
  let lastStop = getArrivalStop();
  for (const spot of getSelectedSpots().filter(isMapSpot)) {
    const previous = lastByDay.get(spot.day);
    previousStops.set(spot.id, previous);
    transitPrevious.set(spot.id, previous || lastStop);
    lastByDay.set(spot.day, spot);
    lastStop = spot;
  }
  const groups = dayNumbers.map(day => {
    if (currentDay !== 'all' && currentDay !== day) return '';
    const daySpots = spots.filter(spot => spot.day === day);
    const emptyState = planner.edits[planKey()] ? null : DAY_META[day].emptyState;
    if (currentDay === 'all' && isFiltering && !daySpots.length) return '';
    return `
      <section class="space-y-2.5" aria-labelledby="day-group-${day}">
        ${renderDayHeader(day)}
        ${renderDailyFields(day)}
        ${daySpots.length ? daySpots.map(spot => spot.privateStop ? renderPrivateSpot(spot) :
          renderTransitConnector(transitPrevious.get(spot.id), spot) + renderSpotCard(spot, previousStops.get(spot.id))).join('') : emptyState ? renderEmptyDay(emptyState) : '<p class="text-xs text-notionMuted">这一天没有符合当前筛选的景点。</p>'}
      </section>
    `;
  }).join('');

  container.innerHTML = groups || `
    <div class="bg-white border border-notionBorder rounded-2xl p-6 text-center space-y-2">
      <h2 class="text-xs font-semibold text-notionText">没有找到匹配的景点</h2>
      <p class="text-[11px] text-notionMuted">试试切换天数、清空搜索词或点击“全部”筛选。</p>
    </div>
  `;
}

function renderDayHeader(day) {
  const meta = DAY_META[day];
  return `
    <div class="space-y-1.5">
      <h2 id="day-group-${day}" class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold">
        <span class="day-group-label" data-day-heading="${day}" style="--day-color:${escapeHtml(meta.color)}">${escapeHtml(getDayLabel(day))}</span>
        <span>${escapeHtml(meta.title)}</span>
      </h2>
      ${meta.transit ? `<p class="transport-note"><strong>交通</strong><span>${escapeHtml(meta.transit)}</span></p>` : ''}
      <div class="daily-tags" data-daily-tags="${day}">${renderDailyTags(day)}</div>
    </div>
  `;
}

function renderEmptyDay(emptyState) {
  const destination = SPOTS.find(spot => spot.id === emptyState.destinationId);
  return `
    <div class="bg-white border border-notionBorder rounded-2xl p-5 text-center space-y-2.5">
      <div class="text-3xl">${escapeHtml(emptyState.emoji)}</div>
      <h3 class="text-sm font-bold text-notionText">${escapeHtml(emptyState.title)}</h3>
      <p class="text-xs text-notionMuted leading-relaxed">${escapeHtml(emptyState.description)}</p>
      ${destination ? `<a
        href="${escapeHtml(getGoogleMapsUrl(destination))}"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#37352F] text-white hover:bg-[#22211D] transition"
      >
        <span>📍</span>
        <span>${escapeHtml(emptyState.destinationLabel)}</span>
      </a>` : ''}
    </div>
  `;
}

function renderPrivateSpot(spot) {
  return `<article class="private-stop" data-private-spot="${escapeHtml(spot.id)}">＋ 私藏点 <strong>${escapeHtml(spot.name)}</strong></article>`;
}

function transitUrl(previous, spot) {
  const query = new URLSearchParams({
    api: '1', origin: `${previous.lat},${previous.lng}`,
    destination: `${spot.lat},${spot.lng}`, travelmode: 'transit',
  });
  return `https://www.google.com/maps/dir/?${query}`;
}

function renderSpotCard(spot, previous) {
  const isActive = spot.id === activeSpotId;
  const visitStatus = getVisitStatus(spot.id);
  const note = planner.spots?.[spot.id]?.note || '';
  const expanded = expandedSpots.has(spot.id);
  const heading = `
    <div class="spot-banner-caption flex items-center gap-2.5 min-w-0">
      <div class="spot-banner-emoji w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center text-base shrink-0">
        ${escapeHtml(spot.emoji)}
      </div>
      <div class="spot-card-name flex items-baseline flex-wrap gap-x-1.5 gap-y-1 min-w-0">
        <h3 class="text-sm font-bold">${escapeHtml(spot.name)}</h3>
        <span class="spot-category">${escapeHtml(spot.category)}</span>
        <span class="spot-priority">${spot.must ? '★ 必去' : spot.custom ? '＋ 自由加点' : '备选'}</span>
        ${planner.style === 'food' && FOOD_SPOTS.has(spot.id) ? '<span class="food-spot">🍢 吃喝优先</span>' : ''}
      </div>
    </div>
    <div class="spot-rating text-right shrink-0">
      <div class="text-xs font-bold">★ ${spot.rating.toFixed(1)}</div>
      <div class="text-[10px] opacity-90">Google评分</div>
    </div>
  `;
  return `
    <article
      id="card-${escapeHtml(spot.id)}"
      data-spot-id="${escapeHtml(spot.id)}"
      data-visit-status="${visitStatus}"
      data-expanded="${expanded}"
      class="spot-card bg-white border border-notionBorder rounded-2xl overflow-hidden cursor-pointer ${isActive ? 'active-card' : 'hover:border-[#C8C8C2]'}"
    >
      ${renderClosureWarning(spot)}
      ${renderSpotBanner(spot, heading)}

      <p class="spot-highlight">${escapeHtml(spot.reviews.pros[0] || spot.studentPolicy.label)}</p>
      ${renderSolarHint(spot)}
      <div class="spot-quick-actions">
        <a href="${escapeHtml(getGoogleMapsUrl(spot))}" target="_blank" rel="noopener noreferrer" class="header-link" aria-label="在 Google Maps 打开">📍 地图</a>
        ${previous ? `<a href="${escapeHtml(transitUrl(previous, spot))}" target="_blank" rel="noopener noreferrer" class="header-link" data-prev-station>🗺️ 从上一站导航</a>` : ''}
        <label class="visit-choice"><span class="sr-only">打卡状态</span><select data-visit-select>${Object.entries(VISIT_STATUSES).map(([status, label]) => `<option value="${status}" ${status === visitStatus ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
        <button type="button" class="header-link" data-spot-expand aria-expanded="${expanded}" aria-controls="spot-detail-${escapeHtml(spot.id)}">${expanded ? '收起详情' : '展开详情'}</button>
      </div>
      <div class="spot-expand" id="spot-detail-${escapeHtml(spot.id)}" ${expanded ? '' : 'inert'}>
      <div class="spot-expand-inner">
      <div class="spot-card-content p-3.5 space-y-2.5">
        <!-- 海外留学生门票/优惠高亮条 -->
        <div class="p-2 rounded-xl border text-[11px] leading-relaxed ${getPolicyBadgeClass(spot.studentPolicy.status)}">
          <div class="font-bold">${escapeHtml(spot.studentPolicy.label)}</div>
          <div class="opacity-90 mt-0.5">${escapeHtml(spot.studentPolicy.detail)}</div>
        </div>

        <!-- 营业时间、门票与地址 -->
        <div class="space-y-1 text-[11px] text-notionText">
          <div class="flex items-start gap-1.5">
            <span class="shrink-0">🕒</span>
            <span><strong class="font-medium text-notionMuted">营业：</strong>${escapeHtml(spot.hours)}</span>
          </div>
          <div class="flex items-start gap-1.5">
            <span class="shrink-0">🎟️</span>
            <span><strong class="font-medium text-notionMuted">门票：</strong>${escapeHtml(spot.ticket)}</span>
          </div>
          <div class="flex items-start gap-1.5">
            <span class="shrink-0">📍</span>
            <span class="text-notionMuted">${escapeHtml(spot.address)}</span>
          </div>
        </div>

        <!-- Google 评价提炼（好评 + 避坑） -->
        <div class="bg-notionBg rounded-xl p-2.5 space-y-1.5 text-[11px] border border-notionBorder/70">
          <div class="space-y-0.5">
            ${spot.reviews.pros.map(p => `<div class="flex items-start gap-1.5 text-notionText"><span class="shrink-0">👍</span><span>${escapeHtml(p)}</span></div>`).join('')}
          </div>
          <div class="flex items-start gap-1.5 text-amber-800 pt-1 border-t border-notionBorder/70">
            <span class="shrink-0">⚠️</span>
            <span><strong>避坑：</strong>${escapeHtml(spot.reviews.pitfall)}</span>
          </div>
        </div>

        <!-- 底部操作按钮 -->
        <div class="flex items-center gap-2 pt-0.5">
          <a
            href="${escapeHtml(getGoogleMapsUrl(spot))}"
            target="_blank"
            rel="noopener noreferrer"
            class="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-semibold bg-[#37352F] hover:bg-[#22211D] text-white transition"
          >
            <span>📍</span>
            <span>在 Google Maps 打开</span>
          </a>
          <button
            type="button"
            data-copy-address="${escapeHtml(spot.address)}"
            class="btn-copy-addr inline-flex items-center justify-center gap-1 py-2 px-3 rounded-xl text-xs font-medium bg-notionBg hover:bg-[#ECECE8] text-notionText border border-notionBorder transition cursor-pointer shrink-0"
          >
            <span>📋</span>
            <span>复制地址</span>
          </button>
        </div>
      </div>
      <div class="spot-workbench">
        <details class="spot-note">
          <summary>我的个人备注</summary>
          <textarea rows="2" data-spot-note aria-label="${escapeHtml(spot.name)}的个人备注" placeholder="酒店、高铁车次、预约码…">\n${escapeHtml(note)}</textarea>
        </details>
      </div>
      </div>
      </div>
    </article>
  `;
}

function toggleSpotCard(card) {
  const id = card.dataset.spotId;
  const opening = !expandedSpots.has(id);
  if (opening) expandedSpots.add(id);
  else expandedSpots.delete(id);
  card.dataset.expanded = String(opening);
  card.querySelector('.spot-expand').inert = !opening;
  const button = card.querySelector('[data-spot-expand]');
  button.setAttribute('aria-expanded', String(opening));
  button.textContent = opening ? '收起详情' : '展开详情';
}

function updateDailyField(field) {
  const day = field.closest('[data-daily-fields]').dataset.dailyFields;
  const daily = planner.daily[planner.duration];
  daily[day] ??= {};
  daily[day][field.dataset.dailyKey] = field.value;
  document.querySelectorAll(`[data-daily-tags="${day}"]`).forEach(tags => { tags.innerHTML = renderDailyTags(day); });
  persistPlanner();
}

function initSpotWorkbench() {
  const list = document.getElementById('spot-groups');
  list.addEventListener('click', event => {
    const card = event.target.closest('.spot-card');
    if (!card) return;
    const id = card.dataset.spotId;
    const copy = event.target.closest('[data-copy-address]');
    if (copy) {
      copyTextToClipboard(copy.dataset.copyAddress, '已复制地址');
    } else if (event.target.closest('[data-spot-expand]')) {
      toggleSpotCard(card);
    } else if (!event.target.closest('a, button, details, select, label, input, textarea, .spot-expand')) {
      toggleSpotCard(card);
      selectSpot(id, true, false);
    }
  });
  list.addEventListener('change', event => {
    const field = event.target;
    if (!field.matches('[data-visit-select]')) return;
    const id = field.closest('.spot-card').dataset.spotId;
    const previous = getVisitStatus(id);
    const status = field.value;
    updateVisitPlan(id, { status });
    renderAll();
    if (status === 'skipped') {
      showToast(`已跳过 · ${pool.get(id).name}`, () => {
        if (getVisitStatus(id) !== 'skipped') return;
        updateVisitPlan(id, { status: previous });
        renderAll();
        showToast('已恢复景点');
      });
    }
  });
  list.addEventListener('input', event => {
    const field = event.target;
    if (field.matches('[data-daily-key]')) updateDailyField(field);
    if (field.matches('[data-spot-note]')) updateVisitPlan(field.closest('.spot-card').dataset.spotId, { note: field.value });
  });

  if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const hover = (event, active) => {
    const card = event.target.closest('.spot-card');
    if (!card || card.contains(event.relatedTarget)) return;
    const marker = markerMap.get(card.dataset.spotId);
    if (!marker) return;
    marker.getElement()?.querySelector('.marker-pin')?.classList.toggle('route-hover', active);
    marker.setZIndexOffset(active ? 500 : 0);
    if (active) marker.openTooltip();
    else marker.closeTooltip();
  };
  list.addEventListener('mouseover', event => hover(event, true));
  list.addEventListener('mouseout', event => hover(event, false));
}

function selectSpot(spotId, flyToMap = true, scrollCard = true) {
  activeSpotId = spotId;
  const spot = SPOTS.find(s => s.id === spotId);
  if (!spot) return;

  // 更新卡片高亮
  document.querySelectorAll('.spot-card').forEach(c => {
    c.classList.toggle('active-card', c.dataset.spotId === spotId);
  });

  // 更新地图锚点脉冲状态
  document.querySelectorAll('.marker-pin').forEach(p => p.classList.remove('active'));
  const marker = markerMap.get(spotId);
  if (marker) {
    const el = marker.getElement();
    if (el) {
      const pin = el.querySelector('.marker-pin');
      if (pin) pin.classList.add('active');
    }
    if (flyToMap) {
      map.flyTo([spot.lat, spot.lng], Math.max(map.getZoom(), 14), { duration: 0.65 });
      marker.openPopup();
    }
  }

  // 滚动右侧面板至对应卡片
  if (scrollCard) {
    const cardEl = document.getElementById(`card-${spotId}`);
    if (cardEl) {
      cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
}

// 统一重新渲染
function renderAll(shouldFitBounds = false) {
  const filtered = getFilteredSpots();
  renderMap(filtered.filter(spot => isMapSpot(spot) && getVisitStatus(spot.id) !== 'skipped'), shouldFitBounds);
  renderSpotsList(filtered);
  updateCheckInProgress();
  refreshTransitLedger();
}

/**
 * =========================================================================
 * 5. 导出 Notion CSV（带 UTF-8 BOM，Excel / Notion 导入零乱码）
 * =========================================================================
 */
function exportNotionCSV() {
  const headers = [
    '景点名称', '天数', '分类', '地址', 'Google地图链接',
    '营业时间', '门票参考', '海外留学生优惠', 'Google评分', '好评亮点', '避坑提醒'
  ];

  const escapeCSV = (val) => {
    const str = String(val ?? '').replace(/"/g, '""');
    return `"${str}"`;
  };

  const rows = SPOTS.map(s => [
    s.name,
    planner.duration === 9 ? getDayLabel(s.day) : sourceDayMeta[s.day].label,
    s.category,
    s.address,
    getGoogleMapsUrl(s),
    s.hours,
    s.ticket,
    `${s.studentPolicy.label} - ${s.studentPolicy.detail}`,
    s.rating,
    s.reviews.pros.join('；'),
    s.reviews.pitfall
  ].map(escapeCSV).join(','));

  const csvContent = '\uFEFF' + [headers.map(escapeCSV).join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = trip.csvFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  showToast('✅ 已导出 CSV，可直接导入 Notion Database！');
}

function initCurrencyConverter() {
  const fields = document.getElementById('currency-fields');
  fields.innerHTML = CURRENCIES.map(({ code, label }) => `
    <label class="currency-field">
      <span>${label} <strong>${code}</strong></span>
      <input type="number" inputmode="decimal" min="0" step="any" placeholder="0.00" data-currency="${code}" />
    </label>
  `).join('');
  const inputs = Array.from(fields.querySelectorAll('input'));
  const referenceRates = Object.fromEntries(CURRENCIES.map(({ code, rate }) => [code, rate]));
  let rates = referenceRates;
  let source = null;

  function recalculate() {
    if (!source) return;
    const base = source.valueAsNumber * rates[source.dataset.currency];
    for (const input of inputs) {
      if (input === source) continue;
      const result = base / rates[input.dataset.currency];
      input.value = Number.isFinite(result) && result >= 0 ? result.toFixed(2) : '';
    }
  }

  fields.addEventListener('input', event => {
    if (!inputs.includes(event.target)) return;
    source = event.target;
    recalculate();
  });
  return snapshot => {
    rates = snapshot?.rates || referenceRates;
    recalculate();
  };
}

function initToolboxLiveData(modal) {
  const setRates = initCurrencyConverter();
  const updateFx = createFxResource(CURRENCIES.map(({ code }) => code));
  const updateWeather = createWeatherResource();
  const currencyStatus = document.getElementById('currency-status');
  const weatherStatus = document.getElementById('weather-status');
  const weatherCards = document.getElementById('weather-cards');
  const weatherTip = document.getElementById('weather-tip');
  const clock = document.getElementById('taipei-clock');
  let clockTimer;

  function renderRates(state, snapshot) {
    currencyStatus.dataset.state = state;
    const updated = snapshot ? `（更新：${snapshot.updatedDate}）` : '';
    if (state === 'loading') {
      currencyStatus.textContent = '同步最新汇率中…';
    } else if (state === 'offline') {
      currencyStatus.textContent = `离线参考汇率${updated}`;
    } else {
      const cadence = snapshot.source === 'exchange-rate-api' ? ' · 北京时间约 08:00 同步' : ' · 备用来源';
      currencyStatus.textContent = `每日动态更新${cadence}${updated}`;
    }
    setRates(snapshot);
    updateTransitExchangeRate(snapshot);
  }

  function renderWeather(state, snapshot) {
    const days = weatherForToday(snapshot);
    weatherStatus.dataset.state = state;
    const heading = state === 'loading'
      ? '同步沿线天气中…'
      : state === 'offline' ? `离线暂无法刷新天气${days ? ' · 显示今日缓存' : ''}` : '今日预报';
    weatherStatus.textContent = days ? `${heading} · ${days[0].date}` : heading;
    weatherCards.hidden = !days;
    weatherTip.hidden = !days;
    weatherCards.innerHTML = days ? days.map(({ code, min, max, rain }, index) => {
      const [icon, condition] = WMO_WEATHER.get(code) || ['🌡️', '天气待更新'];
      return `<li class="weather-card">
        <div class="weather-place"><strong>${WEATHER_LOCATIONS[index].name}</strong><span aria-hidden="true">${icon}</span></div>
        <p class="weather-temperature">${min}–${max}°C</p>
        <p class="weather-condition">${condition} · 降雨 ${rain}%</p>
      </li>`;
    }).join('') : '';
    weatherTip.textContent = days ? `🧥 ${weatherAdvice(days)}` : '';
  }

  const updateClock = () => {
    const now = new Date();
    clock.dateTime = now.toISOString();
    clock.textContent = taipeiClock.format(now);
  };

  modal.addEventListener('close', () => clearInterval(clockTimer));
  return () => {
    updateClock();
    clearInterval(clockTimer);
    clockTimer = setInterval(updateClock, 1000);
    void updateFx(renderRates);
    void updateWeather(renderWeather);
  };
}

function initFeedback() {
  const card = document.getElementById('beta-feedback');
  const link = document.getElementById('xhs-feedback-link');
  const postUrl = XHS_POST_URL.trim();
  if (/^https:\/\//i.test(postUrl)) {
    document.querySelectorAll('[data-xhs-post]').forEach(anchor => {
      anchor.href = postUrl;
      anchor.hidden = false;
    });
  }
  const account = XHS_ACCOUNT_ID.trim();
  if (account) {
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.className = 'header-link';
    copy.textContent = '复制小红书号';
    copy.addEventListener('click', () => copyTextToClipboard(account, '已复制小红书号'));
    link.after(copy);
  }
  card.hidden = false;
}

function initChecklist(items) {
  const container = document.getElementById('checklist-container');
  const progress = document.getElementById('checklist-progress');
  container.innerHTML = items.map(item => `
    <label class="checklist-item flex items-start gap-2 p-2 rounded-lg border border-notionBorder hover:bg-notionBg/70 cursor-pointer">
      <input
        type="checkbox"
        data-cid="${escapeHtml(item.id)}"
        ${checklistState[item.id] ? 'checked' : ''}
        class="mt-0.5 w-4 h-4 shrink-0 accent-emerald-700 cursor-pointer"
      />
      <span class="text-xs leading-relaxed">${escapeHtml(item.text)}</span>
    </label>
  `).join('');

  const updateCount = () => {
    const doneCount = items.filter(item => checklistState[item.id]).length;
    progress.textContent = `${doneCount} / ${items.length} 完成`;
  };
  updateCount();

  container.addEventListener('change', ({ target }) => {
    checklistState[target.dataset.cid] = target.checked;
    saveLocalData(CHECKLIST_STORAGE_KEY, checklistState);
    updateCount();
  });
}

function initPlanReset(modal) {
  const request = document.getElementById('btn-request-plan-reset');
  const confirmation = document.getElementById('plan-reset-confirmation');
  const cancel = document.getElementById('btn-cancel-plan-reset');

  const hideConfirmation = () => {
    confirmation.hidden = true;
    request.setAttribute('aria-expanded', 'false');
  };
  request.addEventListener('click', () => {
    confirmation.hidden = false;
    request.setAttribute('aria-expanded', 'true');
    cancel.focus();
  });
  cancel.addEventListener('click', () => {
    hideConfirmation();
    request.focus();
  });
  document.getElementById('btn-confirm-plan-reset').addEventListener('click', () => {
    planner.spots = {};
    persistPlanner();
    renderAll();
    hideConfirmation();
    modal.close();
    showToast('已清除本地打卡状态与备注');
  });
  modal.addEventListener('close', hideConfirmation);
}

function initRailReference() {
  const reference = transitKnowledge?.railReference;
  const details = document.getElementById('rail-station-reference');
  if (!reference?.tra?.length || !reference.hsr?.length) return;
  const codes = document.getElementById('tra-reference-codes');
  codes.innerHTML = reference.tra.map(({ code, name, note }) => `
    <button type="button" class="rail-code-chip" data-copy-station="${escapeHtml(code)}" aria-label="复制 ${escapeHtml(code)} ${escapeHtml(name)}">
      <span class="rail-code-name"><strong>${escapeHtml(code)}</strong><span>-${escapeHtml(name)}</span></span>
      ${note ? `<small>${escapeHtml(note)}</small>` : ''}
    </button>
  `).join('');
  document.getElementById('hsr-reference-names').innerHTML = reference.hsr.map((name, index) =>
    `<span>${escapeHtml(name)}${index < reference.hsr.length - 1 ? ' →' : ''}</span>`
  ).join(' ');
  document.getElementById('tra-reference-source').href = reference.traSource;
  document.getElementById('hsr-reference-source').href = reference.hsrSource;
  codes.addEventListener('click', event => {
    const code = event.target.closest('[data-copy-station]')?.dataset.copyStation;
    if (/^\d{4}$/.test(code)) copyTextToClipboard(code, `已复制 ${code}`);
  });
  details.hidden = false;
}

function initToolbox() {
  const toolbox = trip.toolbox;
  if (!toolbox) return;

  document.getElementById('toolbox-title').textContent = toolbox.title;
  document.getElementById('checklist-title').textContent = toolbox.checklistTitle;
  document.getElementById('checklist-note').textContent = toolbox.checklistNote || '';
  if (/^https:\/\//i.test(toolbox.checklistSource)) {
    const source = document.getElementById('checklist-source');
    source.href = toolbox.checklistSource;
    source.hidden = false;
  }
  const links = document.getElementById('toolbox-links');
  links.innerHTML = toolbox.links.map((link, index) => {
    if (!/^https:\/\//i.test(link.url)) return '';
    const lastOddLink = index === toolbox.links.length - 1 && toolbox.links.length % 2 === 1;
    return `
      <a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer" class="flex items-center gap-2.5 p-2.5 rounded-xl border border-notionBorder hover:border-[#37352F] hover:bg-notionBg/50 transition ${lastOddLink ? 'sm:col-span-2' : ''}">
        <span class="text-lg">${escapeHtml(link.emoji)}</span>
        <div class="min-w-0">
          <div class="text-xs font-semibold text-notionText">${escapeHtml(link.label)}</div>
          <div class="text-[11px] text-notionMuted truncate">${escapeHtml(link.detail)}</div>
        </div>
      </a>
    `;
  }).join('');
  initChecklist(toolbox.checklist);
  initRailReference();
  const modal = document.getElementById('toolbox-modal');
  const openLiveData = initToolboxLiveData(modal);
  const tabs = modal.querySelectorAll('[data-toolbox-tab]');
  tabs.forEach(button => button.addEventListener('click', () => {
    tabs.forEach(tab => {
      const selected = tab === button;
      tab.setAttribute('aria-pressed', String(selected));
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
    });
    modal.querySelector('.toolbox-content').scrollTop = 0;
  }));
  const open = document.getElementById('btn-toolbox');
  open.hidden = false;
  open.addEventListener('click', () => {
    document.getElementById('rail-station-reference').open = false;
    modal.showModal();
    openLiveData();
  });
  document.getElementById('btn-close-toolbox').addEventListener('click', () => modal.close());
  modal.addEventListener('click', event => {
    if (event.target === modal) modal.close();
  });
  initPlanReset(modal);
}

/**
 * =========================================================================
 * 7. 事件绑定与启动
 * =========================================================================
 */
function persistPlanner() {
  saveLocalData(PLAN_STORAGE_KEY, planner);
  if (location.hash.startsWith('#plan=')) {
    history.replaceState(null, '', location.pathname + location.search);
  }
}

function rebuildPlan() {
  const duration = Object.hasOwn(plans, planner.duration) ? Number(planner.duration) : 9;
  const normalized = normalizePlanState({
    ...planner, duration,
    additions: planner.additions?.[duration],
    daily: planner.daily?.[duration],
  }, plans, pool);
  planner.duration = normalized.duration;
  planner.departureDate = normalized.departureDate;
  planner.nickname = normalized.nickname;
  planner.style = normalized.style;
  planner.edits ??= {};
  planner.additions ??= {};
  planner.daily ??= {};
  planner.spots ??= {};
  planner.additions[duration] = normalized.additions;
  planner.daily[duration] = normalized.daily;
  planDays = plans[duration];
  dayNumbers = planDays.map(({ day }) => day);
  DAY_META = Object.fromEntries(planDays.map(day => [
    day.day, {
      label: `Day ${day.day}`,
      color: sourceDayMeta[day.day]?.color || sourceDayMeta[(day.day - 1) % 9 + 1].color,
      emptyState: duration === 9 ? sourceDayMeta[day.day]?.emptyState : undefined,
      ...day,
    },
  ]));
  const saved = normalizeSlots(planner.edits[planKey()], duration, pool);
  scheduledSpots = buildScheduledSpots(planDays, pool, saved || recommendSlots(planDays, pool, planner.style, normalized.additions));
}

function planKey() {
  return `${planner.duration}:${planner.style}`;
}

function readShareState() {
  return normalizePlanState({
    duration: planner.duration,
    nickname: planner.nickname,
    departureDate: planner.departureDate,
    style: planner.style,
    slots: planner.edits[planKey()] || null,
    skipped: SPOTS.filter(({ id }) => getVisitStatus(id) === 'skipped').map(({ id }) => id),
    additions: planner.additions[planner.duration],
    daily: planner.daily[planner.duration],
  }, plans, pool);
}

function loadSharedPlan() {
  if (!location.hash.startsWith('#plan=')) return '';
  try {
    const state = decodePlanHash(location.hash, plans, pool);
    const { additions, daily, skipped, slots, ...settings } = state;
    Object.assign(planner, settings);
    if (slots) planner.edits[planKey()] = slots;
    else delete planner.edits[planKey()];
    planner.additions[settings.duration] = additions;
    planner.daily[settings.duration] = daily;
    SPOTS.forEach(({ id }) => {
      if (skipped.includes(id)) {
        planner.spots[id] = { ...planner.spots[id], status: 'skipped' };
      } else if (getVisitStatus(id) === 'skipped') {
        planner.spots[id].status = 'planned';
      }
    });
    rebuildPlan();
    saveLocalData(PLAN_STORAGE_KEY, planner);
    return '已载入好友分享的专属行程';
  } catch {
    return '分享链接无法读取，当前行程仍可使用。';
  }
}

function refreshPlan(shouldFit = true) {
  const selected = [planner.nickname.trim(), tripDurationLabel(planner.duration), TRAVEL_STYLES[planner.style]];
  if (planner.departureDate) selected.push(`${planner.departureDate.slice(5).replace('-', '/')}出发`);
  document.getElementById('preference-summary').textContent = selected.filter(Boolean).join(' · ');
  renderDayPills();
  renderAll(shouldFit);
}

function applyPreferences(settings, completeOnboarding = true) {
  Object.assign(planner, settings);
  if (completeOnboarding) planner.onboardedV22 = true;
  rebuildPlan();
  currentDay = 'all';
  activeSpotId = null;
  document.getElementById('spots-list').scrollTop = 0;
  persistPlanner();
  refreshPlan();
}

function renderDailyTags(day) {
  const values = planner.daily[planner.duration][day] || {};
  return DAY_FIELDS.filter(({ key }) => values[key]?.trim()).map(({ label, key }) =>
    `<span><strong>${label}</strong> ${escapeHtml(values[key])}</span>`
  ).join('');
}

function renderDailyFields(day) {
  const values = planner.daily[planner.duration][day] || {};
  return `<details class="planner-disclosure daily-fields" data-daily-fields="${day}">
    <summary>✏️ 填入当日专属安排</summary>
    <div class="daily-field-grid">
      ${DAY_FIELDS.map(({ key, label, placeholder }) => `
        <label class="planner-field"><span>${label}</span><input type="text" data-daily-key="${key}" maxlength="${DAY_FIELD_LIMIT}" placeholder="${placeholder}" value="${escapeHtml(values[key] || '')}" /></label>
      `).join('')}
    </div>
  </details>`;
}

function collectItinerary() {
  const activeSpots = getSelectedSpots();
  const first = getTripDate(1)?.toISOString().slice(0, 10);
  const last = getTripDate(planner.duration)?.toISOString().slice(0, 10);
  return {
    title: `${planner.nickname.trim() ? planner.nickname.trim() + ' 的' : '我的'} ${planner.duration} 天台湾自由行计划`,
    dateRange: first ? `${first} 至 ${last}` : '出发日期待定',
    count: activeSpots.length,
    pace: TRAVEL_STYLES[planner.style],
    days: planDays.map(({ day, title, transit }) => {
      const spots = activeSpots.filter(spot => spot.day === day);
      const values = planner.daily[planner.duration][day] || {};
      return {
        label: getDayLabel(day), title, transit, spots,
        empty: planner.edits[planKey()] ? '自由安排' : DAY_META[day].emptyState?.title || '自由安排',
        details: DAY_FIELDS.filter(({ key }) => values[key]?.trim()).map(({ key, label }) => ({ label, value: values[key] })),
        warnings: spots.map(getClosureWarning).filter(Boolean),
      };
    }),
  };
}

function initTravelDialog(dialog) {
  dialog.querySelector('[data-close-dialog]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
}

function initPlanSharing() {
  const dialog = document.getElementById('share-plan-modal');
  initTravelDialog(dialog);
  initTravelDialog(document.getElementById('clipboard-modal'));
  const canvas = document.getElementById('plan-poster');
  const status = document.getElementById('share-plan-status');
  const feedback = message => { status.textContent = message; };
  initDiyWorkbench(dialog, () => {
    status.textContent = '';
    drawItineraryPoster(canvas, collectItinerary());
  });
  document.getElementById('btn-download-poster').addEventListener('click', () => {
    canvas.toBlob(blob => {
      if (!blob) {
        feedback('海报生成失败，请关闭预览后重试。');
        return;
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `我的${planner.duration}天台湾自由行.png`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      feedback('已准备 1080 × 1440 高清海报。');
    }, 'image/png');
  });
  document.getElementById('btn-copy-plan-link').addEventListener('click', () => {
    const url = new URL(location.href);
    url.search = '';
    url.hash = encodePlanHash(readShareState());
    copyTextToClipboard(url.href, '专属行程链接已复制。', feedback);
  });
  document.getElementById('btn-copy-plan-text').addEventListener('click', () => {
    copyTextToClipboard(formatItineraryText(collectItinerary()), '纯文本行程单已复制。', feedback);
  });
}

window.addEventListener('DOMContentLoaded', async () => {
  try {
    const [response] = await Promise.all([fetch('./spots.json'), loadTransitKnowledge()]);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    ({ trip, DAY_META: sourceDayMeta, SPOTS, plans } = await response.json());
    if (!trip?.title || !sourceDayMeta || !Array.isArray(SPOTS) || !plans?.[9]) throw new Error('Invalid trip data');
    plans = buildPlanCatalog(plans);
  } catch (err) {
    console.error('Could not load spots.json:', err);
    document.getElementById('map-status-sub').textContent = '行程加载失败，请刷新页面重试。';
    return;
  }

  document.addEventListener('error', ({ target }) => {
    if (!target.matches?.('.spot-banner-image')) return;
    unavailableSpotPhotos.add(target.getAttribute('src'));
    const banner = target.closest('.spot-banner');
    banner.classList.remove('spot-banner-with-photo');
    banner.querySelector('.spot-photo-credit')?.remove();
    target.remove();
  }, true);

  SPOTS.forEach(assignTransitZone);
  pool = new Map(SPOTS.map(spot => [spot.id, spot]));
  rebuildPlan();
  const shareMessage = loadSharedPlan();
  document.title = trip.edition ? `${trip.title} · ${trip.edition}` : trip.title;
  document.getElementById('trip-title').textContent = trip.title;
  document.getElementById('trip-subtitle').textContent = trip.subtitle;
  initPlanSharing();
  initTravelBoard();
  initSpotWorkbench();
  initMap();
  initTransit();
  refreshPlan(false);
  const hero = initOnboarding();
  if (shareMessage.startsWith('已载入')) {
    planner.onboardedV22 = true;
    saveLocalData(PLAN_STORAGE_KEY, planner);
  } else if (!planner.onboardedV22) {
    hero.open();
  }
  window.addEventListener('hashchange', () => {
    const message = loadSharedPlan();
    if (!message) return;
    if (message.startsWith('已载入')) {
      planner.onboardedV22 = true;
      saveLocalData(PLAN_STORAGE_KEY, planner);
      hero.close();
      const workbench = document.getElementById('share-plan-modal');
      if (workbench.open) workbench.close();
      currentDay = 'all';
      refreshPlan();
    }
    showToast(message);
  });
  initToolbox();
  initAnalytics();
  initFeedback();
  navigator.serviceWorker?.register('./sw.js').catch(() => {
    // The page and toolbox still work when offline site storage is unavailable.
  });
  if (shareMessage) showToast(shareMessage);

  // 搜索框
  const searchInput = document.getElementById('search-input');
  const clearBtn = document.getElementById('btn-clear-search');
  searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    clearBtn.classList.toggle('hidden', searchQuery === '');
    renderAll(false);
  });
  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    searchQuery = '';
    clearBtn.classList.add('hidden');
    renderAll(false);
  });

  // 快捷筛选按钮
  document.querySelectorAll('.qf-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      quickFilter = btn.dataset.filter;
      document.querySelectorAll('.qf-btn').forEach(b => {
        const isMe = b === btn;
        b.className = isMe
          ? 'qf-btn active px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#37352F] text-white transition cursor-pointer'
          : 'qf-btn px-2.5 py-1 rounded-md text-[11px] font-medium bg-notionBg text-notionText border border-notionBorder hover:bg-[#ECECE8] transition cursor-pointer';
      });
      renderAll(true);
    });
  });

  // 重置视野
  document.getElementById('btn-reset-view').addEventListener('click', () => {
    fitRoute(getFilteredSpots().filter(spot => isMapSpot(spot) && getVisitStatus(spot.id) !== 'skipped'), true);
  });

  if (new URLSearchParams(window.location.search).get('admin') === '1') {
    const button = document.getElementById('btn-export-csv');
    button.hidden = false;
    button.addEventListener('click', exportNotionCSV);
  }
});
