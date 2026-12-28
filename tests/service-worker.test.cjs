const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function startBackground({ installType, storedEntries = {} }) {
  const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
  const background = { requested: [], storedEntries, pollingTimers: 0 };
  const context = vm.createContext({
    URL, AbortController, setTimeout, clearTimeout,
    console: { log() {}, warn: console.warn },
    setInterval() { background.pollingTimers++; },
    browser: {
      management: { async getSelf() { return { installType }; } },
      storage: { local: {
        async set(values) { Object.assign(storedEntries, values); },
        async remove(keys) { keys.forEach(key => delete storedEntries[key]); },
      } },
      runtime: {
        getManifest: () => manifest,
        getURL: path => `moz-extension://id/${path}`,
        async getBrowserInfo() { return { name: 'Firefox' }; },
        onInstalled: { addListener(listener) { background.notifyInstalled = listener; } },
        onMessage: { addListener(listener) { background.sendMessage = listener; } },
      },
    },
    async fetch(url) {
      if (url instanceof URL) background.requested.push(url.href);
      return { ok: true, status: 200, url: String(url), text: async () => '<html></html>' };
    },
  });
  for (const script of manifest.background.scripts) {
    vm.runInContext(fs.readFileSync(script, 'utf8'), context);
  }
  return background;
}

const settle = () => new Promise(resolve => setTimeout(resolve, 10));

test('background fetches the current search route and validates pagination and detail origins', async () => {
  const { sendMessage: handler, requested } = startBackground({ installType: 'normal' });
  const sender = { url: 'https://www.kinopoisk.ru/film/557837/' };
  const searchRequest = { type: 'fetch-kinogo-search', title: 'Резня', page: 1, origin: 'https://kinogo.media' };
  for (const page of [1, 2]) {
    await new Promise(resolve => {
      assert.equal(handler({ ...searchRequest, page }, sender, resolve), true);
    });
  }
  assert.deepEqual(requested, [
    'https://kinogo.media/search/%D0%A0%D0%B5%D0%B7%D0%BD%D1%8F',
    'https://kinogo.media/search/%D0%A0%D0%B5%D0%B7%D0%BD%D1%8F/page/2',
  ]);
  assert.equal(handler({ ...searchRequest, page: 999 }, sender, () => {}), false);
  assert.equal(handler({ type: 'fetch-kinogo-film', href: 'https://evil.example/1-film.html' }, sender, () => {}), false);
  assert.equal(handler(searchRequest, { url: 'https://evil.example' }, () => {}), false);
  await new Promise(resolve => {
    assert.equal(handler({ ...searchRequest, title: 'Остановись и гори', origin: 'https://kinogo.online' }, sender, resolve), true);
  });
  assert.equal(requested.at(-1), 'https://kinogo.online/search/%D0%9E%D1%81%D1%82%D0%B0%D0%BD%D0%BE%D0%B2%D0%B8%D1%81%D1%8C%20%D0%B8%20%D0%B3%D0%BE%D1%80%D0%B8');
  await new Promise(resolve => {
    assert.equal(handler({ type: 'fetch-kinogo-film', href: 'https://kinogo.online/serialy/35599-ostanovis-i-gori.html' }, sender, resolve), true);
  });
  assert.equal(requested.at(-1), 'https://kinogo.online/serialy/35599-ostanovis-i-gori.html');
  assert.equal(handler({ ...searchRequest, origin: 'https://evil.example' }, sender, () => {}), false);
});

test('only a development install polls its files and keeps Kinogo snapshots', async () => {
  for (const installType of ['normal', 'admin', 'development']) {
    const isDevelopment = installType === 'development';
    const background = startBackground({ installType });
    await new Promise(resolve => {
      background.sendMessage(
        { type: 'fetch-kinogo-search', title: 'Резня', page: 1, origin: 'https://kinogo.media' },
        { url: 'https://myshows.me/view/1/' },
        resolve,
      );
    });
    await settle();
    assert.equal(background.pollingTimers, isDevelopment ? 1 : 0, installType);
    assert.deepEqual(Object.keys(background.storedEntries), isDevelopment ? ['kinogoDebug:search'] : [], installType);
  }
});

test('an update deletes snapshots saved by earlier versions and keeps cached links', async () => {
  const storedEntries = { 'kinogoDebug:search': {}, 'kinogoDebug:film': {}, 'kinogoLink:1': {} };
  const { notifyInstalled } = startBackground({ installType: 'normal', storedEntries });
  notifyInstalled({ reason: 'update' });
  await settle();
  assert.deepEqual(Object.keys(storedEntries), ['kinogoLink:1']);
});
