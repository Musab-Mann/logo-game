// Test tooling only: lets Node run the TypeScript sources with extensionless imports (the same way Next.js resolves them).
import { register } from 'node:module';
register('./resolve-ts.mjs', import.meta.url);
