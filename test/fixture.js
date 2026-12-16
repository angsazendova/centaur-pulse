const date = '2026-12-16T11:00:00Z';
const btc = { id: 1, symbol: 'BTC', name: 'Bitcoin' };
const eth = { id: 2, symbol: 'ETH', name: 'Ethereum' };
const gold = { id: 3, symbol: 'XAU', name: 'Gold' };
const ada = { id: 9, name: 'Example Analyst' };
const net = (direction, longs, shorts, netPercent) => ({ direction, longs, shorts, net: longs - shorts, eligibleCount: longs + shorts, netPercent });
const sample = [
  { assetId: 1, gap: 76.4, smart: net('long', 22, 6, 57.1), crowd: net('short', 21, 31, -19.3) },
  { assetId: 2, gap: 52.8, smart: net('short', 3, 11, -57.1), crowd: net('long', 24, 22, 4.3) },
  { assetId: 3, gap: 31.5, smart: net('long', 13, 3, 62.5), crowd: net('short', 6, 9, -20) },
];
const feedItem = {
  id: 'message:1', writtenAt: date, trader: ada,
  source: { url: 'https://x.com/example/status/1', platform: 'X', text: '<b>Untrusted source text</b>' },
  events: [{ id: 6, asset: btc, type: 'open', direction: 'long', assumed: false }],
  views: [{ id: 8, asset: eth, direction: 'short' }],
};

export async function centaurFixture(url) {
  const { pathname, searchParams } = new URL(url);
  const ids = searchParams.get('assetIds')?.split(',').map(Number);
  const window = Number(searchParams.get('windowDays'));
  const kinds = (searchParams.get('kinds') ?? 'trade').split(',');
  const byPath = {
    '/v2/signals/smart-money': sample,
    '/v2/signals/trending': [{ assetId: window === 30 ? 2 : 1, delta: window === 30 ? -8 : 12, traderCount: 28, direction: window === 30 ? 'short' : 'long' }],
    '/v2/traders/rankings': [{ traderId: ada.id, rank: 1, metricValue: 71.4, timeBasedPerformance: { winRatePercentage: 71.4, positionsCount: 35 } }],
    '/v2/feed': ids && !ids.includes(1) ? [] : [{ ...feedItem, views: kinds.includes('view') ? feedItem.views : [] }],
    '/v2/assets': [btc, eth, gold].filter((entry) => ids?.includes(entry.id)),
    '/v2/traders': [ada],
    '/v2/assets/positioning': [{ assetId: ids?.[0], openLongPositionsCount: 18, openShortPositionsCount: 12, totalOpenPositionsCount: 30, distinctHoldersCount: 27, longPercentage: 60, shortPercentage: 40, dataComputedAt: date }],
    '/v2/positions/open': [{ id: 10, traderId: ada.id, assetId: ids?.[0], direction: 'long', openAt: date, currentReturnPercentage: null }],
  };
  if (!(pathname in byPath)) return new Response(null, { status: 404 });
  return Response.json({ success: true, data: { results: byPath[pathname], calculationAt: date }, requestId: 'fixture' });
}
