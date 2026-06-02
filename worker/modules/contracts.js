export function validateDeps(name, deps, requiredKeys) {
  const missing = (requiredKeys || []).filter((k) => typeof deps?.[k] !== 'function' && deps?.[k] === undefined);
  if (missing.length) {
    throw new Error(`[worker-hardening] ${name} missing dependencies: ${missing.join(', ')}`);
  }
}

