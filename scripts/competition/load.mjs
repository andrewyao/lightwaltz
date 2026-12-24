import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Resolve the same extensionless TypeScript imports and PLY URLs as Vite.
registerHooks({
  resolve(id, ctx, next) {
    if (id.startsWith('.') && ctx.parentURL?.includes('/src/') && !id.includes('?') && !id.endsWith('.ts')) id += '.ts';
    return next(id, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith('.ply?url')) return next(url, ctx);
    const data = readFileSync(fileURLToPath(url)).toString('base64');
    return {format:'module', shortCircuit:true, source:"export default 'data:application/octet-stream;base64," + data + "'"};
  },
});
