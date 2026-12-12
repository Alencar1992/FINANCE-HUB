# Finance Hub

Aplicativo responsivo de controle financeiro pessoal, integrado ao Supabase e instalável como PWA no Android, iPhone, tablet e computador.

O menu não tem mais uma tela de Calendário. Os vencimentos continuam disponíveis nos módulos de origem, como **Me devem**, **Eu devo** e **Cartões**.

## Executar localmente

```bash
npm install
npm run dev
```

Copie `.env.example` para `.env.local` e informe a URL e a chave pública do projeto Supabase.

## Publicação

Cada push em `main` executa o workflow de GitHub Pages. Em **Settings → Pages**, selecione **GitHub Actions** como fonte.

## Instalação no celular

- Android/Chrome: menu → **Adicionar à tela inicial**.
- iPhone/Safari: compartilhar → **Adicionar à Tela de Início**.

## Segurança

O login do Finance Hub exige uma conta identificada e sessão autenticada por e-mail e senha. O aplicativo não exige mais o código do autenticador. A confirmação do e-mail e a recuperação de senha permanecem; as políticas de Row Level Security limitam dados e arquivos ao proprietário. Identidades anônimas antigas podem ser convertidas, mas não acessam dados privados antes disso.

O plano de publicação e reversão está em [`docs/security/issue-28-password-login.md`](docs/security/issue-28-password-login.md). A [issue #4](https://github.com/Alencar1992/FINANCE-HUB/issues/4) documenta o requisito anterior de MFA.

## Relatórios

Relatórios usa o mesmo componente de listagem de Movimentações, em modo de consulta. O filtro da lista não altera os totais nem o arquivo CSV, que inclui todas as movimentações do resumo.

## Responsáveis e eliminação de despesas

Em **Eliminar despesas → Gerenciar pessoas**, cadastre nomes individualmente ou em lote e defina o responsável padrão da conta. Em uma lista vazia, o primeiro nome vira padrão. Essa lista é privada. Arquivar remove o nome das novas despesas, mas mantém as dívidas vinculadas. Em **Eu devo**, o credor e o responsável são campos separados. Compras e dívidas antigas sem vínculo podem receber um responsável pela edição em Movimentações.

**Coletar dívidas** consulta cartões e dívidas diretas em aberto para a pessoa escolhida, sem criar registros nem alterar caixa ou baixas. Gastos manuais são registros do plano e ficam com total separado. A migração da issue #32 é aditiva e deve entrar antes do frontend. Se for preciso reverter o frontend, mantenha o schema e os dados novos até decidir como tratar os vínculos; nomes iniciais são cadastrados por conta, não pela migração pública.

Desde a issue #35, cada plano pessoal tem um titular definido uma vez na abertura de **Eliminar despesas**. Esse vínculo é independente da pessoa padrão de novos lançamentos e exige confirmação. A coleta usa só dívidas com vínculo explícito ao titular; registros antigos sem vínculo podem ser corrigidos em **Movimentações**. Registros de outras pessoas continuam preservados, mas não entram no plano nem nos seus totais.

Aplicar a migração `expense_plan_holder` antes de publicar o frontend da #35. A configuração não é preenchida por migração. Para reverter a aplicação, manter a migração aditiva e a escolha já registrada; a versão anterior não consegue registrar novos gastos de terceiros no plano já configurado.
