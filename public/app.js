const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const compactDate = new Intl.DateTimeFormat('en-GB', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const fmt = (value) => Number.isFinite(value) ? number.format(value) : '—';
const signed = (value, suffix = '') => Number.isFinite(value) ? (value > 0 ? '+' : '') + fmt(value) + suffix : '—';
const when = (value) => Number.isFinite(Date.parse(value)) ? compactDate.format(new Date(value)) + ' UTC' : 'Time unavailable';
const count = (n, noun) => fmt(n) + ' ' + noun + (n === 1 ? '' : 's');
const tone = (direction) => 'tone-' + (direction === 'long' || direction === 'short' ? direction : 'neutral');
const valueTone = (n) => tone(n > 0 ? 'long' : n < 0 ? 'short' : '');
const staticMode = document.documentElement.dataset.mode === 'snapshot';
const errors = {
  API_KEY_MISSING: 'API key missing.',
  KEY_REJECTED: 'Centaur rejected the API key.',
  ACCESS_DENIED: 'This API key cannot read this data.',
  RATE_LIMITED: 'Centaur rate limit reached. Try again in a minute.',
  UNAVAILABLE: 'Could not load this data from Centaur.',
};
const state = { window: '7', selected: null, detail: null, overview: null, snapshot: null, names: new Map(), filtered: false, busy: false, detailSequence: 0 };

function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...children);
  return node;
}

function svg(tag, attributes = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

function status(text, kind = '') {
  $('status').dataset.tone = kind;
  $('status-text').textContent = text;
}

function notice(title, ...body) {
  $('notice').hidden = !title;
  $('notice').replaceChildren(...(title ? [el('strong', '', title), ...body] : []));
}

function panelState(node, message, kind = '') {
  const paragraph = el('p', 'state', message);
  paragraph.dataset.kind = kind;
  node.replaceChildren(paragraph);
}

function displayPanel(id, result, empty, callback) {
  const node = $(id);
  if (result?.error) return panelState(node, errors[result.error] ?? errors.UNAVAILABLE, 'error');
  if (!result) return panelState(node, 'Loading Centaur data…');
  if (!result.data?.length) return panelState(node, empty);
  node.replaceChildren(...callback(result.data));
}

function tableHead(...titles) {
  return el('div', 'table-head signal-grid', ...titles.map((title, i) => el('span', i === 3 ? 'align-end' : '', title)));
}

function assetInfo(id) {
  return state.names.get(id) ?? { symbol: 'Asset #' + id };
}

function traderName(id, result) {
  return result?.data?.find((row) => row.id === id)?.name ?? 'Trader #' + id;
}

function label(primary, secondary) {
  return el('span', 'asset-name', el('span', 'symbol', primary), ...(secondary ? [el('span', 'subline', secondary)] : []));
}

function selectionButton(cls, id, ...children) {
  const button = el('button', cls, ...children);
  button.type = 'button';
  button.dataset.asset = id;
  button.setAttribute('aria-pressed', String(id === state.selected));
  button.addEventListener('click', () => void selectAsset(id, true));
  return button;
}

function cohort(data) {
  const { direction, netPercent, longs, shorts, eligibleCount } = data;
  const measured = Number.isFinite(netPercent);
  const bar = svg('svg', { viewBox: '0 0 200 8', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  bar.append(svg('rect', { width: 200, height: 8, rx: 3, fill: '#303d30' }));
  if (measured) {
    const width = Math.min(100, Math.abs(netPercent));
    bar.append(svg('rect', { x: netPercent < 0 ? 100 - width : 100, width, height: 8, rx: 1, fill: netPercent < 0 ? '#ffc5a5' : '#adf7b5' }));
  }
  bar.append(svg('path', { d: 'M100 0v8', stroke: '#8d9b8d' }));
  const node = el('span', 'cohort', el('span', 'direction ' + tone(direction), direction + ' ' + signed(netPercent, '%')), bar);
  node.title = fmt(longs) + ' long · ' + fmt(shorts) + ' short · ' + fmt(eligibleCount) + ' eligible';
  return node;
}

function renderOverview() {
  const data = state.overview;
  displayPanel('divergence', data?.divergence, 'No opposing cohorts meet Centaur’s criteria right now.', (rows) => [
    tableHead('Asset', 'Smart money', 'Crowd', 'Gap'),
    ...rows.map((row) => {
      const asset = assetInfo(row.assetId);
      return selectionButton('signal-row signal-grid', row.assetId, label(asset.symbol, asset.name), cohort(row.smart), cohort(row.crowd),
        el('span', 'gap', Number.isFinite(row.gap) ? fmt(row.gap) + ' pp' : '—'));
    }),
  ]);
  displayPanel('trends', data?.trends, 'No shifts found for this window.', (rows) => rows.map((row) => {
    const asset = assetInfo(row.assetId);
    return selectionButton('trend-row', row.assetId, label(asset.symbol, count(row.traderCount, 'trader')),
      el('span', 'direction ' + tone(row.direction), row.direction), el('span', 'delta ' + tone(row.direction), signed(row.delta)));
  }));
  displayPanel('rankings', data?.rankings, 'No traders meet the ranking’s sample requirement.', (rows) => rows.map((row) =>
    el('div', 'ranking-row', el('span', 'rank-num', '#' + row.rank), label(traderName(row.traderId, data.traders),
      count(row.timeBasedPerformance.positionsCount, 'scored position')), el('span', 'measure tone-long', Number.isFinite(row.metricValue) ? fmt(row.metricValue) + '%' : '—'))));
}

function renderDetail() {
  const id = state.selected;
  const asset = id ? assetInfo(id) : null;
  $('focus-symbol').textContent = asset?.symbol ?? '';
  $('focus-symbol').hidden = !asset;
  $('focus-subtitle').textContent = asset ? (asset.name ?? asset.symbol) + ' · Current open book from Centaur.' : 'Choose an asset above to inspect its open book.';
  if (!id) {
    panelState($('positioning'), 'Select a signal or positioning shift to begin.');
    $('positions').replaceChildren();
    return;
  }
  const detail = state.detail;
  displayPanel('positioning', detail?.positioning, 'No positioning snapshot for this asset.', ([row]) => {
    const w = Number.isFinite(row.longPercentage) ? Math.max(0, Math.min(100, row.longPercentage)) : 0;
    const track = svg('svg', { viewBox: '0 0 100 8', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    track.append(svg('rect', { width: 100, height: 8, fill: row.totalOpenPositionsCount ? '#ffc5a5' : '#303d30' }));
    track.append(svg('rect', { width: w, height: 8, fill: '#adf7b5' }));
    return [el('div', 'position-summary',
      el('div', 'summary-line', el('span', 'direction tone-long', fmt(row.openLongPositionsCount) + ' long'),
        el('span', 'direction tone-short', fmt(row.openShortPositionsCount) + ' short')),
      track, el('div', 'summary-line subline', el('span', '', count(row.distinctHoldersCount, 'distinct holder')),
        el('span', '', 'As of ' + when(row.dataComputedAt))))];
  });
  displayPanel('positions', detail?.positions, 'No eligible open trades for this asset.', (rows) => [
    el('div', 'table-head position-head', el('span', '', 'Trader / opened'), el('span', '', 'Side'), el('span', '', 'Open return')),
    ...rows.map((row) => el('div', 'position-row', label(traderName(row.traderId, detail.traders), 'Opened ' + when(row.openAt)),
      el('span', 'direction ' + tone(row.direction), row.direction),
      el('span', 'measure ' + valueTone(row.currentReturnPercentage), signed(row.currentReturnPercentage, '%')))),
  ]);
}

function sourceLink(source) {
  try {
    const url = new URL(source?.url);
    if (url.protocol !== 'https:' || !['x.com', 'twitter.com', 't.me', 'www.x.com', 'www.twitter.com'].includes(url.hostname)) return null;
    const link = el('a', '', source.platform === 'TELEGRAM' ? 'Source on Telegram ↗' : 'Source on X ↗');
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  } catch {
    return null;
  }
}

function renderFeed() {
  const filtered = state.selected && state.filtered;
  $('feed-toggle').hidden = !filtered;
  $('feed-subtitle').textContent = filtered
    ? assetInfo(state.selected).symbol + ' · Trade events and views mentioning this asset.'
    : 'Recent public trade events and views, linked to their original posts.';
  displayPanel('feed', filtered ? state.detail?.feed : state.overview?.feed, 'No matching source posts in the recent feed.', (rows) =>
    rows.map((row) => {
      const matchesAsset = (entry) => !filtered || entry.asset.id === state.selected;
      const events = row.events.filter(matchesAsset).map((event) => el('span', 'chip ' + tone(event.direction),
        event.asset.symbol + ' · ' + event.type + ' ' + event.direction + (event.assumed ? ' (inferred)' : '')));
      const views = row.views.filter(matchesAsset).map((view) => el('span', 'chip ' + tone(view.direction),
        view.asset.symbol + ' · ' + view.direction + ' view'));
      return el('div', 'feed-row', label(row.trader.name, when(row.writtenAt)),
        el('div', 'feed-signals', ...events, ...views), sourceLink(row.source) ?? el('span', 'subline', 'Source unavailable'));
    }));
}

async function request(path) {
  const response = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

async function selectAsset(id, byUser = false) {
  if (!id) return;
  const changed = id !== state.selected;
  state.selected = id;
  if (byUser) state.filtered = true;
  if (changed) state.detail = null;
  for (const button of document.querySelectorAll('[data-asset]')) button.setAttribute('aria-pressed', String(Number(button.dataset.asset) === id));
  renderDetail();
  renderFeed();
  if (byUser) $('asset-focus').scrollIntoView({ block: 'nearest' });
  const sequence = ++state.detailSequence;
  try {
    const data = staticMode ? state.snapshot.assets[id] : await request('/api/asset?id=' + id);
    if (!data) throw new Error('No snapshot');
    if (sequence !== state.detailSequence) return;
    state.detail = data;
  } catch {
    if (sequence !== state.detailSequence) return;
    state.detail = { positioning: { error: 'UNAVAILABLE' }, positions: { error: 'UNAVAILABLE' }, feed: { error: 'UNAVAILABLE' } };
  }
  renderDetail();
  renderFeed();
}

function showMissingKey() {
  status('API key missing', 'error');
  notice('API key missing.', 'Set ', el('code', '', 'CENTAUR_API_KEY'), ' on the server and restart it to connect to live Centaur data.');
  for (const id of ['divergence', 'trends', 'positioning', 'rankings', 'feed']) panelState($(id), 'Waiting for Centaur API access.');
}

function freshness(iso) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  if (!Number.isFinite(minutes)) return 'Snapshot time unavailable';
  if (minutes < 1) return 'Live data · updated just now';
  if (minutes >= 60) return 'Snapshot · updated ' + Math.floor(minutes / 60) + 'h ago';
  return 'Live data · updated ' + minutes + 'm ago';
}

async function refresh() {
  if (state.busy) return;
  state.busy = true;
  $('refresh').disabled = true;
  for (const button of $('windows').querySelectorAll('button')) button.disabled = true;
  try {
    let data;
    let selectedOnRadar;
    const selected = state.selected;
    if (staticMode) {
      state.snapshot = await request('./data/snapshot.json');
      data = state.snapshot.windows[state.window];
    } else {
      const { configured } = await request('/api/status');
      if (!configured) return showMissingKey();
      const query = new URLSearchParams({ window: state.window });
      if (selected) query.set('selected', selected);
      ({ selectedOnRadar, ...data } = await request('/api/overview?' + query));
    }
    state.overview = data;
    for (const row of data.assets.data ?? []) state.names.set(row.id, row);
    const selectionDropped = staticMode
      ? state.selected && !state.snapshot.assets[state.selected]
      : state.selected === selected && selectedOnRadar === false;
    if (selectionDropped) {
      state.selected = null;
      state.detail = null;
      state.filtered = false;
    }
    const main = [data.divergence, data.trends, data.rankings, data.feed];
    const rejected = main.every((part) => part.error === 'KEY_REJECTED');
    const failed = main.every((part) => part.error);
    const partial = Object.values(data).some((part) => part.error);
    if (rejected) {
      status('API key rejected', 'error');
      notice('Centaur rejected the API key.', 'Check that your key is active and belongs to a verified account.');
    } else if (failed) {
      status('Data unavailable', 'error');
      notice('Centaur data unavailable.', 'Try refreshing in a minute.');
    } else if (partial) {
      status(staticMode ? freshness(state.snapshot.updatedAt) : 'Partially connected');
      notice('Some data is unavailable.', 'Other panels still show data from Centaur.');
    } else {
      status(staticMode ? freshness(state.snapshot.updatedAt) : 'Live data', 'live');
      notice('');
    }
    renderOverview();
    renderFeed();
    const first = data.divergence.data?.[0]?.assetId ?? data.trends.data?.[0]?.assetId;
    const target = state.selected ?? first;
    if (target) await selectAsset(target);
    else renderDetail();
  } catch {
    status('Connection unavailable', 'error');
    notice('Could not refresh Centaur data.', 'Try again shortly.');
    if (!state.overview) {
      for (const id of ['divergence', 'trends', 'positioning', 'rankings', 'feed']) panelState($(id), errors.UNAVAILABLE, 'error');
    }
  } finally {
    state.busy = false;
    $('refresh').disabled = false;
    for (const button of $('windows').querySelectorAll('button')) button.disabled = false;
  }
}

$('windows').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-window]');
  if (!button || state.window === button.dataset.window) return;
  state.window = button.dataset.window;
  for (const option of $('windows').querySelectorAll('button')) option.setAttribute('aria-pressed', String(option === button));
  void refresh();
});
$('feed-toggle').addEventListener('click', () => { state.filtered = false; renderFeed(); });
$('refresh').addEventListener('click', () => void refresh());
if (staticMode) $('refresh-note').textContent = 'Checks for a new snapshot every minute. Scheduled updates every 15 minutes.';
for (const id of ['divergence', 'trends', 'positioning', 'rankings', 'feed']) panelState($(id), 'Connecting to Centaur…');
void refresh();
setInterval(() => { if (!document.hidden) void refresh(); }, 60_000);
