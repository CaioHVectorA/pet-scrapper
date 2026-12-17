# Auditoria Técnica: Vagas Fechadas / Expiradas no `pet-scrapper`

Diagnóstico realizado em **12/12/2026** sobre a base `scrapper-v2.sqlite` (385 registros no total: 288 `discarded`, 87 `approved`, 10 `pending_ai`) e os módulos em `src/`.

---

## 1. Sintoma Observado

Vagas já encerradas, canceladas pela moderação ou expiradas nas plataformas continuam aparecendo no painel como `approved` indefinidamente.

---

## 2. Causas Raiz Identificadas no Código

1. **Ausência de varredura de expiração por `expires_at_ms`:**
   - O campo `expires_at_ms` é extraído pelo scraper do 99Freelas (`src/scrapers/freelas99.ts`) e salvo no SQLite, mas nem o `ScrapeScheduler` (`src/scheduler/poller.ts`) nem a camada de banco (`src/db/index.ts`) executam limpeza/descarte automático quando `expires_at_ms < Date.now()`.
   - Na auditoria de 12/12/2026 (com último `scrape_run` em `2026-12-04 21:14:18`), **18 das 87 vagas `approved`** já estavam com `expires_at_ms` vencido.

2. **Detecção de vaga fechada existe apenas para Workana:**
   - `parseWorkanaJobDetailHtml` (`src/scrapers/workana.ts`) e `updateWorkanaJobMetrics` (`src/db/index.ts`, acionado via `/workana-drop` / refresh em `src/index.ts`) detectam `closedReason` e mudam o status para `discarded`.
   - `src/scrapers/freelas99.ts` só consulta páginas de listagem (`/projects?order=mais-recentes`) e **nunca revisita URLs individuais** de vagas já salvas para checar se o projeto foi cancelado, concluído ou removido.

3. **`upsertScrapedJob` é passivo para vagas que saem da listagem:**
   - `upsertScrapedJob` (`src/db/index.ts`) só atualiza métricas de vagas que ainda aparecem nas primeiras páginas raspadas. Quando uma vaga fecha ou cai além das páginas configuradas (`pollPagesPerCategory`), ela congela como `approved`.

---

## 3. Backlog de Melhorias Sugerido

- [ ] **Auto-expiração no banco/poller:** Criar método `expireStaleJobs(nowMs)` em `src/db/index.ts` (chamado no boot e a cada ciclo do `ScrapeScheduler`) para marcar como `discarded` (`discard_source = 'guardrail'`, `discard_reason = 'Prazo de propostas expirado'`) qualquer vaga `approved` com `expires_at_ms < nowMs`.
- [ ] **Recheck periódico de vagas `approved` no 99Freelas:** Antes de ranquear/exibir ou em job periódico de baixa frequência, verificar as URLs individuais das vagas `approved` mais antigas no 99Freelas (detectando banners de *"Cancelado"*, *"Finalizado"* ou HTTP 404/410).
- [ ] **Novo perfil/filtro para Instalações Elétricas:** Ajustar prompts/classificação e categorias de busca para capturar projetos de **instalações elétricas / baixa tensão / CAD elétrico** (separando de projetos puramente de Engenharia Civil) para atender os integrantes com Técnico/CRT.
