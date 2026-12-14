const BOARD_TAGS = ['实测推荐', '避雷提醒', '交通攻略', '学生省钱'];

function initTravelBoard() {
  const dialog = document.getElementById('travel-board-modal');
  const list = document.getElementById('board-entries');
  const filters = document.getElementById('board-filters');
  const status = document.getElementById('board-status');
  const form = document.getElementById('board-submission');
  const spotPicker = document.getElementById('board-spot');
  const tagPicker = document.getElementById('board-tag');
  const authorInput = document.getElementById('board-author');
  const contentInput = document.getElementById('board-content');
  const storageKey = 'tw_travel_board_v1:' + new URL('.', location.href).pathname;
  const stored = loadLocalData(storageKey);
  const likes = new Set(Array.isArray(stored.likes) ? stored.likes : []);
  const submissions = Array.isArray(stored.submissions) ? stored.submissions : [];
  let editorial = [];
  let selectedTag = '全部';
  let loaded = false;
  let request;
  const save = () => saveLocalData(storageKey, { likes: [...likes], submissions });
  const feedback = message => { status.textContent = message; };

  function render() {
    filters.innerHTML = ['全部', ...BOARD_TAGS].map(tag =>
      `<button type="button" class="board-filter" data-board-tag="${tag}" aria-pressed="${tag === selectedTag}">${tag}</button>`
    ).join('');
    const entries = [...submissions, ...editorial].filter(item => selectedTag === '全部' || item.tag === selectedTag);
    list.innerHTML = entries.map(item => {
      const useful = likes.has(item.id);
      return `<article class="board-card" data-board-entry="${escapeHtml(item.id)}">
        <header><h3>${escapeHtml(item.spotName)}</h3><span class="board-tag">${escapeHtml(item.tag)}</span></header>
        <p class="board-byline">${escapeHtml(item.author)} · ${escapeHtml(item.date)}
          ${item.local ? '<strong class="board-pending">我的本地投稿 · 待收录</strong>' : ''}
        </p>
        <p class="board-content">${escapeHtml(item.content)}</p>
        <footer class="travel-actions">
          <button type="button" class="header-link" data-board-like="${escapeHtml(item.id)}" aria-pressed="${useful}">${useful ? '已标有用' : '有用 +1'} · ${item.likes + Number(useful)}</button>
          ${/^https:\/\//.test(item.source || '') ? `<a class="board-source" href="${escapeHtml(item.source)}" target="_blank" rel="noopener noreferrer">官方资料</a>` : ''}
          ${item.local ? `<button type="button" class="header-link" data-board-copy="${escapeHtml(item.id)}">复制投稿卡片文本</button>` : ''}
        </footer>
        ${item.local ? '<p class="board-byline">复制后可去小红书评论区或私信发给作者。</p>' : ''}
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
      feedback('公开贴士由编辑部整理。参考点赞数与此浏览器的点赞会一并显示。');
    } catch {
      feedback('公开贴士加载失败。关闭再打开可重试，本地投稿仍可查看。');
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
  spotPicker.innerHTML = SPOTS.map(({ id, name }) =>
    `<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`
  ).join('');
  tagPicker.innerHTML = BOARD_TAGS.map(tag => `<option>${tag}</option>`).join('');
  document.getElementById('btn-board-submit').addEventListener('click', () => {
    const link = BOARD_FORM_URL.trim();
    if (/^https?:\/\//i.test(link)) {
      window.open(link, '_blank', 'noopener,noreferrer');
      return;
    }
    form.hidden = !form.hidden;
    if (!form.hidden) spotPicker.focus();
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const author = planTextField(authorInput.value.trim(), 24);
    const content = planTextField(contentInput.value.trim(), 100);
    const spot = pool.get(spotPicker.value);
    const tag = tagPicker.value;
    if (!spot || !BOARD_TAGS.includes(tag) || !author || !content) {
      feedback('请补全昵称和实测体验。');
      return;
    }
    const now = new Date();
    const date = new Date(+now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    submissions.unshift({ id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      author, content, date, tag, spotName: spot.name, likes: 0, local: true });
    save();
    form.reset();
    form.hidden = true;
    selectedTag = '全部';
    render();
    feedback('已保存本地投稿。复制卡片后可分享给作者。');
    showToast('已保存本地投稿');
    list.querySelector('[data-board-copy]')?.focus();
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
    const copyId = event.target.closest('[data-board-copy]')?.dataset.boardCopy;
    if (id) {
      if (likes.has(id)) likes.delete(id);
      else likes.add(id);
      save();
      render();
      Array.from(list.querySelectorAll('[data-board-like]')).find(button => button.dataset.boardLike === id)?.focus({ preventScroll: true });
    } else if (copyId) {
      const item = submissions.find(entry => entry.id === copyId);
      if (item) {
        const text = `📌 台湾打卡避雷投稿\n📍 ${item.spotName} · ${item.tag}\n👤 ${item.author} · ${item.date}\n\n${item.content}`;
        copyTextToClipboard(text, '已复制投稿卡片文本。', feedback);
      }
    }
  });
}
