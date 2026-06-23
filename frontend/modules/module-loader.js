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
    await Promise.all(paths.map(path => loadScript(path)));
  }

  async function loadAll() {
    await loadScripts(scripts);
  }

  function ensurePageModules(page) {
    return loadScripts(pageModules[page] || []);
  }

  const loadedLibs = new Set();
  const loadingLibs = new Map();

  function ensureLib(url) {
    if (loadedLibs.has(url)) return Promise.resolve();
    if (loadingLibs.has(url)) return loadingLibs.get(url);
    const p = new Promise((res, rej) => {
      const s = documentRef.createElement('script');
      s.src = url;
      s.onload = () => { loadedLibs.add(url); loadingLibs.delete(url); res(); };
      s.onerror = () => { loadingLibs.delete(url); rej(new Error('Failed to load: ' + url)); };
      documentRef.head.appendChild(s);
    });
    loadingLibs.set(url, p);
    return p;
  }

  function ensureCss(url) {
    if (loadedLibs.has(url)) return Promise.resolve();
    if (loadingLibs.has(url)) return loadingLibs.get(url);
    const p = new Promise((res) => {
      const l = documentRef.createElement('link');
      l.rel = 'stylesheet'; l.href = url;
      l.onload = () => { loadedLibs.add(url); loadingLibs.delete(url); res(); };
      l.onerror = () => { loadingLibs.delete(url); res(); };
      documentRef.head.appendChild(l);
    });
    loadingLibs.set(url, p);
    return p;
  }

  globalScope.AppModuleLoader = {
    scripts,
    pageModules,
    loadAll,
    ensurePageModules,
    ensureLib,
    ensureCss,
  };

  loadAll().catch((error) => {
    globalScope.__APP_BOOT_ERROR__ = error;
    console.error(error);
  });
})(window, document);
