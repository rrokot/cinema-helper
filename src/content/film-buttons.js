(() => {
  const { cacheStorage, requestKinogo } = globalThis.CinemaPlatform;
  const { PRIMARY_ORIGIN, FALLBACK_ORIGIN, FILM_PATH, MAX_SEARCH_PAGE, parseAllowedUrl } = globalThis.CinemaKinogo;
  const MAX_CANDIDATES_FOR_DETAIL_CHECK = 5;
  const ORIGIN_SEARCHABLE_BY_ORIGINAL_TITLE = FALLBACK_ORIGIN;

  function normalizeTitle(title) {
    return title
      .toLocaleLowerCase("ru")
      .replace(/ё/g, "е")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  }

  function isSameTitle(firstTitle, secondTitle) {
    return normalizeTitle(firstTitle) === normalizeTitle(secondTitle);
  }

  function splitTitleYear(text) {
    const trailingParenthesesWithYear = text.match(/\s*\(([^()]*\d{4}[^()]*)\)\s*$/);
    return {
      title: text.slice(0, trailingParenthesesWithYear?.index).trim(),
      year: trailingParenthesesWithYear?.[1].match(/\d{4}/)[0],
    };
  }

  function parseKinogoLinkTitle(linkText) {
    const titleWithoutWatchOnlineSuffix = linkText.replace(/\s+смотреть\s+онлайн(?:\s[\s\S]*)?$/iu, "");
    const titleWithoutSeason = titleWithoutWatchOnlineSuffix.replace(
      /\s*\(\d+(?:\s*[-–]\s*\d+)?\s+сезон(?:а|ов)?\)\s*$/iu, "",
    );
    return splitTitleYear(titleWithoutSeason);
  }

  function readKinogoFilmYear(filmDocument) {
    const heading = filmDocument.querySelector("h1")?.textContent ?? "";
    return heading.match(/\((\d{4})\)/)?.[1] ??
      filmDocument.title.match(/\((\d{4})\)/)?.[1] ??
      filmDocument.body.textContent.match(/Год(?:\s+(?:выпуска|выхода|производства))?\s*:\s*(\d{4})/iu)?.[1];
  }

  function readKinogoOriginalTitle(filmDocument) {
    const originalTitleLabel = /^\s*(?:Оригинальное|Зарубежное) название\s*:\s*/iu;
    return [...filmDocument.querySelectorAll(".sd-line, .sInfo span")]
      .find((line) => originalTitleLabel.test(line.textContent))
      ?.textContent.replace(originalTitleLabel, "").trim();
  }

  function readKinogoUrlYear(url, title) {
    const numberAtUrlEnd = url.pathname.match(/-(\d{4})\.html$/)?.[1];
    const isPartOfTitle = normalizeTitle(title).split(" ").at(-1) === numberAtUrlEnd;
    return isPartOfTitle ? undefined : numberAtUrlEnd;
  }

  function readKinogoUrlKind(url) {
    if (url.origin !== FALLBACK_ORIGIN) return;
    const [, section] = url.pathname.split("/");
    if (section.endsWith("serialy")) return "series";
    if (section.endsWith("filmy")) return "film";
  }

  function readKinogoFilmKind(filmDocument) {
    if (/смотреть онлайн\s+(?:мульт)?сериал\s*$/iu.test(filmDocument.title)) return "series";
    if (/смотреть онлайн\s+(?:мульт)?фильм\s*$/iu.test(filmDocument.title)) return "film";
  }

  function rutrackerSearchUrl(title, year) {
    const url = new URL("https://rutracker.org/forum/tracker.php");
    url.searchParams.set("nm", year ? `${title} ${year}` : title);
    return url.href;
  }

  function kinogoSearchUrl(title) {
    return `${PRIMARY_ORIGIN}/search/${encodeURIComponent(title)}`;
  }

  function searchPageNumber(href, searchTitle, onclick, origin) {
    try {
      let pageNumber;
      if (href === "#") {
        const listSubmitCall = /^(?:javascript:)?\s*list_submit\((\d+)\);?\s*(?:return\(false\);?)?\s*$/;
        pageNumber = onclick?.match(listSubmitCall)?.[1];
      } else {
        const url = new URL(href, origin);
        if (url.origin !== origin) return null;
        if (url.searchParams.get("do") === "search" && url.searchParams.get("story") === searchTitle) {
          pageNumber = url.searchParams.get("search_start");
        } else {
          const pathWithoutTrailingSlash = decodeURIComponent(url.pathname).replace(/\/$/, "");
          const searchPagePrefix = `/search/${searchTitle}/page/`;
          if (!pathWithoutTrailingSlash.startsWith(searchPagePrefix)) return null;
          pageNumber = pathWithoutTrailingSlash.slice(searchPagePrefix.length);
        }
      }
      const page = Number(pageNumber);
      return Number.isInteger(page) && page > 1 && page <= MAX_SEARCH_PAGE ? page : null;
    } catch {
      return null;
    }
  }

  const KINOGO_BUTTON_COPY = {
    loading: { label: "Kinogo", hint: "Проверяем, есть ли фильм на Kinogo…" },
    found: { label: "Kinogo", hint: "Смотреть на Kinogo" },
    "not-found": { label: "Искать на Kinogo", hint: "Точное совпадение не определено — открыть поиск Kinogo" },
    unavailable: { label: "Kinogo: ошибка", hint: "Не удалось проверить — открыть поиск Kinogo" },
  };

  function renderKinogoButton(button, { status, href, releaseYear }, film) {
    button.dataset.status = status;
    if (status === "related") {
      button.textContent = `Kinogo: ${releaseYear}`;
      button.title = `Одноимённый сериал «${film.originalTitle}» с ${releaseYear} года; на этой странице указан ${film.year} год`;
    } else {
      const { label, hint } = KINOGO_BUTTON_COPY[status];
      button.textContent = label;
      button.title = hint;
    }
    if (href) button.href = href;
  }

  const CACHE_PREFIX = "kinogoLink:";
  const CACHE_VERSION = 4;
  const CACHE_TTL_MS = 365 * 24 * 60 * 60 * 1000;

  function isKinogoCacheEntryExpired(entry, now) {
    return now - entry.savedAt > CACHE_TTL_MS;
  }

  async function readCachedKinogoLink(kinopoiskId, title, year) {
    const cacheKey = CACHE_PREFIX + kinopoiskId;
    const { [cacheKey]: entry } = await cacheStorage.get(cacheKey);
    if (!entry || entry.version !== CACHE_VERSION || entry.title !== title ||
        entry.year !== year || isKinogoCacheEntryExpired(entry, Date.now())) return null;
    return parseAllowedUrl(entry.href, PRIMARY_ORIGIN)?.href ?? null;
  }

  async function cacheFoundKinogoLink(kinopoiskId, href, title, year) {
    const storedEntries = await cacheStorage.get(null);
    const now = Date.now();
    const expiredCacheKeys = Object.keys(storedEntries).filter(
      (key) => key.startsWith(CACHE_PREFIX) && isKinogoCacheEntryExpired(storedEntries[key], now),
    );
    if (expiredCacheKeys.length) await cacheStorage.remove(expiredCacheKeys);
    await cacheStorage.set({
      [CACHE_PREFIX + kinopoiskId]: { href, savedAt: now, version: CACHE_VERSION, title, year },
    });
  }

  async function matchSearchResultsWithFilm(
    resultContainer, { title, year, kind, originalTitle }, { origin, byOriginalTitle },
  ) {
    const exactUrls = [];
    const relatedSeries = [];
    const seenCandidateUrls = new Set();
    const canSuggestRelatedSeries = kind === "series" && originalTitle;

    for (const link of resultContainer?.querySelectorAll("a") ?? []) {
      const linkText = link.textContent.trim();
      if (!linkText) continue;
      const url = parseAllowedUrl(link.getAttribute("href"), origin);
      if (!url || !FILM_PATH.test(url.pathname) || seenCandidateUrls.has(url.href)) continue;

      const linkTitle = parseKinogoLinkTitle(linkText);
      if (!byOriginalTitle && !isSameTitle(linkTitle.title, title)) continue;
      const kindInUrl = readKinogoUrlKind(url);
      if (kindInUrl && kind !== kindInUrl) continue;
      seenCandidateUrls.add(url.href);

      const yearInUrl = readKinogoUrlYear(url, linkTitle.title);
      const resultYear = linkTitle.year ?? yearInUrl;
      const hasMatchingYear = !year || resultYear === year;
      if (!byOriginalTitle && hasMatchingYear && kindInUrl) {
        exactUrls.push(url.href);
        continue;
      }

      const hasYearInSearchResult = splitTitleYear(linkText).year || yearInUrl;
      if ((!hasMatchingYear && !canSuggestRelatedSeries && hasYearInSearchResult) ||
          seenCandidateUrls.size > MAX_CANDIDATES_FOR_DETAIL_CHECK) continue;

      const response = await requestKinogo({ type: "fetch-kinogo-film", href: url.href });
      if (!response || response.error) throw new Error(response?.error ?? "Не удалось проверить год фильма");
      const filmDocument = new DOMParser().parseFromString(response.html, "text/html");
      const kindOnPage = readKinogoFilmKind(filmDocument);
      if (kindOnPage && kind !== kindOnPage) continue;

      const originalTitleOnPage = originalTitle && readKinogoOriginalTitle(filmDocument);
      const hasMatchingOriginalTitle = originalTitleOnPage && isSameTitle(originalTitleOnPage, originalTitle);
      if (byOriginalTitle && !hasMatchingOriginalTitle) continue;

      const releaseYear = readKinogoFilmYear(filmDocument);
      if (!year || (releaseYear ?? resultYear) === year) {
        exactUrls.push(url.href);
      } else if (canSuggestRelatedSeries && releaseYear && hasMatchingOriginalTitle) {
        relatedSeries.push({ href: url.href, releaseYear });
      }
    }
    return { exactUrls, relatedSeries };
  }

  async function searchKinogoSource(film, { origin, byOriginalTitle }) {
    const searchTitle = byOriginalTitle ? film.originalTitle : film.title;
    const everyResultNeedsDetailCheck = byOriginalTitle;
    const pendingPages = [1];
    const visitedPages = new Set();
    const relatedSeriesByHref = new Map();

    while (pendingPages.length) {
      const page = pendingPages.shift();
      visitedPages.add(page);
      const response = await requestKinogo({ type: "fetch-kinogo-search", title: searchTitle, page, origin });
      if (!response || response.error) {
        throw new Error(response?.error ?? "Пустой ответ от фонового процесса");
      }

      const searchDocument = new DOMParser().parseFromString(response.html, "text/html");
      const resultContainer = searchDocument.querySelector("#dle-content, .search-results, .search-result");
      const { exactUrls, relatedSeries } = await matchSearchResultsWithFilm(
        resultContainer, film, { origin, byOriginalTitle },
      );
      for (const series of relatedSeries) relatedSeriesByHref.set(series.href, series);
      if (exactUrls.length === 1) return { status: "found", href: exactUrls[0] };
      const hasAmbiguousMatches = exactUrls.length > 1;
      if (hasAmbiguousMatches) return { status: "not-found" };

      if (resultContainer && !everyResultNeedsDetailCheck) {
        for (const link of searchDocument.querySelectorAll("a[href]")) {
          const nextPage = searchPageNumber(link.getAttribute("href"), searchTitle, link.getAttribute("onclick"), origin);
          if (nextPage && !visitedPages.has(nextPage) && !pendingPages.includes(nextPage)) {
            pendingPages.push(nextPage);
          }
        }
        if (pendingPages.length) {
          pendingPages.sort((first, second) => first - second);
          continue;
        }
      }

      if (relatedSeriesByHref.size === 1) {
        const [onlyRelatedSeries] = relatedSeriesByHref.values();
        return { status: "related", ...onlyRelatedSeries };
      }
      const hasNoResultsMessage = /ничего не найдено|нет результатов|no results/i.test(
        searchDocument.body.textContent,
      );
      if (resultContainer || hasNoResultsMessage) return { status: "not-found" };
      return { status: "unavailable" };
    }
  }

  async function updateKinogoButtonFromSource(
    log, film, button, { origin = PRIMARY_ORIGIN, byOriginalTitle = false } = {},
  ) {
    const { kinopoiskId, title, year } = film;
    if (kinopoiskId) {
      try {
        const href = await readCachedKinogoLink(kinopoiskId, title, year);
        if (href) {
          const cachedResult = { status: "found", href };
          renderKinogoButton(button, cachedResult, film);
          return cachedResult;
        }
      } catch (error) {
        log("Не удалось прочитать кэш ссылок Kinogo", error);
      }
    }

    renderKinogoButton(button, { status: "loading" }, film);
    let result;
    try {
      result = await searchKinogoSource(film, { origin, byOriginalTitle });
      if (result.status === "unavailable") log("Не удалось распознать результаты поиска Kinogo");
    } catch (error) {
      result = { status: "unavailable" };
      log("Ошибка проверки Kinogo", error);
    }

    renderKinogoButton(button, result, film);
    if (result.status === "found" && kinopoiskId) {
      cacheFoundKinogoLink(kinopoiskId, result.href, title, year).catch((error) =>
        log("Не удалось сохранить ссылку Kinogo в кэш", error),
      );
    }
    return result;
  }

  async function checkKinogo(log, film, button) {
    const primaryResult = await updateKinogoButtonFromSource(log, film, button);
    if (primaryResult.status === "found") return;
    let fallbackResult = await updateKinogoButtonFromSource(log, film, button, { origin: FALLBACK_ORIGIN });
    if (fallbackResult.status === "found") return;

    const hasDifferentOriginalTitle = film.originalTitle && !isSameTitle(film.originalTitle, film.title);
    if (fallbackResult.status === "not-found" && hasDifferentOriginalTitle) {
      fallbackResult = await updateKinogoButtonFromSource(
        log, film, button, { origin: ORIGIN_SEARCHABLE_BY_ORIGINAL_TITLE, byOriginalTitle: true },
      );
      if (fallbackResult.status === "found") return;
    }
    if (primaryResult.status === "related" || fallbackResult.status === "unavailable") {
      renderKinogoButton(button, primaryResult, film);
    }
  }

  function createButton(siteId, buttonClass, href) {
    const button = document.createElement("a");
    button.className = `cinema-btn ${buttonClass}`;
    button.dataset.site = siteId;
    button.href = href;
    button.target = "_blank";
    button.rel = "noopener noreferrer";
    return button;
  }

  function placeInOrder(elements, { appendTo, insertAfter }) {
    let previous = insertAfter;
    for (const element of elements) {
      if (previous) {
        if (element.previousElementSibling !== previous) previous.after(element);
      } else if (element.parentElement !== appendTo) {
        appendTo.append(element);
      }
      previous = element;
    }
  }

  function mount({ site, log }, { readFilmPage, placeFilmButtons }) {
    let mountedPage = null;

    function removeFilmButtons() {
      mountedPage?.buttons.forEach((button) => button.remove());
      mountedPage = null;
    }

    function updateFilmButtons() {
      const film = readFilmPage();

      if (mountedPage && (!film || Object.keys(film).some(key => film[key] !== mountedPage.film[key]))) {
        removeFilmButtons();
      }
      if (!film?.title) return;
      if (mountedPage) {
        placeFilmButtons(mountedPage.buttons);
        return;
      }

      const kinogo = createButton(site.id, "cinema-btn--kinogo", kinogoSearchUrl(film.title));
      kinogo.setAttribute("aria-live", "polite");
      renderKinogoButton(kinogo, { status: "loading" }, film);

      const rutracker = createButton(site.id, "cinema-btn--rutracker", rutrackerSearchUrl(film.title, film.year));
      rutracker.textContent = "Rutracker";
      rutracker.title = "Искать раздачи на Rutracker";

      mountedPage = { film, buttons: [kinogo, rutracker] };
      if (site.id === "kinopoisk") {
        const searchUrl = new URL("https://myshows.me/search/");
        searchUrl.searchParams.set("q", film.title);
        const myshows = createButton(site.id, "cinema-btn--myshows", searchUrl.href);
        myshows.textContent = "MyShows";
        myshows.title = "Искать на MyShows";
        mountedPage.buttons.push(myshows);
        globalThis.CinemaKinogoLinks.resolveMyShows({
          title: film.title, year: film.year, series: film.kind === "series", myshows,
        }).catch(error => log("Не удалось проверить ссылку MyShows", error));
      }
      placeFilmButtons(mountedPage.buttons);
      checkKinogo(log, film, kinogo);
    }

    updateFilmButtons();
    const pageObserver = new MutationObserver(updateFilmButtons);
    pageObserver.observe(document.documentElement, {
      childList: true, subtree: true, characterData: true, attributeFilter: ["href"],
    });

    return function unmount() {
      pageObserver.disconnect();
      removeFilmButtons();
    };
  }

  globalThis.CinemaFilmButtons = { mount, placeInOrder, splitTitleYear };
})();
