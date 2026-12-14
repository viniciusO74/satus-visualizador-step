"""Testes do conversor C++ (motor e serviço), só com a biblioteca padrão do Python.

Uso: python tests/test_conversor.py PASTA_DOS_EXECUTAVEIS
(a pasta com satus_motor e SATUS_Conversor_STEP, ex.: build/instalado)
"""
import array
import json
import os
import socket
import struct
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

AMOSTRAS = Path(__file__).resolve().parents[2] / 'visualizador' / 'test'
BIN = Path(os.environ.get('SATUS_BIN', 'build/instalado')).resolve()
EXE = '.exe' if os.name == 'nt' else ''
MOTOR = BIN / f'satus_motor{EXE}'
SERVICO = BIN / f'SATUS_Conversor_STEP{EXE}'
SEM_PROXY = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def ler_malha(dados: bytes) -> dict:
    """Leitor do formato SATUSMSH v1 (docs/FORMATO_MALHA.md)."""
    assert dados[:8] == b'SATUSMSH', dados[:8]
    versao, n = struct.unpack('<II', dados[8:16])
    assert versao == 1 and n % 4 == 0
    cab = json.loads(dados[16:16 + n].decode('utf-8'))
    base = 16 + n
    for m in cab['malhas']:
        for k, t in (('pos', 'f'), ('idx', 'I'), ('fIni', 'I'), ('fFim', 'I'), ('fArea', 'd')):
            if k in m:
                ini, tam = m[k]
                a = array.array(t)
                a.frombytes(dados[base + ini:base + ini + tam])
                m[k] = a
    return cab


def mensagens(dados: bytes) -> list:
    """Separa as mensagens de uma resposta em etapas: malha (SATUSMSH) e depois medidas (SATUSMED)."""
    out, o = [], 0
    while o + 16 <= len(dados):
        ass = dados[o:o + 8]
        _, n = struct.unpack('<II', dados[o + 8:o + 16])
        cab = json.loads(dados[o + 16:o + 16 + n].decode('utf-8'))
        fim = o + 16 + n
        for m in cab['malhas']:
            for k in ('pos', 'idx', 'fIni', 'fFim', 'fArea'):
                if k in m:
                    fim = max(fim, o + 16 + n + m[k][0] + m[k][1])
        out.append((ass, cab, dados[o:fim]))
        o = fim
    return out


def desenho(no):
    s = no['name'] or '?'
    if no['meshes']:
        s += '[' + ','.join(map(str, no['meshes'])) + ']'
    if no['children']:
        s += '(' + ' '.join(desenho(c) for c in no['children']) + ')'
    return s


def converter(nome, qualidade='normal'):
    with tempfile.TemporaryDirectory() as d:
        saida = Path(d) / 'saida.satusmalha'
        r = subprocess.run([str(MOTOR), str(AMOSTRAS / nome), str(saida), '-q', qualidade], capture_output=True, text=True, encoding='utf-8')
        assert r.returncode == 0, r.stderr
        assert r.stderr.strip().splitlines()[-1].startswith('OK '), r.stderr
        return ler_malha(saida.read_bytes())


class TestMotor(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.montagem = converter('teste_montagem.step')

    def test_valores_exatos(self):
        exato = json.loads((AMOSTRAS / 'exato.json').read_text())
        vistos = set()
        for m in self.montagem['malhas']:
            e, x = exato[m['nome']], m['exato']
            self.assertTrue(x['solido'])
            self.assertAlmostEqual(x['volume'], e['vol'], delta=e['vol'] * 1e-9, msg=m['nome'])
            self.assertAlmostEqual(x['area'], e['area'], delta=e['area'] * 1e-9, msg=m['nome'])
            if m['nome'] not in vistos:   # 1a instância de cada peça: CG do gerador
                for a, b in zip(x['cg'], e['cg']):
                    self.assertAlmostEqual(a, b, delta=1e-6)
            vistos.add(m['nome'])
            self.assertAlmostEqual(sum(m['fArea']), x['area'], delta=x['area'] * 1e-9)

    def test_arvore_e_instancias(self):
        self.assertEqual(desenho(self.montagem['raiz']),
                         '?(MONTAGEM_TESTE(CHAPA_FUROS[0] DUTO_D2500[1] BLOCO[2] BLOCO[3] SUBCONJUNTO_A(ESFERA_R200[4] CONE[5])))')
        r = converter('teste_hierarquia.step', 'rapida')
        self.assertEqual(desenho(r['raiz']),
                         '?(MONTAGEM_N(PECA_RAIZ[0] CONJ_A(PECA_A1[1] CONJ_B(PECA_B1[2] PECA_B2[3] PECA_B2[4] CONJ_C(PECA_C1[5]))) '
                         'CONJ_B(PECA_B1[6] PECA_B2[7] PECA_B2[8] CONJ_C(PECA_C1[9]))))')

    def test_malha_cores_e_faces(self):
        chapa = self.montagem['malhas'][0]
        self.assertEqual([round(c, 3) for c in chapa['cor']], [0.6, 0.6, 0.65])
        self.assertEqual(len(chapa['fIni']), 10)
        n_tri = len(chapa['idx']) // 3
        self.assertEqual(chapa['fFim'][-1], n_tri - 1)
        self.assertLess(max(chapa['idx']), len(chapa['pos']) // 3)
        # mesma malha do conversor anterior e da biblioteca do navegador (deflexão pela diagonal do modelo)
        self.assertEqual(sum(len(m['idx']) // 3 for m in self.montagem['malhas']), 12460)
        # posição da 2a instância do BLOCO: CG transladado 500 mm em Y
        self.assertAlmostEqual(self.montagem['malhas'][3]['exato']['cg'][1], 600.0, delta=1e-6)

    def test_entrada_e_saida_padrao(self):
        """Modo usado pelo serviço: STEP pela entrada, malha pela saída, sem arquivos."""
        dados = (AMOSTRAS / 'teste_montagem.step').read_bytes()
        r = subprocess.run([str(MOTOR), '-', '-', '-q', 'normal'], input=dados, capture_output=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        cab = ler_malha(r.stdout)
        cab.pop('tempos'); ref = dict(self.montagem); ref.pop('tempos')
        self.assertEqual(json.dumps(cab['raiz']), json.dumps(ref['raiz']))
        self.assertEqual([m['exato'] for m in cab['malhas']], [m['exato'] for m in ref['malhas']])

    def test_etapas(self):
        """Malha primeiro (sem medidas), medidas exatas depois: iguais às da conversão numa malha só."""
        dados = (AMOSTRAS / 'teste_montagem.step').read_bytes()
        r = subprocess.run([str(MOTOR), '-', '-', '-q', 'normal', '--etapas'], input=dados, capture_output=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        msgs = mensagens(r.stdout)
        self.assertEqual([m[0] for m in msgs], [b'SATUSMSH', b'SATUSMED'])
        malha, med = msgs[0][1], msgs[1][1]
        self.assertTrue(malha['etapas'])
        self.assertTrue(all('exato' not in m and 'fArea' not in m for m in malha['malhas']))
        ref = self.montagem['malhas']
        self.assertEqual([{k: m[k] for k in ('volume', 'area', 'cg', 'solido')} for m in med['malhas']], [m['exato'] for m in ref])
        self.assertEqual(json.dumps(malha['raiz']), json.dumps(self.montagem['raiz']))

    def test_niveis_de_precisao(self):
        tri = {q: sum(len(m['idx']) // 3 for m in converter('teste_montagem.step', q)['malhas'])
               for q in ('alta', 'normal', 'leve', 'muito_leve')}
        self.assertGreater(tri['alta'], tri['normal'])
        self.assertGreater(tri['normal'], tri['leve'])
        self.assertGreater(tri['leve'], tri['muito_leve'])
        self.assertEqual(converter('teste_montagem.step', 'rapida')['qualidade'], 'leve')   # nome antigo aceito
        # medidas exatas não dependem da precisão da malha
        a, b = converter('teste_montagem.step', 'muito_leve'), self.montagem
        self.assertEqual([m['exato'] for m in a['malhas']], [m['exato'] for m in b['malhas']])

    def test_arquivo_invalido(self):
        with tempfile.TemporaryDirectory() as d:
            ruim = Path(d) / 'ruim.step'
            ruim.write_text('isto nao e um step')
            r = subprocess.run([str(MOTOR), str(ruim), str(Path(d) / 's.satusmalha')], capture_output=True, text=True, encoding='utf-8')
            self.assertEqual(r.returncode, 2)
            self.assertTrue(r.stderr.strip().splitlines()[-1].startswith('ERRO 1 '), r.stderr)


class TestServico(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with socket.socket() as s:
            s.bind(('127.0.0.1', 0))
            cls.porta = s.getsockname()[1]
        cls.proc = subprocess.Popen([str(SERVICO), '--porta', str(cls.porta), '--sem-bandeja'],
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cls.url = f'http://127.0.0.1:{cls.porta}'
        for _ in range(50):
            try:
                SEM_PROXY.open(cls.url + '/estado', timeout=1)
                break
            except OSError:
                time.sleep(0.1)

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(10)

    def pedir(self, caminho, dados=None, origem='null'):
        h = {'Origin': origem} if origem else {}
        req = urllib.request.Request(self.url + caminho, data=dados, headers=h, method='POST' if dados is not None else 'GET')
        return SEM_PROXY.open(req, timeout=120)

    def test_estado(self):
        j = json.loads(self.pedir('/estado').read())
        self.assertEqual(j['formato'], 1)
        self.assertEqual(j['nome'], 'SATUS Conversor STEP')

    def test_cancelar(self):
        """Sem conversão em andamento, nada a cancelar; o serviço segue atendendo."""
        j = json.loads(self.pedir('/cancelar', b'').read())
        self.assertFalse(j['cancelada'])
        self.assertEqual(json.loads(self.pedir('/estado').read())['ocupado'], False)

    def test_origem_recusada(self):
        with self.assertRaises(urllib.error.HTTPError) as c:
            self.pedir('/estado', origem='https://exemplo.com')
        self.assertEqual(c.exception.code, 403)

    def test_converter(self):
        # visualizador 1.6 (sem etapas): uma malha só, já com as medidas exatas
        antigo = ler_malha(self.pedir('/converter?qualidade=leve', (AMOSTRAS / 'teste_hierarquia.step').read_bytes()).read())
        self.assertTrue(all('exato' in m for m in antigo['malhas']))
        r = self.pedir('/converter?qualidade=leve&etapas=1', (AMOSTRAS / 'teste_hierarquia.step').read_bytes())
        self.assertEqual(r.headers['Access-Control-Allow-Origin'], 'null')
        msgs = mensagens(r.read())          # malha e, em seguida, as medidas exatas
        self.assertEqual([m[0] for m in msgs], [b'SATUSMSH', b'SATUSMED'])
        self.assertEqual(len(ler_malha(msgs[0][2])['malhas']), 10)
        self.assertEqual(len(msgs[1][1]['malhas']), 10)

    def test_arquivo_invalido(self):
        with self.assertRaises(urllib.error.HTTPError) as c:
            self.pedir('/converter', b'isto nao e um step')
        self.assertEqual(c.exception.code, 422)

    def test_memoria_parado(self):
        """O serviço não carrega o OpenCASCADE: parado, deve ficar abaixo de 30 MB."""
        if os.name == 'nt':
            import ctypes
            from ctypes import wintypes

            class Contadores(ctypes.Structure):
                _fields_ = [('cb', wintypes.DWORD), ('PageFaultCount', wintypes.DWORD)] + [
                    (n, ctypes.c_size_t) for n in ('PeakWorkingSetSize', 'WorkingSetSize', 'QuotaPeakPagedPoolUsage',
                                                   'QuotaPagedPoolUsage', 'QuotaPeakNonPagedPoolUsage',
                                                   'QuotaNonPagedPoolUsage', 'PagefileUsage', 'PeakPagefileUsage')]
            k32 = ctypes.WinDLL('kernel32', use_last_error=True)
            k32.OpenProcess.restype = wintypes.HANDLE
            h = k32.OpenProcess(0x1000 | 0x0010, False, self.proc.pid)
            c = Contadores()
            c.cb = ctypes.sizeof(c)
            ctypes.WinDLL('psapi').GetProcessMemoryInfo(h, ctypes.byref(c), c.cb)
            k32.CloseHandle(h)
            kb = c.WorkingSetSize // 1024
        else:
            kb = int([l for l in open(f'/proc/{self.proc.pid}/status') if l.startswith('VmRSS')][0].split()[1])
        self.assertLess(kb, 30_000, f'{kb} kB')


if __name__ == '__main__':
    if len(sys.argv) > 1 and not sys.argv[1].startswith('-'):
        BIN = Path(sys.argv.pop(1)).resolve()
        MOTOR, SERVICO = BIN / f'satus_motor{EXE}', BIN / f'SATUS_Conversor_STEP{EXE}'
    unittest.main(verbosity=2)
