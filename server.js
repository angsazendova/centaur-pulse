import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/pulse.svg', ['pulse.svg', 'image/svg+xml']],
]);
const API = 'https://api.centaur.io/v2';
const trendWindows = ['1', '7', '30'];
const validAsset = (id) => typeof id === 'string' && /^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id));
const json = (response, status, body) => {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
};

const identity = ({ id, name }) => ({ id, name });
const instrument = ({ id, symbol, name }) => ({ id, symbol, name });
const cohort = ({ direction, longs, shorts, eligibleCount, netPercent }) => ({ direction, longs, shorts, eligibleCount, netPercent });
const serializers = {
  '/signals/smart-money': ({ assetId, gap, smart, crowd }) => ({ assetId, gap, smart: cohort(smart), crowd: cohort(crowd) }),
  '/signals/trending': ({ assetId, direction, traderCount, delta }) => ({ assetId, direction, traderCount, delta }),
  '/traders/rankings': ({ traderId, rank, metricValue, timeBasedPerformance }) => ({
    traderId, rank, metricValue, timeBasedPerformance: { positionsCount: timeBasedPerformance?.positionsCount },
  }),
  '/assets': instrument,
  '/traders': identity,
  '/assets/positioning': ({ assetId, openLongPositionsCount, openShortPositionsCount, totalOpenPositionsCount, distinctHoldersCount, longPercentage, shortPercentage, dataComputedAt }) =>
    ({ assetId, openLongPositionsCount, openShortPositionsCount, totalOpenPositionsCount, distinctHoldersCount, longPercentage, shortPercentage, dataComputedAt }),
  '/positions/open': ({ id, assetId, traderId, direction, openAt, currentReturnPercentage }) =>
    ({ id, assetId, traderId, direction, openAt, currentReturnPercentage }),
  '/feed': ({ id, writtenAt, trader, source, events, views }) => ({
    id, writtenAt, trader: identity(trader),
    source: { platform: source.platform, url: source.url },
    events: events.map(({ id, asset, direction, type, assumed }) => ({ id, asset: instrument(asset), direction, type, assumed })),
    views: views.map(({ id, asset, direction }) => ({ id, asset: instrument(asset), direction })),
  }),
};

export function createCentaurReader({ key = process.env.CENTAUR_API_KEY, fetcher = globalThis.fetch } = {}) {
  key = key?.trim();
  const cache = new Map();

  function get(path, query) {
    const url = API + path + '?' + new URLSearchParams(query);
    const previous = cache.get(url);
    if (previous?.expires > Date.now()) return previous.pending;
    if (cache.size >= 96) cache.delete(cache.keys().next().value);
    const entry = { expires: Date.now() + 45_000 };
    entry.pending = (async () => {
      try {
        const response = await fetcher(url, {
          headers: { 'x-api-key': key, accept: 'application/json' },
          signal: AbortSignal.timeout(8_000),
          redirect: 'error',
        });
        if (!response.ok) {
          entry.expires = Date.now() + (response.status === 429 ? 60_000 : 5_000);
          const error = { 401: 'KEY_REJECTED', 403: 'ACCESS_DENIED', 429: 'RATE_LIMITED' }[response.status] ?? 'UNAVAILABLE';
          return { error };
        }
        const result = await response.json();
        if (result.success !== true || !Array.isArray(result.data?.results)) throw new Error('Unexpected response');
        return { data: result.data.results.map(serializers[path]), time: result.data.calculationAt };
      } catch {
        entry.expires = Date.now() + 5_000;
        return { error: 'UNAVAILABLE' };
      }
    })();
    cache.set(url, entry);
    return entry.pending;
  }

  async function directory(path, parameter, ids) {
    const distinct = [...new Set(ids)].filter((id) => Number.isSafeInteger(id) && id > 0);
    if (!distinct.length) return { data: [] };
    return get(path, { [parameter]: distinct.join(','), limit: distinct.length });
  }

  const smartMoney = () => get('/signals/smart-money', { limit: 8 });
  const trending = (window) => get('/signals/trending', { windowDays: window, limit: 8 });
  const recentFeed = (query) => get('/feed', { ...query, kinds: 'trade,view' });

  async function hasAsset(id) {
    const signals = await Promise.all([smartMoney(), ...trendWindows.map(trending)]);
    return signals.some(({ data }) => data?.some(({ assetId }) => assetId === Number(id)));
  }

  async function overview(window) {
    const [divergence, trends, rankings, feed] = await Promise.all([
      smartMoney(),
      trending(window),
      get('/traders/rankings', { metric: 'win_rate', timeBasedPerformanceWindow: '30D', minPositions: 10, limit: 5 }),
      recentFeed({ limit: 8 }),
    ]);
    const [assets, traders] = await Promise.all([
      directory('/assets', 'assetIds', [...(divergence.data ?? []), ...(trends.data ?? [])].map((row) => row.assetId)),
      directory('/traders', 'traderIds', (rankings.data ?? []).map((row) => row.traderId)),
    ]);
    return { divergence, trends, rankings, feed, assets, traders };
  }

  async function asset(id) {
    const [positioning, positions, feed] = await Promise.all([
      get('/assets/positioning', { assetIds: id }),
      get('/positions/open', { assetIds: id, limit: 8 }),
      recentFeed({ assetIds: id, limit: 6 }),
    ]);
    const traders = await directory('/traders', 'traderIds', (positions.data ?? []).map((row) => row.traderId));
    return { positioning, positions, feed, traders };
  }

  return { configured: Boolean(key), overview, asset, hasAsset };
}

export function createPulseServer(options) {
  const reader = createCentaurReader(options);
  return createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    try {
      if (request.method !== 'GET') return json(response, 405, { error: 'METHOD_NOT_ALLOWED' });
      const url = new URL(request.url, 'http://localhost');
      if (url.pathname === '/api/status') return json(response, 200, { configured: reader.configured });
      if (url.pathname === '/api/overview' || url.pathname === '/api/asset') {
        if (!reader.configured) return json(response, 401, { error: 'API_KEY_MISSING' });
        if (url.pathname === '/api/overview') {
          const window = url.searchParams.get('window') ?? '7';
          if (!trendWindows.includes(window)) return json(response, 400, { error: 'INVALID_WINDOW' });
          const selected = url.searchParams.get('selected');
          if (selected !== null && !validAsset(selected)) return json(response, 400, { error: 'INVALID_ASSET' });
          const [overview, selectedOnRadar] = await Promise.all([
            reader.overview(window),
            selected === null ? undefined : reader.hasAsset(selected),
          ]);
          return json(response, 200, { ...overview, selectedOnRadar });
        }
        const id = url.searchParams.get('id');
        if (!validAsset(id)) return json(response, 400, { error: 'INVALID_ASSET' });
        if (!(await reader.hasAsset(id))) return json(response, 404, { error: 'ASSET_NOT_ON_RADAR' });
        return json(response, 200, await reader.asset(id));
      }
      const file = files.get(url.pathname);
      if (!file) return json(response, 404, { error: 'NOT_FOUND' });
      const content = await readFile(new URL('./public/' + file[0], import.meta.url));
      response.writeHead(200, { 'Content-Type': file[1] });
      return response.end(content);
    } catch {
      return json(response, 500, { error: 'UNAVAILABLE' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 3000);
  createPulseServer().listen(port, () => console.log('Centaur Pulse listening on port ' + port));
}
