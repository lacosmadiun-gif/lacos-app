// Loader hook untuk scripts/gen-erp-fixtures.mjs.
// Resolve hook: worker TS sources import siblings as './x.js' while the file on
// disk is './x.ts'. Fall back to .ts only when the .js file does not exist.
export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (e) {
    if (e && e.code === 'ERR_MODULE_NOT_FOUND' && specifier.endsWith('.js')) {
      return next(specifier.slice(0, -3) + '.ts', context);
    }
    throw e;
  }
}
