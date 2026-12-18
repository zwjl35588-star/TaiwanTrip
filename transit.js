// Local transport knowledge and fare estimates. No routing API is required.
const TRANSIT_PEOPLE_KEY = 'tw_transit_people_v1';
let transitKnowledge = null;
let transitPeople = 2;
let transitLargeLuggage = false;
let transitCnyRate = null;
let transitExchangeDate = '';
let activeTransitLeg = null;
const ledgerOverrides = new Map();

async function loadTransitKnowledge() {
  try {
    const response = await fetch('./transit.json');
    if (!response.ok) throw new Error('交通资料读取失败');
    const data = await response.json();
    if (!data.zones || !Array.isArray(data.corridors)) throw new Error('交通资料格式错误');
    transitKnowledge = data;
  } catch (error) {
    console.warn('Transit knowledge unavailable:', error);
  }
}

function assignTransitZone(spot) {
  const zone = Object.entries(transitKnowledge?.zones || {}).find(([, data]) => data.spotIds.includes(spot.id));
  if (zone) spot.zone = zone[0];
}

function roadDistanceKm(from, to) {
  const rad = degrees => degrees * Math.PI / 180;
  const a = Math.sin(rad(to.lat - from.lat) / 2) ** 2 +
    Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(rad(to.lng - from.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, a))) * 1.3;
}

function directedCorridor(from, to) {
  const corridors = transitKnowledge?.corridors || [];
  const forward = corridors.find(route => route.from === from && route.to === to);
  if (forward) return forward;
  const reverse = corridors.find(route => route.from === to && route.to === from);
  if (!reverse) return null;
  return {
    ...reverse, from, to,
    publicOptions: reverse.publicOptions.map(option => ({
      ...option,
      name: option.name.split('＋').reverse().join('＋'),
      steps: [...option.steps].reverse().map(step => ({
        ...step, fromStop: step.toStop, toStop: step.fromStop,
      })),
    })),
  };
}

// For pairs outside the 14 corridors, connect existing corridors by minimum
// total reference distance. The displayed costs are separate-leg estimates.
function resolveTransitCorridor(from, to) {
  if (!transitKnowledge || from === to || !transitKnowledge.zones[from] || !transitKnowledge.zones[to]) return null;
  const direct = directedCorridor(from, to);
  if (direct) return direct;

  const distances = { [from]: 0 };
  const paths = { [from]: [] };
  const remaining = new Set(Object.keys(transitKnowledge.zones));
  while (remaining.size) {
    const next = [...remaining].filter(zone => Number.isFinite(distances[zone]))
      .sort((a, b) => distances[a] - distances[b])[0];
    if (!next || next === to) break;
    remaining.delete(next);
    for (const zone of remaining) {
      const edge = directedCorridor(next, zone);
      if (!edge) continue;
      const distance = distances[next] + edge.distanceKm;
      if (distance >= (distances[zone] ?? Infinity)) continue;
      distances[zone] = distance;
      paths[zone] = [...paths[next], edge];
    }
  }
  const segments = paths[to];
  if (!segments?.length) return null;
  const options = segments.map(segment => segment.publicOptions[0]);
  const sumRange = key => [0, 1].map(index => segments.reduce((sum, segment) => sum + segment.charter[key][index], 0));
  return {
    from, to, distanceKm: distances[to], durationText: '分段行程 · 预留换乘',
    segments,
    publicOptions: [{
      name: options.map(option => option.name).join(' ＋ '), tag: '组合参考',
      durationText: options.map(option => option.durationText).join(' ＋ '),
      fare: options.reduce((sum, option) => sum + option.fare, 0),
      steps: options.flatMap(option => option.steps),
      tickets: options.map(option => option.tickets).join(' '),
      tips: '请自行核对各段交接站、换乘时间与班次。' + options.map(option => option.tips).join(' '),
      links: options.flatMap(option => option.links),
    }],
    charter: {
      durationText: segments.map(segment => segment.charter.durationText).join(' ＋ '),
      seats5: sumRange('seats5'), seats7: sumRange('seats7'),
      channels: segments[0].charter.channels,
      note: '金额为各段独立预订的参考价合计，实际一车直达请选择正规平台另行询价。',
    },
    mountainHardship: segments.some(segment => segment.mountainHardship),
  };
}

function transitDistance(from, to) {
  if (from.zone && to.zone && from.zone !== to.zone) {
    return resolveTransitCorridor(from.zone, to.zone)?.distanceKm ?? roadDistanceKm(from, to);
  }
  return roadDistanceKm(from, to);
}

function dailyCrossCityDistance(stops) {
  const active = stops.filter(spot => isMapSpot(spot) && getVisitStatus(spot.id) !== 'skipped');
  let distance = 0;
  for (let index = 1; index < active.length; index++) {
    const from = active[index - 1];
    const to = active[index];
    if (from.zone && to.zone && from.zone !== to.zone) distance += transitDistance(from, to);
  }
  return Math.round(distance);
}

function localTransitEstimate(from, to) {
  const km = roadDistanceKm(from, to);
  const taxi = 85 + Math.ceil(Math.max(0, km - 1.25) / 0.2) * 5;
  if (km < 1.5) return `🚶 约 ${km.toFixed(1)} km · 步行约 ${Math.max(1, Math.round(km * 13.6))} 分钟 / 打车约 NT$${taxi}`;
  if (km <= 15) {
    const minutes = Math.round(9 + km * 2);
    return `🚇 约 ${km.toFixed(1)} km · 捷运/公交约 ${minutes}–${minutes + 7} 分钟 / 打车约 NT$${taxi}`;
  }
  return `🚗 约 ${Math.round(km)} km · 车程约 ${Math.round(km * 1.6)}–${Math.round(km * 2.3)} 分钟`;
}

function zoneLabel(id) {
  return transitKnowledge?.zones[id]?.name || '';
}

function renderTransitConnector(from, to) {
  if (!from || !isMapSpot(to)) return '';
  const crossDay = from.day !== to.day;
  const crossCity = from.zone && to.zone && from.zone !== to.zone;
  if (!crossCity) {
    if (crossDay) return '';
    return `<div class="transit-connector local-transit" data-transit-to="${escapeHtml(to.id)}">
      <span title="道路距离按直线距离 × 1.3 粗估，车资及时间随实际道路与路况变化">${escapeHtml(localTransitEstimate(from, to))}</span>
      <a href="${escapeHtml(transitUrl(from, to))}" target="_blank" rel="noopener noreferrer" aria-label="查看从${escapeHtml(from.name)}到${escapeHtml(to.name)}的公共交通路线">↗</a>
    </div>`;
  }
  const route = resolveTransitCorridor(from.zone, to.zone);
  if (!route) return '';
  const distance = route.distanceKm;
  return `<button class="transit-connector cross-transit" type="button" data-transit-from="${escapeHtml(from.id)}" data-transit-to="${escapeHtml(to.id)}">
    <span class="cross-transit-route"><strong>🚆 ${crossDay ? '跨日换城' : '跨城衔接'} · ${escapeHtml(zoneLabel(from.zone))} → ${escapeHtml(zoneLabel(to.zone))}</strong>
    <small>约 ${distance} km · ${escapeHtml(route.durationText)}${route.segments ? '（组合）' : ''}</small></span>
    <span class="cross-transit-action">换乘/买票与包车比价 ▸</span>
  </button>`;
}

function calcTransitDecision(route, people, largeLuggage) {
  const largeVehicle = people >= 5 || (people === 4 && largeLuggage);
  const range = largeVehicle ? route.charter.seats7 : route.charter.seats5;
  const publicEach = route.publicOptions[0].fare;
  const publicTotal = publicEach * people;
  const charterEach = range.map(value => value / people);
  const midpoint = (range[0] + range[1]) / 2;
  const difference = midpoint / people - publicEach;
  const recommendCharter = people > 1 && (difference <= 400 || (route.mountainHardship && people >= 3));
  return { largeVehicle, range, publicEach, publicTotal, charterEach, midpoint, difference, recommendCharter };
}

const formatNt = value => Math.round(value).toLocaleString('en-US');
const formatNtRange = range => range.map(formatNt).join('–');
function cnyRange(range) {
  return range.map(value => formatNt(value / transitCnyRate)).join('–');
}

function currentTransitExchange(snapshot) {
  const rate = snapshot?.rates?.CNY;
  const usable = Number.isFinite(rate) && rate > 0;
  transitCnyRate = usable ? rate : CURRENCIES.find(currency => currency.code === 'CNY').rate;
  transitExchangeDate = usable && /^\d{4}-\d{2}-\d{2}$/.test(snapshot.updatedDate) ? snapshot.updatedDate : '';
}

function updateTransitExchangeRate(snapshot) {
  currentTransitExchange(snapshot);
  refreshTransitPanels();
}

// Follow the actual selected itinerary, including its explicit airport-return
// placeholder on the unmodified nine-day plan.
function itineraryTransitLegs() {
  const stops = getSelectedSpots().filter(spot => isMapSpot(spot) && spot.zone);
  const arrival = getArrivalStop();
  if (arrival?.zone) stops.unshift(arrival);
  if (!planner.edits[planKey()]) {
    for (const day of dayNumbers) {
      const destinationId = DAY_META[day].emptyState?.destinationId;
      if (!destinationId || stops.some(spot => spot.day === day)) continue;
      const destination = pool.get(destinationId);
      if (destination?.zone) stops.push({ ...destination, day, order: 1 });
    }
  }
  stops.sort((a, b) => a.day - b.day || a.order - b.order);

  return stops.flatMap((to, index) => {
    const from = stops[index - 1];
    if (!from || from.zone === to.zone) return [];
    const route = resolveTransitCorridor(from.zone, to.zone);
    if (!route) return [];
    const key = `${planKey()}:${from.id}:${to.id}`;
    const decision = calcTransitDecision(route, transitPeople, transitLargeLuggage);
    // For a trip-wide budget, prioritize public transport except for scarce
    // mountain connections when three or more people travel together.
    const recommended = route.mountainHardship && transitPeople >= 3 ? 'charter' : 'public';
    const mode = ledgerOverrides.get(key) || recommended;
    return [{ key, from, to, route, decision, recommended, mode }];
  });
}

function calculateTransitLedger() {
  const legs = itineraryTransitLegs();
  const totals = legs.reduce((sum, { decision, mode }) => {
    sum.public += decision.publicTotal;
    sum.charter += decision.midpoint;
    sum.selected += mode === 'charter' ? decision.midpoint : decision.publicTotal;
    return sum;
  }, { public: 0, charter: 0, selected: 0 });
  return { legs, totals };
}

function refreshTransitLedger() {
  const card = document.getElementById('transit-ledger-total');
  const details = document.getElementById('transit-ledger-details');
  if (!card || !details || !transitKnowledge || !Number.isFinite(transitCnyRate)) return;
  const { legs, totals } = calculateTransitLedger();
  details.hidden = legs.length === 0;
  if (!legs.length) {
    card.innerHTML = '<p class="transit-empty">当前为同城行程，无需跨城交通</p>';
    details.open = false;
    document.getElementById('transit-ledger-rows').replaceChildren();
    return;
  }

  const exchange = amount => formatNt(amount / transitCnyRate);
  const perPerson = totals.selected / transitPeople;
  const publicEach = totals.public / transitPeople;
  const charterEach = totals.charter / transitPeople;
  card.innerHTML = `<article class="transit-ledger-card">
    <p class="transit-ledger-label">当前方案 · ${transitPeople} 人 · 预计全组</p>
    <p class="transit-ledger-amount" aria-live="polite"><strong data-ledger-total>NT$${formatNt(totals.selected)}</strong><span>≈ ¥${exchange(totals.selected)}</span></p>
    <p class="transit-ledger-per-person"><strong data-ledger-each>NT$${formatNt(perPerson)}/人</strong><span>≈ ¥${exchange(perPerson)}/人</span></p>
    <p class="transit-ledger-baseline"><span>全程公交约 NT$${formatNt(publicEach)}/人（≈¥${exchange(publicEach)}）</span><span>全程包车约 NT$${formatNt(charterEach)}/人（≈¥${exchange(charterEach)}）</span></p>
    <small class="transit-ledger-note">仅估算跨城大交通，不含市内捷运打车。包车按区间中位价，跨年/连假常有浮动。${legs.some(leg => leg.route.segments) ? ' 组合走廊按分段费用合计。' : ''} <span class="transit-ledger-rate-date">${transitExchangeDate ? `汇率 ${escapeHtml(transitExchangeDate)}。` : '采用离线参考汇率。'}</span></small>
  </article>`;
  document.getElementById('transit-ledger-summary').textContent = `包含 ${legs.length} 段跨城 · ${details.open ? '收起' : '展开'}逐段切换公交/包车`;
  document.getElementById('transit-ledger-rows').innerHTML = legs.map(({ key, from, to, decision, route, mode }) => {
    const fare = mode === 'charter' ? decision.midpoint / transitPeople : decision.publicEach;
    return `<div class="transit-ledger-row" data-ledger-leg="${escapeHtml(key)}">
      <div class="transit-ledger-route"><small>Day ${to.day}${route.segments ? ' · 分段' : ''}</small><strong>${escapeHtml(zoneLabel(from.zone))} → ${escapeHtml(zoneLabel(to.zone))}</strong></div>
      <span class="transit-ledger-fare">NT$${formatNt(fare)}<small>/人</small></span>
      <div class="transit-ledger-modes" role="group" aria-label="${escapeHtml(`Day ${to.day} ${zoneLabel(from.zone)}至${zoneLabel(to.zone)}`)}">
        <button type="button" data-ledger-mode="public" aria-pressed="${mode === 'public'}">公交</button>
        <button type="button" data-ledger-mode="charter" aria-pressed="${mode === 'charter'}">包车</button>
      </div>
    </div>`;
  }).join('');
}

function renderTransitDecision(route, endpointFrom, endpointTo, showLuggage = true) {
  if (!route) return '<p class="transit-empty">请选择两个不同区域进行比较。</p>';
  const result = calcTransitDecision(route, transitPeople, transitLargeLuggage);
  const { range, publicEach, publicTotal, charterEach, midpoint, difference, recommendCharter, largeVehicle } = result;
  const people = transitPeople;
  const vehicle = largeVehicle ? '7/9 座' : '5 座';
  const charterLabel = route.segments ? '分段包车' : '包车';
  const gap = Math.abs(Math.round(difference));
  let conclusion;
  if (people === 1) {
    conclusion = '🚆 1 人出行推荐公共交通' + (route.mountainHardship ? '，也可找正规拼车减少换乘。' : '，预算更容易控制。');
  } else if (recommendCharter) {
    const reason = difference > 400 && route.mountainHardship
      ? `山区班次稀缺，人均约多 NT$${formatNt(gap)}，优先确保交通衔接。`
      : `人均${difference < 0 ? '约省' : '约多'} NT$${formatNt(gap)}，免去多次搬运行李。`;
    conclusion = `✨ ${people} 人出行推荐${charterLabel}，${reason}`;
  } else {
    conclusion = `🚆 ${people} 人出行推荐公共交通，总计比包车中位参考价省约 NT$${formatNt(midpoint - publicTotal)}。`;
  }
  const publicOptions = route.publicOptions.map(option => {
    const uniqueLinks = [...new Map(option.links.map(link => [link.url, link])).values()];
    return `<article class="transit-option">
      <header><span class="transit-option-tag">${escapeHtml(option.tag)}</span><strong>${escapeHtml(option.name)}</strong></header>
      <p class="transit-option-meta">${escapeHtml(option.durationText)} · 人均约 NT$${escapeHtml(option.fareText || formatNt(option.fare))}</p>
      <h4>怎么坐</h4>
      <ol>${option.steps.map(step => `<li><strong>${escapeHtml(step.mode)}</strong> · ${escapeHtml(step.fromStop)} → ${escapeHtml(step.toStop)}${step.detail ? `<small>${escapeHtml(step.detail)}</small>` : ''}</li>`).join('')}</ol>
      <h4>怎么买票</h4><p>${escapeHtml(option.tickets)}</p>
      <h4>注意事项</h4><p>${escapeHtml(option.tips)}</p>
      <div class="transit-source-links">${uniqueLinks.map(link => `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)} ↗</a>`).join('')}</div>
    </article>`;
  }).join('');
  const fxDate = transitExchangeDate ? `汇率缓存 ${transitExchangeDate}` : '离线参考汇率';
  return `<div class="transit-route-summary"><strong>${escapeHtml(zoneLabel(route.from))} → ${escapeHtml(zoneLabel(route.to))}</strong>
    <span>约 ${route.distanceKm} km · ${escapeHtml(route.durationText)}</span>
    ${route.segments ? '<small>组合交通估算，需核对各段交接站与换乘时间。</small>' : ''}
    <small>区域代表站点间参考距离及票价，景点至车站、候车与实际路况另计。</small></div>
    <div class="transit-compare-result" data-recommendation="${recommendCharter ? 'charter' : 'public'}">
      <p class="transit-conclusion" aria-live="polite">${escapeHtml(conclusion)}</p>
      <div class="transit-compare-grid">
        <div class="transit-price"><span>主流公共交通 · ${people} 人</span><strong data-public-total>NT$${formatNt(publicTotal)}</strong><span data-public-each>NT$${formatNt(publicEach)}/人 · ≈ ¥${formatNt(publicEach / transitCnyRate)}/人</span><small>全组 ≈ ¥${formatNt(publicTotal / transitCnyRate)}</small></div>
        <div class="transit-price"><span>${charterLabel} · ${vehicle}</span><strong data-charter-total>NT$${formatNtRange(range)}</strong><span data-charter-each>NT$${formatNtRange(charterEach)}/人 · ≈ ¥${cnyRange(charterEach)}/人</span><small>全组 ≈ ¥${cnyRange(range)}</small></div>
      </div>
      <small class="transit-fx-note">${escapeHtml(fxDate)} · 单程预算，公共交通按首选成人普通票价计算，包车结论按区间中位值计算。</small>
      ${showLuggage && people === 4 ? `<div class="transit-luggage"><p>⚠️ 若 4 人共带 3–4 个 28 寸大箱，普通 5 座后备箱可能装不下，建议改按 7/9 座计算。</p><label><input type="checkbox" data-transit-luggage ${transitLargeLuggage ? 'checked' : ''} /> 带大件行李切换 7 座</label></div>` : ''}
      ${people >= 5 ? '<p class="transit-fx-note">请和商家确认实际可乘人数、司机座位及行李空间，7 人通常需 9 座。</p>' : ''}
    </div>
    ${route.mountainHardship ? '<p class="transit-mountain">⛰️ 山区公共交通稀缺，3 人及以上建议优先考虑包车或拼车。</p>' : ''}
    <section class="transit-detail"><h3>公共交通方案</h3>${publicOptions}</section>
    <section class="transit-detail"><h3>${charterLabel}参考</h3><article class="transit-option">
      <p>约 ${escapeHtml(route.charter.durationText)} · 5 座 NT$${formatNtRange(route.charter.seats5)} / 7/9 座 NT$${formatNtRange(route.charter.seats7)}</p>
      ${route.charter.sharedFare ? `<p>拼车约 NT$${formatNtRange(route.charter.sharedFare)}/人</p>` : ''}
      ${route.charter.note ? `<p>${escapeHtml(route.charter.note)}</p>` : ''}
      <h4>正规预订渠道</h4><p>${escapeHtml(route.charter.channels)}</p>
      <p class="transit-fx-note">参考平日行情，跨年/连假常有 15%–30% 浮动，建议提前预订。以上均为预算估算，实际价格以运营方和商家报价为准。</p>
    </article></section>
    <a class="transit-maps-link" href="${escapeHtml(transitUrl(endpointFrom, endpointTo))}" target="_blank" rel="noopener noreferrer">🗺️ 在 Google Maps 查看实时班次 ↗</a>`;
}

function refreshTransitPanels() {
  const modal = document.getElementById('transit-modal');
  const quick = document.getElementById('transit-quick-result');
  if (!modal || !quick || !transitKnowledge) return;
  modal.querySelectorAll('[data-transit-people]').forEach(button => {
    button.setAttribute('aria-pressed', String(Number(button.dataset.transitPeople) === transitPeople));
  });
  document.getElementById('transit-quick-people').value = String(transitPeople);
  const sharedLuggage = document.getElementById('transit-shared-luggage');
  sharedLuggage.hidden = transitPeople !== 4;
  sharedLuggage.querySelector('input').checked = transitLargeLuggage;
  document.getElementById('transit-luggage-hint').hidden = transitPeople !== 4;
  if (activeTransitLeg) {
    const { from, to } = activeTransitLeg;
    document.getElementById('transit-modal-result').innerHTML = renderTransitDecision(resolveTransitCorridor(from.zone, to.zone), from, to);
  }
  const from = document.getElementById('transit-quick-from').value;
  const to = document.getElementById('transit-quick-to').value;
  quick.innerHTML = renderTransitDecision(resolveTransitCorridor(from, to), transitKnowledge.zones[from], transitKnowledge.zones[to], false);
  refreshTransitLedger();
}

function initTransit() {
  const modal = document.getElementById('transit-modal');
  const quickPanel = document.getElementById('transit-quick-panel');
  const fromSelect = document.getElementById('transit-quick-from');
  const toSelect = document.getElementById('transit-quick-to');
  const peopleSelect = document.getElementById('transit-quick-people');
  if (!transitKnowledge) {
    quickPanel.innerHTML = '<p class="transit-empty">暂时无法读取交通资料，刷新后重试。</p>';
    return;
  }
  const preference = loadLocalData(TRANSIT_PEOPLE_KEY);
  if (Number.isInteger(preference.people) && preference.people >= 1 && preference.people <= 7) {
    transitPeople = preference.people;
  }
  transitLargeLuggage = preference.largeLuggage === true;
  currentTransitExchange(loadLocalData('tw_fx_rates_cache_v1'));
  const people = Array.from({ length: 7 }, (_, index) => index + 1);
  modal.querySelector('.transit-people').innerHTML = people.map(count => `<button type="button" data-transit-people="${count}" aria-pressed="false">${count}人</button>`).join('');
  const options = Object.entries(transitKnowledge.zones).map(([id, zone]) => `<option value="${id}">${escapeHtml(zone.name)}</option>`).join('');
  fromSelect.innerHTML = options;
  toSelect.innerHTML = options;
  fromSelect.value = 'taipei';
  toSelect.value = 'sun_moon_lake';
  peopleSelect.innerHTML = people.map(count => `<option value="${count}">${count} 人</option>`).join('');

  function persistPreferences() {
    saveLocalData(TRANSIT_PEOPLE_KEY, { people: transitPeople, largeLuggage: transitLargeLuggage });
    refreshTransitPanels();
  }
  document.getElementById('spot-groups').addEventListener('click', event => {
    const button = event.target.closest('[data-transit-from]');
    if (!button) return;
    const from = pool.get(button.dataset.transitFrom);
    const to = pool.get(button.dataset.transitTo);
    if (!from || !to) return;
    activeTransitLeg = { from, to };
    refreshTransitPanels();
    modal.showModal();
    modal.querySelector('.transit-dialog-content').scrollTop = 0;
  });
  document.getElementById('btn-close-transit').addEventListener('click', () => modal.close());
  modal.addEventListener('click', event => {
    if (event.target === modal) modal.close();
    const button = event.target.closest('[data-transit-people]');
    if (!button) return;
    transitPeople = Number(button.dataset.transitPeople);
    persistPreferences();
  });
  function luggageChanged(event) {
    if (!event.target.matches('[data-transit-luggage]')) return;
    const panel = event.target.closest('#transit-modal, #transit-quick-panel');
    transitLargeLuggage = event.target.checked;
    persistPreferences();
    panel.querySelector('[data-transit-luggage]')?.focus({ preventScroll: true });
  }
  modal.addEventListener('change', luggageChanged);
  quickPanel.addEventListener('change', luggageChanged);
  fromSelect.addEventListener('change', refreshTransitPanels);
  toSelect.addEventListener('change', refreshTransitPanels);
  document.getElementById('transit-quick-swap').addEventListener('click', () => {
    const from = fromSelect.value;
    fromSelect.value = toSelect.value;
    toSelect.value = from;
    refreshTransitPanels();
  });
  peopleSelect.addEventListener('change', () => {
    transitPeople = Number(peopleSelect.value);
    persistPreferences();
  });
  quickPanel.querySelector('.transit-view-switch').addEventListener('click', event => {
    const button = event.target.closest('[data-transit-view]');
    if (!button) return;
    quickPanel.querySelectorAll('[data-transit-view]').forEach(tab => {
      const selected = tab === button;
      tab.setAttribute('aria-pressed', String(selected));
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
    });
    if (button.dataset.transitView === 'ledger') refreshTransitLedger();
  });
  const ledgerDetails = document.getElementById('transit-ledger-details');
  ledgerDetails.addEventListener('toggle', () => {
    const summary = ledgerDetails.querySelector('summary');
    summary.textContent = summary.textContent.replace(/展开|收起/, ledgerDetails.open ? '收起' : '展开');
  });
  document.getElementById('transit-ledger-rows').addEventListener('click', event => {
    const button = event.target.closest('[data-ledger-mode]');
    if (!button) return;
    const key = button.closest('[data-ledger-leg]').dataset.ledgerLeg;
    const mode = button.dataset.ledgerMode;
    ledgerOverrides.set(key, mode);
    refreshTransitLedger();
    const row = [...document.querySelectorAll('[data-ledger-leg]')].find(item => item.dataset.ledgerLeg === key);
    row?.querySelector(`[data-ledger-mode="${mode}"]`)?.focus({ preventScroll: true });
  });
  document.getElementById('transit-ledger-reset').addEventListener('click', () => {
    itineraryTransitLegs().forEach(leg => ledgerOverrides.delete(leg.key));
    refreshTransitLedger();
  });
  refreshTransitPanels();
}
