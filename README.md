# Leverpeak

Mesa de campanha para um time de aquisição. O brief, a voz, as peças, o custo do ciclo e a confirmação antes de publicar ficam na mesma superfície. Por baixo, um harness de agentes com execução durável, teto de tokens e sandbox.

## Mesa

A interface fica em `desktop/`. A home é `/mesa`.

| Ação | Playbook | Papel no harness |
|------|----------|------------------|
| Pesquisa | `pesquisa-campanha` | `research` |
| Copy | `copy-campanha` | `writer` |
| Crítica | `critica-campanha` | `critic` |
| Publicar | `publicar-campanha` | `writer`, com confirmação na mesa antes do envio |

O brief e a voz ficam no navegador (Dexie), ligados à sessão. O pedido segue para `POST /api/v1/tasks` com o playbook no campo `skill`. O gateway aplica o prompt, o papel e o teto de tokens. O canal de execução continua em `/run-detail`.

Publicar não dispara sozinho. A mesa pede confirmação e só então envia a tarefa. O modelo recebe a instrução de entregar a peça final e parar.

## Subir a mesa

O desktop fala com o gateway em `http://localhost:8080`. Suba o harness antes.

```bash
cd desktop
npm install
npm run dev
```

Abra `http://localhost:3000`. A raiz redireciona para `/mesa`.

App nativo, quando quiser o binário:

```bash
cd desktop
npm install
npm run tauri:build
```

## Subir o harness

Pré-requisitos: Docker, Docker Compose e uma chave de pelo menos um provedor de modelo.

```bash
git clone https://github.com/roanfersa/Leverpeak-Harness.git
cd Leverpeak-Harness
make setup
```

Edite `.env` com a chave (`OPENAI_API_KEY` ou `ANTHROPIC_API_KEY`). Busca e leitura de página são opcionais (`SERPAPI_API_KEY`, `FIRECRAWL_API_KEY`).

```bash
./scripts/setup_python_wasi.sh
make dev
make smoke
```

`make dev` sobe a stack sem o perfil de browser. Playwright entra com:

```bash
docker compose -f deploy/compose/docker-compose.yml --profile browser up -d
```

Imagens já construídas, quando existirem no registry:

```bash
cp .env.example .env
docker compose -f deploy/compose/docker-compose.release.yml up -d
```

### Portas locais

| Serviço | Porta | Função |
|---------|-------|--------|
| Gateway | 8080 | HTTP, auth, API da mesa |
| Orchestrator | 50052 (gRPC), 8081 (health) | Workflows Temporal, budget, roteamento |
| Agent Core | 50051 | Enforcement e sandbox WASI |
| LLM Service | 8000 | Provedores, tools, loop do agente |
| Temporal | 7233 (gRPC), 8088 (UI) | Execução durável |
| PostgreSQL | 5432 | Estado |
| Redis | 6379 | Sessão e cache |

Saúde:

```bash
curl http://localhost:8080/health
curl http://localhost:8081/health
```

Primeira tarefa, direto na API:

```bash
curl -X POST http://localhost:8080/api/v1/tasks \
  -H "Content-Type: application/json" \
  -d '{"query": "Qual é a capital da França?", "session_id": "demo"}'
```

## O que o harness faz

```
Cliente --> Gateway (Go) --> Orchestrator (Go) --> Agent Core (Rust) --> LLM Service (Python)
```

O orchestrator usa Temporal. Tarefa simples vai para um agente. Tarefa com vários passos vai para um DAG. Swarm, pesquisa e browser existem como estratégias. O Supervisor está no código e não recebe tráfego: o roteador manda o fluxo múltiplo para o DAG.

O cliente Python do harness continua no pacote `revo-sdk` em `clients/python`. Os nomes internos de módulo (`lib/revo`, imagens, task queue) permanecem. O que a pessoa vê na mesa é Leverpeak.

### Comandos

```bash
make dev      # sobe os serviços
make down     # para e remove volumes
make logs     # logs
make proto    # regenera protobuf
make ci       # build de Go, Rust e lint de Python
make smoke    # smoke test
```

Testes por linguagem:

```bash
cd go/orchestrator && go test ./...
cargo test --manifest-path rust/agent-core/Cargo.toml
cd python/llm-service && python3 -m pytest -q
```

Playbooks novos ficam em `config/skills/core/` com categoria `campanha`. Os playbooks de engenharia (`code-review`, `debugging`, `test-driven-dev`) continuam no disco e ficam fora do destaque da mesa.

## Licença

Software proprietário. Copyright (c) 2026 Leverpeak Lab. Todos os direitos reservados. Veja [LICENSE](LICENSE).
