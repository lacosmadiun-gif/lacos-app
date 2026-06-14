(function attachModuleLoader(globalScope, documentRef) {
  const currentScript = documentRef.currentScript;
  const moduleBaseUrl = currentScript ? new URL('./', currentScript.src) : new URL('./modules/', documentRef.baseURI);
  const scripts = globalScope.APP_MODULE_SCRIPTS || [];

  function loadScript(path) {
    return new Promise((resolve, reject) => {
      const script = documentRef.createElement('script');
      script.src = new URL(path, moduleBaseUrl).href;
      script.async = false;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Failed to load frontend module: ${path}`));
      documentRef.body.appendChild(script);
    });
  }

  async function loadAll() {
    for (const path of scripts) {
      await loadScript(path);
    }
  }

  globalScope.AppModuleLoader = {
    scripts,
    loadAll,
  };

  loadAll().catch((error) => {
    globalScope.__APP_BOOT_ERROR__ = error;
    console.error(error);
  });
})(window, document);
