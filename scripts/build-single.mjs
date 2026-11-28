// Builds the game into one self-contained HTML file (dist/crossfire-yard.html)
// that runs by just opening it in a browser, no server or npm needed.
import { build } from 'vite';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

await build({ base: './', logLevel: 'warn' });

const assets = readdirSync('dist/assets');
const js = readFileSync(`dist/assets/${assets.find((f) => f.endsWith('.js'))}`, 'utf8').replaceAll('</script', '<\\/script');
const css = readFileSync(`dist/assets/${assets.find((f) => f.endsWith('.css'))}`, 'utf8');
let html = readFileSync('dist/index.html', 'utf8');
html = html
  .replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/, '')
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`)
  .replace('</body>', () => `<script type="module">${js}</script>\n</body>`);
writeFileSync('dist/crossfire-yard.html', html);
console.log('Wrote dist/crossfire-yard.html');
