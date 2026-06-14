(function attachModuleLoader(globalScope, documentRef) {
  const currentScript = documentRef.currentScript;
  const moduleBaseUrl = currentScript ? new URL('./', currentScript.src) : new URL('./modules/', documentRef.baseURI);
  const assetVersion = globalScope.APP_MODULE_VERSION || '';
  const scripts = globalScope.APP_MODULE_SCRIPTS || [];
  const pageModules = globalScope.APP_PAGE_MODULES || {};
  const loadedScripts = new Set();
  const loadingScripts = new Map();

  function moduleUrl(path) {
    const url = new URL(path, moduleBaseUrl);
    if (assetVersion) url.searchParams.set('v', assetVersion);
    return url.href;
  }

  function preloadScripts(paths) {
    for (const path of paths) {
      const link = documentRef.createElement('link');
      link.rel = 'preload';
      link.as = 'script';
      link.href = moduleUrl(path);
      documentRef.head.appendChild(link);
    }
  }

  function loadScript(path) {
    if (loadedScripts.has(path)) return Promise.resolve();
    if (loadingScripts.has(path)) return loadingScripts.get(path);

    const promise = new Promise((resolve, reject) => {
      const script = documentRef.createElement('script');
      script.src = moduleUrl(path);
      script.async = false;
      script.onload = () => {
        loadedScripts.add(path);
        loadingScripts.delete(path);
        resolve();
      };
      script.onerror = () => {
        loadingScripts.delete(path);
        reject(new Error(`Failed to load frontend module: ${path}`));
      };
      documentRef.body.appendChild(script);
    }).then(() => undefined);

    loadingScripts.set(path, promise);
    return promise;
  }

  async function loadScripts(paths) {
    for (const path of paths) {
      await loadScript(path);
    }
  }

  async function loadAll() {
    preloadScripts(scripts);
    await loadScripts(scripts);
  }

  function ensurePageModules(page) {
    return loadScripts(pageModules[page] || []);
  }

  globalScope.AppModuleLoader = {
    scripts,
    pageModules,
    loadAll,
    ensurePageModules,
  };

  loadAll().catch((error) => {
    globalScope.__APP_BOOT_ERROR__ = error;
    console.error(error);
  });
})(window, document);
