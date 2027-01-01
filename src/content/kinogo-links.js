(() => {
  const normalize = value => value?.trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");

  async function fetchDocument(message) {
    const response = await globalThis.CinemaPlatform.requestKinogo(message);
    if (!response?.html) throw new Error(response?.error ?? "Пустой ответ MyShows");
    return new DOMParser().parseFromString(response.html, "text/html");
  }

  function button(name, href) {
    const link = document.createElement("a");
    link.setAttribute("aria-label", name);
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.title = `Искать на ${name}`;
    return link;
  }

  async function resolveMyShows({ title, year, series, myshows }) {
    if (!year) return;
    const results = await fetchDocument({ type: "fetch-myshows-search", title });
    const card = series ? "ShowCard" : "MovieCard";
    const matches = [...results.querySelectorAll(`a.${card}`)].filter(link => {
      const names = link.querySelectorAll(`.${card}__title, .${card}__title-original`);
      return [...names].some(node => normalize(node.textContent) === normalize(title))
        && link.querySelector(`.${card}__info-item`)?.textContent.trim() === year;
    });
    if (matches.length !== 1) return;
    const href = matches[0].getAttribute("href");
    if (!(series ? /^\/view\/\d+\/$/ : /^\/movie\/\d+\/$/).test(href)) return;
    myshows.href = new URL(href, "https://myshows.me").href;
    myshows.title = `Открыть «${title}» на MyShows`;
    return href;
  }

  async function resolveLinks({ title, year, series, myshows, kinopoisk }) {
    const href = await resolveMyShows({ title, year, series, myshows });
    if (!href) return;
    const detail = await fetchDocument({ type: "fetch-myshows-detail", href });
    const score = detail.querySelector(".RatingInfo__total")?.textContent.trim();
    if (/^[0-5](?:[.,]\d+)?$/.test(score) && Number(score.replace(",", ".")) <= 5) {
      const value = document.createElement("strong");
      value.textContent = score + "/5";
      const votes = detail.querySelector(".RatingInfo__value-counter")?.textContent.trim();
      if (votes) value.title = "Голосов: " + votes;
      myshows.append(value);
      myshows.setAttribute("aria-label", "MyShows, оценка " + score + " из 5");
    }
    const provider = detail.querySelector('a.RatingProviders__item[href*="kinopoisk.ru/"]');
    for (const link of [provider, ...detail.querySelectorAll("a[href]")]) {
      if (!link) continue;
      const id = link.getAttribute("href").match(/^https?:\/\/(?:www\.)?kinopoisk\.ru\/(?:film|series)\/(\d+)\/?$/)?.[1];
      if (!id) continue;
      kinopoisk.href = `https://www.kinopoisk.ru/${series ? "series" : "film"}/${id}/`;
      kinopoisk.title = `Открыть «${title}» на Кинопоиске`;
      const kpScore = link.querySelector(".RatingProviders__value")?.textContent.trim();
      if (!kinopoisk.querySelector("strong") && /^(?:[1-9](?:[.,]\d+)?|10(?:[.,]0+)?)$/.test(kpScore)) {
        const value = document.createElement("strong");
        value.textContent = kpScore;
        const votes = link.querySelector(".RatingProviders__counter")?.textContent.trim();
        if (votes) value.title = "Голосов: " + votes;
        kinopoisk.append(value);
        kinopoisk.setAttribute("aria-label", "Кинопоиск, оценка " + kpScore);
      }
      break;
    }
  }

  function mount() {
    const videoMetadata = document.querySelector(
      'meta[property="og:type"][content^="video."], [itemtype$="/Movie"], [itemtype$="/TVSeries"]',
    );
    if (!globalThis.CinemaKinogo.FILM_PATH.test(location.pathname) && !videoMetadata) return;
    const heading = document.querySelector("h1");
    if (!heading) return;
    const titles = document.querySelectorAll('meta[property="og:title"]');
    const rawTitle = heading.querySelector("font")?.textContent
      || heading.textContent.trim() || titles[titles.length - 1]?.content || "";
    const title = rawTitle.replace(/\s+смотреть онлайн[\s\S]*$/iu, "")
      .replace(/\s*\(\d{4}[^)]*\)[\s\S]*$/, "")
      .replace(/\s*\(?\d+(?:\s*[-–]\s*\d+)?\s+сезон[\s\S]*$/iu, "").trim();
    if (!title) return;
    const year = document.querySelector('meta[property="video:release_date"]')?.content.match(/\d{4}/)?.[0]
      ?? heading.textContent.match(/\((\d{4})\)/)?.[1]
      ?? document.title.match(/\((\d{4})\)/)?.[1]
      ?? document.body.textContent.match(/Год(?:\s+(?:выпуска|выхода|производства))?\s*:\s*(\d{4})/iu)?.[1];
    const series = /сериал|\d+\s*сезон/iu.test(heading.textContent + " " + document.title)
      || /\/[^/]*serialy\//i.test(location.pathname)
      || !!document.querySelector('[itemtype$="/TVSeries"], meta[property="og:type"][content="video.tv_show"]');
    const query = encodeURIComponent(title);
    const myshows = button("MyShows", `https://myshows.me/search/?q=${query}`);
    const kinopoisk = button("Кинопоиск", `https://www.kinopoisk.ru/index.php?kp_query=${query}`);
    const ratings = document.querySelector(".frates");
    const row = document.createElement("div");
    row.className = "cinema-kinogo-links";
    const replaced = [];
    function addBadge(badge, brand, nativeRating) {
      badge.className = "cinema-badge";
      badge.dataset.brand = brand;
      const score = nativeRating?.querySelector("span")?.textContent.trim();
      if (score && !nativeRating.matches("a, button") && !nativeRating.querySelector("a, button")) {
        const value = document.createElement("strong");
        value.textContent = score;
        value.title = nativeRating.querySelector(".fratekol")?.textContent.trim() || score;
        badge.append(value);
        if (badge === kinopoisk) badge.setAttribute("aria-label", "Кинопоиск, оценка " + score);
        nativeRating.classList.add("cinema-replaced-rating");
        replaced.push(nativeRating);
      }
      row.append(badge);
    }

    addBadge(kinopoisk, "kinopoisk", ratings?.querySelector(":scope > .frate-kp"));
    const imdb = ratings?.querySelector(":scope > .frate-imdb");
    if (imdb?.querySelector("span") && !imdb.matches("a, button") && !imdb.querySelector("a, button")) {
      const badge = document.createElement("span");
      badge.setAttribute("role", "img");
      badge.setAttribute("aria-label", "IMDb " + imdb.textContent.trim());
      addBadge(badge, "imdb", imdb);
    }
    addBadge(myshows, "myshows");
    function placeAbovePlayer() {
      const player = document.querySelector(".fplayer, .hikinogo_section .tabs")
        ?? document.querySelector("#dle-content .player-box, #dle-content #player, article video");
      if (!player) return false;
      player.before(row);
      return true;
    }

    let observer;
    if (!placeAbovePlayer()) {
      if (ratings) ratings.append(row);
      else heading.after(row);
      observer = new MutationObserver(() => {
        if (placeAbovePlayer()) observer.disconnect();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
    if (year) resolveLinks({ title, year, series, myshows, kinopoisk }).catch(error =>
      console.debug("[cinema-helper] Не удалось проверить ссылки MyShows", error));
    return { remove() {
      observer?.disconnect();
      row.remove();
      for (const rating of replaced) rating.classList.remove("cinema-replaced-rating");
    } };
  }

  globalThis.CinemaKinogoLinks = { mount, resolveMyShows };
})();
