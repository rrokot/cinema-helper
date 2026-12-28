(() => {
  const { settingsStorage } = globalThis.CinemaPlatform;

  const DEFAULTS = { enabled: true };

  function load() {
    return settingsStorage.get(DEFAULTS);
  }

  function save(patch) {
    return settingsStorage.set(patch);
  }

  function onChange(callback) {
    settingsStorage.subscribe(Object.keys(DEFAULTS), () => load().then(callback));
  }

  globalThis.CinemaSettings = { load, save, onChange };
})();
