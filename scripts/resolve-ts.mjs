export async function resolve(specifier, context, nextResolve) {
  try { return await nextResolve(specifier, context); }
  catch (e) {
    if (e.code === 'ERR_MODULE_NOT_FOUND' && /^\.{1,2}\//.test(specifier)) {
      for (const s of ['.ts', '.tsx', '/index.ts']) { try { return await nextResolve(specifier + s, context); } catch { /* next */ } }
    }
    throw e;
  }
}
