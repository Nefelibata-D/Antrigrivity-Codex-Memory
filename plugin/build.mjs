import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(__dirname, 'src');

const [bundled, cssMin] = await Promise.all([
  esbuild.build({
    entryPoints: [path.join(SRC_DIR, 'app.js')],
    bundle: true,
    format: 'iife',
    minify: true,
    write: false,
    target: ['es2022']
  }),
  esbuild.transform(fs.readFileSync(path.join(SRC_DIR, 'styles.css'), 'utf8'), {
    loader: 'css',
    minify: true
  })
]);

const template = fs.readFileSync(path.join(SRC_DIR, 'template.html'), 'utf8');
const html = template
  .replace('/*__STYLES__*/', () => cssMin.code.trim())
  .replace('/*__SCRIPT__*/', () => bundled.outputFiles[0].text);

const distDir = path.join(__dirname, 'dist');
fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(path.join(distDir, 'dashboard.html'), html, 'utf8');
console.log(`Built dist/dashboard.html (${Buffer.byteLength(html, 'utf8')} bytes)`);
