# Finance Hub

Aplicativo responsivo de controle financeiro pessoal, integrado ao Supabase e instalável como PWA no Android, iPhone, tablet e computador.

## Executar localmente

```bash
npm install
npm run dev
```

Copie `.env.example` para `.env.local` e informe a URL e a chave pública do projeto Supabase.

## Publicação

Cada push em `main` executa o workflow de GitHub Pages. Em **Settings → Pages**, selecione **GitHub Actions** como fonte.

Antes de publicar a Central Financeira, aplique em ordem as migrations de criação unificada e baixa protegida em um ambiente validado. O frontend chama `create_financial_entry`, `settle_own_transaction` e `settle_obligation_installment`. As migrations não reescrevem históricos existentes. Em caso de rollback, publique primeiro o frontend anterior; mantenha as migrations aditivas para não perder a compatibilidade nem registros criados.

## Central Financeira

- **Novo lançamento** reúne receita e despesa próprias, contas a receber e contas a pagar.
- **A receber** e **A pagar** preservam o histórico por pessoa e o próximo vencimento; a cobrança por WhatsApp e imagem continua em **A receber**.
- **Receber/Pagar** registra a baixa no app, sem transferir dinheiro. Parcelas de obrigações não são lançadas automaticamente uma segunda vez no caixa. Movimentações próprias parceladas ou recorrentes continuam no editor; obrigações vinculadas a funções personalizadas são baixadas na origem.
- **Relatórios** separa realizado, movimentações pendentes e compromissos em aberto. O CSV segue o filtro do detalhamento (mês de cadastro e status). Parcelados e recorrências sem histórico por ocorrência aparecem no detalhamento, mas ficam fora do caixa realizado e pendente. Para compromissos em aberto, o mês considera o próximo vencimento.

Execute `npm run quality` para lint, testes de reconstrução do banco, testes de interface e build antes de abrir ou atualizar a PR.

## Instalação no celular

- Android/Chrome: menu → **Adicionar à tela inicial**.
- iPhone/Safari: compartilhar → **Adicionar à Tela de Início**.

## Segurança

O banco usa Row Level Security por proprietário. O acesso aos dados exige conta identificada, sessão autenticada e MFA (`aal2`). Identidades anônimas antigas são mantidas apenas para conversão segura da conta, sem alteração do proprietário dos registros.

O plano de validação e rollback das políticas está em [`docs/security/issue-4-validation.md`](docs/security/issue-4-validation.md).
