const DAY_FIELDS = [
  { key: 'hotel', label: '住宿', placeholder: '如西门町附近 / 台中逢甲旁' },
  { key: 'transport', label: '交通班次', placeholder: '如 10:30 落地 / 高铁 0625 次' },
  { key: 'extra', label: '私藏地点', placeholder: '如牛肉面 / 咖啡店 / 演出' },
];
const DAY_FIELD_LIMIT = 26;
const NICKNAME_LIMIT = 24;
const CUSTOM_STOP_LIMIT = 12;
const TRAVEL_STYLES = {
  sprint: '⚡ 特种兵暴走', slow: '🌿 休闲慢游',
  food: '🍢 主打吃喝', classic: '📸 经典首刷',
};
const ROUTE_NAMES = { 3: '3天快闪', 5: '5天精华', 7: '7天核心', 9: '9天深度' };
const MIN_TRIP_DAYS = 2;
const MAX_TRIP_DAYS = 14;
const DEFAULT_CUSTOM_DAYS = 8;
const tripDurationLabel = days => `${days}天${days - 1}夜`;
const isPresetDuration = days => Object.hasOwn(ROUTE_NAMES, days);
function clampTripDays(value, fallback = DEFAULT_CUSTOM_DAYS) {
  const number = typeof value === 'string' && !value.trim() ? NaN : Number(value);
  return Number.isFinite(number) ? Math.min(MAX_TRIP_DAYS, Math.max(MIN_TRIP_DAYS, Math.round(number))) : fallback;
}

function routeDurationDescription(days) {
  return ({
    2: '台北精华快闪（台北城区）',
    3: '台北快闪',
    4: '台北深度慢游（故宫/十分九份/淡水）',
    5: '北中经典精华',
    6: '北中从容双城（台北/台中/日月潭）',
    7: '西线核心',
    8: '西线全景紧凑版（台北/九份/日月潭/阿里山/台南）',
    9: '西线深度',
  })[days] || '西线全景＋弹性深度慢游日';
}

// Keep the four original plans intact and generate the additional durations
// from the same spot pool. A spot ID appears at most once per itinerary.
function buildPlanCatalog(presets) {
  const ids = numbers => numbers.map(number => `spot-${number}`);
  const day = (title, transit, must = [], optional = [], order) => ({
    title, transit, must: ids(must), optional: ids(optional), ...(order ? { order: ids(order) } : {}),
  });
  const returnDay = day('桃园机场返程', '按航班时间从住宿地搭高铁或台铁转机场捷运，预留报到与安检时间。', [1]);
  const flexible = (title, transport) => ({
    ...day(title, `${transport} 自由弹性日，可在 DIY 中增删私藏景点。`),
    emptyState: { emoji: '🌿', title: '自由弹性日', description: '按兴趣自由慢逛或休息，可在 DIY 中增删私藏景点。' },
  });
  const taipeiArrival = day('落地台北 · 西门町与宁夏夜市', '机场捷运入城，放好行李再在城西慢逛。', [3, 4], [22], [3, 22, 4]);
  const jiufen = day('故宫 · 十分与九份山城', '台北往瑞芳、十分及九份，晚间回台北住宿。', [5, 9], [8], [5, 8, 9]);
  const taipeiCore = day('台北信义 · 101 与象山', '搭捷运往信义区及象山，留足日落时间。', [10, 11], [12, 13], [13, 12, 10, 11]);
  const custom = {
    2: [
      day('落地台北 · 西门町与夜市', '机场捷运进市区，依落地时间安排西门町和宁夏夜市。', [3, 4], [22], [3, 22, 4]),
      day('台北核心地标 · 桃园机场返程', '上午游信义区，象山视航班时间取舍，下午搭机场捷运返程。', [10, 1], [11, 12], [12, 10, 11, 1]),
    ],
    4: [
      day('抵达台北 · 西门町与宁夏夜市', '机场捷运进城，放好行李再逛夜市。', [3, 4]),
      jiufen,
      day('信义区 · 淡水河畔日落', '上午游 101 或象山，下午搭红线前往淡水，渔人码头看日落。', [10, 6, 7], [11, 12], [12, 10, 11, 6, 7]),
      day('城西老街与文创 · 桃园机场返程', '从大稻埕或华山补逛后，按航班预留机场捷运时间。', [22, 1], [13], [22, 13, 1]),
    ],
    6: [
      taipeiArrival, jiufen, taipeiCore,
      day('高铁南下台中 · 逢甲夜市', '台北至台中高铁约 50–60 分钟，下午市区自由慢逛。', [14]),
      day('日月潭 · 水社与伊达邵', '从台中搭 6670 到水社，安排环湖或游船。', [15, 17], [16], [15, 16, 17]),
      returnDay,
    ],
    8: [
      taipeiArrival,
      day('故宫 · 淡水河畔日落', '上午故宫，下午搭捷运去淡水，视天气看河口日落。', [5, 6, 7]),
      day('十分九份 · 台北 101 夜景', '上午瑞芳山城，回台北后视体力前往信义区和象山。', [8, 9, 10], [11, 12], [8, 9, 12, 10, 11]),
      day('台北文创 · 南下台中逢甲', '上午华山，午后高铁去台中，夜宿台中或依次日交通提前住水社。', [13, 14]),
      day('日月潭环湖 · 进阿里山住宿', '湖边行程后包车走新中横，若搭稀缺 6739 班车需提前住水社并缩短湖边行程。', [15, 17], [16], [15, 16, 17]),
      day('阿里山日出 · 嘉义老城', '起早看日出，下午下山，傍晚文化路夜市。', [18, 19], [20]),
      day('台南老街 · 南台湾慢逛', '嘉义搭台铁前往台南，神农街及附近老城自由探索。', [21]),
      returnDay,
    ],
  };
  for (let duration = 10; duration <= MAX_TRIP_DAYS; duration++) {
    const west = presets[9].slice(0, 7).map(({ day: number, ...entry }) => ({
      ...entry,
      must: entry.must.filter(id => id !== 'spot-1'),
      optional: entry.optional.filter(id => id !== 'spot-1'),
      ...(entry.order ? { order: entry.order.filter(id => id !== 'spot-1') } : {}),
    }));
    const south = [day('台南神农街 · 南台湾深度慢逛', '嘉义往台南，预留全天慢逛老城与小吃。自由弹性日，可在 DIY 中增删私藏景点。', [21])];
    const north = [day('返回台北 · 迪化街与饶河', '高铁北返，安排城西或夜市，不赶行程。', [22], [23])];
    const buffer = [];
    if (duration >= 11) north.push(flexible('台北自由购物 / 温泉日', '台北市内活动，依天气选择商圈或北投。'));
    if (duration >= 12) buffer.push(flexible('台中或沿线缓冲日', '北返途中可在台中休息或安排沿线活动。'));
    if (duration >= 13) south.push(flexible('台南 / 南台湾自由延伸日', '在南部多留一晚，或视交通与体力自由延伸。'));
    if (duration >= 14) north.push(flexible('台北自由收尾日', '轻松购物、咖啡店或整理行李。'));
    custom[duration] = [...west, ...south, ...buffer, ...north, returnDay];
  }
  return {
    ...presets,
    ...Object.fromEntries(Object.entries(custom).map(([duration, days]) => [
      duration, days.map((entry, index) => ({ ...entry, day: index + 1, ...(index === 0 ? { arrivalId: 'spot-1' } : {}) })),
    ])),
  };
}
const FOOD_SPOTS = new Set(['spot-2', 'spot-3', 'spot-4', 'spot-6', 'spot-9', 'spot-14', 'spot-17', 'spot-20', 'spot-21', 'spot-22', 'spot-23']);
const CLASSIC_LANDMARKS = new Set(['spot-7', 'spot-11', 'spot-12', 'spot-13', 'spot-16', 'spot-18', 'spot-19']);

function recommendSlots(days, pool, style, additions = {}) {
  const nightRegions = new Set();
  const scheduled = new Set(days.flatMap(day => [...day.must, ...day.optional]));
  return days.map(({ day, must, optional, order }) => {
    const selected = (order || [...must, ...optional]).filter(id => {
      if (style === 'sprint') return true;
      const spot = pool.get(id);
      if (style === 'slow') return must.includes(id);
      if (style === 'food') return must.includes(id) || spot.category === '交通' || FOOD_SPOTS.has(id);
      if (spot.category === '夜市') {
        const region = spot.lat >= 24.8 ? 'north' : spot.lat >= 24 ? 'central' : 'south';
        if (!must.includes(id) || nightRegions.has(region)) return false;
        nightRegions.add(region);
        return true;
      }
      return must.includes(id) || (spot.rating >= 4.4 && CLASSIC_LANDMARKS.has(id));
    });
    if (style === 'food' && days.length === 5 && day === 2 && !scheduled.has('spot-23')) selected.push('spot-23');
    Object.keys(additions).forEach(id => {
      if (additions[id] === day && !scheduled.has(id) && !(style === 'food' && days.length === 5 && id === 'spot-23')) selected.push(id);
    });
    return selected.map(id => ({ id }));
  });
}

function buildScheduledSpots(days, pool, slots) {
  const core = new Set(days.flatMap(day => day.must));
  const base = new Set(days.flatMap(day => [...day.must, ...day.optional]));
  return slots.flatMap((items, day) => items.map(({ id, name }, index) => ({
    ...(pool.get(id) || { id, name, privateStop: true }),
    day: day + 1, order: index + 1, must: core.has(id), custom: !base.has(id),
  })));
}

function normalizeSlots(slots, duration, pool) {
  if (!Array.isArray(slots) || slots.length !== duration || slots.some(day => !Array.isArray(day))) return null;
  const seen = new Set();
  let privateCount = 0;
  return slots.map(day => day.flatMap(item => {
    const id = item?.id;
    if (typeof id !== 'string' || seen.has(id)) return [];
    if (pool.has(id)) {
      seen.add(id);
      return [{ id }];
    }
    const name = planTextField(item.name, 36).trim();
    if (!/^private-[a-z0-9-]{1,56}$/.test(id) || !name || privateCount >= CUSTOM_STOP_LIMIT) return [];
    privateCount++;
    seen.add(id);
    return [{ id, name }];
  }));
}

function normalizePlanState(state, plans, pool) {
  const duration = Object.hasOwn(plans, Number(state?.duration)) ? Number(state.duration) : 9;
  const baseIds = new Set(plans[duration].flatMap(day => [...day.must, ...day.optional]));
  const validDay = day => Number.isInteger(Number(day)) && Number(day) >= 1 && Number(day) <= duration;
  const additions = Object.fromEntries(Object.entries(state?.additions || {})
    .filter(([id, day]) => pool.has(id) && !baseIds.has(id) && validDay(day))
    .map(([id, day]) => [id, Number(day)]));
  const daily = Object.fromEntries(Object.entries(state?.daily || {}).filter(([day]) => validDay(day)).map(([day, fields]) => [
    Number(day), Object.fromEntries(DAY_FIELDS.map(({ key }) => [key, planTextField(fields?.[key], DAY_FIELD_LIMIT)])),
  ]));
  const date = typeof state?.departureDate === 'string' ? state.departureDate : '';
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T00:00:00Z') : null;
  const departureDate = parsed && Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === date ? date : '';
  return {
    duration, additions, daily, departureDate,
    nickname: planTextField(state?.nickname, NICKNAME_LIMIT),
    style: Object.hasOwn(TRAVEL_STYLES, state?.style) ? state.style : state?.pace === 'must' ? 'slow' : 'sprint',
    slots: normalizeSlots(state?.slots, duration, pool),
    skipped: Array.isArray(state?.skipped) ? [...new Set(state.skipped.filter(id => pool.has(id)))] : [],
  };
}

function planTextField(value, limit) {
  return typeof value === 'string' ? Array.from(value.replace(/[\u0000-\u001f\u007f]/g, ' ')).slice(0, limit).join('') : '';
}

function encodePlanHash(state) {
  const bytes = new TextEncoder().encode(JSON.stringify({ version: 2, ...state }));
  return 'plan=' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodePlanHash(hash, plans, pool) {
  const encoded = hash.slice('#plan='.length);
  if (!/^[A-Za-z0-9_-]{1,16000}$/.test(encoded)) throw new Error('Invalid plan link');
  const bytes = Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), character => character.charCodeAt(0));
  const state = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (![1, 2].includes(state?.version) || !Object.hasOwn(plans, state.duration)) throw new Error('Unsupported plan link');
  return normalizePlanState(state, plans, pool);
}

function formatItineraryText(plan) {
  const lines = [`🧳 ${plan.title}`, `📅 ${plan.dateRange} · ${plan.count} 个景点 · ${plan.pace}`];
  plan.days.forEach(day => {
    lines.push('', `📍 ${day.label}｜${day.title}`, `🚌 ${day.transit}`);
    if (day.spots.length) lines.push(...day.spots.map(spot => `${spot.must ? '⭐' : spot.custom ? '➕' : '▫️'} ${spot.name}`));
    else if (day.empty) lines.push(day.empty);
    day.details.forEach(({ label, value }) => lines.push(`✏️ ${label}｜${value}`));
    lines.push(...day.warnings);
  });
  return lines.join('\n');
}

function drawItineraryPoster(canvas, plan) {
  canvas.width = 1080;
  canvas.height = 1440;
  const ctx = canvas.getContext('2d');
  const fontFamily = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
  const setFont = (size, weight = 400) => { ctx.font = `${weight} ${size}px ${fontFamily}`; };
  const wrap = (text, width) => {
    const lines = [];
    let line = '';
    for (const glyph of Array.from(text)) {
      if (line && ctx.measureText(line + glyph).width > width) {
        lines.push(line.trimEnd());
        line = glyph.trimStart();
      } else {
        line += glyph;
      }
    }
    if (line) lines.push(line.trimEnd());
    return lines;
  };
  const text = (line, x, y, color) => {
    ctx.fillStyle = color;
    ctx.fillText(line, x, y);
  };
  const rect = (x, y, width, height, radius, color) => {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.fillStyle = color;
    ctx.fill();
  };

  ctx.textBaseline = 'top';
  ctx.fillStyle = '#f4f1e9';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  rect(36, 34, 1008, 240, 25, '#153b36');
  setFont(22, 600);
  text('台湾互动攻略地图　/　自由行计划', 66, 59, '#c2dfca');
  const styleWidth = Math.ceil(ctx.measureText(plan.pace).width) + 28;
  rect(1014 - styleWidth, 54, styleWidth, 37, 18, '#cce5d5');
  text(plan.pace, 1028 - styleWidth, 61, '#174638');
  let titleSize = 46;
  setFont(titleSize, 700);
  let titleLines = wrap(plan.title, 940);
  while (titleLines.length > 2 && titleSize > 25) {
    setFont(--titleSize, 700);
    titleLines = wrap(plan.title, 940);
  }
  titleLines.forEach((line, index) => text(line, 66, 102 + index * 56, '#fffaf0'));
  setFont(23, 500);
  text(`${plan.dateRange}　·　${plan.days.length} 天　·　${plan.count} 个景点`, 66, 223, '#dde8da');

  const singleColumn = plan.days.length <= 5;
  const width = singleColumn ? 1008 : 490;
  const gap = singleColumn ? 14 : 12;
  const top = 294;
  const bottom = 1295;
  const heightOf = list => list.reduce((sum, card) => sum + card.height + gap, -gap);
  let columns;
  let metrics;
  let summarized = false;
  function layoutCards(size, compact) {
    const lineHeight = Math.ceil(size * 1.32);
    const padding = size < 18 ? 8 : 14;
    const cards = plan.days.map(day => {
      const rows = [];
      const add = (value, color, weight = 400) => {
        if (!value) return;
        setFont(size, weight);
        wrap(value, width - padding * 2).forEach(line => rows.push({ line, color, weight }));
      };
      add(day.label, '#237462', 700);
      add(day.title, '#173a34', 700);
      add(day.spots.map(spot => (spot.must ? '★ ' : spot.custom ? '+ ' : '') + spot.name).join(' · ') || day.empty, '#2f4039');
      if (!compact) {
        if (singleColumn) add(`交通｜${day.transit}`, '#49635c');
        day.details.forEach(({ label, value }) => add(`${label}｜${value}`, '#43544e'));
        day.warnings.forEach(warning => add(warning.replace(/^⚠️\s*/, '提醒｜'), '#96332b', 600));
      } else {
        const extra = [day.details.length ? `${day.details.length} 项个人安排` : '', day.warnings.length ? `${day.warnings.length} 项提醒` : ''].filter(Boolean);
        if (extra.length) add(`另有 ${extra.join('、')}，见完整计划单`, '#49635c');
      }
      return { rows, height: rows.length * lineHeight + padding * 2 };
    });
    if (singleColumn) {
      columns = [cards];
    } else {
      const partitions = cards.slice(1).map((_, index) => [cards.slice(0, index + 1), cards.slice(index + 1)]);
      columns = partitions.reduce((best, pair) => {
        const height = Math.max(...pair.map(heightOf));
        return height < best.height ? { pair, height } : best;
      }, { height: Infinity }).pair;
    }
    metrics = { size, lineHeight, padding };
    return Math.max(...columns.map(heightOf)) <= bottom - top;
  }
  let fits = false;
  for (let size = singleColumn ? 34 : plan.days.length <= 9 ? 31 : 25; size >= 15; size--) {
    if (layoutCards(size, false)) {
      fits = true;
      break;
    }
  }
  if (!fits) {
    summarized = true;
    for (let size = singleColumn ? 30 : 23; size >= 10; size--) {
      if (layoutCards(size, true)) {
        fits = true;
        break;
      }
    }
    // Bounded inputs are normally accommodated above. The final safety layout
    // omits long spot lists only when the compact full itinerary cannot fit.
    if (!fits) {
      const originalDays = plan.days;
      plan = { ...plan, days: originalDays.map(day => ({
        ...day,
        spots: [],
        empty: day.spots.length ? `${day.spots.length} 个景点，见完整计划单` : day.empty,
      })) };
      layoutCards(15, true);
    }
  }
  columns.forEach((column, index) => {
    let y = top;
    const x = 36 + index * (width + 28);
    const { size, lineHeight, padding } = metrics;
    const extraPadding = Math.max(0, Math.min(singleColumn ? 24 : 15, Math.floor((bottom - top - heightOf(column)) / (2 * column.length))));
    column.forEach(card => {
      rect(x, y, width, card.height + extraPadding * 2, 16, '#fffcf5');
      card.rows.forEach(({ line, color, weight }, lineIndex) => {
        setFont(size, weight);
        text(line, x + padding, y + padding + extraPadding + lineHeight * lineIndex, color);
      });
      y += card.height + extraPadding * 2 + gap;
    });
  });

  ctx.fillStyle = '#c5d0c3';
  ctx.fillRect(36, 1328, 1008, 2);
  setFont(20, 600);
  text('由「台湾互动攻略地图」生成 · zwjl35588-star.github.io/TaiwanTrip', 40, 1350, '#48645b');
  setFont(19);
  text(summarized ? '海报为行程摘要，完整安排请使用专属行程链接或文字计划单。' : '来小红书抄作业，也欢迎在评论区分享你的避雷经验。', 40, 1385, '#5d6c63');
}
