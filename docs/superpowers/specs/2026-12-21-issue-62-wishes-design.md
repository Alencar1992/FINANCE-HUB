# Issue #62 — Vitrine de desejos e conquistas

Alencar aprovou a transformação do módulo existente em uma vitrine. Cards ativos terão fotografia quadrada, nome e botão Detalhes. A tela inicia em Meus desejos; Conquistado apresenta exclusivamente compras registradas, com foto, nome, valor, método, data e destinatário. Os totais representam apenas desejos ativos. O valor a repor na reserva permanece disponível. Os detalhes preservam todas as operações financeiras atuais.

O cadastro permite informar loja, link HTTPS do produto, foto HTTPS e se é presente. O destinatário é obrigatório somente quando marcado e não altera o responsável financeiro. Dados anteriores mantêm seus valores e aparecem com fallback até receberem uma foto.

## Abordagens

- Uma API comercial ou proxy de scraping traria custos, risco de SSRF e dependência operacional; não usar.
- Usar link direto da imagem, tentar metadados públicos da página via navegador somente mediante ação do usuário, pesquisar imagens livres no Wikimedia Commons e oferecer busca externa por nome e colagem manual. Selecionar a foto antes de salvar evita atribuir um modelo incorreto. Sites que restringem CORS podem impedir a extração automática. Escolhida esta abordagem sem serviços pagos ou chaves novas.

Reutilizar `WishesModule`, `MoneyInput`, regras de estimativa e RPCs existentes. Metadados opcionais seguem RLS existente, restrição de atualização de desejos abertos e grants por coluna. Nenhuma compra ou reserva é gerada por visualização ou busca. Enviar somente o nome da busca por ação explícita, sem credenciais ou referer. Exibir fallback estável de imagem e manter identidade Liquid Black & Blue e tema claro.
