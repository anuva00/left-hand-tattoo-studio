// Packs the studio into one HTML file that opens with a double-click, with no server and no internet.
//   npm install   then   node build.mjs   ->  "Left Hand Tattoo Studio.html"
import { build } from 'esbuild';
import fs from 'fs';
const b64 = (f, m) => `data:${m};base64,` + fs.readFileSync(f).toString('base64');
const js = (await build({ entryPoints: ['js/app.js'], bundle: true, format: 'iife', write: false, minify: true, target: 'es2022', charset: 'utf8' })).outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const font = b64('node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2', 'font/woff2');
const css = `@font-face{font-family:Archivo;src:url(${font}) format("woff2");font-weight:100 900;font-stretch:62% 125%}\n` + fs.readFileSync('css/app.css', 'utf8');
const files = { 'hand.json': b64('assets/hand.json', 'application/json') };
for (const n of ['albedo', 'relief', 'masks', 'zones']) files[n + '.jpg'] = b64(`assets/${n}.jpg`, 'image/jpeg');
const html = fs.readFileSync('index.html', 'utf8')
  .replace(/<link rel="(preconnect|stylesheet)"[^>]*>\n/g, '').replace(/<script type="importmap">.*?<\/script>\n/s, () => `<style>${css}</style>\n`)
  .replace('<script type="module" src="js/app.js"></script>', () => `<script>globalThis.__assets=${JSON.stringify(files)}</script>\n<script>${js}</script>`);
fs.writeFileSync('Left Hand Tattoo Studio.html', html); console.log((html.length / 1e6).toFixed(1) + ' MB');
