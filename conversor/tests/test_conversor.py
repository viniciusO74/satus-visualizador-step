"""Testes do conversor: valores exatos, árvore, formato e serviço local.
Uso (na pasta conversor/): python -m unittest discover -s tests -v
"""
import json
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from satus_conversor.conversao import converter
from satus_conversor.formato import gravar, ler
from satus_conversor.servico import criar_servidor

AMOSTRAS = Path(__file__).resolve().parents[2] / 'visualizador' / 'test'


def desenho(no):
    s = no['name'] or '?'
    if no['meshes']:
        s += '[' + ','.join(map(str, no['meshes'])) + ']'
    if no['children']:
        s += '(' + ' '.join(desenho(c) for c in no['children']) + ')'
    return s


class TestConversao(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.montagem = converter(str(AMOSTRAS / 'teste_montagem.step'), 'normal')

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
            self.assertAlmostEqual(sum(x['fArea']), x['area'], delta=x['area'] * 1e-9)

    def test_arvore_e_instancias(self):
        self.assertEqual(desenho(self.montagem['raiz']),
                         '?(MONTAGEM_TESTE(CHAPA_FUROS[0] DUTO_D2500[1] BLOCO[2] BLOCO[3] SUBCONJUNTO_A(ESFERA_R200[4] CONE[5])))')
        r = converter(str(AMOSTRAS / 'teste_hierarquia.step'), 'rapida')
        self.assertEqual(desenho(r['raiz']),
                         '?(MONTAGEM_N(PECA_RAIZ[0] CONJ_A(PECA_A1[1] CONJ_B(PECA_B1[2] PECA_B2[3] PECA_B2[4] CONJ_C(PECA_C1[5]))) '
                         'CONJ_B(PECA_B1[6] PECA_B2[7] PECA_B2[8] CONJ_C(PECA_C1[9]))))')
        self.assertEqual(r['pecas_unicas'], 5)

    def test_cores_e_faces(self):
        chapa = self.montagem['malhas'][0]
        self.assertEqual([round(c, 3) for c in chapa['cor']], [0.6, 0.6, 0.65])
        self.assertEqual(len(chapa['faces']), 10)
        n_tri = len(chapa['idx']) // 3
        self.assertEqual(chapa['faces'][-1][1], n_tri - 1)

    def test_formato_ida_e_volta(self):
        dados = gravar(self.montagem, 'teste')
        cab = ler(dados)
        self.assertEqual(cab['formato'], 'satus-malha')
        self.assertEqual(len(cab['malhas']), 6)
        m0, o0 = cab['malhas'][0], self.montagem['malhas'][0]
        self.assertEqual(len(m0['pos']), len(o0['pos']))
        self.assertTrue((m0['idx'] == o0['idx']).all())


class TestServico(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = criar_servidor(0)   # porta livre qualquer
        cls.url = f'http://127.0.0.1:{cls.srv.server_address[1]}'
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()

    def pedir(self, caminho, dados=None, origem=None):
        h = {'Origin': origem} if origem else {}
        req = urllib.request.Request(self.url + caminho, data=dados, headers=h, method='POST' if dados else 'GET')
        abridor = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        return abridor.open(req, timeout=60)

    def test_estado(self):
        j = json.loads(self.pedir('/estado', origem='null').read())
        self.assertEqual(j['formato'], 1)

    def test_origem_recusada(self):
        with self.assertRaises(urllib.error.HTTPError) as c:
            self.pedir('/estado', origem='https://exemplo.com')
        self.assertEqual(c.exception.code, 403)

    def test_converter(self):
        dados = (AMOSTRAS / 'teste_hierarquia.step').read_bytes()
        r = self.pedir('/converter?qualidade=rapida', dados, origem='null')
        self.assertEqual(r.headers['Access-Control-Allow-Origin'], 'null')
        cab = ler(r.read())
        self.assertEqual(len(cab['malhas']), 10)

    def test_arquivo_invalido(self):
        with self.assertRaises(urllib.error.HTTPError) as c:
            self.pedir('/converter', b'isto nao e um step', origem='null')
        self.assertEqual(c.exception.code, 422)


if __name__ == '__main__':
    unittest.main()
