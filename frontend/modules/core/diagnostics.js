(function attachDiagnostics(globalScope) {
  function warnMismatch(kind, details) {
    console.warn('[ui-hardening]', kind, details || '');
  }

  globalScope.AppDiagnostics = {
    ...(globalScope.AppDiagnostics || {}),
    warnMismatch,
  };
})(window);

