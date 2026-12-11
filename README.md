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

## Instalação no celular

- Android/Chrome: menu → **Adicionar à tela inicial**.
- iPhone/Safari: compartilhar → **Adicionar à Tela de Início**.

## Segurança

O login do Finance Hub exige uma conta identificada e sessão autenticada por e-mail e senha. O aplicativo não exige mais o código do autenticador. A confirmação do e-mail e a recuperação de senha permanecem; as políticas de Row Level Security limitam dados e arquivos ao proprietário. Identidades anônimas antigas podem ser convertidas, mas não acessam dados privados antes disso.

O plano de publicação e reversão está em [`docs/security/issue-28-password-login.md`](docs/security/issue-28-password-login.md). A [issue #4](https://github.com/Alencar1992/FINANCE-HUB/issues/4) documenta o requisito anterior de MFA.
