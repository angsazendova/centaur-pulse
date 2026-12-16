import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createCentaurReader } from '../server.js';

const publicDir = new URL('../public/', import.meta.url);
const dataDir = new URL('data/', publicDir);
const snapshotFile = new URL('snapshot.json', dataDir);
const dist = new URL('../dist/', import.meta.url);
const windows = ['1', '7', '30'];

async function capture() {
  const reader = createCentaurReader();
  if (!reader.configured) throw new Error('Set CENTAUR_API_KEY before capturing a snapshot.');
  const views = Object.fromEntries(await Promise.all(windows.map(async (window) => [window, await reader.overview(window)])));
  for (const [window, view] of Object.entries(views)) {
    const failed = Object.entries(view).filter(([, result]) => result.error);
    if (failed.length) throw new Error('Centaur snapshot read failed (' + window + 'D): ' + failed.map(([name, result]) => name + '=' + result.error).join(', '));
  }
  const ids = [...new Set(Object.values(views).flatMap(({ divergence, trends }) =>
    [...divergence.data, ...trends.data].map(({ assetId }) => assetId)))];
  const assets = {};
  for (let i = 0; i < ids.length; i += 4) {
    await Promise.all(ids.slice(i, i + 4).map(async (id) => {
      assets[id] = await reader.asset(id);
      const failed = Object.entries(assets[id]).filter(([, value]) => value.error);
      if (failed.length) throw new Error('Centaur asset snapshot failed (' + id + '): ' + failed.map(([name, value]) => name + '=' + value.error).join(', '));
    }));
  }
  await mkdir(dataDir, { recursive: true });
  await writeFile(snapshotFile, JSON.stringify({ updatedAt: new Date().toISOString(), windows: views, assets }) + '\n');
  console.log('Captured 3 trend windows and ' + ids.length + ' asset drilldowns.');
}

async function stage() {
  const snapshot = JSON.parse(await readFile(snapshotFile, 'utf8'));
  if (!snapshot.updatedAt || !snapshot.windows || !snapshot.assets) throw new Error('No usable public snapshot.');
  await cp(publicDir, dist, { recursive: true });
  const index = new URL('index.html', dist);
  const html = await readFile(index, 'utf8');
  await writeFile(index, html.replace('<html lang="en">', '<html lang="en" data-mode="snapshot">'));
  console.log('Staged GitHub Pages site in dist/.');
}

if (process.argv.includes('--stage')) await stage();
else await capture();
