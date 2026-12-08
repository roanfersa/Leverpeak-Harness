# Site Leverpeak

Next.js com export estático. Quatro páginas:

| Rota | O que mostra |
|------|--------------|
| `/` | O que a mesa faz, as seis etapas e a campanha gravada |
| `/campanha/` | A mesa. Sem chave, reproduz a campanha gravada. Com a chave do dono, roda ao vivo e aceita ajustes por conversa |
| `/custo/` | A fórmula de custo e a conferência agente por agente, com os números gravados |
| `/sistema/` | A arquitetura e o que o backend garante |

O código da interface fica em `components/leverpeak/` e `lib/leverpeak/`. As campanhas gravadas ficam em `public/runs/` e saem de `scripts/leverpeak/export_run.mjs`, que recusa qualquer arquivo com trecho de prompt.

## Desenvolvimento

```bash
cd desktop
npm install
npm run dev -- --port 3100
```

Abra `http://localhost:3100`. O modo ao vivo fala com o gateway em `http://localhost:8080` (suba o harness com `make dev` na raiz). Para apontar para outro servidor:

```bash
NEXT_PUBLIC_API_URL=https://api.exemplo.com npm run dev -- --port 3100
```

## Build para publicar

Na raiz do repositório:

```bash
scripts/leverpeak/build_site.sh https://<api> https://<site>
```

O script gera `desktop/out`, grava `_headers` para o Cloudflare Pages e falha se algum arquivo repetir um marcador de prompt ou uma linha de `private/`. O passo a passo completo está em [docs/leverpeak-deploy.md](../docs/leverpeak-deploy.md).

## App nativo

O mesmo export roda como app Tauri:

```bash
npm run tauri:build
```

## Licença

Software proprietário. Copyright (c) 2026 Leverpeak Lab. Todos os direitos reservados. Veja [LICENSE](../LICENSE).
