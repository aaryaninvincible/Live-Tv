const noop = () => {};
const stubClassList = { add: noop, remove: noop, toggle: noop };
const stubInput = { value: '', checked: false, addEventListener: noop };
const stubText = { textContent: '', style: {}, classList: stubClassList };

function byId(id, fallback) {
  return document.getElementById(id) || fallback;
}

const elements = {
  sourceSelect: byId('source-select'),
  sourceSearch: byId('source-search', { ...stubInput }),
  loadSourceBtn: byId('load-source-btn'),
  addCustomBtn: byId('add-custom-btn'),
  customUrl: byId('custom-url', { ...stubInput }),
  proxyUrl: byId('proxy-url', { ...stubInput }),
  proxyStreams: byId('proxy-streams', { ...stubInput }),
  safeMode: byId('safe-mode', { ...stubInput }),
  startProxyBtn: byId('start-proxy-btn'),
  copyProxyBtn: byId('copy-proxy-btn'),
  proxyStatus: byId('proxy-status', { ...stubText }),
  proxyHelp: byId('proxy-help', { classList: stubClassList }),
  favoritesOnly: byId('favorites-only', { ...stubInput }),
  exportFavorites: byId('export-favorites'),
  channelList: byId('channel-list'),
  categoryList: byId('category-list'),
  search: byId('search', { ...stubInput }),
  category: byId('category-filter', { ...stubInput }),
  video: byId('video'),
  status: byId('status', { ...stubText }),
  nowTitle: byId('now-title', { ...stubText }),
  btnPrev: byId('btn-prev'),
  btnNext: byId('btn-next'),
  btnPlay: byId('btn-play'),
  btnStop: byId('btn-stop'),
  btnMute: byId('btn-mute'),
  btnVolDown: byId('btn-vol-down'),
  btnVolUp: byId('btn-vol-up'),
  btnFullscreen: byId('btn-fullscreen'),
  favorites: byId('favorites'),
  recent: byId('recent'),
  streamStatus: byId('stream-status', { ...stubText }),
  streamBitrate: byId('stream-bitrate', { ...stubText }),
  errorLog: byId('error-log', { ...stubText }),
  tvNoise: byId('tv-noise', { classList: stubClassList })
};

function getProxyUrlValue() {
  const raw = elements.proxyUrl && typeof elements.proxyUrl.value === 'string'
    ? elements.proxyUrl.value.trim()
    : '';
  if (raw) return raw;
  const stored = localStorage.getItem(STORAGE_KEYS.proxyUrl);
  return stored && stored.trim() ? stored.trim() : defaultProxyUrl();
}

function setProxyUrlValue(value) {
  const next = value && value.trim() ? value.trim() : defaultProxyUrl();
  if (elements.proxyUrl && typeof elements.proxyUrl.value === 'string') {
    elements.proxyUrl.value = next;
  }
  localStorage.setItem(STORAGE_KEYS.proxyUrl, next);
}

function isProxyEnabled() {
  return !!(elements.proxyStreams && elements.proxyStreams.checked);
}

function setProxyEnabled(value) {
  if (elements.proxyStreams) {
    elements.proxyStreams.checked = !!value;
  }
  localStorage.setItem(STORAGE_KEYS.proxyStreams, String(!!value));
}

const STORAGE_KEYS = {
  favorites: 'livetv.favorites',
  recent: 'livetv.recent',
  safeMode: 'livetv.safe',
  proxyUrl: 'livetv.proxy',
  proxyStreams: 'livetv.proxyStreams',
  favoritesOnly: 'livetv.favoritesOnly'
};

let channels = [];
let visibleChannels = [];
let currentIndex = -1;
let hls = null;
let allSources = [];
let favorites = new Set();
let recent = [];
let proxyOnline = false;

const workingChannels = [
  {
    name: 'Big Buck Bunny (Test Stream)',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    group: 'Test',
    logo: ''
  },
  {
    name: 'Tears of Steel (Test Stream)',
    url: 'https://test-streams.mux.dev/tears-of-steel/tears-of-steel.m3u8',
    group: 'Test',
    logo: ''
  }
];

function setStatus(message) {
  elements.status.textContent = message;
}

function setStreamStatus(message) {
  elements.streamStatus.textContent = `Status: ${message}`;
}

function setBitrate(value) {
  elements.streamBitrate.textContent = value ? `Bitrate: ${value}` : 'Bitrate: --';
}

function setError(message) {
  elements.errorLog.textContent = message || '';
}

function showNoise(show) {
  if (show) {
    elements.tvNoise.classList.add('show');
  } else {
    elements.tvNoise.classList.remove('show');
  }
}

function normalizeLines(text) {
  return text.replace(/\r/g, '').split('\n');
}

function defaultProxyUrl() {
  return 'http://localhost:5175/proxy?url=';
}

function proxify(url) {
  const proxy = getProxyUrlValue();
  if (!proxy) return url;

  if (proxy.includes('{url}')) {
    return proxy.replace('{url}', encodeURIComponent(url));
  }

  if (proxy.endsWith('/')) {
    return proxy + url;
  }

  if (proxy.includes('?')) {
    return `${proxy}${proxy.endsWith('=') ? '' : '&'}url=${encodeURIComponent(url)}`;
  }

  return `${proxy}?url=${encodeURIComponent(url)}`;
}

function ensureProxyUrl() {
  if (!getProxyUrlValue().trim()) {
    setProxyUrlValue(defaultProxyUrl());
  }
}

function parseAttributes(line) {
  const attrs = {};
  const head = line.split(',')[0];
  const regex = /([\w-]+)="([^"]*)"/g;
  let match;
  while ((match = regex.exec(head)) !== null) {
    attrs[match[1]] = match[2];
  }
  return attrs;
}

function parseM3U(text) {
  const lines = normalizeLines(text);
  const parsed = [];
  let current = {
    name: '',
    logo: '',
    group: ''
  };

  for (const line of lines) {
    if (line.startsWith('#EXTINF')) {
      const attrs = parseAttributes(line);
      const parts = line.split(',');
      current = {
        name: parts.slice(1).join(',').trim() || 'Untitled Channel',
        logo: attrs['tvg-logo'] || '',
        group: attrs['group-title'] || ''
      };
      continue;
    }

    if (!line || line.startsWith('#')) {
      continue;
    }

    parsed.push({
      name: current.name || line,
      url: line.trim(),
      logo: current.logo || '',
      group: current.group || ''
    });
    current = { name: '', logo: '', group: '' };
  }

  return parsed;
}

function clearActive() {
  const active = elements.channelList.querySelector('.active');
  if (active) active.classList.remove('active');
}

function toggleFavorite(channel) {
  if (favorites.has(channel.url)) {
    favorites.delete(channel.url);
  } else {
    favorites.add(channel.url);
  }
  saveFavorites();
  renderFavorites();
  renderChannels(visibleChannels);
}

function renderChannels(list) {
  elements.channelList.innerHTML = '';

  if (!list.length) {
    const empty = document.createElement('div');
    empty.className = 'no-channels';
    empty.textContent = 'No channels found. Load a playlist first.';
    elements.channelList.appendChild(empty);
    return;
  }

  list.forEach((channel, index) => {
    const item = document.createElement('div');
    item.className = 'channel-card';
    item.dataset.index = String(index);

    const logo = document.createElement('img');
    logo.className = 'channel-logo';
    logo.alt = '';
    logo.src = channel.logo || 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    logo.onerror = function() {
      this.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    };

    const name = document.createElement('div');
    name.className = 'channel-title';
    name.textContent = channel.name;
    name.title = channel.name;

    const fav = document.createElement('button');
    fav.className = `fav-btn${favorites.has(channel.url) ? ' active' : ''}`;
    fav.textContent = favorites.has(channel.url) ? '★' : '☆';
    fav.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleFavorite(channel);
    });

    item.appendChild(logo);
    item.appendChild(name);
    item.appendChild(fav);

    item.addEventListener('click', () => {
      clearActive();
      item.classList.add('active');
      currentIndex = index;
      playStream(channel);
    });
    elements.channelList.appendChild(item);
  });
}

function renderCategories(list) {
  const counts = new Map();
  list.forEach((channel) => {
    const key = channel.group || 'Uncategorized';
    counts.set(key, (counts.get(key) || 0) + 1);
  });

  elements.categoryList.innerHTML = '';
  const allItem = document.createElement('li');
  allItem.className = elements.category.value ? '' : 'active';
  allItem.textContent = `All (${list.length})`;
  allItem.addEventListener('click', () => {
    elements.category.value = '';
    applyFilters();
  });
  elements.categoryList.appendChild(allItem);

  Array.from(counts.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .forEach(([group, count]) => {
      const item = document.createElement('li');
      item.className = elements.category.value === group ? 'active' : '';
      item.innerHTML = `<span>${group}</span><span>${count}</span>`;
      item.addEventListener('click', () => {
        elements.category.value = group;
        applyFilters();
      });
      elements.categoryList.appendChild(item);
    });
}

function destroyHls() {
  if (hls) {
    hls.destroy();
    hls = null;
  }
}

function streamUrlFor(url) {
  if (!isProxyEnabled()) return url;
  return proxify(url);
}

function addRecent(channel) {
  recent = recent.filter((item) => item.url !== channel.url);
  recent.unshift(channel);
  recent = recent.slice(0, 12);
  saveRecent();
  renderRecent();
}

function attachVideoEvents() {
  elements.video.addEventListener('playing', () => setStreamStatus('playing'));
  elements.video.addEventListener('waiting', () => setStreamStatus('buffering'));
  elements.video.addEventListener('stalled', () => setStreamStatus('stalled'));
  elements.video.addEventListener('pause', () => setStreamStatus('paused'));
  elements.video.addEventListener('error', () => {
    setStreamStatus('error');
    setError('Playback error (HTML5 video).');
  });

  elements.video.addEventListener('playing', () => showNoise(false));
  elements.video.addEventListener('waiting', () => showNoise(true));
  elements.video.addEventListener('stalled', () => showNoise(true));
  elements.video.addEventListener('pause', () => {
    if (elements.video.currentTime === 0) showNoise(true);
  });
  elements.video.addEventListener('error', () => showNoise(true));
}

function createHls() {
  return new Hls({
    xhrSetup: (xhr, url) => {
      if (!isProxyEnabled()) return;
      const proxied = proxify(url);
      xhr.open('GET', proxied, true);
    }
  });
}

function playStream(channel) {
  const rawUrl = channel.url;
  const url = streamUrlFor(rawUrl);
  elements.nowTitle.textContent = channel.name;
  setStatus('Loading stream...');
  setStreamStatus('loading');
  setBitrate(null);
  setError('');
  showNoise(true);
  addRecent(channel);

  destroyHls();
  elements.video.pause();
  elements.video.removeAttribute('src');

  if (rawUrl.endsWith('.m3u8')) {
    if (window.Hls && Hls.isSupported()) {
      hls = createHls();
      hls.loadSource(url);
      hls.attachMedia(elements.video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        elements.video.play().catch(() => {});
        setStatus('Playing.');
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (event, data) => {
        const level = hls.levels[data.level];
        if (level && level.bitrate) {
          const kbps = Math.round(level.bitrate / 1000);
          setBitrate(`${kbps} kbps`);
        }
      });
      hls.on(Hls.Events.ERROR, (event, data) => {
        setStreamStatus('error');
        setError(`HLS error: ${data?.details || 'unknown'}`);
      });
      return;
    }

    if (elements.video.canPlayType('application/vnd.apple.mpegurl')) {
      elements.video.src = url;
      elements.video.addEventListener('loadedmetadata', () => {
        elements.video.play().catch(() => {});
        setStatus('Playing.');
      }, { once: true });
      return;
    }
  }

  elements.video.src = url;
  elements.video.play().then(() => {
    setStatus('Playing.');
  }).catch(() => {
    setStreamStatus('error');
    setError('Unable to play this stream.');
  });
}

function buildCategoryOptions(list) {
  const groups = new Set();
  list.forEach((c) => {
    if (c.group) groups.add(c.group);
  });

  const options = [''].concat(Array.from(groups).sort());
  elements.category.innerHTML = '';

  options.forEach((group) => {
    const opt = document.createElement('option');
    opt.value = group;
    opt.textContent = group ? group : 'All categories';
    elements.category.appendChild(opt);
  });
}

function applyFilters() {
  const term = elements.search.value.trim().toLowerCase();
  const group = elements.category.value;
  const favoritesOnly = elements.favoritesOnly.checked;

  if (favoritesOnly && favorites.size === 0) {
    elements.favoritesOnly.checked = false;
    setStatus('No favorites yet. Showing all channels.');
  }

  visibleChannels = channels.filter((channel) => {
    const matchesTerm = channel.name.toLowerCase().includes(term);
    const matchesGroup = !group || channel.group === group;
    const matchesFav = !favoritesOnly || favorites.has(channel.url);
    return matchesTerm && matchesGroup && matchesFav;
  });

  renderCategories(channels);
  renderChannels(visibleChannels);
}

async function loadPlaylist(url) {
  setStatus('Loading playlist...');
  try {
    if (isProxyEnabled()) {
      ensureProxyUrl();
    }
    const fetchUrl = proxify(url);
    const response = await fetch(fetchUrl);
    if (!response.ok) {
      throw new Error('Playlist request failed');
    }
    const text = await response.text();
    channels = parseM3U(text);
    buildCategoryOptions(channels);
    applyFilters();
    setStatus(`Loaded ${channels.length} channels.`);
  } catch (error) {
    setStatus('Failed to load playlist. Try the local proxy.');
    setError('Playlist load failed. Ensure proxy server is running (npm start).');
    if (!channels.length) {
      channels = workingChannels;
      buildCategoryOptions(channels);
      applyFilters();
      setStatus('Loaded test streams.');
    }
  }
}

function normalizeRepo(url) {
  if (!url.includes('github.com')) return url;
  const match = url.match(/github\.com\/([^\/]+)\/([^\/\.]+)(\.git)?/);
  if (!match) return url;
  const owner = match[1];
  const repo = match[2];
  return `https://raw.githubusercontent.com/${owner}/${repo}/master/playlist.m3u8`;
}

function addCustom() {
  let url = elements.customUrl.value.trim();
  if (!url) return;

  url = normalizeRepo(url);

  if (url.endsWith('.m3u') || url.endsWith('.m3u8')) {
    loadPlaylist(url);
  } else {
    const channel = { name: 'Custom Stream', url, group: 'Custom', logo: '' };
    channels = [channel, ...channels];
    buildCategoryOptions(channels);
    applyFilters();
    playStream(channel);
  }

  elements.customUrl.value = '';
}

function isNsfwSource(source) {
  const text = `${source.name || ''} ${source.url || ''}`.toLowerCase();
  return text.includes('nsfw') || text.includes('adult') || text.includes('/xxx') || text.includes('xxx');
}

function renderSources(list) {
  elements.sourceSelect.innerHTML = '';
  list.forEach((source, index) => {
    const opt = document.createElement('option');
    opt.value = String(index);
    opt.textContent = source.name;
    elements.sourceSelect.appendChild(opt);
  });
}

function applySourceFilter() {
  const term = elements.sourceSearch.value.trim().toLowerCase();
  const safe = !!elements.safeMode.checked;

  const filtered = allSources.filter((source) => {
    const matchesTerm = source.name.toLowerCase().includes(term);
    const allowed = !safe || !isNsfwSource(source);
    return matchesTerm && allowed;
  });
  renderSources(filtered);
  return filtered;
}

function getSelectedSource(list) {
  const idx = Number(elements.sourceSelect.value || 0);
  return list[idx];
}

async function loadSources() {
  let blogSources = [];
  try {
    const response = await fetch('sources.json');
    if (response.ok) {
      blogSources = await response.json();
    }
  } catch (error) {
    blogSources = [];
  }

  allSources = [
    { name: 'Test Streams', type: 'demo' },
    { name: 'All Channels (Index)', url: 'https://iptv-org.github.io/iptv/index.m3u' },
    ...blogSources.filter(s => !isNsfwSource(s))
  ];

  applySourceFilter();
  
  const allIndex = allSources.findIndex(s => s.name === 'All Channels (Index)');
  if (allIndex > 0) {
    elements.sourceSelect.selectedIndex = allIndex;
  }
}

function playByOffset(offset) {
  if (!visibleChannels.length) return;
  if (currentIndex === -1) {
    currentIndex = 0;
  } else {
    currentIndex = (currentIndex + offset + visibleChannels.length) % visibleChannels.length;
  }
  const channel = visibleChannels[currentIndex];
  const item = elements.channelList.querySelector(`[data-index="${currentIndex}"]`);
  clearActive();
  if (item) item.classList.add('active');
  playStream(channel);
}

function togglePlay() {
  if (elements.video.paused) {
    elements.video.play().catch(() => {});
  } else {
    elements.video.pause();
  }
}

function stopVideo() {
  elements.video.pause();
  elements.video.currentTime = 0;
  setStatus('Stopped.');
}

function adjustVolume(amount) {
  const next = Math.min(1, Math.max(0, elements.video.volume + amount));
  elements.video.volume = next;
  setStatus(`Volume: ${Math.round(next * 100)}%`);
}

function toggleMute() {
  elements.video.muted = !elements.video.muted;
  setStatus(elements.video.muted ? 'Muted.' : 'Unmuted.');
}

function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen();
  } else if (elements.video.requestFullscreen) {
    elements.video.requestFullscreen();
  }
}

function saveFavorites() {
  localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(Array.from(favorites)));
}

function loadFavorites() {
  const raw = localStorage.getItem(STORAGE_KEYS.favorites);
  if (!raw) return;
  try {
    const list = JSON.parse(raw);
    favorites = new Set(list);
  } catch (error) {
    favorites = new Set();
  }
}

function saveRecent() {
  localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(recent));
}

function loadRecent() {
  const raw = localStorage.getItem(STORAGE_KEYS.recent);
  if (!raw) return;
  try {
    recent = JSON.parse(raw);
  } catch (error) {
    recent = [];
  }
}

function renderFavorites() {
  elements.favorites.innerHTML = '';
  const favItems = channels.filter((c) => favorites.has(c.url));
  if (!favItems.length) {
    elements.favorites.textContent = 'No favorites yet.';
    return;
  }
  favItems.forEach((channel) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = channel.name;
    chip.addEventListener('click', () => playStream(channel));
    elements.favorites.appendChild(chip);
  });
}

function renderRecent() {
  elements.recent.innerHTML = '';
  if (!recent.length) {
    elements.recent.textContent = 'No recent plays.';
    return;
  }
  recent.forEach((channel) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = channel.name;
    chip.addEventListener('click', () => playStream(channel));
    elements.recent.appendChild(chip);
  });
}

function loadSettings() {
  const safe = localStorage.getItem(STORAGE_KEYS.safeMode);
  if (safe !== null) {
    elements.safeMode.checked = safe === 'true';
  }

  const proxyUrl = localStorage.getItem(STORAGE_KEYS.proxyUrl);
  setProxyUrlValue(proxyUrl || defaultProxyUrl());

  const proxyStreams = localStorage.getItem(STORAGE_KEYS.proxyStreams);
  if (proxyStreams !== null) {
    setProxyEnabled(proxyStreams === 'true');
  } else {
    setProxyEnabled(true);
  }

  const favOnly = localStorage.getItem(STORAGE_KEYS.favoritesOnly);
  if (favOnly !== null) {
    elements.favoritesOnly.checked = favOnly === 'true';
  }
}

function bindSettings() {
  elements.safeMode.addEventListener('change', () => {
    localStorage.setItem(STORAGE_KEYS.safeMode, String(elements.safeMode.checked));
    applySourceFilter();
  });

  elements.proxyUrl.addEventListener('change', () => {
    setProxyUrlValue(elements.proxyUrl.value);
  });

  elements.proxyStreams.addEventListener('change', () => {
    setProxyEnabled(elements.proxyStreams.checked);
    if (isProxyEnabled()) {
      ensureProxyUrl();
    }
  });

  elements.favoritesOnly.addEventListener('change', () => {
    localStorage.setItem(STORAGE_KEYS.favoritesOnly, String(elements.favoritesOnly.checked));
    applyFilters();
  });
}

function exportFavoritesM3U() {
  const favItems = channels.filter((c) => favorites.has(c.url));
  if (!favItems.length) {
    setStatus('No favorites to export.');
    return;
  }
  let content = '#EXTM3U\n';
  favItems.forEach((channel) => {
    const attrs = [];
    if (channel.logo) attrs.push(`tvg-logo="${channel.logo}"`);
    if (channel.group) attrs.push(`group-title="${channel.group}"`);
    content += `#EXTINF:-1 ${attrs.join(' ')},${channel.name}\n`;
    content += `${channel.url}\n`;
  });

  const blob = new Blob([content], { type: 'application/x-mpegURL' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'favorites.m3u';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  setStatus('Exported favorites.m3u');
}

async function checkProxy() {
  const healthUrl = 'http://localhost:5175/health';
  try {
    const response = await fetch(healthUrl, { method: 'GET' });
    proxyOnline = response.ok;
  } catch (error) {
    proxyOnline = false;
  }

  if (proxyOnline) {
    elements.proxyStatus.textContent = 'Proxy: online';
    elements.proxyStatus.style.color = '#a7f3d0';
    if (!isProxyEnabled()) {
      setProxyEnabled(true);
    }
    ensureProxyUrl();
  } else {
    elements.proxyStatus.textContent = 'Proxy: offline';
    elements.proxyStatus.style.color = '';
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  loadSettings();
  bindSettings();
  loadFavorites();
  loadRecent();
  renderRecent();
  renderFavorites();
  attachVideoEvents();
  showNoise(true);

  await loadSources();
  checkProxy();
  setInterval(checkProxy, 8000);

  elements.startProxyBtn.addEventListener('click', () => {
    elements.proxyHelp.classList.toggle('show');
    if (!proxyOnline) {
      setStatus('Proxy is offline. Run npm install + npm start.');
    } else {
      setStatus('Proxy is online.');
    }
  });

  elements.copyProxyBtn.addEventListener('click', async () => {
    const commands = 'npm install\r\nnpm start';
    try {
      await navigator.clipboard.writeText(commands);
      setStatus('Proxy commands copied to clipboard.');
    } catch (error) {
      setStatus('Copy failed. Please copy manually: npm install, npm start.');
    }
  });

  elements.exportFavorites.addEventListener('click', exportFavoritesM3U);

  elements.loadSourceBtn.addEventListener('click', () => {
    const list = applySourceFilter();
    const source = getSelectedSource(list);
    if (!source) return;
    if (source.type === 'demo') {
      channels = workingChannels;
      buildCategoryOptions(channels);
      applyFilters();
      renderFavorites();
      setStatus(`Loaded ${channels.length} test streams.`);
      if (channels.length > 0) {
        currentIndex = 0;
        playStream(channels[0]);
      }
      return;
    }
    loadPlaylist(source.url).then(renderFavorites);
  });

  elements.addCustomBtn.addEventListener('click', addCustom);
  elements.search.addEventListener('input', applyFilters);
  elements.category.addEventListener('change', applyFilters);
  elements.sourceSearch.addEventListener('input', applySourceFilter);

  elements.btnPrev.addEventListener('click', () => playByOffset(-1));
  elements.btnNext.addEventListener('click', () => playByOffset(1));
  elements.btnPlay.addEventListener('click', togglePlay);
  elements.btnStop.addEventListener('click', stopVideo);
  elements.btnMute.addEventListener('click', toggleMute);
  elements.btnVolDown.addEventListener('click', () => adjustVolume(-0.1));
  elements.btnVolUp.addEventListener('click', () => adjustVolume(0.1));
  elements.btnFullscreen.addEventListener('click', toggleFullscreen);

  if (elements.favoritesOnly.checked && favorites.size > 0) {
    applyFilters();
  }

  const allSource = allSources.find(s => s.name === 'All Channels (Index)');
  if (allSource) {
    setStatus('Loading all channels...');
    loadPlaylist(allSource.url);
  } else {
    setStatus('Select a playlist and click Load to start watching.');
  }
});
