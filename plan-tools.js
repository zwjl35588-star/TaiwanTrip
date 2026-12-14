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
  for (let size = singleColumn ? 34 : 25; size >= 10; size--) {
    const lineHeight = Math.ceil(size * 1.32);
    const padding = size < 18 ? 11 : 17;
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
      if (singleColumn) add(`交通｜${day.transit}`, '#49635c');
      day.details.forEach(({ label, value }) => add(`${label}｜${value}`, '#43544e'));
      day.warnings.forEach(warning => add(warning.replace(/^⚠️\s*/, '提醒｜'), '#96332b', 600));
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
    if (columns && Math.max(...columns.map(heightOf)) <= bottom - top) break;
  }
  columns.forEach((column, index) => {
    let y = top;
    const x = 36 + index * (width + 28);
    const { size, lineHeight, padding } = metrics;
    const extraPadding = singleColumn ? Math.max(0, Math.min(24, Math.floor((bottom - top - heightOf(column)) / (2 * column.length)))) : 0;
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
  text('来小红书抄作业，也欢迎在评论区分享你的避雷经验。', 40, 1385, '#5d6c63');
}
