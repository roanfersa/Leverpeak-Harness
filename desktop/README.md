# Mesa Leverpeak

Interface da mesa de campanha. Next.js para o uso no navegador e Tauri para o app nativo. O gateway precisa estar em `http://localhost:8080`.

## Desenvolvimento

Na raiz do repositório:

```bash
make dev
curl http://localhost:8080/health
```

No desktop:

```bash
cd desktop
npm install
npm run dev
```

Abra `http://localhost:3000`. A home vai para `/mesa`.

Na mesa: brief, voz, os quatro playbooks (pesquisa, copy, crítica, publicar) e o custo do ciclo quando a sessão já existe no gateway. Publicar pede confirmação antes de enviar a tarefa. O canal de execução é `/run-detail`.

## App nativo

```bash
cd desktop
npm install
npm run tauri:build
```

Saídas típicas:

- macOS: `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`
- Windows: `src-tauri/target/release/bundle/msi/`
- Linux: `src-tauri/target/release/bundle/appimage/`

Binários publicados, quando houver release: [GitHub Releases](https://github.com/roanfersa/Leverpeak-Harness/releases/latest).

## O que a tela cobre

| Rota | Função |
|------|--------|
| `/mesa` | Brief, voz, playbooks, custo, radar |
| `/agents` | Time: pesquisa, copy, crítica, publicação |
| `/skills` | Playbooks, com `campanha` em destaque |
| `/schedules` | Agenda |
| `/runs` | Ciclos e custo |
| `/run-detail` | Canal da execução |
| `/settings` | Ajustes e chave de API |

O brief fica no Dexie do navegador, chaveado pela sessão. O cliente HTTP continua em `lib/revo`.

## Licença

Software proprietário. Copyright (c) 2026 Leverpeak Lab. Todos os direitos reservados. Veja [LICENSE](../LICENSE).
