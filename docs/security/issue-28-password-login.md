# Issue #28 — Login sem MFA obrigatório

**Objetivo:** o login confirmado por e-mail e senha entra no Finance Hub sem pedir o código. Remover só a tela não resolve: o banco também exige AAL2. A alteração afeta o aplicativo e as regras específicas do Finance Hub, não os fatores TOTP já registrados nem a configuração global do Supabase.

**Plano de entrega:** testar o login, recuperação, conversão de conta anônima e falhas de perfil; alterar somente as políticas restritivas listadas e a condição AAL2 das três rotinas publicadas; rodar reconstrução, verificações de isolamento e build. Em outra PR, adaptar as novas rotinas de escrita da Central Financeira (#27) ao contrato aprovado; a #27 não é pré-requisito para esta mudança.

**Proteções preservadas:** escopo por proprietário, RLS, bloqueio de credenciais anônimas, confirmação e recuperação de e-mail, e nenhuma alteração em dados ou fatores existentes. Senha comprometida deixa de ter a segunda barreira.

**Publicação:** conferir versão e definições dos objetos alvo no ambiente de homologação; salvar as definições atuais antes do deploy. Aplicar a nova migration antes de publicar o frontend compatível. Validar login, recuperação, edição e foto de perfil com usuários de teste distintos. Em rollback, publicar primeiro o frontend anterior, que volta a pedir o fator preservado, e aplicar uma migration compensatória com as políticas e funções originais capturadas previamente. Não apagar fatores nem alterar o histórico de migrations.
