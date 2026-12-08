# Leverpeak

Você escreve em poucas linhas o que vende. Uma mesa de agentes Claude planeja o trabalho, pesquisa o público e a concorrência, escolhe a One Belief (mostrando as que perderam) e entrega um pacote de campanha: 3 roteiros de reels e 2 anúncios de imagem, editados e na ordem de ir ao ar. Depois você ajusta conversando.

![A mesa rodando a campanha gravada: plano, pesquisa em paralelo, estratégia, criativos e edição](docs/media/mesa.gif)

## A campanha gravada

O site mostra uma execução real, sem cortes nos números:

| | |
|---|---|
| Pedido | Curso online de bolo de pote, R$ 197, para mulheres que querem renda extra, anúncios no Instagram |
| Agentes | 13, até 5 ao mesmo tempo |
| Tempo | 7 min 17 s, do pedido ao pacote |
| Custo | US$ 2,35, com 9 buscas na web |
| Entrega | 5 criativos: 3 reels (dor, desejo, história) e 2 imagens (mecanismo, objeção) |
| Ajuste | "Deixa o reels 1 com 30 segundos e o gancho em pergunta": US$ 0,135 |

## Como a mesa trabalha

| Etapa | Agentes | Modelo |
|---|---|---|
| Plano | Um planejador lê o pedido, preenche o que faltou e decide quais pesquisas rodar e quantos criativos escrever | Sonnet 5.5 |
| Pesquisa | Concorrência, público e voz do cliente, em paralelo, com a busca na web do Claude | Sonnet 5.5 |
| Estratégia | Mecanismo único, One Belief e plano de ataque | Opus 5.5 na One Belief, Sonnet 5.5 no resto |
| Criativos | Roteiros de reels e anúncios de imagem, todos em paralelo. Um que falha não derruba o pacote | Opus 5.5 nos reels, Sonnet 5.5 nas imagens |
| Edição | O editor dá nota a cada peça, reescreve o que ficou fraco e marca o que precisa de confirmação | Opus 5.5 |
| Ajuste | Você pede a mudança em português. A mesa reescreve só os criativos afetados | Opus 5.5 |

O fluxo não é fixo. O planejador escolhe entre nós declarados num template (`lp_campanha`), o orquestrador pula os opcionais que ele dispensou e clona os que se repetem.

![O pacote entregue e o ajuste por conversa](docs/media/pacote.gif)

## O custo fecha

Cada chamada ao Claude grava entrada, saída, cache e buscas no livro-razão `token_usage`. A página de custo refaz a conta de qualquer agente com a tabela de preços e confere com o valor gravado.

![Conferência de custo, agente por agente](docs/media/custo.gif)

## O site

| Rota | O que mostra |
|---|---|
| `/` | O que a mesa faz, as seis etapas e a campanha gravada |
| `/campanha/` | A mesa. Sem chave, reproduz a campanha gravada; com a chave do dono, roda ao vivo e aceita ajustes |
| `/custo/` | A fórmula e a conferência por agente |
| `/sistema/` | A arquitetura e o que o backend garante |

![Página inicial](docs/media/home.gif)

O código do site está em `desktop/` ([README](desktop/README.md)).

## O backend

```
Navegador ──► Gateway (Go) ──► Orquestrador (Go, Temporal) ──► Agent core (Rust, WASI) ──► LLM service (Python) ──► Claude
```

- **Durável.** Cada campanha é um workflow Temporal. Se um processo cai, a execução retoma do último passo concluído sem repetir chamadas já pagas. Toda mudança de caminho entra atrás de `workflow.GetVersion`.
- **Só Claude.** O gateway recusa qualquer modelo que não seja Claude.
- **Teto de gasto.** Antes de aceitar uma tarefa, o gateway soma o gasto do dia e da sessão e conta as execuções em andamento. Passou do teto, responde 429. Sem acesso ao banco, recusa com 503.
- **Só os templates da mesa.** Em produção, o gateway aceita apenas `lp_campanha` e `lp_ajuste`, com dois campos de entrada, e recusa troca de modelo, modo, skill ou orçamento.
- **Eventos com replay.** O andamento passa por Redis Streams. Quem perde a conexão reconecta e recebe o que perdeu, na ordem.
- **Cache de prompt.** O contexto repetido entre chamadas vai para o cache do Claude.

### Prompts privados

Prompts, conhecimento e fluxos da mesa ficam em `private/`, fora do git, montados só no servidor. A API não os devolve, os eventos não os carregam e o site não os tem. Duas checagens garantem isso:

- o export de campanhas gravadas recusa qualquer arquivo com marcador de prompt ou linha copiada de `private/`;
- o build do site faz a mesma checagem em todos os arquivos publicados.

Detalhes em [docs/leverpeak-private-pack.md](docs/leverpeak-private-pack.md).

## Rodar localmente

Pré-requisitos: Docker com Compose 2.24+, Node 20+, uma chave da Anthropic e o pacote `private/`.

```bash
make setup                 # cria .env e gera o protobuf
# em .env: ANTHROPIC_API_KEY=...
make dev                   # sobe gateway, orquestrador, agent core, LLM service, Postgres, Redis, Temporal
curl http://localhost:8080/health
```

O site:

```bash
cd desktop
npm install
npm run dev -- --port 3100
```

Abra `http://localhost:3100`. Em desenvolvimento, a autenticação fica desligada e a mesa roda ao vivo direto em `localhost:8080`.

## Publicar

O site vai para o Cloudflare Pages e fica sempre no ar com a campanha gravada. O modo ao vivo roda no seu Mac, publicado por um Cloudflare Tunnel: nada escuta na rede do Mac, e só quatro rotas chegam ao gateway, todas com chave.

```bash
scripts/leverpeak/live.sh setup api.<seu-domínio> https://<projeto>.pages.dev
scripts/leverpeak/live.sh up
scripts/leverpeak/live.sh key
scripts/leverpeak/build_site.sh https://api.<seu-domínio> https://<projeto>.pages.dev
npx wrangler pages deploy desktop/out --project-name <projeto>
```

O passo a passo está em [docs/leverpeak-deploy.md](docs/leverpeak-deploy.md).

## Testes

```bash
cd go/orchestrator && go test ./...
cargo test --manifest-path rust/agent-core/Cargo.toml
cd python/llm-service && python3 -m pytest -q
cd desktop && npx eslint app components lib
```

## Estrutura

| Pasta | O que tem |
|---|---|
| `desktop/` | O site (Next.js, export estático) |
| `go/orchestrator/` | Gateway HTTP e orquestrador Temporal |
| `rust/agent-core/` | Execução de ferramentas e sandbox WASI |
| `python/llm-service/` | Provedor Claude, ferramentas e loop do agente |
| `config/` | Modelos, preços e configuração |
| `deploy/compose/` | Docker Compose do desenvolvimento e do modo ao vivo |
| `scripts/leverpeak/` | Modo ao vivo, build do site, export de campanhas, chave do dono |
| `private/` | Prompts, conhecimento e fluxos (fora do git) |

## Licença

Software proprietário. Copyright (c) 2026 Leverpeak Lab. Todos os direitos reservados. Veja [LICENSE](LICENSE).
