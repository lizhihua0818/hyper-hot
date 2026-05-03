const REFRESH_INTERVAL = 5 * 60; // 5 min in seconds
let currentSource = '';
let sources = [];
let countdownTimer = null;
let countdownValue = REFRESH_INTERVAL;

// ====== DOM refs ======
const $tabs = document.getElementById('tabs');
const $cardList = document.getElementById('cardList');
const $emptyState = document.getElementById('emptyState');
const $errorState = document.getElementById('errorState');
const $errorMsg = document.getElementById('errorMsg');
const $updateTime = document.getElementById('updateTime');
const $statusText = document.getElementById('statusText');
const $statusDot = document.querySelector('.status-dot');
const $countdown = document.getElementById('countdown');
const $btnRefresh = document.getElementById('btnRefresh');

// ====== init ======
async function init() {
  await loadSources();
  currentSource = sources[0]?.key || '';
  renderTabs();
  await loadCurrentSource();
  startCountdown();
}

// ====== sources ======
async function loadSources() {
  try {
    const res = await fetch('/api/sources');
    sources = await res.json();
  } catch {
    sources = [];
  }
}

function renderTabs() {
  $tabs.innerHTML = sources
    .map(
      (s) =>
        `<button class="tab${s.key === currentSource ? ' active' : ''}" data-key="${s.key}">
          ${s.icon} ${s.name}
        </button>`
    )
    .join('');

  $tabs.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const key = tab.dataset.key;
      if (key === currentSource) return;
      currentSource = key;
      $tabs.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      resetCountdown();
      loadCurrentSource();
    });
  });
}

// ====== load hyper-hot ======
async function loadCurrentSource() {
  if (!currentSource) return;
  showSkeleton();
  hideStates();
  setStatus('loading', '加载中...');

  try {
    const res = await fetch(`/api/hyper-hot/${currentSource}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    const data = await res.json();
    renderCards(data);
    updateTime();
    setStatus('ok', `共 ${data.count} 条`);
  } catch (err) {
    showError(err.message);
    setStatus('error', '加载失败');
  }
}

async function refreshCurrent() {
  // bust cache via ?_t param
  hideStates();
  showSkeleton();
  setStatus('loading', '刷新中...');
  $btnRefresh.classList.add('spinning');
  setTimeout(() => $btnRefresh.classList.remove('spinning'), 700);

  try {
    const res = await fetch(`/api/hyper-hot/${currentSource}?_t=${Date.now()}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    const data = await res.json();
    renderCards(data);
    updateTime();
    setStatus('ok', `共 ${data.count} 条`);
    resetCountdown();
  } catch (err) {
    showError(err.message);
    setStatus('error', '加载失败');
  }
}

// ====== render ======
function renderCards(data) {
  hideStates();
  const currentSourceInfo = sources.find((s) => s.key === currentSource);
  const accent = currentSourceInfo?.color || '#666';

  if (!data.items || data.items.length === 0) {
    $cardList.innerHTML = '';
    $emptyState.hidden = false;
    return;
  }

  $cardList.innerHTML = data.items
    .map((item, i) => {
      const rank = i + 1;
      let rankClass = '';
      if (rank === 1) rankClass = 'top1';
      else if (rank === 2) rankClass = 'top2';
      else if (rank === 3) rankClass = 'top3';

      const heatDisplay = item.heat
        ? `${formatHeat(item.heat)}`
        : '';

      return `
        <a class="card" href="${escapeHtml(item.url || '#')}" target="_blank" rel="noopener" style="--accent:${accent}; animation-delay:${i * 0.03}s">
          <span class="rank ${rankClass}">${rank}</span>
          <span class="card-title">${escapeHtml(item.title)}</span>
          ${heatDisplay ? `<span class="card-heat">热度 <strong>${heatDisplay}</strong></span>` : ''}
        </a>`;
    })
    .join('');
}

function showSkeleton() {
  $cardList.innerHTML = Array.from(
    { length: 10 },
    (_, i) => `<div class="skeleton" style="--delay:${i * 0.05}s"></div>`
  ).join('');
}

function hideStates() {
  $emptyState.hidden = true;
  $errorState.hidden = true;
}

function showError(msg) {
  $cardList.innerHTML = '';
  $emptyState.hidden = true;
  $errorState.hidden = false;
  $errorMsg.textContent = msg || '加载失败，请稍后重试';
}

// ====== status ======
function setStatus(state, text) {
  $statusText.textContent = text;
  $statusDot.className = 'status-dot';
  if (state === 'loading') $statusDot.classList.add('loading');
  if (state === 'error') $statusDot.classList.add('error');
}

function updateTime() {
  const now = new Date();
  $updateTime.textContent = `更新 ${now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`;
}

// ====== countdown ======
function startCountdown() {
  clearInterval(countdownTimer);
  countdownValue = REFRESH_INTERVAL;
  tickCountdown();
  countdownTimer = setInterval(() => {
    countdownValue--;
    if (countdownValue <= 0) {
      countdownValue = REFRESH_INTERVAL;
      loadCurrentSource();
    }
    tickCountdown();
  }, 1000);
}

function resetCountdown() {
  countdownValue = REFRESH_INTERVAL;
  tickCountdown();
}

function tickCountdown() {
  const m = Math.floor(countdownValue / 60);
  const s = countdownValue % 60;
  $countdown.textContent = `${m}:${String(s).padStart(2, '0')} 后刷新`;
}

// ====== helpers ======
function formatHeat(val) {
  const num = typeof val === 'string' ? parseInt(val, 10) : val;
  if (isNaN(num)) return String(val || '');
  if (num >= 100000000) return (num / 100000000).toFixed(1) + '亿';
  if (num >= 10000) return (num / 10000).toFixed(1) + '万';
  return String(num);
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ====== events ======
$btnRefresh.addEventListener('click', refreshCurrent);

// ====== boot ======
init();
