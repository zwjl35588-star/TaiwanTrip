let trip;
let DAY_META;
let SPOTS;
let dayNumbers;
let currentDay = 'all';      // 'all' 或行程天数
let quickFilter = 'all';     // 'all' | '必去' | '夜市' | 'student'
let searchQuery = '';
let activeSpotId = null;

let map;
let markersLayer;
let routesLayer;
const markerMap = new Map();
const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => htmlEntities[character]);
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
function showToast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.remove('opacity-0', 'translate-y-2');
  el.classList.add('opacity-100', 'translate-y-0');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.add('opacity-0', 'translate-y-2');
    el.classList.remove('opacity-100', 'translate-y-0');
  }, 2200);
}

// 兼容 iFrame 的剪贴板复制（优先使用 execCommand 防止 Notion Embed 权限拦截）
function copyTextToClipboard(text, successMsg) {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    if (ok) {
      showToast(successMsg || '已复制到剪贴板');
      return;
    }
  } catch (err) {
    console.warn('execCommand copy fallback:', err);
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      showToast(successMsg || '已复制到剪贴板');
    }).catch(() => {
      showToast('复制失败，请手动选中地址复制');
    });
  }
}

// 初始化 Leaflet 地图
function initMap() {
  map = L.map('map', {
    maxZoom: 19,
    zoomControl: false
  });
  if (SPOTS.length) {
    fitRoute(SPOTS, false);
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
  map.fitBounds(bounds, { padding: [46, 46], maxZoom: 14, animate });
}

// 过滤当前符合条件的景点
function getFilteredSpots() {
  return SPOTS.filter(spot => {
    if (currentDay !== 'all' && spot.day !== Number(currentDay)) return false;

    if (quickFilter === '必去' && spot.category !== '必去') return false;
    if (quickFilter === '夜市' && spot.category !== '夜市') return false;
    if (quickFilter === 'student' && !['isic', 'online_deal', 'local_only'].includes(spot.studentPolicy.status)) return false;

    if (searchQuery.trim() !== '') {
      const q = searchQuery.trim().toLowerCase();
      const haystack = [
        spot.name,
        spot.category,
        spot.address,
        spot.studentPolicy.label,
        spot.studentPolicy.detail,
        ...spot.reviews.pros,
        spot.reviews.pitfall
      ].join(' ').toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

// 渲染顶部天数胶囊按钮
function renderDayPills() {
  const container = document.getElementById('day-pills-container');
  let html = `
    <button
      data-day="all"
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
    const emptyLabel = meta.emptyState?.label;
    html += `
      <button
        data-day="${d}"
        class="day-pill shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium transition cursor-pointer ${
          isActive
            ? 'text-white shadow-sm'
            : 'bg-white text-notionText border border-notionBorder hover:bg-notionBg'
        }"
        style="${isActive ? `background-color: ${escapeHtml(meta.color)}; border-color: ${escapeHtml(meta.color)};` : ''}"
      >
        <span class="w-2 h-2 rounded-full" style="background-color: ${isActive ? '#FFFFFF' : escapeHtml(meta.color)};"></span>
        <span>${escapeHtml(meta.label)}</span>
        <span class="text-[10px] opacity-75">${escapeHtml(meta.date.split(' ')[0])}</span>
        ${emptyLabel ? `<span class="text-[10px] opacity-70">(${escapeHtml(emptyLabel)})</span>` : ''}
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
    const allCoords = spots.map(s => [s.lat, s.lng]);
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
      html: `<div class="marker-pin ${isActive ? 'active' : ''}" style="background-color: ${escapeHtml(color)}; color: #fff;">${escapeHtml(labelNum)}</div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -16]
    });

    const marker = L.marker([spot.lat, spot.lng], { icon });

    // 自定义清爽 Popup 卡片
    const popupHtml = `
      <div class="font-sans">
        <div class="px-3.5 py-2.5 text-white flex items-center justify-between" style="background: ${escapeHtml(spot.coverGradient)};">
          <div class="flex items-center gap-2 min-w-0">
            <span class="text-lg">${escapeHtml(spot.emoji)}</span>
            <div class="min-w-0">
              <div class="text-[10px] font-medium opacity-90">${escapeHtml(DAY_META[spot.day].label)} · ${escapeHtml(spot.category)}</div>
              <div class="text-xs font-bold truncate">${escapeHtml(spot.name)}</div>
            </div>
          </div>
        </div>
        <div class="p-3 bg-white space-y-2">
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
              class="flex-1 text-center py-1.5 px-2 rounded-lg text-[11px] font-semibold bg-[#37352F] text-white hover:bg-[#22211D] transition no-underline"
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

    marker.bindPopup(popupHtml, { maxWidth: 280 });
    marker.on('popupopen', ({ popup }) => {
      popup.getElement().querySelector('[data-popup-details]').onclick = () => selectSpot(spot.id, false, true);
    });
    marker.on('click', () => {
      selectSpot(spot.id, false, true);
    });

    marker.addTo(markersLayer);
    markerMap.set(spot.id, marker);
  });

  // 3. 更新地图左上角状态条
  const statusTitle = document.getElementById('map-status-title');
  const statusSub = document.getElementById('map-status-sub');
  statusSub.classList.add('hidden', 'sm:block');
  if (currentDay === 'all') {
    statusTitle.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500"></span><span>${escapeHtml(trip.routeName)} · 全部${dayNumbers.length}天</span>`;
    statusSub.textContent = `当前显示 ${spots.length} 个锚点 · 点击气泡或右侧卡片联动`;
  } else {
    const meta = DAY_META[currentDay];
    statusTitle.innerHTML = `<span class="w-2 h-2 rounded-full" style="background-color:${escapeHtml(meta.color)}"></span><span>${escapeHtml(meta.label)} · ${escapeHtml(meta.date)}</span>`;
    statusSub.textContent = meta.title;
  }

  // 4. 自动缩放视野
  if (shouldFitBounds) fitRoute(spots, true);
}

// 渲染右侧景点卡片列表
function renderSpotsList(spots) {
  const container = document.getElementById('spots-list');
  const countLabel = document.getElementById('spot-count-label');
  countLabel.textContent = `显示 ${spots.length} 个地点`;

  const emptyState = DAY_META[currentDay]?.emptyState;
  if (emptyState && spots.length === 0) {
    const destination = SPOTS.find(spot => spot.id === emptyState.destinationId);
    container.innerHTML = `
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
    return;
  }

  if (spots.length === 0) {
    container.innerHTML = `
      <div class="bg-white border border-notionBorder rounded-2xl p-6 text-center space-y-2">
        <div class="text-2xl">🔍</div>
        <div class="text-xs font-semibold text-notionText">没有找到匹配的景点</div>
        <p class="text-[11px] text-notionMuted">试试切换天数、清空搜索词或点击“全部”筛选。</p>
      </div>
    `;
    return;
  }

  let html = '';
  let lastDay = null;

  spots.forEach(spot => {
    const meta = DAY_META[spot.day];
    if (spot.day !== lastDay) {
      lastDay = spot.day;
      html += `
        <div class="flex items-center gap-2 pt-1 pb-0.5">
          <span class="px-2 py-0.5 rounded-md text-[11px] font-bold text-white" style="background-color: ${escapeHtml(meta.color)};">${escapeHtml(meta.label)}</span>
          <span class="text-xs font-semibold text-notionText truncate">${escapeHtml(meta.date)} · ${escapeHtml(meta.title)}</span>
        </div>
      `;
    }

    const isActive = spot.id === activeSpotId;
    html += `
      <article
        id="card-${escapeHtml(spot.id)}"
        data-spot-id="${escapeHtml(spot.id)}"
        class="spot-card bg-white border border-notionBorder rounded-2xl overflow-hidden cursor-pointer ${isActive ? 'active-card' : 'hover:border-[#C8C8C2]'}"
      >
        <!-- 顶部视觉头图占位区（零版权风险，实拍后可替换） -->
        <div class="px-3.5 py-2.5 text-white flex items-center justify-between" style="background: ${escapeHtml(spot.coverGradient)};">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="w-8 h-8 rounded-xl bg-white/20 backdrop-blur-sm flex items-center justify-center text-base shrink-0">
              ${escapeHtml(spot.emoji)}
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <h3 class="text-sm font-bold truncate">${escapeHtml(spot.name)}</h3>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-black/20 font-medium shrink-0">${escapeHtml(spot.category)}</span>
              </div>
            </div>
          </div>
          <div class="text-right shrink-0 pl-2">
            <div class="text-xs font-bold flex items-center gap-0.5 justify-end">
              <span>★</span>
              <span>${spot.rating.toFixed(1)}</span>
            </div>
            <div class="text-[10px] opacity-80">Google评分</div>
          </div>
        </div>

        <!-- 卡片主体信息 -->
        <div class="p-3.5 space-y-2.5">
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
              onclick="event.stopPropagation()"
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
      </article>
    `;
  });

  container.innerHTML = html;

  // 绑定卡片点击联动地图
  container.querySelectorAll('.spot-card').forEach(card => {
    card.addEventListener('click', () => {
      const id = card.dataset.spotId;
      selectSpot(id, true, false);
    });
  });

  // 绑定复制地址按钮
  container.querySelectorAll('.btn-copy-addr').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const addr = btn.dataset.copyAddress;
      copyTextToClipboard(addr, '✅ 地址已复制，可直接粘贴至 Google Maps');
    });
  });
}

// 双向联动选中某个景点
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
  renderMap(filtered, shouldFitBounds);
  renderSpotsList(filtered);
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
    `Day ${s.day} (${DAY_META[s.day].date})`,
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

/**
 * =========================================================================
 * 6. 留学生工具箱 Checklist（localStorage 持久化）
 * =========================================================================
 */
const STORAGE_KEY = 'tw_student_checklist_v1';

function loadChecklistState() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveChecklistState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('localStorage unavailable:', e);
  }
}

function renderChecklist() {
  const container = document.getElementById('checklist-container');
  const progress = document.getElementById('checklist-progress');
  const state = loadChecklistState();
  const items = trip.toolbox.checklist;

  let doneCount = 0;
  container.innerHTML = items.map(item => {
    const checked = !!state[item.id];
    if (checked) doneCount++;
    return `
      <label class="flex items-start gap-2.5 p-2.5 rounded-xl border border-notionBorder hover:bg-notionBg/70 transition cursor-pointer">
        <input
          type="checkbox"
          data-cid="${escapeHtml(item.id)}"
          ${checked ? 'checked' : ''}
          class="mt-0.5 w-4 h-4 rounded accent-[#37352F] cursor-pointer"
        />
        <span class="text-xs leading-relaxed ${checked ? 'line-through text-notionMuted' : 'text-notionText'}">
          ${escapeHtml(item.text)}
        </span>
      </label>
    `;
  }).join('');

  progress.textContent = `${doneCount} / ${items.length} 完成`;

  container.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    cb.addEventListener('change', () => {
      const nextState = loadChecklistState();
      nextState[cb.dataset.cid] = cb.checked;
      saveChecklistState(nextState);
      renderChecklist();
    });
  });
}

function initToolbox() {
  const toolbox = trip.toolbox;
  if (!toolbox) return;

  document.getElementById('toolbox-title').textContent = toolbox.title;
  document.getElementById('checklist-title').textContent = toolbox.checklistTitle;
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
  renderChecklist();

  const modal = document.getElementById('toolbox-modal');
  const open = document.getElementById('btn-toolbox');
  open.hidden = false;
  open.addEventListener('click', () => modal.classList.remove('hidden'));
  document.getElementById('btn-close-toolbox').addEventListener('click', () => modal.classList.add('hidden'));
  modal.addEventListener('click', event => {
    if (event.target === modal) modal.classList.add('hidden');
  });
}

/**
 * =========================================================================
 * 7. 事件绑定与启动
 * =========================================================================
 */
window.addEventListener('DOMContentLoaded', async () => {
  try {
    const response = await fetch('./spots.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    ({ trip, DAY_META, SPOTS } = await response.json());
    if (!trip?.title || !DAY_META || !Array.isArray(SPOTS)) throw new Error('Invalid trip data');
  } catch (err) {
    console.error('Could not load spots.json:', err);
    document.getElementById('map-status-sub').textContent = '行程加载失败，请刷新页面重试。';
    return;
  }

  dayNumbers = Object.keys(DAY_META).map(Number);
  document.title = trip.title;
  document.getElementById('trip-title').textContent = trip.title;
  document.getElementById('trip-subtitle').textContent = trip.subtitle;
  initMap();
  renderDayPills();
  renderAll();
  initToolbox();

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
    fitRoute(getFilteredSpots(), true);
  });

  if (new URLSearchParams(window.location.search).get('admin') === '1') {
    const button = document.getElementById('btn-export-csv');
    button.hidden = false;
    button.addEventListener('click', exportNotionCSV);
  }
});
