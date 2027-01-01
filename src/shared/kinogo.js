(() => {
  const PRIMARY_ORIGIN = "https://kinogo.media";
  const FALLBACK_ORIGIN = "https://kinogo.online";
  const ORIGINS = [PRIMARY_ORIGIN, FALLBACK_ORIGIN];
  const FILM_PATH = /\/\d+[^/]*\.html$/;
  const MAX_SEARCH_PAGE = 10;
  const MAX_SEARCH_TITLE_LENGTH = 200;
  const MAX_RESPONSE_LENGTH = 2_000_000;
  const REQUEST_TIMEOUT_MS = 12_000;

  function parseAllowedUrl(href, base) {
    if (!href) return null;
    try {
      const url = new URL(href, base);
      if (url.protocol !== "https:" || !ORIGINS.includes(url.origin) || url.username || url.password) return null;
      return url;
    } catch {
      return null;
    }
  }

  function buildRequestUrl({ type, title, page, href, origin }) {
    if (type === "fetch-myshows-search") {
      if (typeof title !== "string" || !title.trim() || title.length > MAX_SEARCH_TITLE_LENGTH) return null;
      const url = new URL("https://myshows.me/search/");
      url.searchParams.set("q", title);
      return url;
    }
    if (type === "fetch-myshows-detail") {
      return typeof href === "string" && /^\/(?:view|movie)\/\d+\/$/.test(href)
        ? new URL(href, "https://myshows.me") : null;
    }
    if (type === "fetch-kinogo-film") {
      const filmUrl = parseAllowedUrl(href);
      if (!filmUrl || !FILM_PATH.test(filmUrl.pathname)) return null;
      filmUrl.search = "";
      filmUrl.hash = "";
      return filmUrl;
    }
    if (type !== "fetch-kinogo-search") return null;

    if (!ORIGINS.includes(origin)) return null;
    if (typeof title !== "string" || !title.trim() || title.length > MAX_SEARCH_TITLE_LENGTH) return null;
    if (!Number.isInteger(page) || page < 1 || page > MAX_SEARCH_PAGE) return null;
    const url = new URL(origin);
    url.pathname = `/search/${encodeURIComponent(title)}` + (page > 1 ? `/page/${page}` : "");
    return url;
  }

  globalThis.CinemaKinogo = {
    isMirrorHost: hostname => /(?:^|\.)kinogo[a-z0-9-]*\.[a-z0-9.-]+$/i.test(hostname),
    PRIMARY_ORIGIN,
    FALLBACK_ORIGIN,
    FILM_PATH,
    MAX_SEARCH_PAGE,
    MAX_RESPONSE_LENGTH,
    REQUEST_TIMEOUT_MS,
    parseAllowedUrl,
    buildRequestUrl,
  };
})();
