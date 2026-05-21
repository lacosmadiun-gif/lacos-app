export function validateDeps(name, deps, requiredKeys) {
  const missing = (requiredKeys || []).filter((k) => typeof deps?.[k] !== 'function' && deps?.[k] === undefined);
  // #region agent log
  fetch('http://127.0.0.1:7416/ingest/14b92080-7973-41db-8583-57a7c4953bac',{method:'POST',headers:{'Content-Type':'application/json','X-Debug-Session-Id':'e00e86'},body:JSON.stringify({sessionId:'e00e86',runId:'run1',hypothesisId:'H5',location:'worker/modules/contracts.js:validateDeps',message:'worker dependency validation',data:{name,missing},timestamp:Date.now()})}).catch(()=>{});
  // #endregion
  if (missing.length) {
    throw new Error(`[worker-hardening] ${name} missing dependencies: ${missing.join(', ')}`);
  }
}

