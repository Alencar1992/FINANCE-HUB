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

Relatórios é um controle de compromissos em aberto: **A pagar** e **A receber**. Os filtros de período, tipo e origem afetam lista, totais e CSV da mesma forma. Pagos, recebidos, cancelados e parcelas já baixadas não aparecem, mas o histórico permanece nos módulos de origem.

Para obrigações e compras parceladas de cartão, o relatório usa o saldo em aberto associado ao próximo vencimento, sem projetar parcelas futuras por mês. Para movimentações manuais pendentes, usa o valor registrado da movimentação ou parcela, sem deduzir pagamentos não registrados. Nas funções personalizadas, a obrigação vinculada tem prioridade sobre o lançamento espelhado. A consulta não cria lançamentos, não muda o saldo do painel e não inclui o diário de Entregas.

## Movimentações e valores em reais

Use **Movimentações → Novo lançamento** para cadastrar uma entrada, uma saída, **Eu devo** ou **Me devem**. As duas telas de dívida continuam disponíveis para consultar, editar, excluir com confirmação e dar baixa. **Me devem** também mantém a cobrança por WhatsApp e imagem. Registrar uma baixa não transfere dinheiro. A dívida não gera uma segunda movimentação de caixa.

Ao marcar **Dívida retroativa** em um lançamento parcelado, informe o primeiro vencimento e confirme se as parcelas até o mês anterior estão pagas ou informe a quantidade exata. O mês atual não é baixado automaticamente. O cadastro mostra o saldo, o próximo vencimento e a quantidade pendente; a dívida continua ativa até quitar todas as parcelas. O dia de vencimento volta ao original após meses mais curtos. Relatórios exibe somente o saldo em aberto; pagamentos declarados não entram no caixa. Antes de publicar o frontend, verifique se a migration `20261213113420_retroactive_obligation_schedule.sql` já está registrada no Supabase. Aplique-a apenas se ainda estiver pendente.

Nos campos monetários, digite só os números: `130001` vira `1.300,01`. Também é possível colar um valor brasileiro formatado. Datas, percentuais, quantidades e distâncias não usam a máscara monetária.

## Central de Salário

Em **Pagamento principal**, marque **Pagar no 5º dia útil** para ver a data calculada do mês de São Paulo. A contagem inclui sábados, exclui domingos e feriados nacionais fixos. Informe feriados locais ou móveis em **Feriados locais ou móveis** para que também sejam descontados. As datas extras são por conta e valem apenas nas datas informadas.

O lançamento automático, quando habilitado separadamente, usa essa mesma data. Desmarcar a opção restaura o dia fixo. A configuração não muda adiantamentos nem reescreve lançamentos já registrados. Se não houver cinco dias úteis no mês com as datas informadas, o salário não será lançado automaticamente naquele mês.

Para a [issue #46](https://github.com/Alencar1992/FINANCE-HUB/issues/46), verifique se a migration `20261219134013_salary_fifth_business_day.sql` está registrada no Supabase antes de publicar o frontend. A mudança é aditiva e usa o isolamento por proprietário e a proteção contra duplicação existentes. Em caso de reversão do frontend, preserve a migration e o histórico; contas com o modo ativo continuarão seguindo o 5º dia no banco até que a opção seja desativada.

## Reserva Alencar

A tela **Reserva Alencar** substitui Investimentos no menu, sem remover os investimentos nem seu histórico. O total soma a posição da **Reserva de Poupança** aos aportes avulsos. A rotina salarial continua respeitando a porcentagem ou valor configurado; os aportes automáticos aparecem no histórico, sem ser somados novamente. A carteira de investimentos permanece em uma seção separada, sem projeções ou consultas de SELIC/CDI.

Em **Adicionar aporte avulso**, escolha **Saiu do meu saldo** para registrar também uma saída, ou **Valor já guardado fora do app** para não alterar o caixa. A operação é atômica e protegida contra reenvio. A saída vinculada ao aporte não pode ser editada ou excluída isoladamente em Movimentações.

O **Plano de quitação com Entregas** usa o líquido da semana ou mês e dívidas a pagar do titular definido em **Eliminar despesas**. Começa pelos menores saldos, respeita o limite disponível, não confunde dinheiro a receber com dívidas e não sugere aplicação se o custo do combustível estiver incompleto. É somente simulação, sem IA externa, pagamentos, baixas, movimentações ou uso da reserva.

Para publicar a [issue #51](https://github.com/Alencar1992/FINANCE-HUB/issues/51), aplicar e conferir a migração `reserve_manual_contributions` antes do frontend. Em caso de reversão do frontend, preservar a migração e os registros financeiros.

## Assinaturas

Os cards identificam a marca pelo nome cadastrado. Por exemplo, **Game Pass** usa Xbox, **Internet Claro** usa Claro e **Netflix** usa seu símbolo. Nomes sem correspondência usam o ícone padrão. Os arquivos são distribuídos com o app e a identificação acontece no navegador.

As imagens em `public/subscription-logos` vêm de [SVG Logos](https://github.com/gilbarbara/logos) (Netflix, Spotify e YouTube), [Simple Icons](https://github.com/simple-icons/simple-icons) (demais serviços do catálogo, salvo os quatro a seguir) e Wikimedia Commons ([Claro](https://commons.wikimedia.org/wiki/File:Claro_logo_(2017).svg), [Disney+](https://commons.wikimedia.org/wiki/File:Disney%2B_2024.svg), [Globoplay](https://commons.wikimedia.org/wiki/File:Globoplay_icon.svg) e [Prime Video](https://commons.wikimedia.org/wiki/File:Amazon_Prime_Video_logo_(2024).svg)). As marcas pertencem aos respectivos titulares.

## Meus desejos e conquistas

A [issue #62](https://github.com/Alencar1992/FINANCE-HUB/issues/62) transforma desejos ativos em uma vitrine de fotos quadradas, nome e botão Detalhes. O cadastro aceita link HTTPS, loja, foto e presente para um destinatário opcional. Use **Foto do link** para tentar a imagem direta ou o metadado da página; **Buscar foto** pesquisa imagens livres no Wikimedia Commons sem chave paga. Alguns produtos não têm foto no Commons, e algumas lojas bloqueiam a leitura por CORS: use **Buscar na web** ou cole a URL direta de uma foto. Não são usados proxies, chaves de serviço ou scraping no servidor. A consulta externa ocorre somente quando acionada; imagens externas são carregadas sem enviar a URL do app como referer.

Após confirmar uma compra pelas regras já existentes de Pix, débito, crédito ou reserva Next, o item sai automaticamente dos desejos ativos e aparece em **Conquistado**, com valor, data, forma de pagamento e eventual destinatário. Os indicadores contabilizam os desejos ativos; reposições continuam acessíveis. O destinatário do presente não altera a titularidade da dívida. Metadados permanecem isolados por conta (RLS), e compras confirmadas não podem ser editadas diretamente. Exportação e backup semanal incluem os desejos.

Aplicar `wish_gallery_metadata` antes do frontend. A migration é aditiva; em caso de rollback do frontend, manter os novos campos e os dados cadastrados.

## Cartões

Em **Cartões → Abrir resumo → Editar cartão**, altere o cadastro, inclusive a validade opcional em mês/ano e o limite de crédito. Digitando `113010`, o limite fica `1.130,10`. Validade física e vencimento da fatura são campos diferentes; alterar o cadastro não recalcula parcelas existentes. Nenhum número real de cartão ou código de segurança é solicitado.

Escolha crédito, débito ou ambos. Cartão só de débito não tem limite de crédito, fechamento nem vencimento de fatura. Uma compra no débito aparece como despesa paga à vista em Movimentações e no histórico do cartão, sem entrar na fatura. Arquivar retira o cartão de novas compras, mas preserva o histórico e permite quitar faturas anteriores. A exclusão exige confirmação e é bloqueada se houver dívida, pagamentos ou registros que afetam o caixa. Apenas cancelamentos sem pagamento e sem vínculo podem ser removidos com segunda confirmação.

Aplique `20261213015440_card_management.sql` antes de publicar o frontend da [issue #30](https://github.com/Alencar1992/FINANCE-HUB/issues/30), a menos que a versão já esteja registrada no Supabase. Os cadastros existentes começam como crédito. Em caso de reversão do frontend, mantenha a migração, o histórico e as proteções no banco. Verifique o fluxo em ambiente de teste com `npm run quality`.

## Responsáveis e eliminação de despesas

Em **Eliminar despesas → Gerenciar pessoas**, cadastre nomes individualmente ou em lote e defina o responsável padrão da conta. Em uma lista vazia, o primeiro nome vira padrão. Essa lista é privada. Arquivar remove o nome das novas despesas, mas mantém as dívidas vinculadas. Em **Eu devo**, o credor e o responsável são campos separados. Compras e dívidas antigas sem vínculo podem receber um responsável pela edição em Movimentações.

**Coletar dívidas** consulta cartões e dívidas diretas em aberto para a pessoa escolhida, sem criar registros nem alterar caixa ou baixas. Gastos manuais são registros do plano e ficam com total separado. A migração da issue #32 é aditiva e deve entrar antes do frontend. Se for preciso reverter o frontend, mantenha o schema e os dados novos até decidir como tratar os vínculos; nomes iniciais são cadastrados por conta, não pela migração pública.

Desde a issue #35, cada plano pessoal tem um titular definido uma vez na abertura de **Eliminar despesas**. Esse vínculo é independente da pessoa padrão de novos lançamentos e exige confirmação. A coleta usa só dívidas com vínculo explícito ao titular; registros antigos sem vínculo podem ser corrigidos em **Movimentações**. Registros de outras pessoas continuam preservados, mas não entram no plano nem nos seus totais.

Aplicar a migração `expense_plan_holder` antes de publicar o frontend da #35. A configuração não é preenchida por migração. Para reverter a aplicação, manter a migração aditiva e a escolha já registrada; a versão anterior não consegue registrar novos gastos de terceiros no plano já configurado.

## Diário de entregas

Em **Entregas** no menu lateral (celular: **Mais → Entregas**), cadastre as plataformas e registre um dia por data. Informe a quilometragem total uma vez e os ganhos brutos separadamente por plataforma. Dias novos começam com **27,9 km/L** e **R$ 5,89/L**, ambos editáveis. A estimativa de litros, custo do combustível e ganho líquido é atualizada enquanto você digita. Os valores ficam vinculados ao dia; editar um registro não altera outros dias nem preenche automaticamente dados que faltavam em dias antigos. Arquivar um app impede seu uso em novos dias sem remover os ganhos anteriores.

O resumo usa a semana de segunda a domingo ou o mês civil da data selecionada. Os custos são estimados por dia e arredondados em centavos antes da soma. Se algum dia não tiver rendimento, o total estimado de litros não é exibido; se faltar preço ou rendimento, o custo total e o líquido ficam indisponíveis. Nada do diário gera movimentações no caixa.

A migração aditiva da [issue #33](https://github.com/Alencar1992/FINANCE-HUB/issues/33) deve ser aplicada antes da publicação do frontend. Apenas contas autenticadas e identificadas podem consultar suas próprias entregas via RLS. O salvamento de um dia com seus ganhos ocorre em transação, com auditoria e controle de edição concorrente. Preserve a migração e os registros caso seja preciso reverter o frontend; o schema interno não deve ser exposto na Data API. Verifique as regras de cálculo e de acesso com `npm run quality`.
