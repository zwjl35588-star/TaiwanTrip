function initDiyWorkbench(dialog, preview) {
  const editor = document.getElementById('diy-editor');
  const exportPanel = document.getElementById('diy-export');
  const filters = document.getElementById('diy-filters');
  const poolList = document.getElementById('diy-pool');
  const schedule = document.getElementById('diy-days');
  const addDay = document.getElementById('diy-add-day');
  const privateDay = document.getElementById('diy-private-day');
  const privateForm = document.getElementById('diy-private-form');
  const privateName = document.getElementById('diy-private-name');
  const addDaySlot = document.getElementById('diy-add-day-slot');
  const removeDaySlot = document.getElementById('diy-remove-day-slot');
  const labels = { all: '全部', must: '★ 必去', night: '夜市', north: '大台北', south: '中南部' };
  let filter = 'all';
  let dirty = false;

  const readSlots = () => dayNumbers.map(day => scheduledSpots.filter(spot => spot.day === day).map(spot =>
    spot.privateStop ? { id: spot.id, name: spot.name } : { id: spot.id }
  ));
  const dayOptions = selected => dayNumbers.map(day =>
    `<option value="${day}" ${day === Number(selected) ? 'selected' : ''}>Day ${day}</option>`
  ).join('');

  function rememberPrivateStops(items) {
    planner.privatePool ??= {};
    items.forEach(item => {
      if (item.name && /^private-[a-z0-9-]{1,56}$/.test(item.id)) {
        planner.privatePool[item.id] = planTextField(item.name, 36);
      }
    });
  }

  function availablePrivateStops() {
    const items = Object.entries(planner.privatePool || {})
      .filter(([id, name]) => /^private-[a-z0-9-]{1,56}$/.test(id) && typeof name === 'string' && name.trim())
      .map(([id, name]) => ({ id, name: planTextField(name, 36), privateStop: true }));
    return new Map([...items, ...scheduledSpots.filter(spot => spot.privateStop)].map(spot => [spot.id, spot]));
  }

  function refreshDayControls() {
    addDay.innerHTML = dayOptions(Math.min(planner.duration, Number(addDay.value) || 1));
    privateDay.innerHTML = dayOptions(Math.min(planner.duration, Number(privateDay.value) || 1));
    document.getElementById('diy-duration-label').textContent = tripDurationLabel(planner.duration);
    addDaySlot.disabled = planner.duration >= MAX_TRIP_DAYS;
    removeDaySlot.disabled = planner.duration <= MIN_TRIP_DAYS;
  }

  function renderPool() {
    const selected = new Map(scheduledSpots.map(spot => [spot.id, spot]));
    const must = new Set(planDays.flatMap(day => day.must));
    const matches = spot => {
      if (filter === 'must') return must.has(spot.id);
      if (filter === 'night') return spot.category === '夜市';
      if (filter === 'north') return spot.lat >= 24.8 && !['spot-1', 'spot-2'].includes(spot.id);
      if (filter === 'south') return spot.lat < 24.8;
      return true;
    };
    filters.innerHTML = Object.entries(labels).map(([key, name]) =>
      `<button type="button" class="board-filter" data-diy-filter="${key}" aria-pressed="${filter === key}">${name}</button>`
    ).join('');
    const privateStops = filter === 'all' ? [...availablePrivateStops().values()] : [];
    poolList.innerHTML = [...SPOTS.filter(matches), ...privateStops].map(spot => {
      const stop = selected.get(spot.id);
      return `<div class="diy-pool-row">
        ${spot.privateStop ? '<span class="diy-private-pool-icon" aria-hidden="true">＋</span>' : `<img src="${escapeHtml(spot.image)}" alt="" loading="lazy" />`}
        <span><strong>${escapeHtml(spot.name)}</strong><small>${stop ? `Day ${stop.day}${getVisitStatus(spot.id) === 'skipped' ? ' · 已跳过' : ' · 已选'}` : escapeHtml(spot.privateStop ? '私藏点 · 待选' : spot.category)}</small></span>
        <button type="button" class="header-link" data-diy-toggle="${escapeHtml(spot.id)}" aria-label="${stop ? '移除' : '加入'}${escapeHtml(spot.name)}">${stop ? '移除' : '＋ 加入'}</button>
      </div>`;
    }).join('');
  }

  function renderSchedule() {
    schedule.innerHTML = dayNumbers.map(day => {
      const stops = scheduledSpots.filter(spot => spot.day === day);
      const crossCityKm = dailyCrossCityDistance(stops);
      return `<section class="diy-day" data-diy-day="${day}">
        <div class="diy-day-heading"><h3>${escapeHtml(getDayLabel(day))}</h3>
          ${crossCityKm >= 120 ? `<span class="diy-transit-warning">⚠️ 当日跨城约 ${crossCityKm} km，车程较长建议拆天</span>` : ''}
        </div>
        ${stops.length ? `<ol>${stops.map((spot, index) => {
          const warning = getVisitStatus(spot.id) === 'skipped' ? '已跳过' : getClosureWarning(spot);
          return `<li class="diy-slot" data-diy-id="${escapeHtml(spot.id)}">
            <div><strong>${spot.privateStop ? '＋ ' : spot.must ? '★ ' : ''}${escapeHtml(spot.name)}</strong>${warning ? `<small class="diy-warning">${escapeHtml(warning)}</small>` : ''}</div>
            <div class="diy-slot-actions">
              <select data-diy-move aria-label="调换${escapeHtml(spot.name)}的日期">${dayOptions(day)}</select>
              <button type="button" data-diy-action="up" aria-label="上移${escapeHtml(spot.name)}" ${index === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" data-diy-action="down" aria-label="下移${escapeHtml(spot.name)}" ${index === stops.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" data-diy-action="remove" aria-label="移除${escapeHtml(spot.name)}">移除</button>
            </div>
          </li>`;
        }).join('')}</ol>` : '<p class="diy-empty">这一天还没有安排景点。</p>'}
        ${renderDailyFields(day)}
      </section>`;
    }).join('');
  }

  function commit(slots) {
    planner.edits[planKey()] = slots;
    rebuildPlan();
    persistPlanner();
    refreshPlan(false);
    refreshDayControls();
    renderPool();
    renderSchedule();
    dirty = true;
  }

  function resizeDays(delta) {
    const duration = planner.duration + delta;
    if (duration < MIN_TRIP_DAYS || duration > MAX_TRIP_DAYS) return;
    const slots = readSlots();
    const oldDuration = planner.duration;
    const oldDaily = planner.daily[oldDuration] || {};
    const defaultPlan = !planner.edits[planKey()];
    // Keep the earlier duration's full draft available when preferences switch back.
    planner.edits[planKey()] = slots.map(items => [...items]);
    if (delta > 0) {
      slots.splice(oldDuration - 1, 0, []);
      if (defaultPlan && [3, 9].includes(oldDuration)) {
        // Legacy presets use the airport on arrival and describe the return
        // separately. Preserve that return when resizing to a custom plan.
        const firstDayAirport = slots[0].findIndex(item => item.id === 'spot-1');
        if (firstDayAirport >= 0) slots.at(-1).push(...slots[0].splice(firstDayAirport, 1));
      }
      planner.daily[duration] = Object.fromEntries(Object.entries(oldDaily).map(([day, fields]) => [
        Number(day) === oldDuration ? duration : Number(day), { ...fields },
      ]));
    } else {
      rememberPrivateStops(slots.pop());
      planner.daily[duration] = Object.fromEntries(Object.entries(oldDaily)
        .filter(([day]) => Number(day) <= duration).map(([day, fields]) => [day, { ...fields }]));
    }
    planner.duration = duration;
    currentDay = 'all';
    activeSpotId = null;
    commit(slots);
    showToast(delta > 0 ? '已在末日前加入一天' : '已移除末日，景点已退回待选池');
  }
  addDaySlot.addEventListener('click', () => resizeDays(1));
  removeDaySlot.addEventListener('click', () => resizeDays(-1));

  function setStep(step) {
    const editing = step === 'edit';
    editor.hidden = !editing;
    exportPanel.hidden = editing;
    dialog.classList.toggle('diy-preview', !editing);
    dialog.querySelectorAll('[data-diy-step]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.diyStep === step));
    });
    if (!editing) preview();
  }

  document.getElementById('btn-generate-plan').addEventListener('click', () => {
    const initialDay = currentDay === 'all' ? 1 : currentDay;
    addDay.innerHTML = dayOptions(initialDay);
    privateDay.innerHTML = dayOptions(initialDay);
    refreshDayControls();
    renderPool();
    renderSchedule();
    setStep('edit');
    dialog.showModal();
  });
  dialog.addEventListener('close', () => {
    if (dirty) refreshPlan();
    dirty = false;
  });
  dialog.querySelector('.diy-tabs').addEventListener('click', event => {
    const step = event.target.closest('[data-diy-step]')?.dataset.diyStep;
    if (step) setStep(step);
  });
  filters.addEventListener('click', event => {
    const value = event.target.closest('[data-diy-filter]')?.dataset.diyFilter;
    if (!value) return;
    filter = value;
    renderPool();
  });
  poolList.addEventListener('click', event => {
    const id = event.target.closest('[data-diy-toggle]')?.dataset.diyToggle;
    const privateStop = availablePrivateStops().get(id);
    if (!pool.has(id) && !privateStop) return;
    const slots = readSlots();
    const day = slots.findIndex(items => items.some(item => item.id === id));
    if (day >= 0) {
      rememberPrivateStops(slots[day].filter(item => item.id === id));
      slots[day] = slots[day].filter(item => item.id !== id);
    }
    else {
      if (privateStop && scheduledSpots.filter(spot => spot.privateStop).length >= CUSTOM_STOP_LIMIT) {
        showToast(`每份行程最多可加入 ${CUSTOM_STOP_LIMIT} 个私藏点。`);
        return;
      }
      if (getVisitStatus(id) === 'skipped') planner.spots[id].status = 'planned';
      slots[Number(addDay.value) - 1].push(privateStop ? { id, name: privateStop.name } : { id });
    }
    commit(slots);
  });
  schedule.addEventListener('click', event => {
    const action = event.target.closest('[data-diy-action]')?.dataset.diyAction;
    if (!action) return;
    const row = event.target.closest('[data-diy-id]');
    const slots = readSlots();
    const items = slots[Number(row.closest('[data-diy-day]').dataset.diyDay) - 1];
    const index = items.findIndex(item => item.id === row.dataset.diyId);
    if (action === 'remove') rememberPrivateStops(items.splice(index, 1));
    else {
      const next = index + (action === 'up' ? -1 : 1);
      if (!items[next]) return;
      [items[index], items[next]] = [items[next], items[index]];
    }
    commit(slots);
  });
  schedule.addEventListener('change', event => {
    if (!event.target.matches('[data-diy-move]')) return;
    const row = event.target.closest('[data-diy-id]');
    const slots = readSlots();
    const from = slots[Number(row.closest('[data-diy-day]').dataset.diyDay) - 1];
    const to = slots[Number(event.target.value) - 1];
    if (from === to) return;
    const [item] = from.splice(from.findIndex(item => item.id === row.dataset.diyId), 1);
    to.push(item);
    commit(slots);
  });
  schedule.addEventListener('input', event => {
    if (event.target.matches('[data-daily-key]')) updateDailyField(event.target);
  });
  privateForm.addEventListener('submit', event => {
    event.preventDefault();
    const name = planTextField(privateName.value, 36).trim();
    if (!name) return;
    if (scheduledSpots.filter(spot => spot.privateStop).length >= CUSTOM_STOP_LIMIT) {
      showToast(`每份行程最多可加入 ${CUSTOM_STOP_LIMIT} 个私藏点。`);
      return;
    }
    const slots = readSlots();
    const id = 'private-' + (crypto.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
    slots[Number(privateDay.value) - 1].push({ id, name });
    rememberPrivateStops([{ id, name }]);
    privateName.value = '';
    commit(slots);
    showToast(`已加入 Day ${privateDay.value} · ${name}`);
  });
  document.getElementById('diy-reset').addEventListener('click', () => {
    const old = readSlots();
    rememberPrivateStops(old.flat());
    const slots = recommendSlots(planDays, pool, planner.style);
    const skipped = slots.flat().filter(item => getVisitStatus(item.id) === 'skipped');
    skipped.forEach(({ id }) => { planner.spots[id].status = 'planned'; });
    commit(slots);
    showToast('已恢复当前风格推荐', () => {
      skipped.forEach(({ id }) => { planner.spots[id].status = 'skipped'; });
      commit(old);
    });
  });
  document.getElementById('diy-clear').addEventListener('click', () => {
    const old = readSlots();
    rememberPrivateStops(old.flat());
    commit(dayNumbers.map(() => []));
    showToast('已清空景点，可以从零自选', () => commit(old));
  });
}
