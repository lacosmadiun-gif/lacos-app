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

    function attempt(bust) {
      return new Promise((resolve, reject) => {
        const script = documentRef.createElement('script');
        // Retry pakai cache-bust unik supaya tidak kena cache negatif CDN/browser dari
        // percobaan gagal (mis. race saat CF Pages mid-deploy) — 1 blip tidak bikin
        // halaman lazy-load rusak permanen sampai reload.
        let src = moduleUrl(path);
        if (bust) src += (src.indexOf('?') === -1 ? '?' : '&') + '_r=' + Date.now();
        script.src = src;
        script.async = false;
        script.onload = () => resolve();
        script.onerror = () => { script.remove(); reject(new Error(`Failed to load frontend module: ${path}`)); };
        documentRef.body.appendChild(script);
      });
    }

    const promise = attempt(false)
      .catch(() => new Promise(r => setTimeout(r, 400)).then(() => attempt(true)))
      .then(
        () => { loadedScripts.add(path); loadingScripts.delete(path); },
        (e) => { loadingScripts.delete(path); throw e; }
      );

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
    const paths = pageModules[page] || [];
    if (!paths.length) return Promise.resolve();
    const t0 = performance.now();
    return loadScripts(paths).then(() => {
      // Group per-page biar console tidak numpuk flat 1 baris per script — DevTools
      // Sources tab tetap nampilin semua <script> individual (itu normal, lazy-load
      // granular), ini cuma bikin log loadnya gampang di-trace pas debug.
      console.groupCollapsed(`%c[module] ${page} %c${paths.length} file, ${Math.round(performance.now() - t0)}ms`, 'color:#22c55e;font-weight:600', 'color:#6b6b76;font-weight:400');
      paths.forEach((p) => console.log(p));
      console.groupEnd();
    });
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

  async function ensureJsPdfWithAutoTable() {
    const cdnLibs = globalScope.APP_CDN_LIBS || {};
    await ensureLib(cdnLibs.JSPDF);
    await ensureLib(cdnLibs.JSPDF_AUTO);
    const jsPDF = globalScope.jspdf && globalScope.jspdf.jsPDF;
    if (!jsPDF) return;
    if (typeof jsPDF.prototype.autoTable !== 'function') {
      if (jsPDF.API && typeof jsPDF.API.autoTable === 'function') {
        // jsPDF v2.x: API methods are copied to instances at construction time but not onto
        // prototype — patching prototype directly ensures post-load instances get autoTable.
        jsPDF.prototype.autoTable = jsPDF.API.autoTable;
      } else {
        // autoTable didn't register at all (likely silent throw in UMD); clear cache and retry.
        loadedLibs.delete(cdnLibs.JSPDF_AUTO);
        loadingLibs.delete(cdnLibs.JSPDF_AUTO);
        await ensureLib(cdnLibs.JSPDF_AUTO);
        if (jsPDF.API && typeof jsPDF.API.autoTable === 'function') {
          jsPDF.prototype.autoTable = jsPDF.API.autoTable;
        }
      }
    }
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
    ensureJsPdfWithAutoTable,
  };

  loadAll().catch((error) => {
    globalScope.__APP_BOOT_ERROR__ = error;
    console.error(error);
  });
})(window, document);
