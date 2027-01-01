const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { DOMParser } = require('linkedom');

const entries = {};
const context = vm.createContext({
  URL,
  CinemaPlatform: {
    requestKinogo: (message) => context.sendKinogoRequest(message),
    cacheStorage: {
      async get(key) { return key ? { [key]: entries[key] } : entries; },
      async set(values) { Object.assign(entries, values); },
      async remove(keys) { keys.forEach(key => delete entries[key]); },
    },
  },
});
vm.runInContext(fs.readFileSync('src/shared/kinogo.js', 'utf8'), context);
const source = fs.readFileSync('src/content/film-buttons.js', 'utf8');
vm.runInContext(source.replace(
  'globalThis.CinemaFilmButtons = { mount, placeInOrder, splitTitleYear };',
  'globalThis.helpers = { updateKinogoButtonFromSource, checkKinogo, readCachedKinogoLink, cacheFoundKinogoLink, kinogoSearchUrl, searchPageNumber, splitTitleYear };',
), context);
const { updateKinogoButtonFromSource, checkKinogo, readCachedKinogoLink, cacheFoundKinogoLink } = context.helpers;
const log = () => {};

test('Kinogo results match the normalized title and the requested release year', async () => {
  const results = [
    ['Резня', '2011', 'Резня в Чоппинг Молле (1986)', '/1-other.html', 'not-found'],
    ['Резня', '2011', 'Резня (2009)', '/1-reznja.html', 'not-found'],
    ['Резня', '2011', 'Резня (2011)', '/1-reznja.html', 'found'],
    ['Резня', '2011', 'Резня', '/1-reznja-2011.html', 'found'],
    ['Резня', '2011', 'Резня', '/1-reznja.html', 'not-found'],
    ['Резня 2', undefined, 'Резня', '/1-reznja.html', 'not-found'],
    ['Ёлки', '2010', 'Елки (2010)', '/1-yolki.html', 'found'],
    ['Резня', '2011', 'Резня (2011) смотреть онлайн в хорошем качестве', '/1-reznja.html', 'found'],
  ];
  context.DOMParser = DOMParser;
  for (const [title, year, linkText, href, status] of results) {
    context.sendKinogoRequest = async (message) => {
      return { html: message.type === 'fetch-kinogo-search'
        ? `<html><body><div id="dle-content"><a href="${href}">${linkText}</a></div></body></html>`
        : '<html><body><h1>Резня</h1></body></html>' };
    };
    const button = { dataset: {} };
    await updateKinogoButtonFromSource(log, { title, year, kind: 'film' }, button);
    assert.equal(button.dataset.status, status, linkText);
  }
});

test('a result with no year in its link is verified using the film page', async () => {
  const messages = [];
  context.sendKinogoRequest = async (message) => {
    messages.push(message);
    return { html: message.type === 'fetch-kinogo-search' ? 'search' : 'detail' };
  };
  let detailYear = '2011';
  const links = [
    { textContent: 'Резня в Чоппинг Молле', getAttribute: () => '/1-wrong.html' },
    { textContent: 'Резня', getAttribute: () => '/2-reznja.html' },
  ];
  context.DOMParser = class {
    parseFromString(html) {
      if (html === 'search') return {
        querySelector: () => ({ querySelectorAll: () => links }),
        querySelectorAll: () => [],
        body: { textContent: '', innerText: '' },
      };
      return {
        title: 'Резня смотреть онлайн',
        querySelector: () => ({ textContent: 'Резня' }),
        body: { textContent: `Год выпуска: ${detailYear}` },
      };
    }
  };
  const button = { dataset: {} };
  const page = { title: 'Резня', year: '2011', kind: 'film' };
  await updateKinogoButtonFromSource(log, page, button);
  assert.equal(button.dataset.status, 'found');
  assert.equal(button.href, 'https://kinogo.media/2-reznja.html');
  assert.equal(messages.length, 2);
  assert.equal(messages[1].type, 'fetch-kinogo-film');
  detailYear = '2009';
  const otherButton = { dataset: {} };
  await updateKinogoButtonFromSource(log, page, otherButton);
  assert.equal(otherButton.dataset.status, 'not-found');
});

test('Kinogo distinguishes the film and series named Полярный from 2019', async () => {
  const seriesUrl = 'https://kinogo.media/7964-poljarnyj.html';
  const filmUrl = 'https://kinogo.media/14133-poljarnyj.html';
  context.DOMParser = DOMParser;

  for (const linkTitle of ['Полярный', 'Полярный (2019)']) {
    context.sendKinogoRequest = async (message) => {
      if (message.type === 'fetch-kinogo-search') {
        return { html: `<html><body><main id="dle-content">
          <a href="${seriesUrl}">${linkTitle}</a>
          <a href="${filmUrl}">${linkTitle}</a>
        </main></body></html>` };
      }
      const kind = message.href === seriesUrl ? 'сериал' : 'фильм';
      return { html: `<html><head><title>Полярный (2019) смотреть онлайн ${kind}</title></head>
        <body><h1>Полярный (2019)</h1></body></html>` };
    };

    for (const [kind, href] of [['series', seriesUrl], ['film', filmUrl]]) {
      const button = { dataset: {} };
      await checkKinogo(log, { title: 'Полярный', year: '2019', kind }, button);
      assert.equal(button.dataset.status, 'found');
      assert.equal(button.href, href);
    }
  }
});

test('search URLs encode titles and pagination stays within the same search', () => {
  assert.equal(context.helpers.kinogoSearchUrl('Тихий рейс'),
    'https://kinogo.media/search/%D0%A2%D0%B8%D1%85%D0%B8%D0%B9%20%D1%80%D0%B5%D0%B9%D1%81');
  const pageNumberInLink = (href) => context.helpers.searchPageNumber(href, 'Резня', null, 'https://kinogo.media');
  assert.equal(pageNumberInLink('/search/Резня/page/2'), 2);
  assert.equal(pageNumberInLink('https://evil.example/search/Резня/page/2'), null);
  assert.equal(pageNumberInLink('/search/Другой/page/2'), null);
  assert.equal(pageNumberInLink('/search/Резня/page/999'), null);
});

test('search follows pagination and selects the exact title and year on page two', async () => {
  const requestedPages = [];
  const searchPages = {
    1: '<a href="/1-other.html">Резня в Чоппинг Молле (1986)</a><a href="/search/Резня/page/2">2</a>',
    2: '<a href="/27383-reznja.html">Резня (2011)</a>',
  };
  context.DOMParser = DOMParser;
  context.sendKinogoRequest = async ({ type, page }) => {
    if (type === 'fetch-kinogo-film') return { html: '<html><body><h1>Резня (2011)</h1></body></html>' };
    requestedPages.push(page);
    return { html: `<html><body><div id="dle-content">${searchPages[page]}</div></body></html>` };
  };
  const button = { dataset: {} };
  await updateKinogoButtonFromSource(log, { title: 'Резня', year: '2011', kind: 'film' }, button);
  assert.equal(button.dataset.status, 'found');
  assert.equal(button.href, 'https://kinogo.media/27383-reznja.html');
  assert.deepEqual(requestedPages, [1, 2]);
});

test('old cached matches are rechecked; new matches retain title and year', async () => {
  entries['kinogoLink:557837'] = {
    href: 'https://kinogo.media/1-wrong.html', savedAt: Date.now(), version: 2, title: 'Резня', year: '2011',
  };
  assert.equal(await readCachedKinogoLink('557837', 'Резня', '2011'), null);
  await cacheFoundKinogoLink('557837', 'https://kinogo.media/carnage-2011.html', 'Резня', '2011');
  assert.equal(await readCachedKinogoLink('557837', 'Резня', '2011'), 'https://kinogo.media/carnage-2011.html');
  assert.equal(await readCachedKinogoLink('557837', 'Резня', '2009'), null);
});

test('search reads and deduplicates pagination links without executing onclick handlers', async () => {
  const html = `<html><body><main id="dle-content">
    <nav>
      <a href="#" onclick="list_submit(4)">4</a>
      <a href="#" onclick="list_submit(2)">2</a>
      <a href="#" onclick="list_submit(3)">3</a>
      <a href="#" onclick="list_submit(2)">Следующая</a>
    </nav>
  </main></body></html>`;
  const requests = [];
  context.DOMParser = DOMParser;
  context.sendKinogoRequest = async (message) => {
    requests.push(message.page);
    return { html: message.page === 1 ? html : '<html><body><div id="dle-content"></div></body></html>' };
  };
  const button = { dataset: {} };
  await updateKinogoButtonFromSource(log, { title: 'Резня', year: '2011', kind: 'film' }, button);
  assert.deepEqual(requests, [1, 2, 3, 4]);
  assert.equal(button.dataset.status, 'not-found');
  const pageNumberInHandler = (onclick) =>
    context.helpers.searchPageNumber('#', 'Резня', onclick, 'https://kinogo.media');
  assert.equal(pageNumberInHandler('javascript:list_submit(2); return(false)'), 2);
  assert.equal(pageNumberInHandler('alert(2)'), null);
  assert.equal(pageNumberInHandler('list_submit(2); alert(1)'), null);
});

test('search verifies the release year of films with identical titles on page two', async () => {
  const requests = [];
  const searchPages = {
    1: `<main id="dle-content">
      <a href="/410-tihij-rejs-na-sever.html">Тихий рейс на север</a>
      <a href="#" onclick="list_submit(2)">2</a>
    </main>`,
    2: `<main id="dle-content">
      <a href="/411-tihij-rejs.html">Тихий рейс</a>
      <a href="/412-tihij-rejs.html">Тихий рейс</a>
      <a href="/413-tihij-rejs.html">Тихий рейс</a>
    </main>`,
  };
  const releaseYears = {
    '/411-tihij-rejs.html': '2008',
    '/412-tihij-rejs.html': '2011',
    '/413-tihij-rejs.html': '2015',
  };
  context.DOMParser = DOMParser;
  context.sendKinogoRequest = async (message) => {
    requests.push(message);
    if (message.type === 'fetch-kinogo-search') {
      return { html: `<html><body>${searchPages[message.page]}</body></html>` };
    }
    const year = releaseYears[new URL(message.href).pathname];
    return { html: `<html><body><h1>Тихий рейс (${year})</h1></body></html>` };
  };
  const button = { dataset: {} };
  await updateKinogoButtonFromSource(log, { title: 'Тихий рейс', year: '2011', kind: 'film' }, button);
  assert.equal(button.dataset.status, 'found');
  assert.equal(button.href, 'https://kinogo.media/412-tihij-rejs.html');
  assert.deepEqual(requests.filter(r => r.type === 'fetch-kinogo-search').map(r => r.page), [1, 2]);
  assert.equal(requests.filter(r => r.type === 'fetch-kinogo-film').length, 3);
});

test('series with matching original titles and different years is offered with its year; films remain strict', async () => {
  context.DOMParser = DOMParser;
  context.sendKinogoRequest = async (message) => {
    return { html: message.type === 'fetch-kinogo-search'
      ? '<html><body><div id="dle-content"><a href="/19843-klinika.html">Клиника (11 сезон)</a></div></body></html>'
      : '<html><body><h1>Клиника (2001)</h1><div class="sd-line">Оригинальное название: Scrubs</div></body></html>' };
  };
  const page = { title: 'Клиника', year: '2026', kind: 'series', originalTitle: 'Scrubs' };
  const button = { dataset: {} };
  await updateKinogoButtonFromSource(log, page, button);
  assert.equal(button.dataset.status, 'related');
  assert.equal(button.textContent, 'Kinogo: 2001');
  assert.equal(button.href, 'https://kinogo.media/19843-klinika.html');
  const film = { dataset: {} };
  await updateKinogoButtonFromSource(log, { ...page, kind: 'film' }, film);
  assert.equal(film.dataset.status, 'not-found');
  const differentOriginal = { dataset: {} };
  await updateKinogoButtonFromSource(log, { ...page, originalTitle: 'The Clinic' }, differentOriginal);
  assert.equal(differentOriginal.dataset.status, 'not-found');
});

test('MyShows adapter reads the original series title and falls back to the year in the document title', () => {
  let adapter;
  const document = new DOMParser().parseFromString(
    `<html><head><title>Маяк среди облаков / A Beacon in the Clouds (2026)</title></head><body>
      <h1 class="title__main-text">Маяк среди облаков</h1>
      <p class="ShowDetails-original">A Beacon in the Clouds</p>
    </body></html>`,
    'text/html',
  );
  const siteContext = vm.createContext({
    document, location: { pathname: '/view/425/' },
    CinemaFilmButtons: {
      mount(_context, filmPageAdapter) { adapter = filmPageAdapter; },
      placeInOrder() {}, splitTitleYear: context.helpers.splitTitleYear,
    },
  });
  vm.runInContext(fs.readFileSync('src/content/sites.js', 'utf8'), siteContext);
  siteContext.CinemaSites.findSite('myshows.me').showFilmButtons({});
  const page = adapter.readFilmPage();
  assert.equal(page.title, 'Маяк среди облаков');
  assert.equal(page.year, '2026');
  assert.equal(page.kind, 'series');
  assert.equal(page.originalTitle, 'A Beacon in the Clouds');
});

test('content scripts put Kinopoisk buttons back when the page replaces its button row', async () => {
  const document = new DOMParser().parseFromString(
    '<html><body><h1>Резня (2011)</h1><div class="styles_buttonsContainer"></div></body></html>',
    'text/html',
  );
  let updateAfterMutation;
  const pageContext = vm.createContext({
    document, URL, DOMParser, console,
    location: { hostname: 'www.kinopoisk.ru', pathname: '/film/557837/' },
    MutationObserver: class {
      constructor(update) { updateAfterMutation = update; }
      observe() {}
    },
    browser: {
      storage: {
        sync: { async get(defaults) { return defaults; } },
        local: {
          async get() { return {}; },
          async set() {},
        },
        onChanged: { addListener() {} },
      },
      runtime: { async sendMessage() {
        return { html: '<html><body><div id="dle-content"><a href="/1-reznja.html">Резня (2011)</a></div></body></html>' };
      } },
    },
  });
  const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
  for (const script of manifest.content_scripts[0].js) {
    await vm.runInContext(fs.readFileSync(script, 'utf8'), pageContext);
  }
  await new Promise(setImmediate);
  const originalRow = document.querySelector('.styles_buttonsContainer');
  const [kinogo, rutracker, myshows] = originalRow.children;
  assert.equal(new URL(myshows.href).searchParams.get("q"), "Резня");
  assert.equal(kinogo.href, 'https://kinogo.media/1-reznja.html');
  assert.equal(new URL(rutracker.href).searchParams.get('nm'), 'Резня 2011');

  const replacementRow = originalRow.cloneNode(false);
  originalRow.replaceWith(replacementRow);
  updateAfterMutation();
  updateAfterMutation();
  assert.deepEqual([...replacementRow.children], [kinogo, rutracker, myshows]);
});

test('a missing primary result falls back to a mirror and resolves relative links within its section', async () => {
  const requests = [];
  context.DOMParser = DOMParser;
  context.sendKinogoRequest = async (message) => {
    requests.push(message);
    if (message.type === 'fetch-kinogo-film') return { html: '<html><body><h1>Остановись и гори (2014)</h1></body></html>' };
    return { html: message.origin === 'https://kinogo.online'
      ? `<html><body><div id="dle-content">
        <a href="/filmy/12-ostanovis-i-gori.html">Остановись и гори (2014)</a>
        <a href="/serialy/35599-ostanovis-i-gori.html">Остановись и гори</a>
      </div></body></html>`
      : '<html><body><div id="dle-content"></div></body></html>' };
  };
  const button = { dataset: {} };
  await checkKinogo(log, { title: 'Остановись и гори', year: '2014', kind: 'series' }, button);
  assert.equal(button.dataset.status, 'found');
  assert.equal(button.href, 'https://kinogo.online/serialy/35599-ostanovis-i-gori.html');
  assert.deepEqual(requests.filter(r => r.type === 'fetch-kinogo-search').map(r => r.origin),
    ['https://kinogo.media', 'https://kinogo.online']);
});

test('a related primary series stays selected until the mirror finds an exact match', async () => {
  context.DOMParser = DOMParser;
  const primaryHref = 'https://kinogo.media/1-scrubs.html';
  const fallbackHref = 'https://kinogo.online/2-scrubs.html';
  for (const fallbackYear of ['2010', '2026']) {
    context.sendKinogoRequest = async (message) => {
      if (message.type === 'fetch-kinogo-search') {
        const href = message.origin === 'https://kinogo.media' ? primaryHref : fallbackHref;
        return { html: `<html><body><div id="dle-content"><a href="${href}">Клиника</a></div></body></html>` };
      }
      const year = message.href === primaryHref ? '2001' : fallbackYear;
      return { html: `<html><body><h1>Клиника (${year})</h1><div class="sd-line">Оригинальное название: Scrubs</div></body></html>` };
    };
    const button = { dataset: {} };
    await checkKinogo(log, { title: 'Клиника', year: '2026', kind: 'series', originalTitle: 'Scrubs' }, button);
    const fallbackIsExact = fallbackYear === '2026';
    assert.equal(button.dataset.status, fallbackIsExact ? 'found' : 'related');
    assert.equal(button.href, fallbackIsExact ? fallbackHref : primaryHref);
    assert.equal(button.textContent, fallbackIsExact ? 'Kinogo' : 'Kinogo: 2001');
  }
});

test('the mirror is searched by original title when its Russian title differs from the catalog', async () => {
  context.DOMParser = DOMParser;
  const filmPage = (originalTitle, year) => `<html><head><title>Нили (1 сезон) смотреть онлайн бесплатно</title></head>
    <body><h1>Нили (1 сезон)</h1><div class="sInfo"><span><b>Год выпуска:</b><a>${year}</a></span>
    <span><b>Зарубежное название:</b>${originalTitle}</span></div></body></html>`;
  const page = { title: 'Нигли', year: '2026', kind: 'series', originalTitle: 'Neagley' };
  const cases = [
    ['Neagley', '2026', 'found', 'Kinogo'],
    ['Neagley', '2019', 'related', 'Kinogo: 2019'],
    ['Neagley Returns', '2026', 'not-found', 'Искать на Kinogo'],
  ];
  for (const [originalTitle, year, status, label] of cases) {
    const searches = [];
    const checkedPages = [];
    context.sendKinogoRequest = async (message) => {
      if (message.type === 'fetch-kinogo-film') {
        checkedPages.push(message.href);
        return { html: filmPage(originalTitle, year) };
      }
      searches.push([message.origin, message.title, message.page]);
      return { html: message.title === 'Neagley'
        ? `<html><body><div id="dle-content">
          <a href="/filmy/5-neagley.html">Нили (2026)</a>
          <a href="/serialy/118028-nili.html">Нили (1 сезон)</a>
          <a href="/serialy/118028-nili.html">Смотреть онлайн</a>
          <a href="#" onclick="list_submit(2)">2</a>
        </div></body></html>`
        : '<html><body><div id="dle-content"></div></body></html>' };
    };
    const button = { dataset: {} };
    await checkKinogo(log, page, button);
    assert.equal(button.dataset.status, status);
    assert.equal(button.textContent, label);
    if (status !== 'not-found') assert.equal(button.href, 'https://kinogo.online/serialy/118028-nili.html');
    assert.deepEqual(searches, [
      ['https://kinogo.media', 'Нигли', 1],
      ['https://kinogo.online', 'Нигли', 1],
      ['https://kinogo.online', 'Neagley', 1],
    ]);
    assert.deepEqual(checkedPages, ['https://kinogo.online/serialy/118028-nili.html']);
  }
});

test('Kinogo distinguishes an animated series from an animated film with the same title and year', async () => {
  const searchPages = {
    'https://kinogo.media': `
      <a href="/1-vojny-klonov.html">Войны клонов</a>
      <a href="/2-vojny-klonov.html">Войны клонов</a>`,
    'https://kinogo.online': `
      <a href="/multserialy/3-vojny-klonov.html">Войны клонов (1-7 сезон)</a>
      <a href="/multfilmy/4-vojny-klonov.html">Войны клонов (2008)</a>`,
  };
  const filmPages = {
    '/1-vojny-klonov.html': '<title>Войны клонов (2008) смотреть онлайн мультсериал</title>',
    '/2-vojny-klonov.html': '<title>Войны клонов (2008) смотреть онлайн мультфильм</title>',
    '/multserialy/3-vojny-klonov.html': '<title>Войны клонов (1-7 сезон) смотреть онлайн бесплатно</title>',
  };
  context.DOMParser = DOMParser;
  context.sendKinogoRequest = async (message) => ({
    html: message.type === 'fetch-kinogo-search'
      ? `<html><body><div id="dle-content">${searchPages[message.origin]}</div></body></html>`
      : `<html><head>${filmPages[new URL(message.href).pathname]}</head><body>Год выпуска: 2008</body></html>`,
  });
  const cases = [
    ['https://kinogo.media', 'series', '/1-vojny-klonov.html'],
    ['https://kinogo.media', 'film', '/2-vojny-klonov.html'],
    ['https://kinogo.online', 'series', '/multserialy/3-vojny-klonov.html'],
    ['https://kinogo.online', 'film', '/multfilmy/4-vojny-klonov.html'],
  ];
  for (const [origin, kind, path] of cases) {
    const button = { dataset: {} };
    await updateKinogoButtonFromSource(log, { title: 'Войны клонов', year: '2008', kind }, button, { origin });
    assert.equal(button.href, origin + path);
  }
});

test('a number at the end of a title is not mistaken for the release year', async () => {
  context.DOMParser = DOMParser;
  context.sendKinogoRequest = async (message) => ({
    html: message.type === 'fetch-kinogo-search'
      ? '<html><body><div id="dle-content"><a href="/14855-1917.html">1917</a></div></body></html>'
      : '<html><head><title>1917 (2019) смотреть онлайн фильм</title></head><body></body></html>',
  });
  const button = { dataset: {} };
  await updateKinogoButtonFromSource(log, { title: '1917', year: '2019', kind: 'film' }, button);
  assert.equal(button.href, 'https://kinogo.media/14855-1917.html');
  const filmFrom1917 = { dataset: {} };
  await updateKinogoButtonFromSource(log, { title: '1917', year: '1917', kind: 'film' }, filmFrom1917);
  assert.equal(filmFrom1917.dataset.status, 'not-found');
});

test('ambiguous matches on one search page are not resolved by a single match on the next page', async () => {
  const requestedPages = [];
  const searchPages = {
    1: `<a href="/1-polet.html">Полёт (2011)</a><a href="/2-polet.html">Полёт (2011)</a>
      <a href="#" onclick="list_submit(2)">2</a>`,
    2: '<a href="/3-polet.html">Полёт (2011)</a>',
  };
  context.DOMParser = DOMParser;
  context.sendKinogoRequest = async ({ type, page }) => {
    if (type === 'fetch-kinogo-film') return { html: '<html><body><h1>Полёт (2011)</h1></body></html>' };
    requestedPages.push(page);
    return { html: `<html><body><div id="dle-content">${searchPages[page]}</div></body></html>` };
  };
  const button = { dataset: {} };
  await updateKinogoButtonFromSource(log, { title: 'Полёт', year: '2011', kind: 'film' }, button);
  assert.equal(button.dataset.status, 'not-found');
  assert.equal(button.href, undefined);
  assert.deepEqual(requestedPages, [1]);
});

test('MyShows refreshes links during navigation and restores them after toggling', async () => {
  const document = new DOMParser().parseFromString(
    `<html><head><title>Маяк / Beacon (2026)</title></head>
      <body><h1 class="title__main-text">Маяк</h1><div class="RatingInfo"></div></body></html>`,
    'text/html',
  );
  let enabled = true;
  let notifyStorageChange;
  let activeObservers = 0;
  let refreshPage;
  let finishOldSearch;
  const pageContext = vm.createContext({
    document, URL, DOMParser, console,
    location: { hostname: 'myshows.me', pathname: '/view/425/' },
    MutationObserver: class {
      constructor(callback) { refreshPage = callback; }
      observe() { activeObservers++; }
      disconnect() { activeObservers--; }
    },
    browser: {
      storage: {
        sync: { async get() { return { enabled }; } },
        local: { async get() { return {}; }, async set() {} },
        onChanged: { addListener(callback) { notifyStorageChange = callback; } },
      },
      runtime: { async sendMessage(message) {
        if (message.title === 'Маяк' && !finishOldSearch) {
          return new Promise(resolve => { finishOldSearch = resolve; });
        }
        return { html: '<html><body><div id="dle-content"></div></body></html>' };
      } },
    },
  });
  const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
  for (const script of manifest.content_scripts[0].js) {
    await vm.runInContext(fs.readFileSync(script, 'utf8'), pageContext);
  }
  const countPageElements = () => ({
    rows: document.querySelectorAll('.cinema-myshows-buttons').length,
    buttons: document.querySelectorAll('.cinema-btn').length,
    activeObservers,
  });
  const setEnabled = async (value) => {
    enabled = value;
    notifyStorageChange({ enabled: { newValue: value } }, 'sync');
    await new Promise(setImmediate);
  };

  await new Promise(setImmediate);
  assert.deepEqual(countPageElements(), { rows: 1, buttons: 2, activeObservers: 1 });
  const canonical = document.createElement('link');
  canonical.setAttribute('rel', 'canonical');
  canonical.setAttribute('href', 'https://myshows.me/view/425/');
  document.head.append(canonical);
  pageContext.location.pathname = '/view/426/';
  refreshPage();
  assert.equal(document.querySelector('.cinema-btn'), null);
  canonical.setAttribute('href', 'https://myshows.me/view/426/');
  refreshPage();
  document.querySelector('h1').firstChild.data = 'Орбита';
  document.title = 'Орбита (2025)';
  refreshPage();
  finishOldSearch({ html: '<div id="dle-content"></div>' });
  await new Promise(setImmediate);
  assert.equal(new URL(document.querySelector('.cinema-btn--rutracker').href).searchParams.get('nm'), 'Орбита 2025');
  assert.match(decodeURIComponent(document.querySelector('.cinema-btn--kinogo').href), /Орбита/);
  await setEnabled(false);
  assert.deepEqual(countPageElements(), { rows: 0, buttons: 0, activeObservers: 0 });
  assert.equal(document.documentElement.classList.contains('cinema-helper'), false);
  await setEnabled(true);
  assert.deepEqual(countPageElements(), { rows: 1, buttons: 2, activeObservers: 1 });
});
