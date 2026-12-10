// Gera dist/SATUS_Visualizador_STEP.html (arquivo único, sem dependências externas).
// Uso: npm install && node build.mjs
import { build, transform } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.dirname(fileURLToPath(import.meta.url));
const ler = (p) => fs.readFileSync(path.join(raiz, p));
const b64 = (buf) => Buffer.from(buf).toString('base64');

const app = await build({ entryPoints: [path.join(raiz, 'src/app.js')], bundle: true, format: 'iife', minify: true, write: false, target: 'es2020', legalComments: 'none' });
const appJs = app.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const core = (await transform(ler('src/core.js').toString('utf8'), { minify: true, target: 'es2019' })).code;

function logo(arq, classe) {
  let s = ler(arq).toString('utf8').replace(/<\?xml[^>]*\?>/, '').trim();
  s = s.replace(/<svg ([^>]*)>/, (m, at) => {
    at = at.replace(/\s(width|height)="[^"]*"/g, '').replace(/^(width|height)="[^"]*"\s*/, '').replace(/\sxmlns:c2pa="[^"]*"/, '');
    return `<svg class="${classe}" role="img" aria-label="SATUS Engenharia e Equipamentos" ${at}>`;
  });
  return s;
}
const mapa = {
  FAVICON: ler('assets/favicon.txt').toString('utf8').trim(),
  FONT500: b64(ler('assets/figtree-500.woff2')),
  FONT700: b64(ler('assets/figtree-700.woff2')),
  LOGO_CLARA: logo('assets/horizontal-colorida-sem-tagline.svg', 'logo-cla'),
  LOGO_ESCURA: logo('assets/horizontal-negativa-sem-tagline.svg', 'logo-esc'),
  B64_OCCT: b64(ler('node_modules/occt-import-js/dist/occt-import-js.js')),
  B64_CORE: b64(Buffer.from(core, 'utf8')),
  B64_WASM: b64(ler('node_modules/occt-import-js/dist/occt-import-js.wasm')),
  APP_JS: appJs
};
let html = ler('src/template.html').toString('utf8');
html = html.replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, k) => { if (!(k in mapa)) throw new Error('Marcador sem valor: ' + k); return mapa[k]; });
fs.mkdirSync(path.join(raiz, 'dist'), { recursive: true });
const saida = path.join(raiz, 'dist/SATUS_Visualizador_STEP.html');
fs.writeFileSync(saida, html);
console.log('Gerado:', saida, (fs.statSync(saida).size / 1048576).toFixed(1) + ' MB');
