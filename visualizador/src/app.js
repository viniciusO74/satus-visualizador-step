/* SATUS Visualizador STEP - interface e visor 3D */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast, computeBatchedBoundsTree, disposeBatchedBoundsTree } from 'three-mesh-bvh';

THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;
THREE.BatchedMesh.prototype.computeBoundsTree = computeBatchedBoundsTree;
THREE.BatchedMesh.prototype.disposeBoundsTree = disposeBatchedBoundsTree;
THREE.BatchedMesh.prototype.raycast = acceleratedRaycast;

const APP = { nome: 'Visualizador STEP', versao: '1.7.1', data: '16/12/2026' };

/* níveis de precisão da malha; "auto" escolhe pelo tamanho do arquivo */
const NIVEIS = ['muito_leve', 'leve', 'normal', 'alta'];
const NOME_NIVEL = { alta: 'Alta', normal: 'Normal', leve: 'Leve', muito_leve: 'Muito leve' };
const ERRO_NIVEL_NAVEGADOR = { leve: '2,7%', muito_leve: '7,3%' };   // erro máximo de volume medido nas peças de teste (leitura no navegador)
function nivelAuto(bytes) { const mb = bytes / 1048576; return mb <= 30 ? 'normal' : mb <= 150 ? 'leve' : 'muito_leve'; }
function nivelPreferido(v) { return v === 'rapida' ? 'leve' : (v === 'auto' || NOME_NIVEL[v]) ? v : 'auto'; }
const $ = (id) => document.getElementById(id);
const V3 = THREE.Vector3;

/* ---------------- preferências (por navegador) ---------------- */
const prefs = {
  ler(k, pad) { try { const v = localStorage.getItem('satus-step-' + k); return v === null ? pad : v; } catch (e) { return pad; } },
  gravar(k, v) { try { localStorage.setItem('satus-step-' + k, String(v)); } catch (e) { /* sem armazenamento: segue em memória */ } }
};

/* ---------------- formatação ---------------- */
const nf = (v, d = 2) => { if (!isFinite(v)) return '–'; if (Math.abs(v) < 0.5 * Math.pow(10, -d)) v = 0; return v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }); };
const fMM = (v) => nf(v, 2) + ' mm';
function fVol(mm3) {
  if (mm3 >= 1e8) return nf(mm3 / 1e9, 4) + ' m³';
  if (mm3 >= 1e5) return nf(mm3 / 1e6, 3) + ' dm³';
  return nf(mm3 / 1e3, 3) + ' cm³';
}
function fArea(mm2) { return mm2 >= 1e5 ? nf(mm2 / 1e6, 4) + ' m²' : nf(mm2, 2) + ' mm²'; }
function fPeso(kg) { if (kg >= 1000) return nf(kg, 1) + ' kg (' + nf(kg / 1000, 3) + ' t)'; if (kg < 1) return nf(kg * 1000, 1) + ' g'; return nf(kg, kg < 10 ? 3 : 2) + ' kg'; }
const fAng = (rad) => nf(rad * 180 / Math.PI, 2) + '°';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function lerNumero(txt) { const v = parseFloat(String(txt).trim().replace(/\./g, '').replace(',', '.')); return isFinite(v) ? v : NaN; }

/* ---------------- estado ---------------- */
const E = {
  corpos: [], raiz: null, arquivo: null, qualidade: nivelPreferido(prefs.ler('qualidade', 'auto')), nivel: 'normal',
  modo: 'corpo', vertical: prefs.ler('vertical', 'Y'), persp: false, arestas: true, transp: false,
  dens: lerNumero(prefs.ler('dens', '7850')) || 7850,
  selArestas: [], selFaces: [], medDist: [], medAng: [], pend: null, hover: null,
  centro: new V3(), raio: 1000, carregando: false,
  lateral: prefs.ler('lateral', '1') !== '0', painel: prefs.ler('painel', '1') !== '0',
  usarMat: prefs.ler('usarmat', '1') !== '0', materiais: null,
  // abertura escalonada: o modelo aparece primeiro; arestas e medidas (fase 2) e medidas exatas do conversor chegam depois
  fase2: false, aguardaExato: false, completo: false, tAberto: 0, tCompleto: 0
};
/* peso, volume e área ainda em cálculo (modelo já na tela) */
function medindo() { return E.corpos.length > 0 && (!E.fase2 || E.aguardaExato); }

/* ---------------- cena ---------------- */
const tela = $('tela');
// high-performance: em notebooks com duas placas, pede a dedicada
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.autoClear = false;
tela.insertBefore(renderer.domElement, tela.firstChild);
const cena = new THREE.Scene();
const grupoCorpos = new THREE.Group(), grupoMed = new THREE.Group(), grupoHover = new THREE.Group();
cena.add(grupoCorpos, grupoMed, grupoHover);
cena.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 1.15));
const luz = new THREE.DirectionalLight(0xffffff, 1.9);
cena.add(luz, luz.target);
const camO = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e6, 1e6);
const camP = new THREE.PerspectiveCamera(32, 1, 1, 1e7);
let cam = camO, ctrl = null;
const raycaster = new THREE.Raycaster();
raycaster.firstHitOnly = true;

const CORES = { claro: {}, escuro: {} };
function corTema() {
  const esc2 = document.documentElement.dataset.tema === 'escuro';
  return {
    fundo: esc2 ? 0x232121 : 0xF4F5F2, aresta: esc2 ? 0x0E0D0D : 0x231F20, opAresta: esc2 ? 0.9 : 0.55,
    realce: esc2 ? 0xA9C18A : 0x6F8259, hover: esc2 ? 0xD5E6BF : 0xA9C18A, medida: esc2 ? 0xFFFFFF : 0x231F20
  };
}
const matAresta = new THREE.LineBasicMaterial({ color: 0x231F20, transparent: true, opacity: 0.55 });
const matsLinha = [];
function matLinha(cor, larg) {
  const m = new LineMaterial({ color: cor, linewidth: larg, depthTest: false, transparent: true });
  m.resolution.set(tela.clientWidth || 1, tela.clientHeight || 1);
  matsLinha.push(m); return m;
}
const matFaceSel = new THREE.MeshBasicMaterial({ color: 0x6F8259, transparent: true, opacity: 0.75, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
const matFaceHover = new THREE.MeshBasicMaterial({ color: 0xA9C18A, transparent: true, opacity: 0.55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, depthWrite: false });
let matLinhaSel, matLinhaHover, matLinhaMed;

/* triedro de eixos */
const cenaEixos = new THREE.Scene(), camEixos = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, 0.1, 20);
function rotuloEixo(txt, cor) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); g.font = '700 44px Figtree, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = cor; g.fillText(txt, 32, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false })); s.scale.set(0.5, 0.5, 1); return s;
}
[['X', '#C0392B', [1, 0, 0]], ['Y', '#2E8B3D', [0, 1, 0]], ['Z', '#2A62C9', [0, 0, 1]]].forEach(([t, cor, d]) => {
  const dir = new V3(...d);
  cenaEixos.add(new THREE.ArrowHelper(dir, new V3(), 1, cor, 0.28, 0.16));
  const r = rotuloEixo(t, cor); r.position.copy(dir.multiplyScalar(1.28)); cenaEixos.add(r);
});

let pedido = false;
function pedir() { if (!pedido) { pedido = true; requestAnimationFrame(desenhar); } }
let tQuadro = 0;
function desenhar() {
  pedido = false;
  medirQuadro();
  const w = tela.clientWidth, h = tela.clientHeight;
  if (!w || !h) return;
  ajustarPlanos();
  const dir = new V3().subVectors(cam.position, ctrl.target).normalize();
  const lado = new V3().crossVectors(cam.up, dir).normalize();
  luz.position.copy(ctrl.target).addScaledVector(dir, 10).addScaledVector(lado, -3).addScaledVector(cam.up, 4);
  luz.target.position.copy(ctrl.target);
  if (lote && lote.arestasSujas) refazerArestas();
  renderer.setViewport(0, 0, w, h); renderer.setScissorTest(false);
  renderer.clear();
  renderer.render(cena, cam);
  // triedro no canto inferior esquerdo
  const t = 96;
  camEixos.position.copy(dir).multiplyScalar(5); camEixos.up.copy(cam.up); camEixos.lookAt(0, 0, 0);
  renderer.clearDepth();
  renderer.setViewport(8, 8, t, t);
  renderer.render(cenaEixos, camEixos);
  renderer.setViewport(0, 0, w, h);
  posicionarMarcas();
}

function ajustarPlanos() {
  if (cam === camP) {
    const d = cam.position.distanceTo(E.centro), R = E.raio;
    cam.near = Math.max((d - R * 1.5) * 0.5, (d + R) / 5000, 0.01); cam.far = d + R * 3; cam.updateProjectionMatrix();
  }
}
function redimensionar() {
  const w = tela.clientWidth, h = tela.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  const asp = w / h;
  camP.aspect = asp; camP.updateProjectionMatrix();
  const hh = camO.top; camO.left = -hh * asp; camO.right = hh * asp; camO.updateProjectionMatrix();
  matsLinha.forEach((m) => m.resolution.set(w, h));
  pedir();
}
new ResizeObserver(redimensionar).observe(tela);

function criarControles() {
  const alvo = ctrl ? ctrl.target.clone() : new V3();
  if (ctrl) ctrl.dispose();
  const up = E.vertical === 'Z' ? new V3(0, 0, 1) : new V3(0, 1, 0);
  camO.up.copy(up); camP.up.copy(up);
  ctrl = new OrbitControls(cam, renderer.domElement);
  ctrl.enableDamping = false; ctrl.zoomToCursor = true; ctrl.rotateSpeed = 0.9; ctrl.zoomSpeed = 1.4;
  ctrl.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
  ctrl.target.copy(alvo);
  ctrl.addEventListener('change', () => { durantePasso(); pedir(); });
  ctrl.update();
}
/* Giro leve: durante o giro, zoom e deslocamento, sem arestas e com resolução menor; volta ao parar.
   Liga sozinho em modelos pesados e, nos demais, quando a placa de vídeo não acompanha (quadros lentos medidos no giro).
   Nível 2 (placa muito lenta): resolução ainda menor durante o movimento. */
const PIXEL_RATIO = Math.min(window.devicePixelRatio || 1, 2);
const GIRO = { nivel: 0, media: 0, amostras: [] };            // nivel 0: normal; 1: leve; 2: muito leve (medido neste arquivo)
let interagindo = false, fimInteracao = null, movendo = false;
function modeloPesado() { return lote && (lote.triangulos > 1500000 || E.corpos.length > 3000); }
function nivelGiro() { return Math.max(GIRO.nivel, modeloPesado() ? 1 : 0); }
function resolucaoGiro() { return nivelGiro() >= 2 ? 0.6 : 1; }
let tMudou = 0;   // 1o movimento desde o último quadro
function durantePasso() {
  movendo = true;
  if (!tMudou) tMudou = performance.now();
  if (!interagindo && nivelGiro() > 0) {
    interagindo = true;
    lote.linhas.visible = false;
    renderer.setPixelRatio(Math.min(PIXEL_RATIO, resolucaoGiro()));
  }
  clearTimeout(fimInteracao);
  fimInteracao = setTimeout(() => {
    movendo = false; tQuadro = 0; GIRO.amostras = [];
    if (!interagindo) return;
    interagindo = false;
    if (lote) lote.linhas.visible = E.arestas;
    renderer.setPixelRatio(PIXEL_RATIO);
    pedir();
  }, 200);
}
/* Intervalo entre quadros seguidos de movimento. Usa a mediana dos últimos 10 (uma pausa do mouse não pesa);
   acima de 30 ms (menos de ~33 quadros/s) o giro "arrasta" e passa ao nível seguinte. */
function medirQuadro() {
  const t = performance.now(), dt = t - tQuadro;
  if (movendo && tQuadro && tMudou && lote) {
    GIRO.amostras.push(Math.min(dt, 1000));
    if (GIRO.amostras.length > 10) GIRO.amostras.shift();
    if (GIRO.amostras.length === 10) {
      GIRO.media = GIRO.amostras.slice().sort((a, b) => a - b)[5];
      if (GIRO.media > 30 && GIRO.nivel < 2) {
        GIRO.nivel = nivelGiro() + 1; GIRO.amostras = [];
        interagindo = false; durantePasso();          // aplica já, no mesmo giro
      }
    }
  }
  tQuadro = movendo ? t : 0; tMudou = 0;
}
/* placa de vídeo em uso (mostrada em Sobre); sem aceleração por hardware o giro fica muito lento */
const PLACA = (() => {
  try {
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    const nome = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return { nome: String(nome || 'desconhecida'), software: /swiftshader|basic render|llvmpipe|software/i.test(String(nome)) };
  } catch (e) { return { nome: 'desconhecida', software: false }; }
})();
const DIRS = {
  Y: { iso: [1, 0.8, 1], frente: [0, 0, 1], tras: [0, 0, -1], dir: [1, 0, 0], esq: [-1, 0, 0], topo: [0, 1, 1e-4], base: [0, -1, 1e-4] },
  Z: { iso: [1, -1, 0.8], frente: [0, -1, 0], tras: [0, 1, 0], dir: [1, 0, 0], esq: [-1, 0, 0], topo: [0, -1e-4, 1], base: [0, -1e-4, -1] }
};
function caixaVisivel() {
  const b = new THREE.Box3();
  E.corpos.forEach((c) => { if (c.visivel) b.union(c.caixa); });
  if (b.isEmpty()) E.corpos.forEach((c) => b.union(c.caixa));
  return b;
}
function enquadrar(nomeVista) {
  const b = caixaVisivel();
  if (b.isEmpty()) { b.set(new V3(-500, -500, -500), new V3(500, 500, 500)); }
  const esf = b.getBoundingSphere(new THREE.Sphere());
  E.centro.copy(esf.center); E.raio = Math.max(esf.radius, 1e-3);
  let dir;
  if (nomeVista) dir = new V3(...DIRS[E.vertical][nomeVista]).normalize();
  else dir = new V3().subVectors(cam.position, ctrl.target).normalize();
  if (!isFinite(dir.x) || dir.lengthSq() < 0.5) dir = new V3(...DIRS[E.vertical].iso).normalize();
  const R = E.raio, w = tela.clientWidth || 1, h = tela.clientHeight || 1, asp = w / h;
  ctrl.target.copy(esf.center);
  const hh = R * 1.08 / Math.min(1, asp);
  camO.top = hh; camO.bottom = -hh; camO.left = -hh * asp; camO.right = hh * asp; camO.zoom = 1;
  camO.near = -R * 60; camO.far = R * 60;
  camO.position.copy(esf.center).addScaledVector(dir, R * 6); camO.updateProjectionMatrix();
  const dP = R * 1.08 / Math.sin(THREE.MathUtils.degToRad(camP.fov / 2)) / Math.min(1, asp);
  camP.position.copy(esf.center).addScaledVector(dir, dP);
  ctrl.update(); pedir();
}
function trocarProjecao(persp) {
  if (persp === (cam === camP)) return;
  const dir = new V3().subVectors(cam.position, ctrl.target).normalize();
  const tg = Math.tan(THREE.MathUtils.degToRad(camP.fov / 2));
  if (persp) {
    const d = (camO.top / camO.zoom) / tg;
    camP.position.copy(ctrl.target).addScaledVector(dir, d); cam = camP;
  } else {
    const d = camP.position.distanceTo(ctrl.target);
    camO.zoom = camO.top / (d * tg); camO.position.copy(ctrl.target).addScaledVector(dir, E.raio * 6); camO.updateProjectionMatrix(); cam = camO;
  }
  E.persp = persp; criarControles(); pedir();
}

/* ---------------- marcas e rótulos (HTML sobre o visor) ---------------- */
const camadaMarcas = $('rotulos');
const marcas = [];
function novaMarca(pos, classe, txt, grupo) {
  const el = document.createElement('div'); el.className = 'marca';
  const in1 = document.createElement('span'); in1.className = classe; if (txt) in1.textContent = txt; el.appendChild(in1);
  camadaMarcas.appendChild(el);
  const m = { el, pos: pos.clone(), grupo }; marcas.push(m); return m;
}
function removerMarcas(grupo) {
  for (let i = marcas.length - 1; i >= 0; i--) if (marcas[i].grupo === grupo) { marcas[i].el.remove(); marcas.splice(i, 1); }
}
function paraTela(v) {
  const p = v.clone().project(cam), w = tela.clientWidth, h = tela.clientHeight;
  return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, z: p.z };
}
function posicionarMarcas() {
  for (const m of marcas) {
    const p = paraTela(m.pos);
    const fora = p.z > 1 || p.z < -1;
    m.el.style.display = fora ? 'none' : '';
    m.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
  }
}

/* ---------------- carga do arquivo ---------------- */
function b64Bytes(id) {
  const s = atob($(id).textContent.trim()), n = s.length, u = new Uint8Array(n);
  for (let i = 0; i < n; i++) u[i] = s.charCodeAt(i);
  return u;
}
let worker = null, wasmEnviado = false, textoNucleo = null, wasmBytes = null, workerOcupado = false;
function prepararNucleo() {
  if (textoNucleo) return;
  const dec = new TextDecoder('utf-8');
  textoNucleo = dec.decode(b64Bytes('d-occt')) + '\n;' + dec.decode(b64Bytes('d-core'));
  wasmBytes = b64Bytes('d-wasm');
}
/* Lê o arquivo em duas fases: aoVer(r) recebe logo o necessário para desenhar; a promessa devolve o resultado
   completo (arestas, áreas, volumes, materiais). Um arquivo novo interrompe o anterior ainda em cálculo. */
/* arq: o arquivo (Blob). Vai ao worker sem cópia; os bytes só são lidos lá (arquivos de centenas de MB). */
function processarArquivo(arq, nome, qualidade, progresso, malha, aoVer) {
  prepararNucleo();
  return new Promise((ok, falha) => {
    let viaPagina = false;
    if (worker && workerOcupado) { worker.terminate(); worker = null; }   // fase 2 do arquivo anterior: descartada
    try {
      if (!worker) { worker = new Worker(URL.createObjectURL(new Blob([textoNucleo], { type: 'text/javascript' }))); wasmEnviado = false; }
    } catch (e) { viaPagina = true; }
    if (viaPagina) {
      try {
        if (!window.SATUS_STEP) (0, eval)(textoNucleo);
        arq.arrayBuffer().then((b) => { const bytes = new Uint8Array(b); return malha ? window.SATUS_STEP.processarMalhaSatus(malha, bytes, nome, qualidade, progresso, aoVer) : window.SATUS_STEP.processar(bytes, nome, qualidade, wasmBytes, progresso, aoVer); }).then(ok, falha);
      } catch (e) { falha(e); }
      return;
    }
    workerOcupado = true;
    worker.onmessage = (ev) => {
      const d = ev.data;
      if (d.tipo === 'progresso') progresso(d.txt, d.fr);
      else if (d.tipo === 'ver') aoVer(d.res);
      else if (d.tipo === 'ok') { workerOcupado = false; ok(d.res); }
      else { workerOcupado = false; falha(new Error(d.msg)); }
    };
    worker.onerror = (ev) => { worker = null; workerOcupado = false; falha(new Error(ev.message || 'Falha no processamento do arquivo.')); };
    if (malha) worker.postMessage({ arq, nome, qualidade, malha, etapas: true }, [malha]);
    else { worker.postMessage({ arq, nome, qualidade, wasm: wasmEnviado ? null : wasmBytes, etapas: true }); wasmEnviado = true; }
  });
}
/* ---------------- conversor local (SATUS Conversor STEP, instalado nesta máquina) ----------------
   Quando ativo, o STEP é convertido pelo OpenCASCADE nativo (vários núcleos): abre bem mais rápido e
   volume, área e CG vêm exatos do kernel. Sem ele, a leitura é feita aqui no navegador, como antes. */
const CONV = { url: 'http://127.0.0.1:47812', info: null };
async function verificarConversor() {
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch(CONV.url + '/estado', { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(t);
    const j = r.ok ? await r.json() : null;
    CONV.info = j && j.formato === 1 ? j : null;
  } catch (e) { CONV.info = null; }
  mostrarConversor();
  return CONV.info;
}
function mostrarConversor() {
  const el = $('conv-estado'), ok = !!CONV.info;
  el.classList.toggle('ativo', ok);
  el.textContent = ok ? 'Conversor local ativo: abertura rápida e medidas exatas' : 'Conversor local não encontrado: leitura no navegador, mais lenta';
  el.title = ok ? `SATUS Conversor STEP ${CONV.info.versao}, nesta máquina` : 'Instale ou inicie o SATUS Conversor STEP para abrir arquivos grandes mais rápido';
}
/* tamanho da malha SATUS pelo cabeçalho (separa a malha das medidas na resposta em etapas; docs/FORMATO_MALHA.md) */
function tamanhoMalha(cab, nCab) {
  let fim = 0;
  cab.malhas.forEach((m) => { ['pos', 'idx', 'fIni', 'fFim', 'fArea'].forEach((k) => { if (m[k]) fim = Math.max(fim, m[k][0] + m[k][1]); }); });
  return 16 + nCab + fim;
}
/* medidas exatas ("SATUSMED", 2a parte da resposta): volume, área, CG e área de cada face, por corpo */
function lerMedidas(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  if (u8.length < 16 || String.fromCharCode(...u8.subarray(0, 8)) !== 'SATUSMED') throw new Error('medidas em formato desconhecido');
  const n = dv.getUint32(12, true), cab = JSON.parse(new TextDecoder('utf-8').decode(u8.subarray(16, 16 + n))), base = 16 + n;
  return cab.malhas.map((m) => {
    const fa = m.fArea, ok = fa && base + fa[0] + fa[1] <= u8.length;
    return { volume: m.volume, area: m.area, cg: m.cg, solido: m.solido, fArea: ok ? new Float64Array(buf.slice(base + fa[0], base + fa[0] + fa[1])) : null };
  });
}
/* Envia o STEP e lê a resposta aos poucos. O conversor manda primeiro a malha (o modelo já pode ser mostrado)
   e depois as medidas exatas, calculadas enquanto isso. Devolve { malha, medidas }: medidas é uma promessa
   (ArrayBuffer, ou null se não vierem, por exemplo de um conversor 2.1, que manda tudo junto). */
async function converterLocal(a) {
  const ini = performance.now();
  const interrompida = !!CONV.ctl;
  if (interrompida) {                                 // conversão anterior ainda calculando medidas: interrompe
    CONV.ctl.abort(); CONV.ctl = null;
    try { await fetch(CONV.url + '/cancelar', { method: 'POST', cache: 'no-store' }); } catch (e) { /* conversor antigo: espera liberar */ }
  }
  const ctl = new AbortController(); CONV.ctl = ctl;
  const pr = setInterval(async () => {
    try { const j = await (await fetch(CONV.url + '/progresso', { cache: 'no-store' })).json(); if (j.ativo && j.txt) progresso(`${j.txt} · ${nf(j.segundos, 0)} s`, 0.03 + 0.8 * j.fr); } catch (e) { /* segue esperando a conversão */ }
  }, 700);
  try {
    progresso('Enviando ao conversor local…', 0.02);
    const enviar = () => fetch(`${CONV.url}/converter?qualidade=${encodeURIComponent(E.nivel)}&etapas=1`, {
      method: 'POST', body: a.arq, signal: ctl.signal, headers: { 'Content-Type': 'application/octet-stream', 'X-Nome-Arquivo': encodeURIComponent(a.nome) }
    });
    let r = await enviar();
    // conversão anterior acabou de ser interrompida: o conversor leva um instante para liberar
    for (let i = 0; r.status === 409 && interrompida && i < 20; i++) { await new Promise((ok) => setTimeout(ok, 250)); r = await enviar(); }
    if (!r.ok) {
      let msg = 'erro ' + r.status; try { msg = (await r.json()).erro || msg; } catch (e) { /* resposta sem JSON */ }
      const err = new Error(msg); err.status = r.status; throw err;
    }
    const leitor = r.body.getReader();
    let pedacos = [], total = 0, tam1 = 0, buf1 = null, cheio = 0;
    const juntar = (lista, n) => { const u = new Uint8Array(n); let k = 0; for (const p of lista) { u.set(p.subarray(0, Math.min(p.length, n - k)), k); k += p.length; if (k >= n) break; } return u; };
    // 1a parte: a malha (o tamanho vem do cabeçalho)
    while (!buf1 || cheio < tam1) {
      const { done, value } = await leitor.read();
      if (done) throw new Error('resposta incompleta do conversor');
      if (buf1) {
        const n = Math.min(value.length, tam1 - cheio);
        buf1.set(value.subarray(0, n), cheio); cheio += n;
        if (n < value.length) pedacos.push(value.subarray(n));
        continue;
      }
      pedacos.push(value); total += value.length;
      if (total < 16) continue;
      const ini16 = juntar(pedacos, 16), nCab = new DataView(ini16.buffer).getUint32(12, true);
      if (String.fromCharCode(...ini16.subarray(0, 8)) !== 'SATUSMSH') throw new Error('resposta do conversor em formato desconhecido');
      if (total < 16 + nCab) continue;
      const cab = JSON.parse(new TextDecoder('utf-8').decode(juntar(pedacos, 16 + nCab).subarray(16)));
      tam1 = tamanhoMalha(cab, nCab);
      buf1 = new Uint8Array(tam1);
      const todos = pedacos; pedacos = []; cheio = 0;
      for (const p of todos) {
        const n = Math.min(p.length, tam1 - cheio);
        buf1.set(p.subarray(0, n), cheio); cheio += n;
        if (n < p.length) pedacos.push(p.subarray(n));
      }
      if (!cab.etapas) { leitor.cancel().catch(() => {}); pedacos = null; }
    }
    clearInterval(pr);
    progresso(`Convertido em ${nf((performance.now() - ini) / 1000, 1)} s. Montando…`, 0.85);
    // 2a parte: medidas exatas, quando o conversor terminar de calculá-las
    if (pedacos === null && CONV.ctl === ctl) CONV.ctl = null;
    const medidas = pedacos === null ? Promise.resolve(null) : (async () => {
      try {
        for (;;) { const { done, value } = await leitor.read(); if (done) break; pedacos.push(value); }
        const n = pedacos.reduce((t, p) => t + p.length, 0);
        return n >= 16 ? juntar(pedacos, n).buffer : null;
      } catch (e) { return null; }
      finally { if (CONV.ctl === ctl) CONV.ctl = null; }
    })();
    return { malha: buf1.buffer, medidas };
  } finally { clearInterval(pr); }
}
function progresso(txt, fr) {
  $('carregando').classList.remove('oculto');
  $('carga-txt').textContent = txt;
  $('carga-barra').style.width = Math.round((fr || 0) * 100) + '%';
}
async function abrirArquivo(file) {
  if (E.carregando) return;
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (!['step', 'stp', 'iges', 'igs', 'brep', 'brp'].includes(ext)) { aviso('Formato não suportado. Use STEP (.step, .stp), IGES ou BREP.'); return; }
  E.carregando = true;
  progresso('Abrindo ' + file.name + '…', 0.02);
  try {
    E.arquivo = { nome: file.name, arq: file, tamanho: file.size };   // lido só no worker (e enviado direto ao conversor)
    await carregar();
  } catch (e) { aviso('Não foi possível abrir o arquivo: ' + (e.message || e)); }
  E.carregando = false; $('carregando').classList.add('oculto');
}
let trabalho = 0;   // identifica a abertura em andamento (uma nova descarta o que chegar da anterior)
async function carregar(nivelForcado) {
  const a = E.arquivo; if (!a) return;
  const t0 = performance.now(), job = ++trabalho;
  const ext = (a.nome.split('.').pop() || '').toLowerCase();
  E.nivel = nivelForcado || (E.qualidade === 'auto' ? nivelAuto(a.tamanho) : E.qualidade);
  let conv = null;
  if ((ext === 'step' || ext === 'stp') && (CONV.info || await verificarConversor())) {
    try { conv = await converterLocal(a); }
    catch (e) {
      if (e.status === 422) throw e;                       // arquivo inválido: o navegador também não leria
      aviso('Conversor local indisponível (' + (e.message || e) + '). Abrindo no navegador, mais lento.');
      await verificarConversor();
    }
  }
  if (!conv && a.tamanho > 400 * 1048576) aviso('Arquivo muito grande para o navegador: sem o conversor local ele pode não abrir. Instale ou inicie o SATUS Conversor STEP.');
  // fase 1: o modelo na tela; fase 2 (arestas, áreas, volumes, materiais) segue em segundo plano
  let visto, mostrado = false;
  const naTela = new Promise((ok) => { visto = ok; });
  const prog = (txt, fr) => { if (!mostrado) progresso(txt, fr); };   // depois de mostrar, o andamento fica na linha de estado
  const fase2 = processarArquivo(a.arq, a.nome, E.nivel, prog, conv && conv.malha, (rv) => {
    if (job !== trabalho) return;
    progresso('Montando a cena…', 1);
    montarCena(rv);
    E.aguardaExato = !!conv;
    E.tAberto = (performance.now() - t0) / 1000;
    $('titulo').textContent = a.nome; $('trilha-arq').textContent = a.nome;
    document.title = a.nome + ' · SATUS Visualizador STEP';
    $('vazio').classList.add('oculto');
    atualizarEstado(); mostrarRefinar();
    mostrado = true; $('carregando').classList.add('oculto');
    visto();
  });
  await Promise.race([naTela, fase2]);                      // erro antes de mostrar: vai para quem abriu
  fase2.then((rc) => {
    if (job !== trabalho) return;
    completarCena(rc);
    if (!conv) return;
    if (rc.exato) { E.aguardaExato = false; aposMedidas(); return; }   // conversor antigo: medidas já vieram na malha
    conv.medidas.then((buf) => {
      if (job !== trabalho) return;
      let med = null;
      try { med = buf && lerMedidas(buf); } catch (e) { med = null; }
      if (med && med.length === E.corpos.length) aplicarExatas(med);
      else aviso('As medidas exatas do conversor não chegaram. Peso, volume e área calculados pela malha.');
      E.aguardaExato = false; aposMedidas();
    });
  }).catch((e) => { if (job === trabalho) { aviso('Falha ao calcular arestas e medidas: ' + (e.message || e)); E.aguardaExato = false; atualizarEstado(); } });
  function aposMedidas() { E.completo = true; E.tCompleto = (performance.now() - t0) / 1000; atualizarEstado(); atualizarPropriedades(); desenharPainel(); }
  fase2.then(() => { if (job === trabalho && !conv) aposMedidas(); }, () => {});
}
/* linha de estado sob o visor */
function atualizarEstado() {
  const a = E.arquivo; if (!a || !E.corpos.length) return;
  const nTri = lote ? lote.triangulos : 0;
  let fase = '';
  if (!E.fase2) fase = 'calculando arestas e medidas…';
  else if (E.aguardaExato) fase = 'calculando medidas exatas no conversor…';
  else fase = (E.exato ? 'conversor local, medidas exatas' : 'leitura no navegador') + (E.tCompleto > E.tAberto + 0.05 ? ` · completo em ${nf(E.tCompleto, 1)} s` : '');
  $('estado').textContent = `${E.corpos.length.toLocaleString('pt-BR')} corpo(s) · ${nTri.toLocaleString('pt-BR')} triângulos · malha ${NOME_NIVEL[E.nivel]} · ${nf(a.tamanho / 1048576, 1)} MB · aberto em ${nf(E.tAberto, 1)} s · ${fase}`;
  $('estado').classList.toggle('calc', !E.completo);
}

/* Desenho agrupado: todos os corpos num só objeto (BatchedMesh) e todas as arestas num só traço.
   A placa de vídeo recebe poucos pedidos de desenho por quadro, e não um ou dois por corpo:
   é o que mantém o giro e o zoom fluidos em montagens com milhares de corpos. */
let lote = null;   // { malha, linhas, faixas (arestas por corpo), triIni (1o triângulo de cada corpo), triangulos, arestasSujas }
function limparCena() {
  if (lote) {
    if (lote.malha.boundsTrees) lote.malha.disposeBoundsTree();
    lote.malha.dispose(); lote.malha.material.dispose(); lote.linhas.geometry.dispose();
    lote = null;
  }
  grupoCorpos.clear(); E.corpos = [];
  limparMedicoes(true);
}
const COR_PADRAO = [0.74, 0.76, 0.78];
const cTmp = new THREE.Color(), cTmp2 = new THREE.Color();
function montarCena(res) {
  limparCena();
  const ms = res.malhas, n = ms.length;
  const temCorFace = ms.some((m) => m.fCor);
  let nv = 0, ni = 0, nl = 0, nTri = 0;
  ms.forEach((m) => { nv += m.pos.length / 3; ni += m.idx.length; nTri += m.nTri; });
  const mat = new THREE.MeshStandardMaterial({ metalness: 0.15, roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, vertexColors: temCorFace });
  const malha = new THREE.BatchedMesh(Math.max(n, 1), Math.max(nv, 3), Math.max(ni, 3), mat);
  malha.sortObjects = false;
  const triIni = new Uint32Array(n);
  ms.forEach((m, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
    g.setIndex(new THREE.BufferAttribute(m.idx, 1));
    if (m.nor) g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3)); else g.computeVertexNormals();
    const base = m.cor || COR_PADRAO;
    if (temCorFace) {
      // cor por vértice (todas as geometrias do lote precisam do mesmo atributo): cor das faces ou branco
      const cores = new Uint8Array(m.pos.length).fill(255);
      if (m.fCor) {
        for (let t = 0; t < m.nTri; t++) {
          const f = m.triFace[t];
          if (f < m.nFaces && m.fCor[3 * f] >= 0) cTmp.setRGB(m.fCor[3 * f], m.fCor[3 * f + 1], m.fCor[3 * f + 2], THREE.SRGBColorSpace);
          else cTmp.setRGB(base[0], base[1], base[2], THREE.SRGBColorSpace);
          for (let k = 0; k < 3; k++) { const v = 3 * m.idx[3 * t + k]; cores[v] = cTmp.r * 255; cores[v + 1] = cTmp.g * 255; cores[v + 2] = cTmp.b * 255; }
        }
      }
      g.setAttribute('color', new THREE.BufferAttribute(cores, 3, true));
    }
    const gid = malha.addGeometry(g);
    malha.addInstance(gid);
    triIni[i] = malha.getGeometryRangeAt(gid).indexStart / 3;
    g.dispose();
    m.nor = null;                                             // copiadas para o lote; posições e triângulos ficam (destaque de faces)
    const corBase = new THREE.Color();
    if (m.fCor) corBase.setRGB(1, 1, 1); else corBase.setRGB(base[0], base[1], base[2], THREE.SRGBColorSpace);
    malha.setColorAt(i, corBase);
    E.corpos.push({
      id: i, nome: m.nome || 'Corpo ' + (i + 1), d: m, corBase, visivel: true, sel: false, linhaArv: null, faceCad: null,
      caixa: new THREE.Box3(new V3(...m.min), new V3(...m.max))
    });
  });
  // arestas: chegam na fase 2 (completarCena)
  const linhas = new THREE.LineSegments(new THREE.BufferGeometry(), matAresta); linhas.visible = E.arestas; linhas.frustumCulled = false;
  malha.frustumCulled = false;
  grupoCorpos.add(malha, linhas);
  lote = { malha, linhas, faixas: new Array(n).fill([0, 0]), triIni, triangulos: nTri, arestasSujas: false };
  GIRO.nivel = 0; GIRO.amostras = []; GIRO.media = 0;
  E.raiz = res.raiz; E.materiais = null; E.exato = false; E.fase2 = false; E.aguardaExato = false; E.completo = false; E.tCompleto = 0;
  infoMateriais();
  aplicarTransparencia();
  montarArvore();
  enquadrar('iso');
  atualizarPropriedades(); desenharPainel();
  // árvores de aceleração de clique, em segundo plano (indirect: não reordena os triângulos, pois a face de cada um depende da ordem)
  malha.boundsTrees = new Array(n).fill(null);
  const esteLote = lote, fila = E.corpos.filter((c) => c.d.nTri > 1500).sort((a, b) => b.d.nTri - a.d.nTri);
  (function passo() {
    if (lote !== esteLote) return;
    const t = performance.now();
    while (fila.length && performance.now() - t < 12) malha.computeBoundsTree(fila.shift().id, { indirect: true });
    if (fila.length) setTimeout(passo, 0);
  })();
}
/* fase 2: arestas, áreas, volumes, materiais e a árvore final, sem refazer o desenho dos corpos */
function completarCena(rc) {
  const ms = rc.malhas;
  if (!lote || ms.length !== E.corpos.length) return;
  let nl = 0, mudouNome = false;
  ms.forEach((m) => { nl += m.linhas.length; });
  const posL = new Float32Array(nl), faixas = new Array(ms.length);
  let ofsL = 0;
  ms.forEach((m, i) => {
    const c = E.corpos[i];
    posL.set(m.linhas, ofsL); faixas[i] = [ofsL / 3, m.linhas.length / 3]; ofsL += m.linhas.length;
    m.linhas = null;
    m.pos = c.d.pos; m.idx = c.d.idx;                        // já estão aqui desde a fase 1
    if ((m.nome || '') !== (c.d.nome || '')) mudouNome = true;
    c.d = m; c.faceCad = null;
  });
  lote.linhas.geometry.dispose();
  const gl = new THREE.BufferGeometry(); gl.setAttribute('position', new THREE.BufferAttribute(posL, 3));
  lote.linhas.geometry = gl; lote.faixas = faixas;
  lote.arestasSujas = E.corpos.some((c) => !c.visivel);
  E.materiais = rc.materiais || null; E.exato = !!rc.exato; E.fase2 = true;
  // árvore: refeita só se mudou (subconjuntos reconstruídos ou nomes de peça), mantendo visibilidade, seleção e busca
  if (mudouNome || JSON.stringify(rc.raiz) !== JSON.stringify(E.raiz)) {
    E.raiz = rc.raiz;
    const busca = $('busca').value;
    E.corpos.forEach((c) => { c.linhaArv = null; c.nome = c.d.nome || 'Corpo ' + (c.id + 1); });
    montarArvore();
    E.corpos.forEach((c) => { if (!c.visivel) visibilidade(c, false); if (c.sel) marcarCorpo(c, true); });
    if (busca) { $('busca').value = busca; filtrarArvore(); }
  }
  infoMateriais(); atualizarEstado(); atualizarPropriedades(); desenharPainel(); pedir();
}
/* medidas exatas do conversor (volume, área e CG do kernel) no lugar das calculadas pela malha */
function aplicarExatas(med) {
  med.forEach((ex, i) => {
    const d = E.corpos[i].d;
    d.area = ex.area;
    if (ex.solido && ex.volume > 0) { d.volume = ex.volume; d.cg = ex.cg; d.fechado = true; }
    if (ex.fArea) for (let f = 0; f < d.nFaces && f < ex.fArea.length; f++) d.fArea[f] = ex.fArea[f];
    d.exato = true;
  });
  E.exato = true;
}
/* arestas só dos corpos visíveis: refeitas ao mostrar ou ocultar corpos */
function refazerArestas() {
  lote.arestasSujas = false;
  const g = lote.linhas.geometry;
  if (E.corpos.every((c) => c.visivel)) { g.setIndex(null); g.setDrawRange(0, Infinity); return; }
  let tot = 0;
  E.corpos.forEach((c) => { if (c.visivel) tot += lote.faixas[c.id][1]; });
  const idx = new Uint32Array(tot);
  let k = 0;
  E.corpos.forEach((c) => { if (!c.visivel) return; const [ini, cnt] = lote.faixas[c.id]; for (let j = 0; j < cnt; j++) idx[k++] = ini + j; });
  g.setIndex(new THREE.BufferAttribute(idx, 1));
}
/* cor de cada corpo no lote: própria, realce da seleção, e clareada sob o cursor */
function pintar(c) {
  if (!lote) return;
  cTmp2.copy(c.sel ? cTmp.setHex(corTema().realce) : c.corBase);
  if (c === corpoHover) cTmp2.lerp(cTmp.setHex(corTema().hover), c.sel ? 0.25 : 0.45);
  lote.malha.setColorAt(c.id, cTmp2);
}
function aplicarTransparencia() {
  if (!lote) return;
  const m = lote.malha.material;
  m.transparent = E.transp; m.opacity = E.transp ? 0.35 : 1; m.depthWrite = !E.transp; m.needsUpdate = true;
  lote.malha.sortObjects = E.transp;
  pedir();
}

/* ---------------- árvore ---------------- */
function montarArvore() {
  const cx = $('arvore'); cx.innerHTML = '';
  if (!E.raiz) return;
  const usados = new Set();
  function no(n, nivel, pai) {
    const filhos = n.children || [], ms = n.meshes || [];
    if (!filhos.length && ms.length === 1) { folha(ms[0], n.name, nivel, pai); return; }
    if (!filhos.length && !ms.length) return;
    let alvo = pai, nv = nivel;
    const pular = nivel === 0 && !n.name && filhos.length + ms.length === 1 || (nivel === 0 && !n.name);
    if (!pular) {
      const li = document.createElement('div'); li.className = 'no'; li.dataset.nome = n.name || 'Conjunto';
      li.innerHTML = `<div class="lin-arv" style="padding-left:${4 + nivel * 14}px"><button class="abre" aria-label="Recolher ou expandir" aria-expanded="true">▾</button><input type="checkbox" checked aria-label="Mostrar ou ocultar"><span class="nm" title="${esc(n.name || 'Conjunto')}">${esc(n.name || 'Conjunto')}</span></div><div class="filhos"></div>`;
      pai.appendChild(li); alvo = li.querySelector('.filhos'); nv = nivel + 1;
      const lin = li.querySelector('.lin-arv');
      lin.querySelector('.abre').onclick = (ev) => { const f = alvo.classList.toggle('oculto'); ev.currentTarget.textContent = f ? '▸' : '▾'; ev.currentTarget.setAttribute('aria-expanded', String(!f)); };
      lin.querySelector('input').onchange = (ev) => { corposDe(li).forEach((c) => visibilidade(c, ev.target.checked)); li.querySelectorAll('input').forEach((i) => { i.checked = ev.target.checked; }); pedir(); atualizarPropriedades(); };
      lin.querySelector('.nm').onclick = () => { const cs = corposDe(li); const todos = cs.every((c) => c.sel); cs.forEach((c) => marcarCorpo(c, !todos)); aposSelecao(); };
    }
    ms.forEach((mi) => folha(mi, null, nv, alvo));
    filhos.forEach((f) => no(f, nv, alvo));
  }
  function folha(mi, nome, nivel, pai) {
    const c = E.corpos[mi]; if (!c || usados.has(mi)) return; usados.add(mi);
    if (nome) c.nome = nome; else if (!c.d.nome) c.nome = 'Corpo ' + (mi + 1);
    const li = document.createElement('div'); li.className = 'no folha'; li.dataset.corpo = mi; li.dataset.nome = c.nome;
    li.innerHTML = `<div class="lin-arv" style="padding-left:${4 + nivel * 14}px"><span class="abre vaz"></span><input type="checkbox" checked aria-label="Mostrar ou ocultar"><span class="nm" title="${esc(c.nome)}">${esc(c.nome)}</span></div>`;
    pai.appendChild(li); c.linhaArv = li.querySelector('.lin-arv');
    li.querySelector('input').onchange = (ev) => { visibilidade(c, ev.target.checked); pedir(); atualizarPropriedades(); };
    li.querySelector('.nm').onclick = () => { marcarCorpo(c, !c.sel); aposSelecao(); };
  }
  function corposDe(li) { return Array.from(li.querySelectorAll('.folha')).map((f) => E.corpos[+f.dataset.corpo]); }
  no(E.raiz, 0, cx);
  E.corpos.forEach((c, i) => { if (!usados.has(i)) folha(i, null, 0, cx); });
  $('busca').value = ''; filtrarArvore(); rotuloArvore(true);
}
/* recolher ou expandir todos os conjuntos */
function rotuloArvore(aberta) { const b = $('bt-arv-todos'); b.textContent = aberta ? 'Recolher tudo' : 'Expandir tudo'; b.setAttribute('aria-expanded', String(aberta)); }
function abrirArvore(aberta) {
  const arv = $('arvore'), raizUnica = arv.children.length === 1 ? arv.children[0] : null;   // raiz única fica aberta: mostra a lista de conjuntos
  document.querySelectorAll('#arvore .no:not(.folha)').forEach((no) => {
    const ab = aberta || no === raizUnica;
    no.querySelector(':scope > .filhos').classList.toggle('oculto', !ab);
    const b = no.querySelector(':scope > .lin-arv .abre'); b.textContent = ab ? '▾' : '▸'; b.setAttribute('aria-expanded', String(ab));
  });
  rotuloArvore(aberta);
}
/* pesquisa na estrutura: sem diferenciar maiúsculas e acentos */
const semAcento = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function filtrarArvore() {
  const q = semAcento($('busca').value.trim()), arv = $('arvore'), info = $('busca-info');
  arv.classList.toggle('filtrando', !!q);
  let n = 0;
  const visita = (no, paiCasa) => {
    const casa = paiCasa || (!!q && semAcento(no.dataset.nome || '').includes(q));
    let vis = !q;
    if (no.classList.contains('folha')) { if (q) { vis = casa; if (vis) n++; } }
    else { const fs = no.querySelector(':scope > .filhos').children; for (let i = 0; i < fs.length; i++) if (visita(fs[i], casa) && q) vis = true; }
    no.classList.toggle('fora', !vis);
    return vis;
  };
  for (let i = 0; i < arv.children.length; i++) visita(arv.children[i], false);
  info.classList.toggle('oculto', !q);
  info.textContent = q ? (n ? `${n} corpo(s) encontrado(s). Enter seleciona.` : 'Nenhum corpo encontrado.') : '';
}
function corposFiltrados() { return Array.from(document.querySelectorAll('#arvore .folha:not(.fora)')).map((f) => E.corpos[+f.dataset.corpo]); }
function visibilidade(c, v) {
  c.visivel = v;
  if (lote) { lote.malha.setVisibleAt(c.id, v); lote.arestasSujas = true; }
  if (c.linhaArv) { c.linhaArv.querySelector('input').checked = v; c.linhaArv.classList.toggle('apagado', !v); }
}

/* ---------------- seleção de corpos e propriedades ---------------- */
function marcarCorpo(c, sel) {
  c.sel = sel;
  pintar(c);
  if (c.linhaArv) c.linhaArv.classList.toggle('sel', sel);
}
function aposSelecao() { atualizarPropriedades(); desenharPainel(); pedir(); }
/* densidade de cada corpo: material gravado no arquivo, quando houver e estiver ligado; senão, a densidade padrão */
function densDe(c) { return E.usarMat && c.d.mat ? c.d.mat.dens : E.dens; }
function pesoDe(c) { return c.d.volume / 1e9 * densDe(c); }
function matDe(c) { return E.usarMat && c.d.mat ? { nome: c.d.mat.nome || 'Material sem nome', dens: c.d.mat.dens, arq: true } : { nome: 'Densidade padrão', dens: E.dens, arq: false }; }
function somar(lista) {
  const r = { n: lista.length, vol: 0, peso: 0, area: 0, abertos: 0, cg: new V3(), caixa: new THREE.Box3(), tri: 0, mats: new Map() };
  lista.forEach((c) => {
    r.area += c.d.area; r.caixa.union(c.caixa); r.tri += c.d.nTri;
    if (!c.d.fechado) { r.abertos++; return; }
    const kg = pesoDe(c), m = matDe(c), ch = (m.arq ? 'a' : 'p') + '|' + m.nome + '|' + m.dens.toFixed(3);
    r.vol += c.d.volume; r.peso += kg;
    if (c.d.cg) r.cg.addScaledVector(new V3(...c.d.cg), kg);          // CG ponderado pela massa
    let g = r.mats.get(ch); if (!g) { g = { nome: m.nome, dens: m.dens, arq: m.arq, n: 0, kg: 0 }; r.mats.set(ch, g); }
    g.n++; g.kg += kg;
  });
  if (r.peso > 0) r.cg.multiplyScalar(1 / r.peso); else r.cg = null;
  return r;
}
function escopo() {
  const sel = E.corpos.filter((c) => c.sel);
  if (sel.length) return { lista: sel, txt: sel.length === 1 ? 'Seleção: ' + sel[0].nome : `Seleção: ${sel.length} corpos` };
  const vis = E.corpos.filter((c) => c.visivel);
  return { lista: vis, txt: vis.length === E.corpos.length ? `Modelo inteiro: ${vis.length} corpo(s)` : `Corpos visíveis: ${vis.length} de ${E.corpos.length}` };
}
function atualizarPropriedades() {
  const cx = $('props');
  const temSel = E.corpos.some((c) => c.sel); $('bt-ocultar').disabled = !temSel; $('bt-isolar').disabled = !temSel; $('bt-mostrar').disabled = !E.corpos.length;
  if (!E.corpos.length) { cx.innerHTML = '<p class="vazio">Abra um arquivo para ver volume, peso e área.</p>'; return; }
  const es = escopo(), s = somar(es.lista), kg = s.peso;
  const dim = s.caixa.isEmpty() ? null : s.caixa.getSize(new V3());
  let h = `<div class="escopo">${esc(es.txt)}</div><table class="restab">`;
  if (medindo()) {
    const calc = '<span class="calc">calculando…</span>';
    h += `<tr><td>Peso</td><td class="grande">${calc}</td></tr><tr><td>Volume</td><td>${calc}</td></tr><tr><td>Área de superfície</td><td>${calc}</td></tr><tr><td>Centro de gravidade (mm)</td><td>${calc}</td></tr>`;
    h += `<tr><td>Caixa envolvente (mm)</td><td>${dim ? 'X ' + nf(dim.x, 1) + '<br>Y ' + nf(dim.y, 1) + '<br>Z ' + nf(dim.z, 1) : '–'}</td></tr></table>`;
    h += `<p class="nota">${E.fase2 ? 'O conversor está calculando volume, área e centro de gravidade exatos.' : 'Calculando arestas, áreas e volumes.'} O modelo já pode ser girado, ocultado e selecionado.</p>`;
    cx.innerHTML = h; atualizarResumo(); return;
  }
  h += `<tr><td>Peso</td><td class="grande">${s.vol > 0 ? fPeso(kg) : '–'}</td></tr>`;
  h += `<tr><td>Volume</td><td>${s.vol > 0 ? fVol(s.vol) : '–'}</td></tr>`;
  h += `<tr><td>Área de superfície</td><td>${fArea(s.area)}</td></tr>`;
  h += `<tr><td>Centro de gravidade (mm)</td><td>${s.cg ? 'X ' + nf(s.cg.x, 1) + '<br>Y ' + nf(s.cg.y, 1) + '<br>Z ' + nf(s.cg.z, 1) : '–'}</td></tr>`;
  h += `<tr><td>Caixa envolvente (mm)</td><td>${dim ? 'X ' + nf(dim.x, 1) + '<br>Y ' + nf(dim.y, 1) + '<br>Z ' + nf(dim.z, 1) : '–'}</td></tr>`;
  h += '</table>';
  const grupos = Array.from(s.mats.values()).sort((x, y) => y.kg - x.kg);
  if (grupos.length > 1 || (grupos.length === 1 && grupos[0].arq)) {
    h += '<div class="sub-t">Materiais</div><table class="lista mats"><tr><th>Material</th><th class="n">kg/m³</th><th class="n">Peso</th></tr>';
    grupos.slice(0, 12).forEach((g) => { h += `<tr><td title="${esc(g.nome)} · ${g.n} corpo(s)">${esc(g.nome)} (${g.n})</td><td class="n">${nf(g.dens, 0)}</td><td class="n">${fPeso(g.kg)}</td></tr>`; });
    if (grupos.length > 12) { const r = grupos.slice(12); h += `<tr><td>Outros ${r.length} materiais (${r.reduce((t, g) => t + g.n, 0)})</td><td class="n"></td><td class="n">${fPeso(r.reduce((t, g) => t + g.kg, 0))}</td></tr>`; }
    h += '</table>';
  }
  if (s.abertos) h += `<p class="alerta"><b>Atenção:</b> ${s.abertos} corpo(s) com superfície aberta. Sem volume fechado, eles não entram no volume nem no peso (a área entra).</p>`;
  if (es.lista.length && !E.exato && ERRO_NIVEL_NAVEGADOR[E.nivel]) h += `<p class="alerta"><b>Peso e volume aproximados:</b> malha ${NOME_NIVEL[E.nivel]} lida no navegador (erro de até ${ERRO_NIVEL_NAVEGADOR[E.nivel]}). Para valores exatos, use o conversor local ou refine para a malha Normal.</p>`;
  cx.innerHTML = h; atualizarResumo();
}

/* ---------------- clique e captura ---------------- */
function cadeiasDaFace(c, f) {
  if (!c.faceCad) {
    c.faceCad = new Map();
    c.d.cadeias.forEach((cd, i) => {
      [cd.f1, cd.f2].forEach((ff) => { if (ff >= 0) { let l = c.faceCad.get(ff); if (!l) { l = []; c.faceCad.set(ff, l); } l.push(i); } });
    });
  }
  return c.faceCad.get(f) || [];
}
function raio(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  const x = ev.clientX - r.left, y = ev.clientY - r.top;
  raycaster.setFromCamera(new THREE.Vector2((x / r.width) * 2 - 1, -(y / r.height) * 2 + 1), cam);
  if (!lote) return null;
  const hits = raycaster.intersectObject(lote.malha, false);
  if (!hits.length) return null;
  const h = hits[0], c = E.corpos[h.batchId];
  if (!c) return null;
  const tri = h.faceIndex - lote.triIni[c.id];             // triângulo dentro do corpo
  return { corpo: c, ponto: h.point.clone(), tri, face: c.d.triFace[tri], px: x, py: y };
}
function maisProximoNaCadeia(cd, q) {
  const p = cd.pts, n = p.length / 3; let melhor = Infinity, bx = 0, by = 0, bz = 0;
  const seg = (i, j) => {
    const ax = p[3 * i], ay = p[3 * i + 1], az = p[3 * i + 2], dx = p[3 * j] - ax, dy = p[3 * j + 1] - ay, dz = p[3 * j + 2] - az;
    const l2 = dx * dx + dy * dy + dz * dz; let t = l2 > 0 ? ((q.x - ax) * dx + (q.y - ay) * dy + (q.z - az) * dz) / l2 : 0; t = Math.max(0, Math.min(1, t));
    const x = ax + dx * t, y = ay + dy * t, z = az + dz * t, d = (x - q.x) ** 2 + (y - q.y) ** 2 + (z - q.z) ** 2;
    if (d < melhor) { melhor = d; bx = x; by = y; bz = z; }
  };
  for (let i = 1; i < n; i++) seg(i - 1, i);
  if (cd.fechada && n > 2) seg(n - 1, 0);
  return new V3(bx, by, bz);
}
function distTela(v, h) { const p = paraTela(v); return Math.hypot(p.x - h.px, p.y - h.py); }
function nomeCadeia(cd) { return cd.tipo === 'reta' ? 'Aresta reta' : cd.tipo === 'circulo' ? (cd.completo ? 'Círculo' : 'Arco') : 'Aresta curva'; }

/* devolve o que está sob o cursor, conforme o modo ativo */
function capturar(h) {
  if (!h) return null;
  const c = h.corpo, d = c.d, f = h.face;
  if (E.modo === 'corpo') return { tipo: 'corpo', corpo: c, ponto: h.ponto, dica: c.nome + (c.d.mat && E.usarMat ? ' · ' + (c.d.mat.nome || 'material') + ' ' + nf(c.d.mat.dens, 0) + ' kg/m³' : '') };
  if (!E.fase2) return { tipo: 'nada', dica: 'Aguarde: calculando arestas e faces…' };
  const plana = f < d.nFaces && d.fPlana[f] === 1;
  const face = () => ({
    tipo: 'face', corpo: c, face: f, ponto: h.ponto, plana,
    plano: plana ? { n: new V3(d.fNor[3 * f], d.fNor[3 * f + 1], d.fNor[3 * f + 2]), p: new V3(d.fPt[3 * f], d.fPt[3 * f + 1], d.fPt[3 * f + 2]) } : null,
    dica: (plana ? 'Face plana' : 'Face curva') + ' · ' + fArea(d.fArea[f])
  });
  if (E.modo === 'area') return face();
  // arestas da face sob o cursor
  let melhor = null, dMelhor = Infinity, pMelhor = null;
  const lista = cadeiasDaFace(c, f);
  for (const i of lista) {
    const cd = d.cadeias[i], q = maisProximoNaCadeia(cd, h.ponto), dt = distTela(q, h);
    if (dt < dMelhor) { dMelhor = dt; melhor = i; pMelhor = q; }
  }
  const aresta = (i, pt) => { const cd = d.cadeias[i]; return { tipo: 'aresta', corpo: c, cadeia: i, cd, ponto: pt, dica: nomeCadeia(cd) + ' · ' + fMM(cd.len) }; };
  if (E.modo === 'aresta') return melhor !== null && dMelhor <= 16 ? aresta(melhor, pMelhor) : null;
  if (E.modo === 'angulo') {
    if (melhor !== null && dMelhor <= 10 && d.cadeias[melhor].tipo === 'reta') return aresta(melhor, pMelhor);
    if (plana) return face();
    return { tipo: 'nada', dica: 'Use uma aresta reta ou uma face plana' };
  }
  // distância: vértice > ponto médio > centro de círculo > ponto na aresta > face
  let v = null, dv = 12;
  for (const i of lista) {
    const cd = d.cadeias[i]; if (cd.fechada) continue;
    const n = cd.pts.length / 3;
    for (const k of [0, n - 1]) { const p = new V3(cd.pts[3 * k], cd.pts[3 * k + 1], cd.pts[3 * k + 2]); const dt = distTela(p, h); if (dt < dv) { dv = dt; v = p; } }
  }
  if (v) return { tipo: 'ponto', sub: 'Vértice', corpo: c, ponto: v, dica: 'Vértice' };
  if (melhor !== null && dMelhor <= 9) {
    const cd = d.cadeias[melhor];
    if (cd.tipo === 'circulo') return { tipo: 'ponto', sub: 'Centro', corpo: c, cadeia: melhor, cd, ponto: new V3(...cd.c), dica: `Centro do ${cd.completo ? 'círculo' : 'arco'} Ø ${nf(cd.r * 2, 2)}` };
    if (cd.tipo === 'reta') {
      const n = cd.pts.length / 3, meio = new V3((cd.pts[0] + cd.pts[3 * n - 3]) / 2, (cd.pts[1] + cd.pts[3 * n - 2]) / 2, (cd.pts[2] + cd.pts[3 * n - 1]) / 2);
      if (distTela(meio, h) <= 10) return { tipo: 'ponto', sub: 'Ponto médio', corpo: c, cadeia: melhor, cd, ponto: meio, dica: 'Ponto médio da aresta' };
    }
    return { tipo: 'ponto', sub: 'Ponto na aresta', corpo: c, cadeia: melhor, cd, ponto: pMelhor, dica: 'Ponto na aresta' };
  }
  const fc = face(); fc.dica = plana ? 'Face plana (distância perpendicular)' : 'Ponto na face';
  return fc;
}

/* ---------------- destaques ---------------- */
function linhaDaCadeia(cd, mat) {
  const arr = Array.from(cd.pts); if (cd.fechada) arr.push(cd.pts[0], cd.pts[1], cd.pts[2]);
  const g = new LineGeometry(); g.setPositions(arr);
  const l = new Line2(g, mat); l.renderOrder = 5; return l;
}
function malhaDaFace(c, f, mat) {
  // cópia só dos triângulos da face (geometria própria, descartada ao sair do destaque)
  const d = c.d, ini = d.fIni[f] * 3, fim = (d.fFim[f] + 1) * 3, arr = new Float32Array((fim - ini) * 3);
  for (let i = ini, k = 0; i < fim; i++, k += 3) { const v = 3 * d.idx[i]; arr[k] = d.pos[v]; arr[k + 1] = d.pos[v + 1]; arr[k + 2] = d.pos[v + 2]; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const m = new THREE.Mesh(g, mat); m.renderOrder = 4; return m;
}
function linha2(p1, p2, mat) { const g = new LineGeometry(); g.setPositions([p1.x, p1.y, p1.z, p2.x, p2.y, p2.z]); const l = new Line2(g, mat); l.renderOrder = 6; return l; }
function limparGrupo(g) { g.children.slice().forEach((o) => { g.remove(o); if (o.geometry) o.geometry.dispose(); }); }
let corpoHover = null;
function mostrarHover(cap) {
  limparGrupo(grupoHover); removerMarcas('hover');
  if (corpoHover) { const ant = corpoHover; corpoHover = null; pintar(ant); }
  const dica = $('dica');
  if (!cap) { dica.classList.add('oculto'); tela.style.cursor = ''; pedir(); return; }
  dica.textContent = cap.dica; dica.classList.remove('oculto');
  tela.style.cursor = cap.tipo === 'nada' ? 'not-allowed' : 'pointer';
  if (cap.tipo === 'corpo') { corpoHover = cap.corpo; pintar(cap.corpo); }
  else if (cap.tipo === 'face') grupoHover.add(malhaDaFace(cap.corpo, cap.face, matFaceHover));
  else if (cap.tipo === 'aresta') grupoHover.add(linhaDaCadeia(cap.cd, matLinhaHover));
  else if (cap.tipo === 'ponto') { if (cap.cd) grupoHover.add(linhaDaCadeia(cap.cd, matLinhaHover)); novaMarca(cap.ponto, 'ponto hov', '', 'hover'); }
  pedir();
}

/* ---------------- medições ---------------- */
function limparMedicoes(tudo) {
  E.selArestas = []; E.selFaces = []; E.medDist = []; E.medAng = []; E.pend = null;
  limparGrupo(grupoMed); limparGrupo(grupoHover);
  removerMarcas('med'); removerMarcas('pend'); removerMarcas('hover');
  if (tudo) { E.corpos.forEach((c) => marcarCorpo(c, false)); atualizarPropriedades(); }
  desenharPainel(); pedir();
}
function redesenharMedicoes() {
  limparGrupo(grupoMed); removerMarcas('med'); removerMarcas('pend');
  E.selArestas.forEach((a) => grupoMed.add(linhaDaCadeia(a.cd, matLinhaSel)));
  E.selFaces.forEach((f) => grupoMed.add(malhaDaFace(f.corpo, f.face, matFaceSel)));
  E.medDist.forEach((m, i) => {
    grupoMed.add(linha2(m.p1, m.p2, matLinhaMed));
    novaMarca(m.p1, 'ponto', '', 'med'); novaMarca(m.p2, 'ponto', '', 'med');
    novaMarca(new V3().addVectors(m.p1, m.p2).multiplyScalar(0.5), 'rotulo', `D${i + 1}  ${fMM(m.d)}`, 'med');
  });
  E.medAng.forEach((m, i) => {
    m.itens.forEach((it) => grupoMed.add(it.tipo === 'aresta' ? linhaDaCadeia(it.cd, matLinhaSel) : malhaDaFace(it.corpo, it.face, matFaceSel)));
    novaMarca(new V3().addVectors(m.itens[0].ponto, m.itens[1].ponto).multiplyScalar(0.5), 'rotulo', `A${i + 1}  ${fAng(m.ang)}`, 'med');
  });
  if (E.pend) {
    const p = E.pend;
    if (p.tipo === 'aresta') grupoMed.add(linhaDaCadeia(p.cd, matLinhaSel));
    else if (p.tipo === 'face') grupoMed.add(malhaDaFace(p.corpo, p.face, matFaceSel));
    if (p.tipo !== 'aresta') novaMarca(p.ponto, 'ponto', '', 'pend');
  }
  pedir();
}
function medirDistancia(a, b) {
  const pa = a.plano, pb = b.plano;
  if (pa && pb) {
    const cos = Math.abs(pa.n.dot(pb.n));
    if (cos > 0.9999995) {
      const s = new V3().subVectors(pb.p, a.ponto).dot(pa.n);
      return { d: Math.abs(s), p1: a.ponto.clone(), p2: a.ponto.clone().addScaledVector(pa.n, s), desc: 'Entre faces paralelas (perpendicular)' };
    }
    const r = pontoPonto(a.ponto, b.ponto); r.desc = `Entre os pontos clicados · faces não paralelas (${fAng(Math.acos(Math.min(1, cos)))})`; return r;
  }
  if (pa || pb) {
    const pl = pa || pb, pt = pa ? b.ponto : a.ponto;
    const s = new V3().subVectors(pt, pl.p).dot(pl.n);
    return { d: Math.abs(s), p1: pt.clone(), p2: pt.clone().addScaledVector(pl.n, -s), desc: `${pa ? (b.sub || 'Ponto') : (a.sub || 'Ponto')} à face plana (perpendicular)` };
  }
  const r = pontoPonto(a.ponto, b.ponto); r.desc = `${a.sub || 'Ponto'} a ${(b.sub || 'ponto').toLowerCase()}`; return r;
}
function pontoPonto(p1, p2) { return { d: p1.distanceTo(p2), p1: p1.clone(), p2: p2.clone(), dx: Math.abs(p2.x - p1.x), dy: Math.abs(p2.y - p1.y), dz: Math.abs(p2.z - p1.z) }; }
function medirAngulo(a, b) {
  const dirA = a.tipo === 'aresta' ? new V3(...a.cd.dir) : null, dirB = b.tipo === 'aresta' ? new V3(...b.cd.dir) : null;
  let ang, desc;
  if (dirA && dirB) { ang = Math.acos(Math.min(1, Math.abs(dirA.dot(dirB)))); desc = 'Entre arestas'; }
  else if (!dirA && !dirB) { ang = Math.acos(Math.min(1, Math.abs(a.plano.n.dot(b.plano.n)))); desc = 'Entre faces planas'; }
  else { const d = dirA || dirB, n = (dirA ? b : a).plano.n; ang = Math.asin(Math.min(1, Math.abs(d.dot(n)))); desc = 'Entre aresta e face'; return { ang, comp: Math.PI / 2 - ang, desc, itens: [a, b] }; }
  return { ang, sup: Math.PI - ang, desc, itens: [a, b] };
}
function clicar(cap) {
  if (!cap || cap.tipo === 'nada') return;
  if (E.modo === 'corpo') { marcarCorpo(cap.corpo, !cap.corpo.sel); aposSelecao(); return; }
  if (E.modo === 'aresta') {
    const i = E.selArestas.findIndex((a) => a.corpo === cap.corpo && a.cadeia === cap.cadeia);
    if (i >= 0) E.selArestas.splice(i, 1); else E.selArestas.push(cap);
  } else if (E.modo === 'area') {
    const i = E.selFaces.findIndex((a) => a.corpo === cap.corpo && a.face === cap.face);
    if (i >= 0) E.selFaces.splice(i, 1); else E.selFaces.push(cap);
  } else if (E.modo === 'distancia') {
    if (!E.pend) E.pend = cap; else { E.medDist.push(medirDistancia(E.pend, cap)); E.pend = null; }
  } else if (E.modo === 'angulo') {
    if (!E.pend) E.pend = cap; else { E.medAng.push(medirAngulo(E.pend, cap)); E.pend = null; }
  }
  redesenharMedicoes(); desenharPainel();
}

/* ---------------- painel de medição ---------------- */
const TXT_MODO = {
  corpo: 'Clique em um corpo para selecionar. Cada clique soma à seleção; clique de novo para retirar.',
  distancia: 'Clique em dois pontos. O cursor captura vértice, ponto médio, centro de círculo e face plana (distância perpendicular).',
  aresta: 'Clique nas arestas. Cada clique soma ao comprimento total. Círculos e arcos mostram raio e diâmetro.',
  area: 'Clique nas faces. Cada clique soma à área total; clique de novo para retirar.',
  angulo: 'Clique em duas referências: aresta reta ou face plana.'
};
function desenharPainel() {
  const cx = $('medicao'); let h = `<p class="nota">${TXT_MODO[E.modo]}</p>`;
  if (!E.corpos.length) { cx.innerHTML = h; atualizarResumo(); return; }
  if (E.modo === 'corpo') {
    const sel = E.corpos.filter((c) => c.sel);
    if (sel.length) {
      h += '<table class="lista"><tr><th>Corpo</th><th class="n">Peso</th></tr>';
      sel.slice(0, 200).forEach((c) => { h += `<tr><td title="${esc(c.nome)} · ${esc(matDe(c).nome)} · ${nf(densDe(c), 0)} kg/m³">${esc(c.nome)}</td><td class="n">${medindo() ? '…' : c.d.fechado ? fPeso(pesoDe(c)) : 'aberto'}</td></tr>`; });
      if (sel.length > 200) h += `<tr><td colspan="2">… e mais ${sel.length - 200}</td></tr>`;
      h += '</table>';
    }
  } else if (E.modo === 'distancia') {
    if (E.pend) h += '<p class="pend">Primeiro ponto marcado. Clique no segundo.</p>';
    E.medDist.forEach((m, i) => {
      h += `<div class="item"><div class="it-t"><b>D${i + 1}</b><span class="val">${fMM(m.d)}</span></div><div class="it-d">${esc(m.desc)}${m.dx !== undefined ? `<br>ΔX ${nf(m.dx, 2)} · ΔY ${nf(m.dy, 2)} · ΔZ ${nf(m.dz, 2)} mm` : ''}</div></div>`;
    });
  } else if (E.modo === 'aresta') {
    let tot = 0;
    E.selArestas.forEach((a, i) => {
      const cd = a.cd; tot += cd.len; let det = '';
      if (cd.tipo === 'circulo') det = `Ø ${nf(cd.r * 2, 2)} · R ${nf(cd.r, 2)} mm${cd.completo ? '' : ' · ângulo ' + fAng(cd.ang)}`;
      else if (cd.tipo === 'curva') det = 'Comprimento aproximado pela malha';
      h += `<div class="item"><div class="it-t"><b>${i + 1}. ${nomeCadeia(cd)}</b><span class="val">${fMM(cd.len)}</span></div>${det ? `<div class="it-d">${det}</div>` : ''}</div>`;
    });
    if (E.selArestas.length > 1) h += `<div class="total"><span>Comprimento total (${E.selArestas.length} arestas)</span><b>${fMM(tot)}</b></div>`;
  } else if (E.modo === 'area') {
    let tot = 0;
    E.selFaces.forEach((f, i) => {
      const d = f.corpo.d, a = d.fArea[f.face]; tot += a;
      h += `<div class="item"><div class="it-t"><b>${i + 1}. ${f.plana ? 'Face plana' : 'Face curva'}</b><span class="val">${fArea(a)}</span></div><div class="it-d">${nf(a, 2)} mm² · perímetro ${fMM(d.fPer[f.face])}</div></div>`;
    });
    if (E.selFaces.length > 1) h += `<div class="total"><span>Área total (${E.selFaces.length} faces)</span><b>${fArea(tot)}</b></div>`;
  } else if (E.modo === 'angulo') {
    if (E.pend) h += '<p class="pend">Primeira referência marcada. Clique na segunda.</p>';
    E.medAng.forEach((m, i) => { h += `<div class="item"><div class="it-t"><b>A${i + 1}</b><span class="val">${fAng(m.ang)}</span></div><div class="it-d">${m.desc} · ${m.comp !== undefined ? 'com a normal da face ' + fAng(m.comp) : 'suplementar ' + fAng(m.sup)}</div></div>`; });
  }
  cx.innerHTML = h; atualizarResumo();
}
/* resumo do resultado atual sobre o visor, usado quando o painel direito está oculto */
function atualizarResumo() {
  const el = $('resumo'); let h = '';
  if (!E.painel && E.corpos.length) {
    if (E.modo === 'corpo') { const es = escopo(), s = somar(es.lista); h = esc(es.txt) + (medindo() ? ' · calculando peso…' : s.vol > 0 ? ' · <b>' + fPeso(s.peso) + '</b>' : ''); }
    else if (E.modo === 'distancia') { const n = E.medDist.length; h = E.pend ? 'Clique no segundo ponto' : n ? `D${n} <b>${fMM(E.medDist[n - 1].d)}</b>` : ''; }
    else if (E.modo === 'aresta') { const n = E.selArestas.length, t = E.selArestas.reduce((a, x) => a + x.cd.len, 0);
      if (n === 1) { const cd = E.selArestas[0].cd; h = `${nomeCadeia(cd)} <b>${fMM(cd.len)}</b>` + (cd.tipo === 'circulo' ? ' · Ø ' + nf(cd.r * 2, 2) : ''); } else if (n > 1) h = `Comprimento total (${n} arestas) <b>${fMM(t)}</b>`; }
    else if (E.modo === 'area') { const n = E.selFaces.length, t = E.selFaces.reduce((a, f) => a + f.corpo.d.fArea[f.face], 0);
      if (n === 1) h = `${E.selFaces[0].plana ? 'Face plana' : 'Face curva'} <b>${fArea(t)}</b>`; else if (n > 1) h = `Área total (${n} faces) <b>${fArea(t)}</b>`; }
    else if (E.modo === 'angulo') { const n = E.medAng.length; h = E.pend ? 'Clique na segunda referência' : n ? `A${n} <b>${fAng(E.medAng[n - 1].ang)}</b>` : ''; }
  }
  el.innerHTML = h; el.classList.toggle('oculto', !h);
}
function aplicarBarras() {
  const app = document.querySelector('.app');
  app.classList.toggle('sem-lateral', !E.lateral); app.classList.toggle('sem-painel', !E.painel);
  const bl = $('bt-lateral'), bp = $('bt-painel');
  bl.setAttribute('aria-expanded', String(E.lateral)); bl.title = (E.lateral ? 'Recolher' : 'Expandir') + ' a estrutura (tecla B alterna as duas barras)'; bl.setAttribute('aria-label', bl.title);
  bp.setAttribute('aria-expanded', String(E.painel)); bp.title = (E.painel ? 'Recolher' : 'Expandir') + ' o painel de resultados (tecla B alterna as duas barras)'; bp.setAttribute('aria-label', bp.title);
  prefs.gravar('lateral', E.lateral ? 1 : 0); prefs.gravar('painel', E.painel ? 1 : 0);
  atualizarResumo(); redimensionar();
}
function textoResultados() {
  const L = [], es = escopo(), s = somar(es.lista);
  L.push('SATUS Visualizador STEP ' + APP.versao + (E.arquivo ? ' - ' + E.arquivo.nome : ''));
  L.push(es.txt);
  if (medindo()) L.push('Peso, volume, área e centro de gravidade ainda em cálculo: copie de novo em instantes.');
  else if (s.vol > 0) { L.push('Peso: ' + fPeso(s.peso)); L.push('Volume: ' + fVol(s.vol)); }
  Array.from(s.mats.values()).sort((x, y) => y.kg - x.kg).forEach((g) => L.push(`  ${g.nome} (${nf(g.dens, 0)} kg/m³, ${g.arq ? 'do arquivo' : 'informada'}): ${g.n} corpo(s), ${fPeso(g.kg)}`));
  if (!medindo()) L.push('Área de superfície: ' + fArea(s.area));
  if (s.cg && !medindo()) L.push(`Centro de gravidade (mm): X ${nf(s.cg.x, 1)}; Y ${nf(s.cg.y, 1)}; Z ${nf(s.cg.z, 1)}`);
  if (!s.caixa.isEmpty()) { const d = s.caixa.getSize(new V3()); L.push(`Caixa envolvente (mm): ${nf(d.x, 1)} x ${nf(d.y, 1)} x ${nf(d.z, 1)}`); }
  E.medDist.forEach((m, i) => L.push(`D${i + 1}: ${fMM(m.d)} (${m.desc})`));
  E.selArestas.forEach((a, i) => L.push(`Aresta ${i + 1}: ${nomeCadeia(a.cd)} ${fMM(a.cd.len)}${a.cd.tipo === 'circulo' ? ' Ø ' + nf(a.cd.r * 2, 2) : ''}`));
  if (E.selArestas.length > 1) L.push('Comprimento total: ' + fMM(E.selArestas.reduce((t, a) => t + a.cd.len, 0)));
  E.selFaces.forEach((f, i) => L.push(`Face ${i + 1}: ${fArea(f.corpo.d.fArea[f.face])}`));
  if (E.selFaces.length > 1) L.push('Área total: ' + fArea(E.selFaces.reduce((t, f) => t + f.corpo.d.fArea[f.face], 0)));
  E.medAng.forEach((m, i) => L.push(`A${i + 1}: ${fAng(m.ang)} (${m.desc})`));
  if (E.exato) L.push('Volume, área e centro de gravidade exatos do CAD (conversor local); distâncias, arestas e ângulos pela malha (precisão ' + NOME_NIVEL[E.nivel] + ').');
  else L.push('Valores calculados pela malha (precisão ' + NOME_NIVEL[E.nivel] + ')' + (ERRO_NIVEL_NAVEGADOR[E.nivel] ? '; peso e volume aproximados (erro de até ' + ERRO_NIVEL_NAVEGADOR[E.nivel] + ').' : '.'));
  return L.join('\n');
}

/* ---------------- eventos ---------------- */
let toastT = null;
function aviso(txt) { const t = $('toast'); t.textContent = txt; t.classList.add('vis'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('vis'), 4200); }

let baixo = null, hoverEv = null, hoverPend = false;
renderer.domElement.addEventListener('pointerdown', (ev) => { baixo = { x: ev.clientX, y: ev.clientY, b: ev.button }; });
renderer.domElement.addEventListener('pointerup', (ev) => {
  if (!baixo) return;
  const moveu = Math.hypot(ev.clientX - baixo.x, ev.clientY - baixo.y) > 4, b = baixo.b; baixo = null;
  if (moveu || b !== 0 || !E.corpos.length) return;
  clicar(capturar(raio(ev)));
});
renderer.domElement.addEventListener('pointermove', (ev) => {
  if (ev.buttons) { if (E.hover) { E.hover = null; mostrarHover(null); } return; }
  hoverEv = ev;
  if (!hoverPend) { hoverPend = true; requestAnimationFrame(() => { hoverPend = false; if (!E.corpos.length || !hoverEv || interagindo) return; const cap = capturar(raio(hoverEv)); E.hover = cap; mostrarHover(cap); }); }
});
renderer.domElement.addEventListener('pointerleave', () => { hoverEv = null; E.hover = null; mostrarHover(null); });
renderer.domElement.addEventListener('contextmenu', (ev) => ev.preventDefault());

function definirModo(m) {
  E.modo = m; E.pend = null;
  document.querySelectorAll('#modos button').forEach((b) => { const at = b.dataset.modo === m; b.classList.toggle('ativo', at); b.setAttribute('aria-pressed', String(at)); });
  redesenharMedicoes(); desenharPainel(); mostrarHover(null);
}
document.querySelectorAll('#modos button').forEach((b) => { b.onclick = () => definirModo(b.dataset.modo); });
document.querySelectorAll('#vistas button').forEach((b) => { b.onclick = () => { if (b.dataset.vista === 'enq') enquadrar(null); else enquadrar(b.dataset.vista); }; });
function alternador(id, ini, fn) { const b = $(id); const set = (v) => { b.classList.toggle('ativo', v); b.setAttribute('aria-pressed', String(v)); }; set(ini); b.onclick = () => { const v = !b.classList.contains('ativo'); set(v); fn(v); }; }
alternador('bt-arestas', true, (v) => { E.arestas = v; if (lote) lote.linhas.visible = v; pedir(); });
alternador('bt-persp', false, (v) => trocarProjecao(v));
alternador('bt-transp', false, (v) => { E.transp = v; aplicarTransparencia(); });
$('bt-vertical').onclick = () => { E.vertical = E.vertical === 'Y' ? 'Z' : 'Y'; prefs.gravar('vertical', E.vertical); $('bt-vertical').textContent = 'Vertical: ' + E.vertical; criarControles(); enquadrar('iso'); };
$('bt-limpar').onclick = () => limparMedicoes(E.modo === 'corpo');
$('bt-copiar').onclick = async () => {
  const txt = textoResultados();
  try { await navigator.clipboard.writeText(txt); aviso('Resultados copiados.'); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); aviso('Resultados copiados.'); } catch (e2) { aviso('Não foi possível copiar.'); } ta.remove(); }
};
$('bt-abrir').onclick = () => $('arq').click();
$('bt-abrir2').onclick = () => $('arq').click();
$('arq').onchange = (ev) => { const f = ev.target.files[0]; ev.target.value = ''; if (f) abrirArquivo(f); };
['dragenter', 'dragover'].forEach((t) => window.addEventListener(t, (ev) => { ev.preventDefault(); $('visor').classList.add('solta'); }));
['dragleave', 'drop'].forEach((t) => window.addEventListener(t, (ev) => { ev.preventDefault(); if (t === 'drop' || ev.relatedTarget === null) $('visor').classList.remove('solta'); }));
window.addEventListener('drop', (ev) => { const f = ev.dataTransfer && ev.dataTransfer.files[0]; if (f) abrirArquivo(f); });
$('qualidade').value = E.qualidade;
async function reprocessar(nivelForcado) {
  if (!E.arquivo || E.carregando) return;
  E.carregando = true; progresso('Reprocessando com a nova precisão…', 0.05);
  try { await carregar(nivelForcado); } catch (e) { aviso('Falha ao reprocessar: ' + (e.message || e)); }
  E.carregando = false; $('carregando').classList.add('oculto');
}
$('qualidade').onchange = (ev) => { E.qualidade = ev.target.value; prefs.gravar('qualidade', E.qualidade); reprocessar(); };
/* Refinar: reabre o arquivo um nível acima (ex.: para medir superfícies curvas), sem mudar a preferência */
function proximoNivel() { const i = NIVEIS.indexOf(E.nivel); return i >= 0 && i < NIVEIS.indexOf('normal') ? NIVEIS[i + 1] : null; }
function mostrarRefinar() {
  const b = $('bt-refinar'), prox = E.arquivo && proximoNivel();
  b.classList.toggle('oculto', !prox);
  if (prox) { b.textContent = 'Refinar malha: ' + NOME_NIVEL[prox]; b.title = `Reabre o arquivo com a malha ${NOME_NIVEL[prox]} (curvas mais suaves e medidas em superfícies curvas mais precisas). Leva o tempo de uma nova abertura.`; }
}
$('bt-refinar').onclick = () => { const prox = proximoNivel(); if (prox) reprocessar(prox); };
$('bt-mostrar').onclick = () => { E.corpos.forEach((c) => visibilidade(c, true)); document.querySelectorAll('#arvore input').forEach((i) => { i.checked = true; }); atualizarPropriedades(); pedir(); };
$('bt-ocultar').onclick = () => { const s = E.corpos.filter((c) => c.sel); if (!s.length) return; s.forEach((c) => { visibilidade(c, false); marcarCorpo(c, false); }); aposSelecao(); };
$('bt-isolar').onclick = () => { const s = E.corpos.filter((c) => c.sel); if (!s.length) return; E.corpos.forEach((c) => visibilidade(c, c.sel)); atualizarPropriedades(); enquadrar(null); };
$('bt-arv-todos').onclick = () => abrirArvore($('bt-arv-todos').getAttribute('aria-expanded') !== 'true');
let buscaT = null;
$('busca').addEventListener('input', () => { clearTimeout(buscaT); buscaT = setTimeout(filtrarArvore, 120); });
$('busca').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') { clearTimeout(buscaT); filtrarArvore(); if (!$('busca').value.trim()) return; const cs = corposFiltrados(); if (cs.length) { cs.forEach((c) => marcarCorpo(c, true)); aposSelecao(); aviso(cs.length + ' corpo(s) selecionado(s).'); } }
  else if (ev.key === 'Escape') { $('busca').value = ''; filtrarArvore(); }
});

/* materiais do arquivo: aviso do que foi importado e chave para usar ou não */
function infoMateriais() {
  const m = E.materiais, tot = E.corpos.length, com = E.corpos.filter((c) => c.d.mat).length, info = $('mat-info'), lin = $('lin-usar-mat');
  lin.classList.toggle('oculto', !com); $('usar-mat').checked = E.usarMat;
  let t = '';
  if (!tot || !E.fase2) t = '';
  else if (com) {
    t = `Material do arquivo em ${com} de ${tot} corpo(s).` + (com < tot ? ' Os demais usam a densidade padrão.' : '');
    if (m && m.porPosicao) t += ` ${m.porPosicao} corpo(s) vieram sem o nome da peça e foram identificados pela posição na estrutura.`;
    if (m && m.deduzidas) t += ' Unidade da densidade deduzida pela ordem de grandeza: confira os valores na tabela Materiais.';
    if (m && m.conflitos) t += ` ${m.conflitos} nome(s) de peça com densidades diferentes ficaram na densidade padrão.`;
  } else if (m && m.motivo === 'grande') t = 'Arquivo grande demais para ler os materiais. O peso usa a densidade padrão.';
  else if (m && m.pecas) t = 'O arquivo traz materiais, mas não foi possível ligá-los aos corpos pelo nome. O peso usa a densidade padrão.';
  else t = 'O arquivo não traz material nem densidade. O peso usa a densidade padrão.';
  info.textContent = t; info.classList.toggle('oculto', !t);
}
$('usar-mat').onchange = (ev) => { E.usarMat = ev.target.checked; prefs.gravar('usarmat', E.usarMat ? 1 : 0); atualizarPropriedades(); desenharPainel(); };

/* densidade */
const MATERIAIS = [['Aço carbono', 7850], ['Aço inox 304', 7900], ['Aço inox 316', 8000], ['Ferro fundido cinzento', 7200], ['Alumínio', 2700], ['Cobre', 8960], ['Latão', 8500]];
(function () {
  const s = $('material'); s.innerHTML = MATERIAIS.map(([n, d]) => `<option value="${d}">${n} · ${d.toLocaleString('pt-BR')}</option>`).join('') + '<option value="">Outro valor</option>';
  const sinc = () => { const m = MATERIAIS.find((x) => x[1] === E.dens); s.value = m ? String(m[1]) : ''; };
  $('dens').value = nf(E.dens, 0); sinc();
  s.onchange = () => { if (s.value) { E.dens = +s.value; $('dens').value = nf(E.dens, 0); prefs.gravar('dens', E.dens); atualizarPropriedades(); desenharPainel(); } else $('dens').focus(); };
  $('dens').oninput = () => { const v = lerNumero($('dens').value); const ok = v > 0 && v < 30000; $('dens').classList.toggle('erro', !ok); if (ok) { E.dens = v; prefs.gravar('dens', v); sinc(); atualizarPropriedades(); desenharPainel(); } };
  $('dens').onblur = () => { $('dens').value = nf(E.dens, 0); $('dens').classList.remove('erro'); };
})();

/* tema */
function aplicarTema(t) {
  document.documentElement.dataset.tema = t; prefs.gravar('tema', t);
  $('bt-tema').textContent = t === 'escuro' ? 'Tema claro' : 'Tema escuro'; $('bt-tema').setAttribute('aria-pressed', String(t === 'escuro'));
  const c = corTema();
  renderer.setClearColor(c.fundo, 1);
  matAresta.color.setHex(c.aresta); matAresta.opacity = c.opAresta;
  matLinhaSel.color.setHex(c.realce); matLinhaHover.color.setHex(c.hover); matLinhaMed.color.setHex(c.medida);
  matFaceSel.color.setHex(c.realce); matFaceHover.color.setHex(c.hover);
  E.corpos.forEach((cp) => { if (cp.sel) pintar(cp); });
  pedir();
}
$('bt-tema').onclick = () => aplicarTema(document.documentElement.dataset.tema === 'escuro' ? 'claro' : 'escuro');

$('bt-lateral').onclick = () => { E.lateral = !E.lateral; aplicarBarras(); };
$('bt-painel').onclick = () => { E.painel = !E.painel; aplicarBarras(); };

/* sobre */
$('bt-sobre').onclick = () => $('modal-sobre').classList.remove('oculto');
$('bt-fechar-sobre').onclick = () => $('modal-sobre').classList.add('oculto');
$('modal-sobre').addEventListener('click', (ev) => { if (ev.target === $('modal-sobre')) $('modal-sobre').classList.add('oculto'); });
window.addEventListener('keydown', (ev) => {
  if (ev.target && /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName)) return;
  if (ev.key === 'Escape') { if (!$('modal-sobre').classList.contains('oculto')) $('modal-sobre').classList.add('oculto'); else if (E.pend) { E.pend = null; redesenharMedicoes(); desenharPainel(); } else limparMedicoes(E.modo === 'corpo'); }
  else if (ev.key === 'f' || ev.key === 'F') enquadrar(null);
  else if (ev.key === 'b' || ev.key === 'B') { const v = !(E.lateral || E.painel); E.lateral = v; E.painel = v; aplicarBarras(); }
});

/* ---------------- início ---------------- */
matLinhaSel = matLinha(0x6F8259, 4); matLinhaHover = matLinha(0xA9C18A, 4); matLinhaMed = matLinha(0x231F20, 2.5);
$('placa-sobre').textContent = 'Placa de vídeo em uso pelo navegador: ' + PLACA.nome + (PLACA.software ? ' (sem aceleração por hardware)' : '') + '.';
if (PLACA.software) setTimeout(() => aviso('O navegador está desenhando sem a placa de vídeo (aceleração por hardware desligada): girar o modelo fica lento. Veja "Sobre o Visualizador".'), 1500);
$('versao').textContent = 'v' + APP.versao; $('versao-lat').textContent = 'v' + APP.versao; $('versao-sobre').textContent = 'Versão ' + APP.versao + ' · ' + APP.data;
$('bt-vertical').textContent = 'Vertical: ' + E.vertical;
criarControles();
aplicarTema(prefs.ler('tema', 'claro'));
aplicarBarras(); enquadrar('iso');
atualizarPropriedades(); desenharPainel();
verificarConversor();
window.addEventListener('focus', () => { if (!E.carregando) verificarConversor(); });
// teste: gira a câmera em torno do alvo como o mouse faria (dispara o mesmo evento 'change')
const girarTeste = (rad) => { const v = cam.position.clone().sub(ctrl.target).applyAxisAngle(cam.up, rad); cam.position.copy(ctrl.target).add(v); ctrl.update(); };
window.SATUS_VISOR = { girarTeste, GIRO, PLACA, E, CONV, verificarConversor, abrirArquivo, lote: () => lote, renderer, reprocessar, pedir, enquadrar, definirModo, capturar, clicar, paraTela };   // apoio a testes
