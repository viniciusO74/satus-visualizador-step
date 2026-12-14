// Teste de ponta a ponta: abre o HTML gerado, carrega a montagem de teste e mede com cliques reais.
// Opcional (não roda no build): npm i -D playwright && node test/e2e.mjs
// Variáveis: PLAYWRIGHT (caminho do módulo) e CHROME (executável do navegador), se necessário.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const aqui = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const b = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const logs = []; p.on('console', m => { if (m.type() === 'error') logs.push('ERR: ' + m.text()); }); p.on('pageerror', e => logs.push('PAGEERROR: ' + e.message));
await p.goto(pathToFileURL(path.join(aqui, '../dist/SATUS_Visualizador_STEP.html')).href);
await p.setInputFiles('#arq', path.join(aqui, 'teste_montagem.step'));
await p.waitForFunction(() => window.SATUS_VISOR && window.SATUS_VISOR.E.completo, null, { timeout: 120000 });   // abertura escalonada: espera as medidas
await p.waitForTimeout(700);
const tela = async (a, para, px = 3) => p.evaluate(([a, para, px]) => {
  const V = window.SATUS_VISOR, r = document.querySelector('#tela canvas').getBoundingClientRect();
  const mk = (q) => { const v = V.E.corpos[0].caixa.min.clone().set(q[0], q[1], q[2]); return V.paraTela(v); };
  const A = mk(a); let x = A.x, y = A.y;
  if (para) { const B = mk(para); const d = Math.hypot(B.x - A.x, B.y - A.y) || 1; x += (B.x - A.x) / d * px; y += (B.y - A.y) / d * px; }
  return { x: r.left + x, y: r.top + y };
}, [a, para, px]);
const clique = async (a, para, px) => { const s = await tela(a, para, px); await p.mouse.move(s.x, s.y); await p.waitForTimeout(150); const dica = await p.textContent('#dica'); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(150); return dica; };
const med = async () => (await p.innerText('#medicao')).split('\n').slice(1).join(' | ');
const modo = async (m) => { await p.click(`#modos button[data-modo="${m}"]`); };
const isolar = async (nomes) => {
  await p.click('#bt-mostrar'); await modo('corpo'); await p.keyboard.press('Escape');
  for (const n of nomes) await p.locator('#arvore .folha .nm', { hasText: n }).first().click();
  if (nomes.includes('BLOCO')) await p.locator('#arvore .folha .nm', { hasText: 'BLOCO' }).nth(1).click();
  await p.click('#bt-isolar'); await p.click('#vistas button[data-vista="iso"]'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
};

console.log('=== CHAPA isolada');
await isolar(['CHAPA_FUROS']);
await modo('distancia');
console.log(await clique([350, 300, 6], [400, 300, 6], 4), '->', await clique([1750, 300, 6], [1800, 300, 6], 4), '(esperado 1400)');
console.log(await clique([2000, 1000, 0], [1990, 990, 0], 0), '->', await clique([1000, 500, 6]), '(esperado 6, espessura)');
console.log(await clique([0, 0, 6], [10, 10, 6], 3), '->', await clique([2000, 1000, 6], [1990, 990, 6], 3), '(esperado 2236,07)');
console.log(await clique([1000, 0, 6], [1000, 10, 6], 3), '(ponto médio?)'); await p.keyboard.press('Escape');
console.log('DIST:', await med());
await p.screenshot({ path: path.join(aqui, 's2_dist.png') });
await modo('aresta');
console.log(await clique([350, 300, 6], [400, 300, 6], 4), '|', await clique([1000, 1000, 6], [1000, 990, 6], 4), '|', await clique([2000, 500, 6], [1990, 500, 6], 4));
console.log('ARESTA:', await med());
await modo('area');
console.log(await clique([1000, 500, 6]), '(esperado 1,9686 m²)', '|', await clique([2000, 500, 3]), '(esperado 6000 mm²)');
console.log('AREA:', await med());
await p.screenshot({ path: path.join(aqui, 's3_area.png') });
console.log('=== BLOCOS isolados');
await isolar(['BLOCO']);
await modo('distancia');
console.log(await clique([4050, 200, 25]), '->', await clique([4050, 700, 25]), '(esperado 500, faces paralelas)');
console.log(await clique([4050, 200, 25]), '->', await clique([4100, 600, 25]), '(faces não paralelas)');
console.log('DIST:', await med());
await modo('angulo');
console.log(await clique([4050, 200, 50], [4050, 190, 50], 3), '->', await clique([4100, 100, 50], [4090, 100, 50], 3), '(90)');
console.log(await clique([4050, 200, 50], [4050, 190, 50], 3), '->', await clique([4050, 200, 25]), '(aresta x face: 0)');
console.log(await clique([4050, 200, 25]), '->', await clique([4100, 100, 25]), '(faces: 90)');
console.log('ANG:', await med());
await p.screenshot({ path: path.join(aqui, 's6_ang.png') });
console.log('=== CONE + ESFERA');
await isolar(['CONE', 'ESFERA_R200']);
await modo('aresta'); console.log('topo do cone:', await clique([3100, 1000, 500], [3090, 1000, 500], 3)); console.log('ARESTA:', await med());
await modo('corpo'); await clique([3000, 0, 400], [3000, 0, 300], 0); console.log('esfera:', (await p.innerText('#props')).replace(/\n/g, ' | '));
await p.click('#bt-mostrar'); await p.keyboard.press('Escape');
await p.click('#bt-tema'); await p.click('#bt-persp'); await p.click('#vistas button[data-vista="iso"]'); await p.waitForTimeout(400);
await modo('corpo'); await p.locator('#arvore .lin-arv .nm', { hasText: 'SUBCONJUNTO_A' }).click(); await p.waitForTimeout(300);
console.log('subconjunto:', (await p.innerText('#props')).split('\n').slice(0, 3).join(' | '));
await p.screenshot({ path: path.join(aqui, 's4_escuro.png') });
await p.click('#bt-sobre'); await p.waitForTimeout(200); await p.screenshot({ path: path.join(aqui, 's5_sobre.png') });
console.log(logs.join('\n') || 'sem erros no console');
await b.close();
