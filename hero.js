function initOnboarding() {
  const dialog = document.getElementById('onboarding-hero');
  const form = document.getElementById('hero-form');
  const images = Array.from(dialog.querySelectorAll('.hero-slide'));
  const video = document.getElementById('hero-video');
  const indicators = document.getElementById('hero-indicators');
  const credit = document.getElementById('hero-attribution');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let credits;
  let request;
  let active = 0;
  let layer = 0;
  let timer;
  let generation = 0;
  let closeTimer;
  const frameTime = 6700;
  const options = (name, choices) => Object.entries(choices).map(([value, label]) =>
    `<label><input type="radio" name="${name}" value="${value}" /><span>${label}</span></label>`
  ).join('');
  document.getElementById('hero-durations').innerHTML = options('duration', ROUTE_NAMES);
  document.getElementById('hero-styles').innerHTML = options('style', TRAVEL_STYLES);

  function schedule() {
    clearTimeout(timer);
    if (!dialog.open || document.hidden || reducedMotion.matches || dialog.classList.contains('hero-video-playing') || !credits?.length) return;
    timer = setTimeout(() => display((active + 1) % credits.length), frameTime);
  }

  async function display(index) {
    clearTimeout(timer);
    if (!dialog.open || !credits?.[index]) return;
    const token = ++generation;
    const asset = credits[index];
    const nextLayer = 1 - layer;
    const image = images[nextLayer];
    image.src = './assets/hero/' + asset.file;
    try {
      await image.decode();
    } catch {
      if (generation === token) schedule();
      return;
    }
    if (generation !== token || !dialog.open) return;
    images[layer].classList.remove('is-active');
    image.classList.add('is-active');
    layer = nextLayer;
    active = index;
    indicators.querySelectorAll('button').forEach((button, i) => {
      button.setAttribute('aria-current', String(i === active));
      button.querySelector('span').replaceWith(document.createElement('span'));
    });
    credit.innerHTML = `<span>${escapeHtml(asset.caption)}</span>
      <a href="${escapeHtml(asset.source)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(asset.title)}">${escapeHtml(asset.author)}</a>
      <a href="${escapeHtml(asset.licenseUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(asset.license)}</a>`;
    schedule();
  }

  function loadSlides() {
    if (request) return request;
    request = fetch('./assets/hero/credits.json').then(response => {
      if (!response.ok) throw new Error('Hero credits unavailable');
      return response.json();
    }).then(data => {
      credits = data;
      indicators.innerHTML = credits.map(({ caption }, index) =>
        `<button type="button" data-hero-slide="${index}" aria-label="${escapeHtml(caption)}" aria-current="false"><span></span></button>`
      ).join('');
      return credits;
    }).catch(() => { request = null; });
    return request;
  }

  function showVideo() {
    if (!dialog.open || reducedMotion.matches) return;
    if (!video.getAttribute('src')) video.src = video.dataset.src;
    video.play().catch(() => schedule());
  }

  function open() {
    clearTimeout(closeTimer);
    dialog.classList.remove('hero-closing');
    form.elements.duration.value = planner.duration;
    form.elements.style.value = planner.style;
    document.getElementById('trip-nickname').value = planner.nickname;
    document.getElementById('departure-date').value = planner.departureDate;
    if (!dialog.open) dialog.showModal();
    loadSlides().then(() => display(active));
    showVideo();
  }

  function close() {
    if (!dialog.open) return;
    dialog.classList.add('hero-closing');
    clearTimeout(timer);
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => { if (dialog.open) dialog.close(); }, reducedMotion.matches ? 0 : 230);
  }

  video.addEventListener('playing', () => {
    if (!dialog.open || reducedMotion.matches) return;
    dialog.classList.add('hero-video-playing');
    clearTimeout(timer);
  });
  ['error', 'stalled', 'pause'].forEach(name => video.addEventListener(name, () => {
    dialog.classList.remove('hero-video-playing');
    if (!dialog.classList.contains('hero-closing')) schedule();
  }));
  indicators.addEventListener('click', event => {
    const button = event.target.closest('[data-hero-slide]');
    if (!button) return;
    video.pause();
    display(Number(button.dataset.heroSlide));
  });
  document.addEventListener('visibilitychange', schedule);
  dialog.addEventListener('close', () => {
    clearTimeout(timer);
    generation++;
    video.pause();
    dialog.classList.remove('hero-video-playing');
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    applyPreferences({
      duration: Number(form.elements.duration.value), style: form.elements.style.value,
      nickname: document.getElementById('trip-nickname').value,
      departureDate: document.getElementById('departure-date').value,
    });
    close();
  });
  function skip() {
    planner.onboardedV22 = true;
    persistPlanner();
    close();
  }
  document.getElementById('hero-skip').addEventListener('click', skip);
  dialog.addEventListener('cancel', event => { event.preventDefault(); skip(); });
  document.getElementById('btn-reset-preferences').addEventListener('click', open);
  return { open, close };
}
