/* SATUS Visualizador STEP - núcleo de leitura e medição.
   Roda dentro de um Web Worker (ou na página, como alternativa).
   Entrada: bytes do arquivo. Saída: malhas, arestas, áreas, volumes e árvore. */
(function (G) {
  'use strict';

  var QUALIDADES = {
    muito_leve: { linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.003, angularDeflection: 0.9 },
    leve: { linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5 },
    rapida: { linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5 },   // nome antigo de "leve"
    normal: { linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.0002, angularDeflection: 0.1 },
    alta: { linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.00005, angularDeflection: 0.05 }
  };

  /* ---------- solda de vértices por posição (com tolerância) ---------- */
  function soldar(P, nV, tol) {
    var cel = tol * 2, inv = 1 / cel;
    var mapa = new Map();
    var prox = new Int32Array(nV).fill(-1);      // encadeamento de colisões do hash
    var rep = new Int32Array(nV);                // vértice -> id soldado
    var repPos = [];                             // id soldado -> índice do vértice original
    var tol2 = tol * tol;
    for (var v = 0; v < nV; v++) {
      var x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2];
      var bx = Math.floor(x * inv - 0.5), by = Math.floor(y * inv - 0.5), bz = Math.floor(z * inv - 0.5);
      var achou = -1;
      for (var k = 0; k < 8 && achou < 0; k++) {
        var cx = bx + (k & 1), cy = by + ((k >> 1) & 1), cz = bz + ((k >> 2) & 1);
        var h = (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663) ^ Math.imul(cz, 83492791)) | 0;
        var u = mapa.get(h);
        while (u !== undefined && u >= 0) {
          var dx = P[3 * u] - x, dy = P[3 * u + 1] - y, dz = P[3 * u + 2] - z;
          if (dx * dx + dy * dy + dz * dz <= tol2) { achou = u; break; }
          u = prox[u];
        }
      }
      if (achou >= 0) { rep[v] = rep[achou]; continue; }
      var ix = Math.floor(x * inv), iy = Math.floor(y * inv), iz = Math.floor(z * inv);
      var hh = (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) | 0;
      var ant = mapa.get(hh);
      prox[v] = ant === undefined ? -1 : ant;
      mapa.set(hh, v);
      rep[v] = repPos.length; repPos.push(v);
    }
    return { rep: rep, repPos: repPos };
  }

  function circuncentro(a, b, c) {
    var abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    var acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    var nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx;
    var n2 = nx * nx + ny * ny + nz * nz;
    if (n2 < 1e-30) return null;
    var ab2 = abx * abx + aby * aby + abz * abz, ac2 = acx * acx + acy * acy + acz * acz;
    // centro = a + (ac2*(n x ab)... fórmula clássica
    var ux = (ny * abz - nz * aby), uy = (nz * abx - nx * abz), uz = (nx * aby - ny * abx);   // n x ab
    var vx = (acy * nz - acz * ny), vy = (acz * nx - acx * nz), vz = (acx * ny - acy * nx);   // ac x n
    var k = 1 / (2 * n2);
    var ox = (ux * ac2 + vx * ab2) * k, oy = (uy * ac2 + vy * ab2) * k, oz = (uz * ac2 + vz * ab2) * k;
    var nn = Math.sqrt(n2);
    return { c: [a[0] + ox, a[1] + oy, a[2] + oz], r: Math.sqrt(ox * ox + oy * oy + oz * oz), n: [nx / nn, ny / nn, nz / nn] };
  }

  /* classifica uma cadeia de pontos: reta, círculo/arco ou curva */
  function classificar(pts, fechada, tol) {
    var n = pts.length / 3, i, len = 0;
    for (i = 1; i < n; i++) len += Math.hypot(pts[3 * i] - pts[3 * i - 3], pts[3 * i + 1] - pts[3 * i - 2], pts[3 * i + 2] - pts[3 * i - 1]);
    if (fechada) len += Math.hypot(pts[0] - pts[3 * n - 3], pts[1] - pts[3 * n - 2], pts[2] - pts[3 * n - 1]);
    var res = { tipo: 'curva', len: len };
    if (!fechada) {
      // reta: todos os pontos sobre o segmento entre os extremos
      var ax = pts[0], ay = pts[1], az = pts[2], bx = pts[3 * n - 3], by = pts[3 * n - 2], bz = pts[3 * n - 1];
      var dx = bx - ax, dy = by - ay, dz = bz - az, L = Math.hypot(dx, dy, dz);
      if (L > 0) {
        var reta = true, lim = Math.max(tol * 4, L * 1e-7);
        for (i = 1; i < n - 1 && reta; i++) {
          var px = pts[3 * i] - ax, py = pts[3 * i + 1] - ay, pz = pts[3 * i + 2] - az;
          var cx = py * dz - pz * dy, cy = pz * dx - px * dz, cz = px * dy - py * dx;
          if (Math.hypot(cx, cy, cz) / L > lim) reta = false;
        }
        if (reta) { res.tipo = 'reta'; res.len = L; res.dir = [dx / L, dy / L, dz / L]; return res; }
      }
    }
    var nPts = n;
    if ((fechada && nPts >= 6) || (!fechada && nPts >= 4)) {
      var i0 = 0, i1, i2;
      if (fechada) { i1 = Math.floor(nPts / 3); i2 = Math.floor(2 * nPts / 3); } else { i1 = Math.floor((nPts - 1) / 2); i2 = nPts - 1; }
      var g = function (k) { return [pts[3 * k], pts[3 * k + 1], pts[3 * k + 2]]; };
      var cc = circuncentro(g(i0), g(i1), g(i2));
      if (cc && isFinite(cc.r) && cc.r > 0) {
        var eps = cc.r * 2e-5 + tol * 4, ok = true;
        for (i = 0; i < nPts && ok; i++) {
          var qx = pts[3 * i] - cc.c[0], qy = pts[3 * i + 1] - cc.c[1], qz = pts[3 * i + 2] - cc.c[2];
          if (Math.abs(Math.hypot(qx, qy, qz) - cc.r) > eps) ok = false;
          else if (Math.abs(qx * cc.n[0] + qy * cc.n[1] + qz * cc.n[2]) > eps) ok = false;
        }
        if (ok) {
          var ang = 0;
          if (fechada) ang = 2 * Math.PI;
          else for (i = 1; i < nPts; i++) {
            var s = Math.hypot(pts[3 * i] - pts[3 * i - 3], pts[3 * i + 1] - pts[3 * i - 2], pts[3 * i + 2] - pts[3 * i - 1]);
            ang += 2 * Math.asin(Math.min(1, s / (2 * cc.r)));
          }
          res.tipo = 'circulo'; res.c = cc.c; res.r = cc.r; res.n = cc.n; res.ang = ang; res.len = cc.r * ang; res.completo = !!fechada;
          return res;
        }
      }
    }
    return res;
  }

  /* divide uma cadeia nos cantos vivos */
  function dividirCantos(ids, fechada, P, cosLim) {
    var n = ids.length;
    if (n < 3) return [{ ids: ids, fechada: false }];
    function dir(a, b) {
      var x = P[3 * b] - P[3 * a], y = P[3 * b + 1] - P[3 * a + 1], z = P[3 * b + 2] - P[3 * a + 2], l = Math.hypot(x, y, z) || 1;
      return [x / l, y / l, z / l];
    }
    function canto(i) {            // canto no vértice i (entre i-1 -> i e i -> i+1)
      var a = ids[(i - 1 + n) % n], b = ids[i], c = ids[(i + 1) % n];
      var d1 = dir(a, b), d2 = dir(b, c);
      return d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2] < cosLim;
    }
    var cantos = [], i;
    if (fechada) { for (i = 0; i < n; i++) if (canto(i)) cantos.push(i); }
    else { for (i = 1; i < n - 1; i++) if (canto(i)) cantos.push(i); }
    if (!cantos.length) return [{ ids: ids, fechada: fechada }];
    var saida = [];
    if (fechada) {
      for (var k = 0; k < cantos.length; k++) {
        var ini = cantos[k], fim = cantos[(k + 1) % cantos.length], parte = [ids[ini]], j = ini;
        do { j = (j + 1) % n; parte.push(ids[j]); } while (j !== fim);
        saida.push({ ids: parte, fechada: false });
      }
    } else {
      var ant = 0;
      cantos.push(n - 1);
      for (i = 0; i < cantos.length; i++) { saida.push({ ids: ids.slice(ant, cantos[i] + 1), fechada: false }); ant = cantos[i]; }
    }
    return saida;
  }

  function processarMalha(m, params) {
    var P = Float64Array.from(m.attributes.position.array);
    var I = Uint32Array.from(m.index.array);
    var nV = P.length / 3, nT = I.length / 3, i, t;
    var faces = m.brep_faces || [];
    var nF = faces.length;
    var triFace = new Int32Array(nT).fill(-1);
    for (i = 0; i < nF; i++) for (t = faces[i].first; t <= faces[i].last && t < nT; t++) triFace[t] = i;
    var extra = false;
    for (t = 0; t < nT; t++) if (triFace[t] < 0) { triFace[t] = nF; extra = true; }
    var nFT = nF + (extra ? 1 : 0);

    // caixa envolvente
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (i = 0; i < nV; i++) for (var k = 0; k < 3; k++) { var q = P[3 * i + k]; if (q < mn[k]) mn[k] = q; if (q > mx[k]) mx[k] = q; }
    if (!nV) { mn = [0, 0, 0]; mx = [0, 0, 0]; }
    var diag = Math.hypot(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
    var tol = Math.min(Math.max(diag * 1e-6, 1e-6), 1e-2);
    var ox = (mn[0] + mx[0]) / 2, oy = (mn[1] + mx[1]) / 2, oz = (mn[2] + mx[2]) / 2;

    // volume, área, CG e dados por face
    var fArea = new Float64Array(nFT), fNor = new Float64Array(3 * nFT), fPt = new Float64Array(3 * nFT), fPlana = new Uint8Array(nFT).fill(1);
    var fVisto = new Uint8Array(nFT);
    var vol6 = 0, cgx = 0, cgy = 0, cgz = 0, area = 0;
    var triN = new Float64Array(3 * nT);
    for (t = 0; t < nT; t++) {
      var a = 3 * I[3 * t], b = 3 * I[3 * t + 1], c = 3 * I[3 * t + 2];
      var ax = P[a] - ox, ay = P[a + 1] - oy, az = P[a + 2] - oz;
      var bx = P[b] - ox, by = P[b + 1] - oy, bz = P[b + 2] - oz;
      var cx = P[c] - ox, cy = P[c + 1] - oy, cz = P[c + 2] - oz;
      var v6 = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
      vol6 += v6; cgx += v6 * (ax + bx + cx); cgy += v6 * (ay + by + cy); cgz += v6 * (az + bz + cz);
      var ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
      var nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, nn = Math.hypot(nx, ny, nz);
      var f = triFace[t];
      fArea[f] += nn / 2; area += nn / 2;
      fNor[3 * f] += nx; fNor[3 * f + 1] += ny; fNor[3 * f + 2] += nz;
      if (nn > 0) { triN[3 * t] = nx / nn; triN[3 * t + 1] = ny / nn; triN[3 * t + 2] = nz / nn; }
      if (!fVisto[f]) { fVisto[f] = 1; fPt[3 * f] = P[a]; fPt[3 * f + 1] = P[a + 1]; fPt[3 * f + 2] = P[a + 2]; }
    }
    for (i = 0; i < nFT; i++) { var l = Math.hypot(fNor[3 * i], fNor[3 * i + 1], fNor[3 * i + 2]) || 1; fNor[3 * i] /= l; fNor[3 * i + 1] /= l; fNor[3 * i + 2] /= l; }
    for (t = 0; t < nT; t++) {
      var ff = triFace[t];
      if (!fPlana[ff]) continue;
      var d = triN[3 * t] * fNor[3 * ff] + triN[3 * t + 1] * fNor[3 * ff + 1] + triN[3 * t + 2] * fNor[3 * ff + 2];
      if (d < 0.9999995 && (triN[3 * t] || triN[3 * t + 1] || triN[3 * t + 2])) fPlana[ff] = 0;
    }
    triN = null;

    // arestas: solda + mapa
    var sd = soldar(P, nV, tol), rep = sd.rep, nW = sd.repPos.length;
    var mapa = new Map();
    var eA = [], eB = [], eF1 = [], eF2 = [], eCnt = [], eNet = [], eMulti = [];
    for (t = 0; t < nT; t++) {
      var fz = triFace[t];
      for (var e = 0; e < 3; e++) {
        var va = rep[I[3 * t + e]], vb = rep[I[3 * t + (e + 1) % 3]];
        if (va === vb) continue;
        var lo = va < vb ? va : vb, hi = va < vb ? vb : va, key = lo * nW + hi;
        var id = mapa.get(key);
        if (id === undefined) { id = eA.length; mapa.set(key, id); eA.push(lo); eB.push(hi); eF1.push(fz); eF2.push(-1); eCnt.push(0); eNet.push(0); eMulti.push(0); }
        eCnt[id]++; eNet[id] += va < vb ? 1 : -1;
        if (fz !== eF1[id]) { if (eF2[id] === -1) eF2[id] = fz; else if (fz !== eF2[id]) eMulti[id] = 1; }
      }
    }
    mapa = null;
    var nE = eA.length, fechado = nT > 0, feat = [];
    for (i = 0; i < nE; i++) {
      if ((eCnt[i] & 1) || eNet[i] !== 0) fechado = false;
      if (eF2[i] !== -1 || (eCnt[i] & 1)) feat.push(i);   // entre faces diferentes, ou borda livre
    }
    // posição (dupla precisão) de cada vértice soldado
    var W = new Float64Array(3 * nW);
    for (i = 0; i < nW; i++) { var s = 3 * sd.repPos[i]; W[3 * i] = P[s]; W[3 * i + 1] = P[s + 1]; W[3 * i + 2] = P[s + 2]; }

    // agrupa as arestas vivas por par de faces e encadeia
    function chave(id) {
      if (eMulti[id]) return -1;
      var f1 = eF1[id], f2 = eF2[id];
      if (f2 === -1) return (f1 + 1) * (nFT + 2);
      return f1 < f2 ? (f1 + 1) * (nFT + 2) + (f2 + 1) : (f2 + 1) * (nFT + 2) + (f1 + 1);
    }
    var chaves = new Float64Array(feat.length);
    for (i = 0; i < feat.length; i++) chaves[i] = chave(feat[i]);
    var ordem = feat.map(function (_, j) { return j; }).sort(function (p, q2) { return chaves[p] - chaves[q2]; });
    var angDef = (params && params.angularDeflection) || 0.5;
    var cosLim = Math.cos(Math.max(25 * Math.PI / 180, angDef * 1.6));
    var cadeias = [];
    var ini = 0;
    while (ini < ordem.length) {
      var fim = ini, kk = chaves[ordem[ini]];
      while (fim < ordem.length && chaves[ordem[fim]] === kk) fim++;
      var grupo = [];
      for (i = ini; i < fim; i++) grupo.push(feat[ordem[i]]);
      var f1g = eF1[grupo[0]], f2g = kk === -1 ? -1 : eF2[grupo[0]];
      // adjacência do grupo
      var adj = new Map();
      for (i = 0; i < grupo.length; i++) {
        var g = grupo[i];
        var la = adj.get(eA[g]); if (!la) { la = []; adj.set(eA[g], la); } la.push(g);
        var lb = adj.get(eB[g]); if (!lb) { lb = []; adj.set(eB[g], lb); } lb.push(g);
      }
      var usado = new Set();
      var andar = function (v0, g0) {
        var ids = [v0], v = v0, ge = g0;
        for (;;) {
          usado.add(ge);
          v = eA[ge] === v ? eB[ge] : eA[ge];
          ids.push(v);
          var lst = adj.get(v);
          if (lst.length !== 2) break;
          var nxt = lst[0] === ge ? lst[1] : lst[0];
          if (usado.has(nxt)) break;
          ge = nxt;
        }
        return ids;
      };
      var brutas = [];
      adj.forEach(function (lst, v) {
        if (lst.length === 2) return;
        for (var j = 0; j < lst.length; j++) if (!usado.has(lst[j])) brutas.push({ ids: andar(v, lst[j]), fechada: false });
      });
      for (i = 0; i < grupo.length; i++) if (!usado.has(grupo[i])) {
        var idsL = andar(eA[grupo[i]], grupo[i]);
        if (idsL.length > 1 && idsL[0] === idsL[idsL.length - 1]) idsL.pop();
        brutas.push({ ids: idsL, fechada: true });
      }
      for (i = 0; i < brutas.length; i++) {
        var partes = dividirCantos(brutas[i].ids, brutas[i].fechada, W, cosLim);
        for (var pj = 0; pj < partes.length; pj++) {
          var idsP = partes[pj].ids, pts = new Float64Array(3 * idsP.length);
          for (var u = 0; u < idsP.length; u++) { pts[3 * u] = W[3 * idsP[u]]; pts[3 * u + 1] = W[3 * idsP[u] + 1]; pts[3 * u + 2] = W[3 * idsP[u] + 2]; }
          var cl = classificar(pts, partes[pj].fechada, tol);
          cl.pts = pts; cl.fechada = partes[pj].fechada; cl.f1 = f1g; cl.f2 = f2g;
          cadeias.push(cl);
        }
      }
      ini = fim;
    }
    // segmentos para desenho das arestas
    var linhas = new Float32Array(feat.length * 6);
    for (i = 0; i < feat.length; i++) {
      var ea = 3 * eA[feat[i]], eb = 3 * eB[feat[i]];
      linhas[6 * i] = W[ea]; linhas[6 * i + 1] = W[ea + 1]; linhas[6 * i + 2] = W[ea + 2];
      linhas[6 * i + 3] = W[eb]; linhas[6 * i + 4] = W[eb + 1]; linhas[6 * i + 5] = W[eb + 2];
    }
    // perímetro por face
    var fPer = new Float64Array(nFT);
    for (i = 0; i < cadeias.length; i++) { if (cadeias[i].f1 >= 0) fPer[cadeias[i].f1] += cadeias[i].len; if (cadeias[i].f2 >= 0) fPer[cadeias[i].f2] += cadeias[i].len; }

    var vol = Math.abs(vol6) / 6, cg = null;
    if (fechado && Math.abs(vol6) > 0) cg = [ox + cgx / (4 * vol6), oy + cgy / (4 * vol6), oz + cgz / (4 * vol6)];

    var fIni = new Uint32Array(nFT), fFim = new Uint32Array(nFT), fCor = new Float32Array(3 * nFT).fill(-1), temCorFace = false;
    for (i = 0; i < nF; i++) {
      fIni[i] = faces[i].first; fFim[i] = faces[i].last;
      if (faces[i].color) { fCor[3 * i] = faces[i].color[0]; fCor[3 * i + 1] = faces[i].color[1]; fCor[3 * i + 2] = faces[i].color[2]; temCorFace = true; }
    }
    if (extra) { fIni[nF] = 0; fFim[nF] = 0; }
    var nor = m.attributes.normal && m.attributes.normal.array && m.attributes.normal.array.length === P.length ? Float32Array.from(m.attributes.normal.array) : null;
    // pontos de todas as cadeias num só bloco de memória (cada cadeia vê um trecho dele): ao devolver o resultado
    // à página, um bloco por corpo é transferido, e não um por aresta (centenas de milhares travavam o navegador)
    var totPts = 0;
    for (i = 0; i < cadeias.length; i++) totPts += cadeias[i].pts.length;
    var cadPts = new Float64Array(totPts);
    for (i = 0, k = 0; i < cadeias.length; i++) { cadPts.set(cadeias[i].pts, k); cadeias[i].pts = cadPts.subarray(k, k + cadeias[i].pts.length); k += cadeias[i].pts.length; }
    return {
      nome: m.name || '', cor: m.color || null,
      pos: Float32Array.from(P), nor: nor, idx: I, triFace: triFace,
      fIni: fIni, fFim: fFim, fArea: fArea, fNor: fNor, fPt: fPt, fPlana: fPlana, fPer: fPer, fCor: temCorFace ? fCor : null,
      linhas: linhas, cadeias: cadeias, cadPts: cadPts,
      volume: fechado ? vol : 0, area: area, cg: cg, fechado: fechado, min: mn, max: mx, nTri: nT, nFaces: nF
    };
  }

  /* 1a fase da abertura: só o necessário para desenhar (posições, triângulos, caixa e cores por face).
     A página mostra o modelo com isto enquanto a 2a fase calcula arestas, áreas, volumes e materiais. */
  function malhaParaVer(m) {
    var pa = m.attributes.position.array, ia = m.index.array;
    var pos = pa instanceof Float32Array ? pa.slice() : Float32Array.from(pa);
    var idx = ia instanceof Uint32Array ? ia.slice() : Uint32Array.from(ia);
    var nV = pos.length / 3, nT = idx.length / 3, i, k;
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (i = 0; i < nV; i++) for (k = 0; k < 3; k++) { var q = pos[3 * i + k]; if (q < mn[k]) mn[k] = q; if (q > mx[k]) mx[k] = q; }
    if (!nV) { mn = [0, 0, 0]; mx = [0, 0, 0]; }
    var faces = m.brep_faces || [], nF = faces.length, fCor = null, triFace = null;
    for (i = 0; i < nF && !fCor; i++) if (faces[i].color) fCor = new Float32Array(3 * (nF + 1)).fill(-1);
    if (fCor) {
      triFace = new Int32Array(nT).fill(nF);
      for (i = 0; i < nF; i++) {
        for (var t = faces[i].first; t <= faces[i].last && t < nT; t++) triFace[t] = i;
        if (faces[i].color) { fCor[3 * i] = faces[i].color[0]; fCor[3 * i + 1] = faces[i].color[1]; fCor[3 * i + 2] = faces[i].color[2]; }
      }
    }
    var na = m.attributes.normal && m.attributes.normal.array;
    var nor = na && na.length === pos.length ? Float32Array.from(na) : null;
    return { nome: m.name || '', cor: m.color || null, pos: pos, nor: nor, idx: idx, nTri: nT, nFaces: nF, min: mn, max: mx, fCor: fCor, triFace: triFace };
  }
  function transferiveisVer(r) {
    var l = [];
    r.malhas.forEach(function (m) { ['pos', 'nor', 'idx', 'fCor', 'triFace'].forEach(function (k) { if (m[k]) l.push(m[k].buffer); }); });
    return l;
  }

  function transferiveis(r) {
    var l = [];
    r.malhas.forEach(function (m) {
      ['pos', 'nor', 'idx', 'triFace', 'fIni', 'fFim', 'fArea', 'fNor', 'fPt', 'fPlana', 'fPer', 'fCor', 'linhas', 'cadPts'].forEach(function (k) { if (m[k]) l.push(m[k].buffer); });
    });
    return l;
  }

  /* ---------- materiais e densidades gravados no STEP ----------
     Estrutura padrão (AP214/AP242): PROPERTY_DEFINITION('material property', ...) ligado ao produto (peça),
     com o nome do material e a densidade. Devolve mapa nome da peça -> { nome, dens (kg/m³), deduzida }. */
  var CADEIA = "'((?:[^']|'')*)'";
  function textoStep(t) {
    return t.replace(/''/g, "'")
      .replace(/\\X2\\([0-9A-F]+)\\X0\\/g, function (_, h) { var o = ''; for (var i = 0; i + 4 <= h.length; i += 4) o += String.fromCharCode(parseInt(h.substr(i, 4), 16)); return o; })
      .replace(/\\X\\([0-9A-F]{2})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/\\S\\(.)/g, function (_, c) { return String.fromCharCode(c.charCodeAt(0) + 128); });
  }
  function todos(txt, re, fn) { var m; re.lastIndex = 0; while ((m = re.exec(txt)) !== null) fn(m); }
  var PREFIXO = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 10, DECI: 0.1, CENTI: 1e-2, MILLI: 1e-3, MICRO: 1e-6, NANO: 1e-9 };
  var UNID_NOME = { INCH: ['L', 0.0254], INCHES: ['L', 0.0254], IN: ['L', 0.0254], FOOT: ['L', 0.3048], FEET: ['L', 0.3048], FT: ['L', 0.3048], MILLIMETRE: ['L', 1e-3], MILLIMETER: ['L', 1e-3], MM: ['L', 1e-3], CENTIMETRE: ['L', 1e-2], CENTIMETER: ['L', 1e-2], METRE: ['L', 1], METER: ['L', 1],
    POUND: ['M', 0.45359237], POUNDS: ['M', 0.45359237], LB: ['M', 0.45359237], LBM: ['M', 0.45359237], POUND_MASS: ['M', 0.45359237], OUNCE: ['M', 0.028349523], SLUG: ['M', 14.5939029], GRAM: ['M', 1e-3], KILOGRAM: ['M', 1], TONNE: ['M', 1000] };
  var UNID_TXT = { 'kg/m3': 1, 'g/cm3': 1000, 'g/cc': 1000, 'kg/dm3': 1000, 'kg/l': 1000, 't/m3': 1000, 'g/mm3': 1e6, 'kg/mm3': 1e9, 't/mm3': 1e12, 'tonne/mm3': 1e12, 'kg/cm3': 1e6, 'lb/in3': 27679.9047, 'lbm/in3': 27679.9047, 'lbmass/in3': 27679.9047, 'lb/ft3': 16.018463, 'lbm/ft3': 16.018463 };
  /* ---------- produtos e estrutura da montagem (independem dos materiais) ---------- */
  var S = '\\s*', ID = '#(\\d+)', NUM = '([-+0-9.Ee]+)', TXT = '(?:' + CADEIA + '|\\$)';
  function lerProdutos(txt) {
    // cadeia produto: definição -> formação -> produto (nome)
    var pd = new Map(), form = new Map(), prod = new Map(), pds = new Map();
    todos(txt, new RegExp(ID + S + '=' + S + 'PRODUCT_DEFINITION(?:_WITH_ASSOCIATED_DOCUMENTS)?' + S + '\\(' + S + TXT + S + ',' + S + TXT + S + ',' + S + ID, 'g'), function (m) { pd.set(m[1], m[4]); });
    todos(txt, new RegExp(ID + S + '=' + S + 'PRODUCT_DEFINITION_FORMATION(?:_WITH_SPECIFIED_SOURCE)?' + S + '\\(' + S + TXT + S + ',' + S + TXT + S + ',' + S + ID, 'g'), function (m) { form.set(m[1], m[4]); });
    todos(txt, new RegExp(ID + S + '=' + S + 'PRODUCT' + S + '\\(' + S + CADEIA + S + ',' + S + TXT, 'g'), function (m) { prod.set(m[1], [textoStep(m[3] || ''), textoStep(m[2])]); });
    todos(txt, new RegExp(ID + S + '=' + S + 'PRODUCT_DEFINITION_SHAPE' + S + '\\(' + S + TXT + S + ',' + S + TXT + S + ',' + S + ID, 'g'), function (m) { pds.set(m[1], m[4]); });
    return { pd: pd, form: form, prod: prod, pds: pds };
  }
  /* estrutura: definição de produto -> filhos (NEXT_ASSEMBLY_USAGE_OCCURRENCE, na ordem do arquivo) e número de sólidos de cada peça */
  function lerEstrutura(txt, P) {
    var pd = P.pd, form = P.form, prod = P.prod, pds = P.pds;
    var nomePd = function (id) { var pr = prod.get(form.get(pd.get(id))); return pr ? (pr[0] || pr[1]) : ''; };
    var pdPorNome = new Map(), nomesProd = new Set();
    pd.forEach(function (_, id) { var n = nomePd(id); if (n) { nomesProd.add(n); if (!pdPorNome.has(n)) pdPorNome.set(n, id); } });
    var filhos = new Map(), porInstancia = new Map();
    todos(txt, new RegExp(ID + S + '=' + S + 'NEXT_ASSEMBLY_USAGE_OCCURRENCE' + S + '\\(' + S + TXT + S + ',' + S + TXT + S + ',' + S + TXT + S + ',' + S + ID + S + ',' + S + ID, 'g'), function (m) {
      var l = filhos.get(m[5]); if (!l) { l = []; filhos.set(m[5], l); } l.push(m[6]);
      var nInst = textoStep(m[3] || m[2] || '');                     // nome da instância (ex.: "Peça:1")
      if (nInst) porInstancia.set(nInst, porInstancia.has(nInst) && porInstancia.get(nInst) !== m[6] ? null : m[6]);
    });
    var repsDoPd = new Map();
    todos(txt, new RegExp('SHAPE_DEFINITION_REPRESENTATION' + S + '\\(' + S + ID + S + ',' + S + ID + S + '\\)', 'g'), function (m) { var p = pds.get(m[1]); if (!p || !pd.has(p)) return; var l = repsDoPd.get(p); if (!l) { l = []; repsDoPd.set(p, l); } l.push(m[2]); });
    var itensRep = new Map();
    todos(txt, new RegExp(ID + S + '=' + S + '[A-Z_]*SHAPE_REPRESENTATION' + S + '\\(' + S + TXT + S + ',' + S + '\\(([^)]*)\\)', 'g'), function (m) { itensRep.set(m[1], (m[3].match(/\d+/g) || [])); });
    var relRep = new Map();
    todos(txt, new RegExp('[^_A-Z]SHAPE_REPRESENTATION_RELATIONSHIP' + S + '\\(' + S + TXT + S + ',' + S + TXT + S + ',' + S + ID + S + ',' + S + ID + S + '\\)', 'g'), function (m) {
      [[m[3], m[4]], [m[4], m[3]]].forEach(function (par) { var l = relRep.get(par[0]); if (!l) { l = []; relRep.set(par[0], l); } l.push(par[1]); });
    });
    var solidos = new Set();
    todos(txt, new RegExp(ID + S + '=' + S + '(?:MANIFOLD_SOLID_BREP|BREP_WITH_VOIDS|FACETED_BREP)' + S + '\\(', 'g'), function (m) { solidos.add(m[1]); });
    var memo = new Map();
    function nSolidos(p) {
      if (memo.has(p)) return memo.get(p);
      var vistos = new Set(), n = 0;
      (repsDoPd.get(p) || []).forEach(function (r) { [r].concat(relRep.get(r) || []).forEach(function (rr) { if (vistos.has(rr)) return; vistos.add(rr); (itensRep.get(rr) || []).forEach(function (it) { if (solidos.has(it)) n++; }); }); });
      memo.set(p, n); return n;
    }
    function pdDe(nomeNo) { return pdPorNome.get(nomeNo) || porInstancia.get(nomeNo) || null; }
    return {
      nomePd: nomePd, filhos: filhos, nSolidos: nSolidos, pdDe: pdDe,
      ehProduto: function (nm) { return nomesProd.has(nm); },
      /* sequência de peças de um conjunto, na ordem do arquivo, com uma entrada por sólido */
      seq: function (nomeNo) {
        var raiz = pdDe(nomeNo); if (!raiz) return null;
        var out = [];
        (function exp(p, nivel) {
          if (nivel > 60 || out.length > 200000) return;
          var fs = filhos.get(p);
          if (fs && fs.length) { fs.forEach(function (f) { exp(f, nivel + 1); }); return; }
          var k = nSolidos(p), nm = nomePd(p); for (var i = 0; i < k; i++) out.push(nm);
        })(raiz, 0);
        return out;
      }
    };
  }
  /* A biblioteca de leitura achata os subconjuntos abaixo do primeiro nível: as peças de todos os níveis
     chegam soltas no nó do primeiro nível, na ordem da estrutura. Aqui a hierarquia é refeita a partir do STEP.
     Só troca o nó se a contagem e os nomes dos corpos conferirem com a estrutura; senão, mantém a lista plana. */
  function reconstruirArvore(raiz, est, nomesMalha) {
    var refeitos = 0;
    function refazer(no) {
      var ms = no.meshes || [], fs = no.children || [];
      if (ms.length && !fs.length) {
        var p = est.pdDe(no.name);
        if (p && (est.filhos.get(p) || []).length) {
          var pos = 0, ok = true, conjs = 0;
          var montar = function (q, nivel) {
            if (nivel > 60 || !ok) { ok = false; return null; }
            var nm = est.nomePd(q), fl = est.filhos.get(q);
            if (fl && fl.length) {
              var ch = []; fl.forEach(function (f) { var n = montar(f, nivel + 1); if (n) ch.push(n); });
              if (!ch.length) return null;
              conjs++;
              return { name: nm, meshes: [], children: ch };
            }
            var k = est.nSolidos(q), meus = [];
            for (var i = 0; i < k; i++) {
              if (pos >= ms.length) { ok = false; return null; }
              var mi = ms[pos++], nmMalha = nomesMalha[mi] || '';
              if (est.ehProduto(nmMalha) && nmMalha !== nm) { ok = false; return null; }   // nome do corpo não confere com a peça esperada
              meus.push(mi);
            }
            return k ? { name: nm, meshes: meus, children: [] } : null;
          };
          var novo = montar(p, 0);
          if (ok && novo && pos === ms.length && conjs > 1) {         // só vale a pena se houver subconjunto abaixo deste nó
            no.meshes = []; no.children = novo.children; refeitos++;
          }
        }
        return;
      }
      fs.forEach(refazer);
    }
    refazer(raiz);
    return refeitos;
  }

  function lerMateriais(bytes, base) {
    var saida = { porNome: new Map(), nPecas: 0, conflitos: 0, deduzidas: 0, motivo: '', seq: null, ehProduto: function () { return false; } };
    if (bytes.length > 700e6) { saida.motivo = 'grande'; return saida; }
    var txt = base && base.txt || new TextDecoder('latin1').decode(bytes);
    if (!/'material property'/i.test(txt)) return saida;
    // propriedades de material por definição de produto
    var props = [];
    todos(txt, new RegExp(ID + S + '=' + S + 'PROPERTY_DEFINITION' + S + '\\(' + S + "'material property'" + S + ',' + S + '(?:' + CADEIA + '|\\$)' + S + ',' + S + ID + S + '\\)', 'gi'), function (m) { props.push({ id: m[1], rot: (m[2] || '').toLowerCase(), def: m[3] }); });
    if (!props.length) return saida;
    var pdr = new Map();
    todos(txt, new RegExp(ID + S + '=' + S + 'PROPERTY_DEFINITION_REPRESENTATION' + S + '\\(' + S + ID + S + ',' + S + ID + S + '\\)', 'g'), function (m) { pdr.set(m[2], m[3]); });
    var reps = new Map();
    todos(txt, new RegExp(ID + S + '=' + S + 'REPRESENTATION' + S + '\\(' + S + CADEIA + S + ',' + S + '\\(([^)]*)\\)', 'g'), function (m) { reps.set(m[1], { nome: m[2].toLowerCase(), itens: (m[3].match(/\d+/g) || []) }); });
    var descr = new Map();
    todos(txt, new RegExp(ID + S + '=' + S + 'DESCRIPTIVE_REPRESENTATION_ITEM' + S + '\\(' + S + CADEIA + S + ',' + S + CADEIA, 'g'), function (m) { descr.set(m[1], textoStep(m[2]) || textoStep(m[3])); });
    var medidas = new Map();
    todos(txt, new RegExp(ID + S + '=' + S + 'MEASURE_REPRESENTATION_ITEM' + S + '\\(' + S + CADEIA + S + ',' + S + '[A-Z_]+' + S + '\\(' + S + NUM + S + '\\)' + S + ',' + S + ID, 'g'), function (m) { medidas.set(m[1], { rot: m[2], v: parseFloat(m[3]), un: m[4] }); });
    todos(txt, new RegExp(ID + S + '=' + S + '\\(' + S + 'MEASURE_REPRESENTATION_ITEM' + S + '\\(' + S + '\\)' + S + 'MEASURE_WITH_UNIT' + S + '\\(' + S + '[A-Z_]+' + S + '\\(' + S + NUM + S + '\\)' + S + ',' + S + ID + S + '\\)' + S + 'REPRESENTATION_ITEM' + S + '\\(' + S + CADEIA, 'g'), function (m) { medidas.set(m[1], { rot: m[4], v: parseFloat(m[2]), un: m[3] }); });
    var P = base && base.P || lerProdutos(txt), pd = P.pd, form = P.form, prod = P.prod, pds = P.pds;
    // unidades (só são lidas se houver densidade)
    var derivada = null, elem = null, unid = null, mcu = null, polegada = /CONVERSION_BASED_UNIT\s*\(\s*'INCH/i.test(txt);
    function lerUnidades() {
      derivada = new Map(); elem = new Map(); unid = new Map(); mcu = new Map();
      todos(txt, new RegExp(ID + S + '=' + S + 'DERIVED_UNIT' + S + '\\(' + S + '\\(([^)]*)\\)', 'g'), function (m) { derivada.set(m[1], (m[2].match(/\d+/g) || [])); });
      todos(txt, new RegExp(ID + S + '=' + S + 'DERIVED_UNIT_ELEMENT' + S + '\\(' + S + ID + S + ',' + S + NUM, 'g'), function (m) { elem.set(m[1], { un: m[2], exp: parseFloat(m[3]) }); });
      todos(txt, new RegExp(ID + S + '=' + S + '(?:LENGTH_|MASS_)?MEASURE_WITH_UNIT' + S + '\\(' + S + '[A-Z_]+' + S + '\\(' + S + NUM + S + '\\)' + S + ',' + S + ID, 'g'), function (m) { mcu.set(m[1], { v: parseFloat(m[2]), un: m[3] }); });
      todos(txt, /#(\d+)\s*=\s*\(([^;]*?(?:SI_UNIT|CONVERSION_BASED_UNIT)[^;]*?)\)\s*;/g, function (m) { unid.set(m[1], m[2]); });
      todos(txt, /#(\d+)\s*=\s*(SI_UNIT\s*\([^;]*?\))\s*;/g, function (m) { unid.set(m[1], m[2]); });
    }
    function fatorUnidade(id, nivel) {       // -> ['M'|'L', fator para SI] ou null
      var t = unid.get(id); if (!t || nivel > 4) return null;
      var si = /SI_UNIT\s*\(\s*(?:\.([A-Z]+)\.|\$)\s*,\s*\.([A-Z]+)\./.exec(t);
      if (si) { var pf = si[1] ? (PREFIXO[si[1]] || 1) : 1; if (si[2] === 'METRE') return ['L', pf]; if (si[2] === 'GRAM') return ['M', pf * 1e-3]; return null; }
      var cb = /CONVERSION_BASED_UNIT\s*\(\s*'((?:[^']|'')*)'\s*,\s*#(\d+)/.exec(t);
      if (cb) {
        var ref = mcu.get(cb[2]);
        if (ref) { var b = fatorUnidade(ref.un, nivel + 1); if (b) return [b[0], b[1] * ref.v]; }
        var n = UNID_NOME[cb[1].toUpperCase().replace(/\s+/g, '_')]; if (n) return n;
      }
      return null;
    }
    function densidadeSI(md) {               // -> { dens, deduzida }
      if (!(md.v > 0)) return null;
      if (!derivada) lerUnidades();
      var els = derivada.get(md.un);
      if (els) {
        var f = 1, eM = 0, eL = 0, ok = true;
        els.forEach(function (e) { var el = elem.get(e), fu = el && fatorUnidade(el.un, 0); if (!fu) { ok = false; return; } f *= Math.pow(fu[1], el.exp); if (fu[0] === 'M') eM += el.exp; else eL += el.exp; });
        if (ok && eM === 1 && eL === -3) return { dens: md.v * f, deduzida: false };
      }
      var u = md.rot.toLowerCase().replace(/[\s^*]/g, '').replace(/³/g, '3').replace(/\((.*)\)/, '$1');
      if (UNID_TXT[u]) return { dens: md.v * UNID_TXT[u], deduzida: false };
      // sem unidade confiável: deduz pela ordem de grandeza
      var v = md.v, d;
      if (v >= 300 && v <= 25000) d = v;
      else if (polegada && v >= 0.01 && v < 1) d = v * 27679.9047;
      else if (v >= 0.3 && v <= 25) d = v * 1000;
      else if (v >= 3e-7 && v <= 2.5e-5) d = v * 1e9;
      else if (v >= 3e-10 && v <= 2.5e-8) d = v * 1e12;
      else if (v >= 0.01 && v < 0.3) d = v * 27679.9047;
      else return null;
      return { dens: d, deduzida: true };
    }
    function nomesDoProduto(def) {
      var p = pd.has(def) ? def : pds.get(def);
      var pr = prod.get(form.get(pd.get(p)));
      return pr || null;
    }
    var porDef = new Map();
    props.forEach(function (pp) {
      var r = reps.get(pdr.get(pp.id)); if (!r) return;
      var reg = porDef.get(pp.def); if (!reg) { reg = {}; porDef.set(pp.def, reg); }
      r.itens.forEach(function (it) {
        if (descr.has(it) && (r.nome.indexOf('name') >= 0 || pp.rot.indexOf('name') >= 0)) reg.nome = descr.get(it);
        if (medidas.has(it) && (r.nome.indexOf('density') >= 0 || pp.rot.indexOf('density') >= 0)) reg.md = medidas.get(it);
      });
    });
    var visto = new Map();
    porDef.forEach(function (reg, def) {
      if (!reg.md) return;
      var d = densidadeSI(reg.md), nomes = nomesDoProduto(def);
      if (!d || !nomes || !(d.dens > 0)) return;
      var mat = { nome: reg.nome || '', dens: d.dens, deduzida: d.deduzida };
      saida.nPecas++; if (d.deduzida) saida.deduzidas++;
      nomes.forEach(function (nm) {
        if (!nm) return;
        var ant = visto.get(nm);
        if (ant === undefined) { visto.set(nm, mat); return; }
        if (ant && Math.abs(ant.dens - mat.dens) > 1e-6 * mat.dens) { visto.set(nm, null); saida.conflitos++; }   // mesmo nome, densidades diferentes
      });
    });
    visto.forEach(function (mat, nm) { if (mat) saida.porNome.set(nm, mat); });
    if (!saida.porNome.size) return saida;
    /* estrutura da montagem (para corpos que chegam sem o nome da peça, ex.: peça com sólido + esboço) */
    var est = base && base.est || lerEstrutura(txt, P);
    saida.ehProduto = est.ehProduto;
    saida.seq = est.seq;
    return saida;
  }

  /* etapa comum: materiais, árvore e medidas de cada corpo, a partir da saída da leitura
     (biblioteca do navegador ou conversor local; mesmo formato: root, meshes[]) */
  function processarResultado(res, bytes, ext, qualidade, progresso, t0, tLeitura, aoVer) {
    var params = QUALIDADES[qualidade] || QUALIDADES.normal;
    if (aoVer) {
      // abertura escalonada: a página já desenha o modelo; posições e triângulos não voltam na 2a fase
      aoVer({ raiz: JSON.parse(JSON.stringify(res.root)), malhas: res.meshes.map(malhaParaVer), qualidade: qualidade, origem: res.origem || 'navegador' });
    }
    // materiais do arquivo: por nome da peça (nome da malha ou do nó que a contém)
    var mats = null, matDe = [], nomeDe = [], porPosicao = 0, base = null, niveis = 0;
    if (ext === 'step' || ext === 'stp') {
      progresso && progresso('Lendo estrutura, materiais e densidades…', 0.38);
      try {
        if (bytes.length <= 700e6) {
          var txt = new TextDecoder('latin1').decode(bytes), P = lerProdutos(txt);
          base = { txt: txt, P: P, est: lerEstrutura(txt, P) };
        }
      } catch (e) { base = null; }
      try { mats = lerMateriais(bytes, base); } catch (e) { mats = null; }
      if (mats && mats.porNome.size) (function andar(no) {
        var ms = no.meshes || [];
        ms.forEach(function (mi) { var m = res.meshes[mi]; matDe[mi] = mats.porNome.get(m && m.name) || mats.porNome.get(no.name) || matDe[mi] || null; });
        // corpos sem o nome da peça: localiza a peça pela posição na estrutura do conjunto
        var soltos = ms.filter(function (mi) { return !matDe[mi] && !mats.ehProduto(res.meshes[mi].name); });
        var sq = soltos.length && mats.seq ? mats.seq(no.name) : null;
        if (sq && sq.length === ms.length && ms.every(function (mi, k) { var nm = res.meshes[mi].name; return !mats.ehProduto(nm) || nm === sq[k]; })) {
          ms.forEach(function (mi, k) { if (soltos.indexOf(mi) >= 0) { nomeDe[mi] = sq[k]; matDe[mi] = mats.porNome.get(sq[k]) || null; if (matDe[mi]) porPosicao++; } });
        } else if (sq) {
          // ordem não confere: usa a diferença (peças do conjunto que não apareceram pelo nome), se todas tiverem a mesma densidade
          var cont = new Map(); sq.forEach(function (n) { cont.set(n, (cont.get(n) || 0) + 1); });
          ms.forEach(function (mi) { var nm = res.meshes[mi].name; if (cont.get(nm)) cont.set(nm, cont.get(nm) - 1); });
          var cand = []; cont.forEach(function (q, n) { if (q > 0) cand.push(mats.porNome.get(n) || null); });
          if (cand.length && cand.every(function (c) { return c && Math.abs(c.dens - cand[0].dens) < 1e-6 * cand[0].dens && c.nome === cand[0].nome; }))
            soltos.forEach(function (mi) { matDe[mi] = cand[0]; porPosicao++; });
        }
        (no.children || []).forEach(andar);
      })(res.root);
      // subconjuntos em vários níveis (depois dos materiais, que usam a lista plana de cada nó)
      if (base) {
        try { niveis = reconstruirArvore(res.root, base.est, res.meshes.map(function (m) { return m ? m.name : ''; })); } catch (e) { niveis = 0; }
      }
      base = null;
    }
    var malhas = [], n = res.meshes.length;
    for (var i = 0; i < n; i++) {
      malhas.push(processarMalha(res.meshes[i], params));
      if (res.meshes[i].exato) aplicarExato(malhas[i], res.meshes[i].exato, res.meshes[i].fAreaExata);
      malhas[i].mat = matDe[i] || null;
      if (aoVer) { malhas[i].pos = null; malhas[i].nor = null; malhas[i].idx = null; }
      if (nomeDe[i]) malhas[i].nome = nomeDe[i];
      res.meshes[i] = null;
      if (progresso && (i % 20 === 0 || i === n - 1)) progresso('Calculando arestas, áreas e volumes… ' + (i + 1) + ' de ' + n, 0.4 + 0.6 * (i + 1) / n);
    }
    var comMat = malhas.filter(function (m) { return m.mat; }).length;
    return { raiz: res.root, malhas: malhas, qualidade: qualidade, tLeitura: tLeitura, tTotal: Date.now() - t0, conjuntosRefeitos: niveis, origem: res.origem || 'navegador', exato: !!res.exato,
      materiais: mats ? { pecas: mats.nPecas, corpos: comMat, conflitos: mats.conflitos, deduzidas: mats.deduzidas, porPosicao: porPosicao, motivo: mats.motivo } : null };
  }

  /* volume, área e CG exatos do kernel (conversor local) no lugar dos valores da malha */
  function aplicarExato(r, ex, fArea) {
    r.area = ex.area;
    if (ex.solido && ex.volume > 0) { r.volume = ex.volume; r.cg = ex.cg; r.fechado = true; }
    if (fArea) for (var f = 0; f < r.nFaces && f < fArea.length; f++) r.fArea[f] = fArea[f];
    r.exato = true;
  }

  var occtPromessa = null;
  function processar(bytes, nomeArq, qualidade, wasm, progresso, aoVer) {
    var fabrica = G.occtimportjs;
    if (!occtPromessa) occtPromessa = fabrica(wasm ? { wasmBinary: wasm } : {});
    return occtPromessa.then(function (occt) {
      var params = QUALIDADES[qualidade] || QUALIDADES.normal;
      var ext = (nomeArq.split('.').pop() || '').toLowerCase();
      progresso && progresso('Lendo a geometria…', 0.05);
      var t0 = Date.now(), res;
      if (ext === 'igs' || ext === 'iges') res = occt.ReadIgesFile(bytes, params);
      else if (ext === 'brep' || ext === 'brp') res = occt.ReadBrepFile(bytes, params);
      else res = occt.ReadStepFile(bytes, params);
      if (!res || !res.success) throw new Error('O arquivo não pôde ser lido. Verifique se é um STEP válido.');
      return processarResultado(res, bytes, ext, qualidade, progresso, t0, Date.now() - t0, aoVer);
    });
  }

  /* malha SATUS (formato 1, gerada pelo conversor local; ver docs/FORMATO_MALHA.md) -> mesma estrutura da biblioteca */
  function lerMalhaSatus(buf) {
    var u8 = new Uint8Array(buf), dv = new DataView(buf);
    var ass = String.fromCharCode.apply(null, u8.subarray(0, 8));
    if (ass !== 'SATUSMSH') throw new Error('Resposta do conversor em formato desconhecido.');
    var versao = dv.getUint32(8, true), n = dv.getUint32(12, true);
    if (versao !== 1) throw new Error('Formato de malha versão ' + versao + ' não suportado. Atualize o visualizador.');
    var cab = JSON.parse(new TextDecoder('utf-8').decode(u8.subarray(16, 16 + n))), base = 16 + n;
    function bloco(r, Tipo) { return r ? new Tipo(buf.slice(base + r[0], base + r[0] + r[1])) : null; }
    var meshes = cab.malhas.map(function (m) {
      var fi = bloco(m.fIni, Uint32Array), ff = bloco(m.fFim, Uint32Array), faces = [];
      for (var k = 0; k < fi.length; k++) faces.push({ first: fi[k], last: ff[k], color: (m.fCor && m.fCor[k]) || null });
      return { name: m.nome || '', color: m.cor || null, attributes: { position: { array: bloco(m.pos, Float32Array) } }, index: { array: bloco(m.idx, Uint32Array) },
        brep_faces: faces, exato: m.exato || null, fAreaExata: bloco(m.fArea, Float64Array) };
    });
    return { root: cab.raiz, meshes: meshes, cab: cab };
  }
  function processarMalhaSatus(buf, bytes, nomeArq, qualidade, progresso, aoVer) {
    var t0 = Date.now();
    progresso && progresso('Lendo a malha convertida…', 0.05);
    // em etapas, as medidas exatas chegam depois, separadas (lerMedidasSatus, na página)
    var lida = lerMalhaSatus(buf), res = { root: lida.root, meshes: lida.meshes, origem: 'conversor', exato: !lida.cab.etapas };
    var ext = (nomeArq.split('.').pop() || '').toLowerCase();
    return Promise.resolve(processarResultado(res, bytes, ext, lida.cab.qualidade || qualidade, progresso, t0, Date.now() - t0, aoVer));
  }

  G.SATUS_STEP = { malhaParaVer: malhaParaVer, processar: processar, processarMalhaSatus: processarMalhaSatus, lerMalhaSatus: lerMalhaSatus, processarMalha: processarMalha, lerMateriais: lerMateriais, lerProdutos: lerProdutos, lerEstrutura: lerEstrutura, reconstruirArvore: reconstruirArvore, transferiveis: transferiveis, QUALIDADES: QUALIDADES };

  // modo worker
  if (typeof G.importScripts === 'function' && typeof G.document === 'undefined') {
    G.onmessage = function (ev) {
      var d = ev.data, prog = function (txt, fr) { G.postMessage({ tipo: 'progresso', txt: txt, fr: fr }); };
      var ver = d.etapas ? function (rv) { G.postMessage({ tipo: 'ver', res: rv }, transferiveisVer(rv)); } : null;
      // o arquivo chega como Blob (sem cópia na mensagem) e é lido aqui; "bytes" fica para quem já tem o conteúdo
      (d.arq ? d.arq.arrayBuffer().then(function (b) { return new Uint8Array(b); }) : Promise.resolve(d.bytes))
        .then(function (bytes) { return d.malha ? processarMalhaSatus(d.malha, bytes, d.nome, d.qualidade, prog, ver) : processar(bytes, d.nome, d.qualidade, d.wasm, prog, ver); })
        .then(function (r) { G.postMessage({ tipo: 'ok', res: r }, transferiveis(r)); })
        .catch(function (err) { G.postMessage({ tipo: 'erro', msg: String(err && err.message || err) }); });
    };
  }
})(typeof self !== 'undefined' ? self : globalThis);
