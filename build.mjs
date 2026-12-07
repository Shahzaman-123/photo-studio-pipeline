// Build: bundle src/index.js (Hono app) into a single Worker file and
// generate schema.sql / seed.sql from src/seed.js (single source of truth).
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';
import { SCHEMA, SEED, MIGRATIONS } from './src/seed.js';

await build({
  entryPoints: ['src/index.js'],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  outfile: 'dist/worker.js',
  minify: false,
  logLevel: 'info',
});

writeFileSync('dist/schema.sql', SCHEMA.join(';\n') + ';\n');
writeFileSync('dist/seed.sql', SEED.join(';\n') + ';\n');
writeFileSync('dist/migrations.sql', MIGRATIONS.join(';\n') + ';\n');
console.log(`schema.sql: ${SCHEMA.length} statements; seed.sql: ${SEED.length} statements; migrations.sql: ${MIGRATIONS.length} statements`);
