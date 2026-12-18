const BOARD_TAGS = ['实测推荐', '避雷提醒', '交通攻略', '学生省钱'];

function initTravelBoard() {
  const dialog = document.getElementById('travel-board-modal');
  const list = document.getElementById('board-entries');
  const filters = document.getElementById('board-filters');
  const status = document.getElementById('board-status');
  const storageKey = 'tw_travel_board_v1:' + new URL('.', location.href).pathname;
  const stored = loadLocalData(storageKey);
  const likes = new Set(Array.isArray(stored.likes) ? stored.likes : []);
  let editorial = [];
  let selectedTag = '全部';
  let loaded = false;
  let request;
  const save = () => saveLocalData(storageKey, { ...loadLocalData(storageKey), likes: [...likes] });
  const feedback = message => {
    status.textContent = message;
    status.hidden = !message;
  };

  function render() {
    filters.innerHTML = ['全部', ...BOARD_TAGS].map(tag =>
      `<button type="button" class="board-filter" data-board-tag="${tag}" aria-pressed="${tag === selectedTag}">${tag}</button>`
    ).join('');
    const entries = editorial.filter(item => selectedTag === '全部' || item.tag === selectedTag);
    list.innerHTML = entries.map(item => {
      const useful = likes.has(item.id);
      return `<article class="board-card" data-board-entry="${escapeHtml(item.id)}">
        <header><h3>${escapeHtml(item.spotName)}</h3><span class="board-tag">${escapeHtml(item.tag)}</span></header>
        <p class="board-byline">${escapeHtml(item.author)} · ${escapeHtml(item.date)}</p>
        <p class="board-content">${escapeHtml(item.content)}</p>
        <footer class="travel-actions">
          <button type="button" class="header-link" data-board-like="${escapeHtml(item.id)}" aria-pressed="${useful}">${useful ? '已标有用' : '有用 +1'} · ${item.likes + Number(useful)}</button>
          ${/^https:\/\//.test(item.source || '') ? `<a class="board-source" href="${escapeHtml(item.source)}" target="_blank" rel="noopener noreferrer">官方资料</a>` : ''}
        </footer>
      </article>`;
    }).join('');
    if (!entries.length && loaded) list.innerHTML = '<p class="text-xs text-notionMuted">这个标签下暂时没有贴士。</p>';
  }

  async function loadBoard() {
    feedback('正在加载贴士…');
    try {
      const response = await fetch('./board.json');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const items = await response.json();
      if (!Array.isArray(items)) throw new Error('Invalid board');
      editorial = items;
      loaded = true;
      feedback('');
    } catch {
      feedback('公开贴士加载失败。关闭再打开可重试。');
    } finally {
      render();
      request = null;
    }
  }

  initTravelDialog(dialog);
  document.getElementById('btn-travel-board').addEventListener('click', () => {
    render();
    dialog.showModal();
    if (!loaded && !request) request = loadBoard();
  });
  filters.addEventListener('click', event => {
    const tag = event.target.closest('[data-board-tag]')?.dataset.boardTag;
    if (!tag) return;
    selectedTag = tag;
    render();
    filters.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
  });
  list.addEventListener('click', event => {
    const id = event.target.closest('[data-board-like]')?.dataset.boardLike;
    if (!id) return;
    if (likes.has(id)) likes.delete(id);
    else likes.add(id);
    save();
    render();
    Array.from(list.querySelectorAll('[data-board-like]')).find(button => button.dataset.boardLike === id)?.focus({ preventScroll: true });
  });
}
