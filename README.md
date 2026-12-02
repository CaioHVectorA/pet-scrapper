# 99-scrapper v2

Sistema scraping-first de triagem automatizada, proteção Anti-CREA e geração de propostas Sniper (PT/EN) com **Gemini Flash (`responseSchema`)** para o coletivo **PET Elétrica UFF**.

## Plataformas Integradas

| Plataforma | Modo | Detalhes |
| :--- | :--- | :--- |
| **99Freelas** | Automático (Cron SSR) | `fetch` + `cheerio` em `web-mobile-e-software`, `engenharia-e-arquitetura` e `design-e-criacao`, com jitter entre páginas, `cp-datetime` exato e `bidUrl` direta. |
| **Freelancer.com** | Automático (Cron API + fallback SSR) | Consulta a API pública `/api/projects/0.1/projects/active/` em `pt` e `en` (`esp32`, `3d modeling`, `pcb design`, `react typescript`, `ai automation`) + parser SSR HTML. |
| **Workana** | Semi-Manual + Auto-Sync Browser | `POST /workana-drop`, Bookmarklet 1-clique e Userscript `/scripts/workana-sync.user.js` usando os seletores Vue reais do Workana. |
| **Upwork** | Semi-Manual + Auto-Sync Browser | `POST /upwork-drop`, Bookmarklet 1-clique e Userscript `/scripts/upwork-sync.user.js` cobrindo `/nx/search/jobs/` e `/freelance-jobs/<skill>/`. |

> **Plataformas excluídas após verificação ao vivo:** `prolancer.com.br` (fora do ar / resposta vazia) e `freelaweb.com.br` (mural de projetos fechado por login e marketplace apenas de pacotes digitais).

## Pipeline de IA & Painel

- **Estágio 0 (Regras determinísticas, 0 tokens):** bloqueio PT/EN contra ART/RRT/TRT, CREA, PGR/PCMSO/LTCAT/NR-10/SPDA, *PE Stamp* / *permit drawings* e trabalhos acadêmicos/TCC.
- **Estágio 1 (Gemini Flash Anti-CREA & Match):** JSON estrito `{ discard, reason, matchedProfile, confidence }`.
- **Estágio 2 (Copywriter Sniper PT/EN):** gera proposta em 1ª pessoa do plural usando a Bio Coringa (`system.md`) no mesmo idioma da vaga.
- **Painel Web em Tempo Real (SSE)** + **Bot Discord (`discord.js`)** opcional sincronizado via `bun:sqlite` (WAL).

## Como Rodar

```bash
cp .env.example .env
bun install
bun run dev
```

Acesse `http://localhost:3000`.
