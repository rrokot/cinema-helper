(async () => {
  const { load, onChange } = globalThis.CinemaSettings;
  if (globalThis.CinemaKinogo.isMirrorHost(location.hostname)) {
    let row;
    const applySelection = ({ enabled }) => {
      document.documentElement.classList.toggle("cinema-helper-select-text", enabled);
      if (enabled) row ??= globalThis.CinemaKinogoLinks.mount();
      else {
        row?.remove();
        row = null;
      }
    };
    applySelection(await load());
    onChange(applySelection);
    return;
  }
  const site = globalThis.CinemaSites.findSite(location.hostname);
  if (!site) return;

  const ROOT_CLASS = "cinema-helper";
  const log = (...args) => console.debug(`[cinema-helper:${site.id}]`, ...args);

  let hideFilmButtons = null;

  function applySettings({ enabled }) {
    document.documentElement.classList.toggle(ROOT_CLASS, enabled);
    if (enabled) {
      hideFilmButtons ??= site.showFilmButtons({ site, log });
    } else {
      hideFilmButtons?.();
      hideFilmButtons = null;
    }
  }

  applySettings(await load());
  onChange(applySettings);
})();
