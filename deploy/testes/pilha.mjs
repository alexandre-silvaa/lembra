import { randomUUID } from 'node:crypto';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { docker, dockerCom, esperar, RAIZ, sufixo } from './docker.mjs';

export const DOMINIO = 'lembra.localhost';
export const VERSAO = 'teste';
const LINUX = 'lembra-teste-linux';

/** Constrói o que os testes usam. O cache do Docker deixa as repetições rápidas. */
export async function construirImagens() {
  await docker('build', '-q', '-t', LINUX, '-f', 'deploy/testes/linux.Dockerfile', 'deploy/testes');
  await docker('build', '-q', '-t', `lembra-api:${VERSAO}`, '-f', 'apps/api/Dockerfile', '.');
  await docker('build', '-q', '-t', `lembra-web:${VERSAO}`, '-f', 'apps/web/Dockerfile', '--build-arg', `VERSAO=${VERSAO}`, '.');
}

/** Uma instalação completa e isolada: nomes, rede, volumes e portas só dela. */
export async function criarPilha() {
  const id = sufixo();
  const projeto = `lembra-${id}`;
  const borda = `borda-${id}`;
  const dados = `lembra-dados-${id}`;
  const sites = await mkdtemp(join(tmpdir(), 'lembra-sites-'));
  await chmod(sites, 0o755); // como em /srv/borda/sites: o Caddy não tem poder de ler pasta alheia fechada
  const envBorda = { BORDA_REDE: borda, BORDA_SITES: sites, BORDA_HTTP: '127.0.0.1:', BORDA_HTTPS: '127.0.0.1:' };
  const compostoBorda = (...args) => dockerCom(envBorda, 'compose', '-p', borda, '-f', 'deploy/borda/compose.yml', ...args);
  await docker('network', 'create', borda);
  await docker('volume', 'create', dados);

  /** Roda um comando no Ubuntu dos testes, com a pasta de dados no mesmo lugar que na VM. */
  const linux = (comando, env = {}) =>
    docker(
      'run', '--rm', '--add-host', 'host.docker.internal:host-gateway', '-v', '/var/run/docker.sock:/var/run/docker.sock', '-v', `${RAIZ}:/repo:ro`, '-v', `${dados}:/srv/lembra`,
      ...Object.entries({ BORDA_REDE: borda, COMPOSE_PROJECT_NAME: projeto, LEMBRA_REGISTRO: '', ...env }).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
      LINUX, 'bash', '-c', comando,
    );

  const pilha = {
    id,
    projeto,
    borda,
    linux,
    portas: {},
    composto: (args, versao = VERSAO) =>
      linux(`docker compose --env-file /srv/lembra/config -f deploy/lembra/compose.yml ${args}`, { LEMBRA_VERSAO: versao }),
    conteiner: (servico) => `${projeto}-${servico}-1`,

    async subirBorda() {
      await writeFile(join(sites, 'lembra.caddy'), await linux('cat /srv/lembra/site.caddy'));
      await compostoBorda('up', '-d');
      for (const porta of ['80', '443']) {
        pilha.portas[porta] = (await docker('port', `${borda}-caddy-1`, porta)).split('\n')[0].split(':').pop();
      }
    },

    async apagar() {
      await linux('docker compose --env-file /srv/lembra/config -f deploy/lembra/compose.yml down -v --remove-orphans', { LEMBRA_VERSAO: VERSAO }).catch(() => undefined);
      await compostoBorda('down', '-v').catch(() => undefined);
      await docker('network', 'rm', borda).catch(() => undefined);
      await docker('volume', 'rm', '-f', dados).catch(() => undefined);
      await rm(sites, { recursive: true, force: true });
    },

    /** Uma requisição pela borda, como a de um navegador. */
    pedir(metodo, caminho, { corpo, sessao, cabecalhos = {}, seguro = true } = {}) {
      return new Promise((ok, falha) => {
        const req = (seguro ? https : http).request(
          {
            host: '127.0.0.1',
            port: pilha.portas[seguro ? '443' : '80'],
            servername: DOMINIO,
            rejectUnauthorized: false, // o certificado do teste é emitido pelo próprio Caddy
            agent: false,
            method: metodo,
            path: caminho,
            headers: {
              host: DOMINIO,
              ...(corpo ? { 'content-type': 'application/json' } : {}),
              ...(sessao ? { cookie: `access=${sessao.access}; csrf=${sessao.csrf}`, 'x-csrf-token': sessao.csrf } : {}),
              ...cabecalhos,
            },
          },
          (res) => {
            let texto = '';
            res.setEncoding('utf8').on('data', (parte) => (texto += parte));
            res.on('end', () =>
              ok({
                status: res.statusCode,
                cabecalhos: res.headers,
                cookies: res.headers['set-cookie'] ?? [],
                texto,
                get json() {
                  return JSON.parse(texto);
                },
              }),
            );
          },
        );
        req.on('error', falha);
        req.setTimeout(10_000, () => req.destroy(new Error('sem resposta em 10 s')));
        req.end(corpo ? JSON.stringify(corpo) : undefined);
      });
    },

    async cadastrar(email = `${randomUUID()}@exemplo.com`, senha = `Aa1!${randomUUID()}`) {
      const res = await pilha.pedir('POST', '/api/auth/register', { corpo: { email, password: senha, timezone: 'America/Sao_Paulo' } });
      if (res.status !== 201) throw new Error(`cadastro respondeu ${res.status}`);
      return { email, senha, ...lerSessao(res), cookies: res.cookies };
    },

    async criarLembrete(sessao, titulo) {
      const res = await pilha.pedir('POST', '/api/reminders', {
        sessao,
        corpo: { title: titulo, dueAt: new Date(Date.now() + 86_400_000).toISOString(), timezone: 'America/Sao_Paulo' },
      });
      if (res.status !== 201) throw new Error(`criar lembrete respondeu ${res.status}`);
      return res.json;
    },

    async titulos(sessao) {
      return (await pilha.pedir('GET', '/api/reminders?status=pending', { sessao })).json.items.map((i) => i.title);
    },

    esperarNoAr: () =>
      esperar(async () => {
        const { status } = await pilha.pedir('GET', '/api/health');
        if (status !== 200) throw new Error(`/api/health respondeu ${status}`);
      }, 90_000),
  };
  return pilha;
}

export function lerSessao(res) {
  const cookie = (nome) => res.cookies.find((c) => c.startsWith(`${nome}=`))?.split(';')[0].slice(nome.length + 1);
  return { access: cookie('access'), csrf: cookie('csrf') };
}
