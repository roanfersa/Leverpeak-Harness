# Publicando a Leverpeak

Duas peças, as duas sem custo de hospedagem:

| Peça | Onde | Quando está no ar |
|---|---|---|
| Site | Cloudflare Pages: export estático de `desktop/` | Sempre. Mostra a campanha gravada, a página de custo e a de sistema |
| API | Seu Mac, publicado por um Cloudflare Tunnel | Só quando você liga o modo ao vivo |

O visitante vê a campanha gravada mesmo com o Mac desligado. O modo ao vivo é só seu: pede a chave do dono. Com o servidor desligado, a mesa avisa e aponta para a gravação.

O túnel precisa de uma conta Cloudflare (grátis) e de um domínio com DNS na Cloudflare. O Quick Tunnel sem conta (`trycloudflare.com`) não serve: ele não entrega Server-Sent Events, que é por onde a mesa recebe o andamento dos agentes, e muda de endereço a cada vez que sobe.

## O que fica exposto

Nada escuta na rede do Mac. O `cloudflared` abre uma conexão de saída até a Cloudflare e entrega as chamadas ao Caddy, dentro do Docker. O Caddy (`deploy/compose/live/Caddyfile`) repassa ao gateway quatro rotas e responde 404 ao resto:

| Rota | Para quê |
|---|---|
| `POST /api/v1/tasks` | começar uma campanha ou um ajuste |
| `GET /api/v1/tasks/{id}` | ler uma tarefa |
| `GET /api/v1/stream/sse` | eventos ao vivo (o gateway manda um ping a cada 10 s, o que mantém a conexão aberta na Cloudflare) |
| `GET /health` | checagem de saúde |

Atrás disso, o gateway confere em toda chamada:

- **Chave do dono.** A autenticação fica ligada no gateway (`GATEWAY_SKIP_AUTH=0`) e no orquestrador, que lê um `revo.yaml` gerado com `skip_auth: false` e cadastro desligado.
- **Templates.** Só `lp_campanha` e `lp_ajuste`. O contexto aceita apenas `pedido` e `pacote`. Não aceita troca de modo, modelo, skill ou orçamento. Cada texto vai até 60.000 caracteres.
- **Gasto.** Teto por dia e por sessão, lido do livro-razão `token_usage`, e limite de execuções simultâneas. Só modelos Claude.
- **CORS.** Só a origem do site no Pages.

Postgres, Redis, Temporal, orquestrador, LLM service e agent-core não publicam porta no modo ao vivo. O Temporal UI não sobe. Prompts e conhecimento (`private/`) ficam no Mac: não vão para o git nem para o site.

## 1. Cloudflare (uma vez)

1. Crie a conta e adicione o domínio, com o DNS apontando para a Cloudflare.
2. Em Zero Trust → Networks → Tunnels, crie um túnel do tipo Cloudflared. Na tela de instalação, copie o token: é o texto longo depois de `--token`.
3. No mesmo túnel, adicione uma rota pública (public hostname): subdomínio `api`, seu domínio, serviço `HTTP` e URL `caddy:80`.
4. Crie o projeto do Pages. O endereço fica `https://<projeto>.pages.dev`. Se quiser, ligue um domínio próprio a ele.

## 2. Configurar o modo ao vivo (uma vez)

```bash
scripts/leverpeak/live.sh setup api.<seu-domínio> https://<projeto>.pages.dev
```

O script pede o token do túnel sem mostrá-lo na tela. Aceita o token sozinho ou a linha inteira copiada da Cloudflare. Ele grava `.env.live` (fora do git, permissão 600) com o token, um segredo JWT novo, o CORS do site, a lista de templates e os tetos:

| Teto | Padrão |
|---|---|
| Gasto por dia | US$ 5 |
| Gasto por sessão | US$ 3 |
| Execuções ao mesmo tempo | 2 |

Para mudar um teto, rode o setup de novo com a variável. Por exemplo, `LEVERPEAK_DAILY_MAX_USD=10 scripts/leverpeak/live.sh setup …`.

O `.env.live` fica por cima do seu `.env`. As chaves de modelo e os ajustes continuam vindo do `.env`.

## 3. Ligar e desligar

```bash
scripts/leverpeak/live.sh up         # modo ao vivo
scripts/leverpeak/live.sh key        # chave do dono, mostrada uma vez (rode uma vez; rodar de novo troca a chave)
scripts/leverpeak/live.sh status     # modo, portas publicadas, túnel, gasto do dia
scripts/leverpeak/live.sh logs       # cloudflared, caddy e gateway
scripts/leverpeak/live.sh dev        # volta ao desenvolvimento local, túnel desligado
```

`up` gera o `revo.yaml` de produção e sobe a pilha com `docker-compose.yml` e `docker-compose.live.yml`. Também remove o Temporal UI, se estiver rodando, e espera o `/health` responder pelo túnel. Depois de mudar código, use `up --build`.

`key` também trava a conta de admin que a primeira migração cria com senha conhecida. Guarde a chave num gerenciador de senhas.

Enquanto estiver ao vivo:

- O Mac precisa ficar acordado e o Docker aberto. Num terminal, `caffeinate -dims` segura o Mac acordado até você dar Ctrl-C.
- O site local (`localhost:3100` apontando para `localhost:8080`) não funciona, porque o gateway não publica porta. Use `live.sh dev` para voltar.

## 4. Site no Cloudflare Pages

```bash
scripts/leverpeak/build_site.sh https://api.<seu-domínio> https://<projeto>.pages.dev
npx wrangler login
npx wrangler pages deploy desktop/out --project-name <projeto>
```

`build_site.sh` faz três coisas:

- grava o endereço da API no export;
- deixa só as páginas públicas;
- escreve o `_headers`.

Ele falha se algum arquivo trouxer marcador de prompt ou repetir uma linha de `private/` (`scripts/leverpeak/check_site.mjs`).

Para usar, abra `https://<projeto>.pages.dev/campanha/`, abra "Modo ao vivo" e cole a chave do dono. Sem chave, a mesa reproduz a campanha gravada.

O site só precisa ser publicado de novo quando mudar o código dele ou entrar uma campanha gravada nova. Ligar e desligar o Mac não pede deploy.

## Conferir depois de ligar

```bash
H=https://api.<seu-domínio>
curl -s $H/health                                                    # 200
curl -s -o /dev/null -w '%{http_code}\n' $H/api/v1/sessions          # 404, fora da lista
curl -s -o /dev/null -w '%{http_code}\n' -X POST $H/api/v1/tasks \
  -H 'Content-Type: application/json' -d '{"query":"x"}'             # 401, sem chave
scripts/leverpeak/live.sh status                                     # published ports: none
```

## Gravar uma campanha nova para o site

1. Rode a campanha ao vivo.
2. Guarde `task.json` e `stream.sse` em `private/runs/<nome>/`, como descreve [leverpeak-private-pack.md](leverpeak-private-pack.md).
3. Exporte:
   ```bash
   node scripts/leverpeak/export_run.mjs private/runs/<nome> desktop/public/runs/<nome>.json "<título>"
   ```
   O export recusa qualquer arquivo com trecho de prompt.
4. Gere o site e publique de novo.
