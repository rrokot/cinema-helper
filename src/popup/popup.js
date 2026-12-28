(async () => {
  const api = globalThis.browser ?? globalThis.chrome;
  const { load, save } = globalThis.CinemaSettings;
  document.getElementById("version").textContent = `Версия ${api.runtime.getManifest().version}`;

  const enabledCheckbox = document.getElementById("enabled");
  enabledCheckbox.checked = (await load()).enabled;
  enabledCheckbox.addEventListener("change", () => save({ enabled: enabledCheckbox.checked }));
})();
