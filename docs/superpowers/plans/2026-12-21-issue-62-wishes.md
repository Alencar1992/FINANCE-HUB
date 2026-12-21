# Wishes Gallery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax for tracking.

**Goal:** Vitrine visual de desejos ativos e histórico Conquistado, com foto, loja e presente.

**Architecture:** Metadados opcionais na tabela existente, validados em banco e cliente; componentes pequenos para fotos e cadastro. Compra/reserva continuam nas RPCs existentes.

**Tech Stack:** React/Vite, Supabase/Postgres, Vitest, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-21-issue-62-wishes-design.md`

## Global Constraints

Sem API paga, sem credenciais novas, sem alterar saldos/parcelas ou autorizações de compra. Reutilizar MoneyInput e tokens do tema. Aprovação da implementação e publicação recebida.

## Review Focus

- Foto ausente/inválida: fallback, sem travar o card.
- Link hostil: não aceitar esquemas ativos, credenciais ou hosts locais; nunca executar HTML remoto.
- Presente desmarcado: não persistir destinatário antigo.
- Falha de compra: manter item ativo; sucesso: retirar da lista ativa uma única vez.
- Registro de outro owner ou compra já confirmada: não editar por API direta.

### Task 1 — Metadados e regras
- [x] Escrever testes de validação de link, presente e origem de imagem; executar red.
- [x] Implementar `wish-media.js`: `safeWishUrl`, `wishMetadata`, `searchWishImages` e `imageFromProductLink` com respostas limitadas e fallback.
- [x] Migration aditiva com `product_url`, `store_name`, `image_url`, `image_source_url`, `image_credit`, `gift_recipient`; check constraints e grants apenas de metadados. Testar RLS e persistência via `supabase/tests/wish_gallery.sql` e reconstrução local.
- [x] Adaptar `wish-service.js` para validar também metadados no retry idempotente.

### Task 2 — Vitrine e detalhes
- [x] Escrever testes de interface para filtros padrão, totais, detalhes, presente, foto quebrada e transição após compra; executar red.
- [x] Implementar `WishMediaFields.jsx`, `WishPhoto.jsx`, alterações em `WishesModule.jsx` e `wishes.css`. Usar abas acessíveis, fotos 1:1, detalhes fora da vitrine e manter ações de compra e reposição.
- [x] Executar testes e corrigir falhas; revisar CSS responsivo. Validação visual em navegador bloqueada por conexão recusada à prévia e ausência de Chromium no ambiente; fica para validação autenticada.

### Task 3 — Integração e publicação
- [x] Atualizar README, export e backup semanal (incluir wishes com todos os novos campos, sem perder os grupos anteriores).
- [x] `npm run quality`: 182 testes, lint, 43 migrations, build. Revisão independente encontrou três pontos corrigidos com teste red-green: troca de desejo com reserva em edição, busca desatualizada e fórmulas em CSV. Smoke visual não concluído por limitação de ambiente.
- [ ] Abrir PR vinculada à #62, validar CI, aplicar migration aditiva e publicar conforme autorizado. Conferir workflow e versão pública.
