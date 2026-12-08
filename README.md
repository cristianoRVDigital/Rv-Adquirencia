# Painel de acompanhamento de adquirência

Aplicação responsiva em português para acompanhar solicitações de máquinas, produtividade mensal e evolução das rotas. O frontend estático e as Netlify Functions são publicados juntos; a persistência compartilhada usa Neon PostgreSQL.

## Publicação no Netlify

1. Crie um banco PostgreSQL no Neon e execute o conteúdo de [db/schema.sql](./db/schema.sql) no SQL Editor do Neon.
2. No Netlify, conecte o repositório GitHub. O [netlify.toml](./netlify.toml) já define `npm run build`, a pasta `dist` e a pasta das Functions.
3. Configure `DATABASE_URL` nas variáveis de ambiente do site Netlify. Use a URL de conexão Neon com pooler e mantenha essa credencial somente no ambiente do servidor.
4. Publique o site e, no terminal local com Node.js 24, configure temporariamente `DATABASE_URL` para o banco e execute `npm run bootstrap:admin`. O comando solicita nome, e-mail e senha sem exibir a senha; ele só cria o primeiro administrador e recusa executar se já houver um.
5. Entre no painel e abra **Usuários** para criar contas com senha temporária. Compartilhe a senha por canal seguro; no primeiro acesso ela será substituída pelo próprio usuário.

O Node.js 24 está fixado em [.node-version](./.node-version) e na configuração Netlify. Para validar localmente, use `npm ci`, `npm test` e `npm run build`. O build publica apenas os arquivos estáticos; o diretório `netlify/functions` fica disponível como Functions.

## GitHub Pages e modo local

GitHub Pages hospeda somente arquivos estáticos e não executa Netlify Functions. Nesse modo, a aplicação continua disponível com dados salvos localmente no navegador, mas login, sincronização entre pessoas e administração de contas não funcionam. Use o Netlify para a operação compartilhada.

## Dados existentes no Supabase

Esta versão não consulta nem sincroniza com Supabase. Não há migração automática dos dados: exporte cadastros e importe-os no painel Netlify; solicitações e histórico existentes precisam ser migrados separadamente para o schema Neon se forem necessários. Senhas antigas não são transferidas; recrie os usuários e distribua senhas temporárias.

## Segurança e operação compartilhada

As Functions validam sessão e papel no servidor. As sessões usam cookies `HttpOnly`, `SameSite=Strict`, expiração de sete dias e transporte `Secure` em HTTPS. Senhas são armazenadas com scrypt e salt individual; o login tem bloqueio temporário após tentativas inválidas. O cliente do navegador não recebe `DATABASE_URL`.

Administradores criam, editam, desativam e excluem usuários; a interface impede excluir a própria conta ou o último administrador ativo, e contas com histórico vinculado devem ser desativadas em vez de excluídas. Supervisores veem apenas a própria fila e os campos de diretório. Suporte e administração podem importar a base e consultar campos completos, incluindo CPF/CNPJ. A API grava pedidos e histórico, valida a ordem de aceite mais antiga e impede pedidos duplicados em aberto.

Importações são enviadas em lotes temporários e aplicadas ao banco ao final da operação. A opção **Atualizar por código** preserva os outros clientes; **Substituir base** troca a base em uma operação final. A API carrega cadastros, solicitações e histórico em páginas limitadas para evitar respostas grandes demais no Netlify. Configure backups e políticas de retenção no Neon antes do uso operacional. O histórico de importação mostrado na interface continua local ao navegador.

## Fluxo de uso

1. Em **Base de cadastro**, importe a planilha `.xlsx`, `.xls` ou `.csv`.
2. A planilha deve ter uma linha de cabeçalho com pelo menos Vendedor, Supervisor, Código, Nome Fantasia e Adquirente. O cabeçalho pode estar entre as primeiras 20 linhas da primeira aba. As demais colunas priorizadas abaixo são importadas quando disponíveis; nomes extras também são preservados. Cabeçalhos são comparados sem diferença de acento ou espaços.
3. Use **Atualizar por código** para incluir clientes novos e atualizar os já cadastrados sem remover os demais. Use **Substituir base** para trocar todos os clientes; o painel pede confirmação antes da substituição. Códigos vazios ou duplicados são recusados para evitar associação incorreta.
4. Em **Nova solicitação**, informe o código do cliente. Quando localizado, nome, vendedor, supervisor e adquirente são preenchidos com os dados da planilha; os campos continuam editáveis, exceto o supervisor autenticado no modo compartilhado.
5. Informe a quantidade de máquinas e registre o pedido. A fila é ordenada pela data e hora de criação e o suporte só pode aceitar o pedido pendente mais antigo. Pedidos podem ser pesquisados e filtrados por texto, status e adquirente; use **Exportar CSV** para baixar a lista filtrada.
6. Na fila de suporte, aceite os pedidos em ordem de criação. O fluxo é **Aguardando suporte → Aceita pelo suporte → Em processo → Pronta**. O suporte pode recusar o pedido, informando o motivo; cada mudança e seu horário ficam no histórico. O painel registra o tempo de espera e o tempo de atendimento.
7. Use os filtros globais de período, supervisor, vendedor/rota, cidade, bairro, adquirente e status para analisar o mesmo recorte em todo o painel. A busca e os filtros de status/adquirente também estão disponíveis na lista de solicitações.
8. Em **Ranking & rotas**, compare os volumes mensais de vendedores e supervisores, veja a projeção de fechamento, o crescimento de cada rota e o desempenho do suporte. Alertas destacam pedidos aguardando e oportunidades de clientes sem movimentação recente. Rankings e tabelas de solicitações podem ser exportados em CSV ou Excel; **Imprimir / PDF** abre a impressão do navegador.
9. Na base, busque, pagine e abra **Detalhes** para consultar as colunas importadas. O histórico de importações registra data, arquivo, modo, resultado e erros encontrados; ele é local ao navegador mesmo quando a operação está conectada ao Neon. **Exportar CSV**, **Excel** e **Imprimir / PDF** estão disponíveis para a base.
10. Em **Usuários** (somente para administradores), filtre a equipe por nome, e-mail, perfil e situação. Use **Editar** para atualizar permissões e dados ou definir uma nova senha temporária. Desative contas que não devam mais acessar o sistema; exclua somente contas sem histórico vinculado.

> A projeção é uma estimativa baseada no ritmo observado, não uma meta nem uma garantia. Os indicadores de desempenho de suporte dependem dos eventos de histórico registrados.

### Estados e cores

| Estado | Cor | Significado |
| --- | --- | --- |
| Aguardando suporte | Vermelho | Ainda não aceita pelo suporte |
| Em processo | Laranja | Aceita e em acompanhamento |
| Pronta | Verde | Etapa concluída |

### Colunas priorizadas na base

Vendedor, Supervisor, Código, Nome Fantasia, Cidade, Bairro, Frequência, Dia Visita, Visita Mês?, Últ. Visita, Próx. Visita, Últ. Venda, Dias, Churn?, Inad ADQ, CPF/CNPJ, Tem POS, Mês Entrada, Adquirente, nov-25, dez-25, jan-26, fev-26, mar-26, abr-26, mai-26, jun-26, jul-26, ago-26, set-26, out-26, nov-26, out-26_MP, Débito, Crédito e PIX. Colunas adicionais da planilha também são mantidas.

## Indicadores e critérios

- **Máquinas solicitadas:** soma das quantidades nos pedidos criados no mês escolhido.
- **Projeção do mês:** ritmo médio diário observado até hoje multiplicado pelo número de dias do mês. Meses passados usam o total realizado; meses futuros sem pedidos projetam zero.
- **Ranking:** vendedores e supervisores ordenados do maior para o menor total de máquinas no período.
- **Crescimento da rota:** variação percentual do volume do vendedor no mês escolhido contra o mês anterior. No mês atual, compara o mesmo número de dias decorridos nos dois meses. Rotas sem histórico são identificadas como novas e não entram na média percentual.
- **Histórico mês a mês:** é calculado a partir das solicitações feitas no painel. Os campos mensais da planilha representam o histórico da base e não são tratados como solicitações de máquinas; por isso, o painel não inventa pedidos anteriores à sua implantação.
- **Oportunidade de cliente:** o painel sinaliza cadastros sem data de última venda ou com 30 dias ou mais sem venda. Esse critério é um alerta operacional configurável no código, não uma classificação definitiva de churn.
- **Períodos personalizados:** filtros por data limitam os pedidos e os indicadores ao intervalo selecionado; a projeção mensal continua sendo uma estimativa do mês selecionado.

## Dados e privacidade

No modo local, solicitações e cadastros são salvos no `localStorage` do navegador. Abas abertas na mesma origem são atualizadas, mas os dados não são compartilhados entre dispositivos e não há autenticação. O modo local não deve ser usado para armazenar dados pessoais ou financeiros sensíveis em dispositivos compartilhados.

O leitor/exportador de Excel é carregado pelo CDN jsDelivr. Sem conexão com o CDN, os recursos Excel podem ficar indisponíveis; CSV permanece disponível pelo navegador. A exportação PDF usa a função de impressão do navegador (selecione **Salvar como PDF**). Os arquivos CSV exportados são compatíveis com Excel e protegem células que possam ser interpretadas como fórmulas.

## Limitações conhecidas

- No modo local, a sincronização fica restrita às abas da mesma origem no navegador; use o deploy Netlify com Neon para compartilhar dados entre pessoas ou dispositivos.
- O suporte/admin pode recusar solicitações com justificativa. Uma exceção gerencial para furar a ordem da fila ou ignorar a prevenção de pedidos duplicados não está disponível.
- Feriados nacionais são considerados no cálculo da projeção; não há tela para cadastrar feriados locais.
- As atualizações compartilhadas são consultadas periodicamente (até 60 segundos); não há canal de atualização em tempo real.
