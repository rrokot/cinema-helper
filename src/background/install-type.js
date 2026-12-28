(() => {
  const api = globalThis.browser ?? globalThis.chrome;

  async function isDevelopmentInstall() {
    const { installType } = await api.management.getSelf();
    return installType === "development";
  }

  globalThis.CinemaInstallType = { isDevelopmentInstall };
})();
