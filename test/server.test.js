import { once } from 'node:events';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPulseServer } from '../server.js';
import { centaurFixture } from './fixture.js';

async function start(t, options) {
  const server = createPulseServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return (path) => fetch('http://127.0.0.1:' + server.address().port + path);
}

test('missing credentials are discoverable without unauthorized requests from the UI', async (t) => {
  const get = await start(t, { key: '', fetcher: () => assert.fail('Unexpected upstream request') });
  assert.deepEqual(await (await get('/api/status')).json(), { configured: false });
  const response = await get('/api/overview');
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'API_KEY_MISSING' });
  assert.equal((await get('/.env')).status, 404);
});

test('proxies only fixed routes; carries the key upstream and reuses cached requests', async (t) => {
  const calls = [];
  const key = 'test-credential';
  const get = await start(t, { key, fetcher(url, init) {
    assert.equal(new URL(url).origin, 'https://api.centaur.io');
    assert.equal(init.headers['x-api-key'], key);
    calls.push(url);
    return centaurFixture(url);
  } });
  const response = await get('/api/overview?window=30');
  const body = await response.text();
  assert.equal(response.status, 200);
  assert.ok(!body.includes(key));
  const payload = JSON.parse(body);
  assert.equal(payload.divergence.data[0].smart.netPercent, 57.1);
  assert.equal(payload.trends.data[0].delta, -8);
  assert.equal(payload.assets.data[0].symbol, 'BTC');
  assert.equal(payload.traders.data[0].name, 'Example Analyst');
  assert.equal(payload.feed.data[0].views[0].direction, 'short');
  assert.ok(!body.includes('Untrusted source text'));
  assert.equal(calls.length, 6);
  await get('/api/overview?window=30');
  assert.equal(calls.length, 6);
  assert.equal((await get('/api/overview?window=999')).status, 400);
  assert.equal((await get('/api/asset?id=1,2')).status, 400);
  assert.equal((await get('/api/asset?id=9007199254740993')).status, 400);
  const detail = await (await get('/api/asset?id=2')).json();
  assert.equal(detail.positioning.data[0].assetId, 2);
  assert.equal(detail.positions.data[0].currentReturnPercentage, null);
  assert.deepEqual(detail.feed.data, []);
  const feeds = calls.map((url) => new URL(url)).filter((url) => url.pathname === '/v2/feed');
  assert.equal(feeds.length, 2);
  assert.ok(feeds.every((url) => url.searchParams.get('kinds') === 'trade,view'));
  assert.ok(feeds.some((url) => url.searchParams.get('assetIds') === '2'));
});

test('keeps partial results and handles auth and rate failures without leaking upstream bodies', async (t) => {
  const get = await start(t, { key: 'test-credential', async fetcher(url) {
    if (url.includes('/signals/trending')) return new Response('internal details', { status: 429 });
    if (url.includes('/signals/smart-money')) return new Response('internal details', { status: 401 });
    return centaurFixture(url);
  } });
  const response = await get('/api/overview');
  assert.equal(response.status, 200);
  const body = await response.text();
  assert.ok(!body.includes('internal details'));
  const data = JSON.parse(body);
  assert.deepEqual(data.divergence, { error: 'KEY_REJECTED' });
  assert.deepEqual(data.trends, { error: 'RATE_LIMITED' });
  assert.equal(data.feed.data.length, 1);
});

test('only permits drilldowns for assets in the cached radar', async (t) => {
  const calls = [];
  const get = await start(t, { key: 'test-credential', fetcher(url) {
    const path = new URL(url);
    calls.push(path.pathname);
    if (path.searchParams.get('windowDays') === '30') {
      return Response.json({ success: true, data: { results: [{ assetId: 931, direction: 'short', delta: 2 }] } });
    }
    return centaurFixture(url);
  } });
  for (const id of [8675309, 9999]) {
    const response = await get('/api/asset?id=' + id);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'ASSET_NOT_ON_RADAR' });
  }
  assert.equal(calls.length, 4);
  assert.ok(calls.every((path) => path.startsWith('/v2/signals/')));
  const missing = await (await get('/api/overview?window=7&selected=8675309')).json();
  assert.equal(missing.selectedOnRadar, false);
  const otherWindow = await (await get('/api/overview?window=7&selected=931')).json();
  assert.equal(otherWindow.selectedOnRadar, true);
  assert.ok(otherWindow.trends.data.every(({ assetId }) => assetId !== 931));
  assert.equal((await get('/api/asset?id=931')).status, 200);
  assert.ok(calls.includes('/v2/assets/positioning'));
});
