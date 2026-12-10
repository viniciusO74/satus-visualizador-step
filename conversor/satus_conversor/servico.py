"""Serviço local do conversor: atende só esta máquina (127.0.0.1).

GET  /estado      -> {"nome", "versao", "formato", "ocupado"}
GET  /progresso   -> {"ativo", "txt", "fr"}
POST /converter?qualidade=rapida|normal|alta   corpo: bytes do STEP -> malha SATUS (application/octet-stream)
"""
from __future__ import annotations

import json
import logging
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse

from . import NOME, PORTA_PADRAO, __version__
from .conversao import ErroConversao, converter
from .formato import VERSAO as VERSAO_FORMATO, gravar

log = logging.getLogger('satus_conversor')

TAMANHO_MAXIMO = 1024 * 1024 * 1024   # 1 GB
# páginas que podem usar o conversor: o HTML aberto do disco (origem "null") e endereços locais.
# Outras origens (ex.: Atlas) entram pela variável SATUS_ORIGENS, separadas por vírgula.
ORIGENS_FIXAS = {'null'}


def origens_permitidas() -> set:
    extra = {o.strip().rstrip('/') for o in os.environ.get('SATUS_ORIGENS', '').split(',') if o.strip()}
    return ORIGENS_FIXAS | extra


def origem_ok(origem: str | None) -> bool:
    if origem is None:                       # chamada direta (sem navegador), ex.: testes
        return True
    o = origem.rstrip('/')
    if o in origens_permitidas():
        return True
    u = urlparse(o)
    return u.scheme in ('http', 'https') and u.hostname in ('localhost', '127.0.0.1')


class Estado:
    def __init__(self):
        self.trava = threading.Lock()
        self.txt, self.fr, self.ativo, self.inicio = '', 0.0, False, 0.0

    def progresso(self, txt, fr):
        self.txt, self.fr = txt, fr


ESTADO = Estado()


class Atendente(BaseHTTPRequestHandler):
    server_version = f'SATUSConversor/{__version__}'
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        log.debug('%s - %s', self.address_string(), fmt % args)

    def _cabecalhos_cors(self):
        origem = self.headers.get('Origin')
        if origem is not None and origem_ok(origem):
            self.send_header('Access-Control-Allow-Origin', origem)
            self.send_header('Vary', 'Origin')
            self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-Nome-Arquivo')
            self.send_header('Access-Control-Expose-Headers', 'X-Tempo-Conversao')
            self.send_header('Access-Control-Max-Age', '600')

    def _responder(self, codigo: int, corpo: bytes, tipo: str = 'application/json; charset=utf-8', extra: dict | None = None):
        self.send_response(codigo)
        self._cabecalhos_cors()
        self.send_header('Content-Type', tipo)
        self.send_header('Content-Length', str(len(corpo)))
        self.send_header('Cache-Control', 'no-store')
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(corpo)

    def _json(self, codigo: int, obj: dict):
        self._responder(codigo, json.dumps(obj, ensure_ascii=False).encode('utf-8'))

    def _barrar_origem(self) -> bool:
        if not origem_ok(self.headers.get('Origin')):
            log.warning('Origem recusada: %s', self.headers.get('Origin'))
            self._json(403, {'erro': 'Origem não permitida.'})
            return True
        return False

    def do_OPTIONS(self):
        if self._barrar_origem():
            return
        self.send_response(204)
        self._cabecalhos_cors()
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        if self._barrar_origem():
            return
        rota = urlparse(self.path).path
        if rota == '/estado':
            self._json(200, {'nome': NOME, 'versao': __version__, 'formato': VERSAO_FORMATO, 'ocupado': ESTADO.ativo})
        elif rota == '/progresso':
            dt = time.time() - ESTADO.inicio if ESTADO.ativo else 0
            self._json(200, {'ativo': ESTADO.ativo, 'txt': ESTADO.txt, 'fr': ESTADO.fr, 'segundos': round(dt, 1)})
        else:
            self._json(404, {'erro': 'Rota inexistente.'})

    def do_POST(self):
        if self._barrar_origem():
            return
        url = urlparse(self.path)
        if url.path != '/converter':
            self._json(404, {'erro': 'Rota inexistente.'})
            return
        try:
            n = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            n = 0
        if n <= 0:
            self._json(400, {'erro': 'Arquivo vazio.'})
            return
        if n > TAMANHO_MAXIMO:
            self._json(413, {'erro': 'Arquivo acima de 1 GB.'})
            return
        if not ESTADO.trava.acquire(blocking=False):
            self.rfile.read(n)
            self._json(409, {'erro': 'O conversor está ocupado com outro arquivo. Tente de novo em instantes.'})
            return
        try:
            ESTADO.ativo, ESTADO.inicio = True, time.time()
            ESTADO.progresso('Recebendo o arquivo…', 0.02)
            dados = self.rfile.read(n)
            qualidade = (parse_qs(url.query).get('qualidade') or ['normal'])[0]
            nome = unquote(self.headers.get('X-Nome-Arquivo', 'arquivo.step'))
            log.info('Convertendo %s (%.1f MB, %s)', nome, n / 1048576, qualidade)
            t0 = time.perf_counter()
            res = converter(dados, qualidade, ESTADO.progresso)
            del dados
            saida = gravar(res, f'{NOME} {__version__}')
            dt = time.perf_counter() - t0
            log.info('Concluído %s: %d corpos, %.1f s, %.1f MB', nome, len(res['malhas']), dt, len(saida) / 1048576)
            self._responder(200, saida, 'application/octet-stream', {'X-Tempo-Conversao': f'{dt:.2f}'})
        except ErroConversao as e:
            log.warning('Falha em %s: %s', unquote(self.headers.get('X-Nome-Arquivo', '')), e)
            self._json(422, {'erro': str(e)})
        except Exception as e:   # falha inesperada: registra e devolve mensagem simples
            log.exception('Erro inesperado na conversão')
            self._json(500, {'erro': f'Erro inesperado no conversor: {e}'})
        finally:
            ESTADO.ativo = False
            ESTADO.progresso('', 0)
            ESTADO.trava.release()


def criar_servidor(porta: int = PORTA_PADRAO) -> ThreadingHTTPServer:
    srv = ThreadingHTTPServer(('127.0.0.1', porta), Atendente)
    srv.daemon_threads = True
    return srv


def servir(porta: int = PORTA_PADRAO):
    srv = criar_servidor(porta)
    log.info('%s %s ativo em http://127.0.0.1:%d', NOME, __version__, porta)
    try:
        srv.serve_forever()
    finally:
        srv.server_close()
