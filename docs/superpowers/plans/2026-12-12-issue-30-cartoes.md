# Card Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Edit, classify, archive and safely remove cards while recording debit charges as paid transactions.

**Architecture:** Extend the existing cards and transactions. Keep the card editor reusable, credit payments unchanged, and deletion and new purchase eligibility enforced by PostgreSQL.

**Tech Stack:** React, Supabase/PostgreSQL, Vitest and PGlite.

**Spec:** `docs/superpowers/specs/2026-12-12-issue-30-cartoes-design.md` and issue #30.

## Global Constraints

No card number/CVV, no destructive production tests, no retroactive changes to installments or cash, and existing owner RLS stays in force.

## Review Focus

Pasted and cleared values; legacy dates and open purchases after changing card type; archived cards with remaining debt; cross-owner references; paid or partially paid history and repeated requests.

### Task 1: Data integrity

- [ ] Add reconstruction scenarios for legacy defaults, owner isolation, card archive, credit/debit creation, payment history protection, and one debit transaction per purchase ID; verify failure before migration.
- [ ] Extend `cards` with `card_type` and nullable `expiry_month`; link debit via `transactions.debit_card_id`, not via a credit purchase. Use server-side constraints and row locks; expose `delete_unused_card(p_card_id, p_include_cancelled)` and `register_card_debit(p_card_id, p_transaction_id, p_name, p_amount, p_date)` as owner-scoped invoker RPCs.
- [ ] Run `npm run test:schema`, then commit the SQL and schema tests.

### Task 2: Card workflow

- [ ] Add component tests for credit/debit switching, saved amount `1130.1`, manual entry and paste, locked history, and purchase mode; verify failure before UI changes.
- [ ] Implement `CardForm` and shared card rules in `src/features/cards`, reusing the app's confirmation and cash refresh in `src/main.jsx`.
- [ ] Verify regression suite and build with `npm run quality`; document migration order and protected history; review and commit.
