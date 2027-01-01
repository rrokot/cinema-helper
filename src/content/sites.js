(() => {
  const { mount, placeInOrder, splitTitleYear } = globalThis.CinemaFilmButtons;

  const SITES = [
    {
      id: "kinopoisk",
      hosts: ["kinopoisk.ru"],
      showFilmButtons(context) {
        return mount(context, {
          readFilmPage() {
            const [, kind, kinopoiskId] = location.pathname.match(/^\/(film|series)\/(\d+)/) ?? [];
            if (!kinopoiskId) return null;
            const { title, year } = splitTitleYear(document.querySelector("h1")?.textContent ?? "");
            return { pageKey: `${kind}/${kinopoiskId}`, kinopoiskId, title, year, kind };
          },

          placeFilmButtons(buttons) {
            const watchlistButtonRow = document.querySelector('[class*="styles_buttonsContainer"]');
            const heading = document.querySelector("h1");
            if (!watchlistButtonRow && !heading) return;
            for (const button of buttons) {
              button.dataset.place = watchlistButtonRow ? "buttons" : "title";
            }
            placeInOrder(buttons, watchlistButtonRow ? { appendTo: watchlistButtonRow } : { insertAfter: heading });
          },
        });
      },
    },
    {
      id: "myshows",
      hosts: ["myshows.me"],
      showFilmButtons(context) {
        const filmButtonRow = document.createElement("div");
        filmButtonRow.className = "cinema-myshows-buttons";

        const unmount = mount(context, {
          readFilmPage() {
            const route = /^\/(view|movie)\/(\d+)(?:\/|$)/;
            const [, pageType, myShowsId] = location.pathname.match(route) ?? [];
            if (!myShowsId) return null;
            const pageKey = `${pageType}/${myShowsId}`;
            const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute("href");
            if (canonical) {
              const canonicalRoute = new URL(canonical, "https://myshows.me").pathname.match(route);
              if (!canonicalRoute || canonicalRoute[1] !== pageType || canonicalRoute[2] !== myShowsId) return null;
            }

            const heading = document.querySelector("h1.title__main-text, h1");
            const { title, year: headingYear } = splitTitleYear(heading?.textContent ?? "");
            const kinopoiskLink = document.querySelector(
              'a[href*="kinopoisk.ru/film/"], a[href*="kinopoisk.ru/series/"]',
            );
            const kinopoiskId = kinopoiskLink?.href.match(/kinopoisk\.ru\/(?:film|series)\/(\d+)/)?.[1] ?? null;

            return {
              pageKey,
              kinopoiskId,
              title,
              kind: pageType === "view" ? "series" : "film",
              originalTitle: document.querySelector(".ShowDetails-original")?.textContent.trim(),
              year: headingYear ?? document.title.match(/\((\d{4})\)/)?.[1],
            };
          },

          placeFilmButtons(buttons) {
            const ratingsRow = document.querySelector(".RatingInfo");
            const titleBlock = document.querySelector(".ShowDetails-title, .title__primary");
            const insertAfter = ratingsRow ?? titleBlock;
            if (!insertAfter) return;
            filmButtonRow.dataset.place = ratingsRow ? "ratings" : "title";
            placeInOrder([filmButtonRow], { insertAfter });
            placeInOrder(buttons, { appendTo: filmButtonRow });
          },
        });

        return () => {
          unmount();
          filmButtonRow.remove();
        };
      },
    },
  ];

  function findSite(hostname) {
    return SITES.find((site) =>
      site.hosts.some((host) => hostname === host || hostname.endsWith(`.${host}`)),
    );
  }

  globalThis.CinemaSites = { findSite };
})();
