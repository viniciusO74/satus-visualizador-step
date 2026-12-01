// Teste do núcleo: lê a montagem de teste e compara com os valores exatos do kernel (exato.json).
// Uso: npm test
const fs = require('fs'), path = require('path'), assert = require('assert');
globalThis.occtimportjs = require('occt-import-js');
require('../src/core.js');
const exato = JSON.parse(fs.readFileSync(path.join(__dirname, 'exato.json')));
const LIM = { rapida: 3.0, normal: 0.25, alta: 0.06 };   // erro máximo de volume, em %
(async () => {
  for (const q of Object.keys(LIM)) {
    const r = await SATUS_STEP.processar(new Uint8Array(fs.readFileSync(path.join(__dirname, 'teste_montagem.step'))), 'teste.step', q, null, null);
    assert.strictEqual(r.malhas.length, 6, 'número de corpos');
    let pior = 0;
    for (const m of r.malhas) {
      const e = exato[m.nome];
      assert.ok(m.fechado, m.nome + ': malha fechada');
      const ev = Math.abs(m.volume - e.vol) / e.vol * 100, ea = Math.abs(m.area - e.area) / e.area * 100;
      pior = Math.max(pior, ev);
      assert.ok(ev < LIM[q], `${q} ${m.nome}: erro de volume ${ev.toFixed(4)}%`);
      assert.ok(ea < LIM[q], `${q} ${m.nome}: erro de área ${ea.toFixed(4)}%`);
    }
    const chapa = r.malhas.find((m) => m.nome === 'CHAPA_FUROS');
    const circ = chapa.cadeias.filter((c) => c.tipo === 'circulo'), retas = chapa.cadeias.filter((c) => c.tipo === 'reta');
    assert.strictEqual(circ.length, 8, 'círculos dos furos'); assert.strictEqual(retas.length, 12, 'arestas retas');
    circ.forEach((c) => { assert.ok(Math.abs(c.r - 50) < 1e-6, 'raio do furo'); assert.ok(Math.abs(c.len - 2 * Math.PI * 50) < 1e-6, 'comprimento do círculo'); });
    assert.deepStrictEqual(retas.map((c) => Math.round(c.len)).sort((a, b) => a - b), [6, 6, 6, 6, 1000, 1000, 1000, 1000, 2000, 2000, 2000, 2000]);
    console.log(`ok  ${q.padEnd(7)} erro máximo de volume ${pior.toFixed(4)}%  (${r.malhas.reduce((s, m) => s + m.nTri, 0)} triângulos)`);
  }
  // materiais e densidades gravados no STEP
  const rm = await SATUS_STEP.processar(new Uint8Array(fs.readFileSync(path.join(__dirname, 'teste_materiais.step'))), 'materiais.step', 'normal', null, null);
  const dens = Object.fromEntries(rm.malhas.map((m) => [m.nome, m.mat ? Math.round(m.mat.dens) : null]));
  assert.deepStrictEqual(dens, { PECA_ACO: 7850, PECA_ALU: 2700, PECA_SEM: null }, 'densidades importadas');
  assert.strictEqual(rm.malhas.find((m) => m.nome === 'PECA_ACO').mat.nome, 'Steel, Mild');
  // estilo 'density of part' com unidade derivada (kg/mm3 e lb/in3) e sem unidade (deduzida)
  const txt = fs.readFileSync(path.join(__dirname, 'materiais_estilos.stp'));
  const lm = SATUS_STEP.lerMateriais(new Uint8Array(txt));
  assert.ok(Math.abs(lm.porNome.get('P-001').dens - 7850) < 0.01 && lm.porNome.get('P-001').nome === 'Steel, Carbon');
  assert.ok(Math.abs(lm.porNome.get('P-002').dens - 2712.63) < 0.01 && lm.porNome.has("Tampa 'A'"));
  assert.ok(lm.porNome.get('P-003').deduzida && Math.round(lm.porNome.get('P-003').dens) === 2710);
  console.log('ok  materiais: densidades por peça, unidades SI, polegada-libra e dedução');
})().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
