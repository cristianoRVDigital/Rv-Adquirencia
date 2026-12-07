# Painel de acompanhamento de adquirência

Aplicação estática, responsiva e em português para acompanhar solicitações de máquinas, produtividade e evolução das rotas. Pode ser publicada no GitHub Pages ou no Netlify sem build ou instalação de dependências.

## Publicação

### Netlify

1. Envie estes arquivos para um repositório GitHub.
2. No Netlify, escolha **Add new site → Import an existing project** e conecte o repositório.
3. Deixe **Build command** vazio e defina **Publish directory** como `.`.

Também é possível arrastar a pasta do projeto para o Netlify Drop.

### GitHub Pages

1. Envie os arquivos para a raiz do repositório.
2. Acesse **Settings → Pages**, selecione **Deploy from a branch**, escolha a branch principal e a pasta **/(root)**.
3. Salve e aguarde a publicação.

## Ativar operação compartilhada com Supabase

O painel inclui login, perfis, sincronização da base/solicitações e políticas de acesso. Para ativar:

1. Crie um projeto Supabase e abra **SQL Editor**.
2. Execute o conteúdo completo de [supabase-schema.sql](./supabase-schema.sql).
3. Em **Authentication → Users**, crie o primeiro usuário administrativo. Copie o UUID dele e execute no SQL Editor, trocando os valores de exemplo:

   ```sql
   insert into public.profiles (id, full_name, role)
   values ('UUID_DO_USUARIO', 'Nome da administração', 'admin');
   ```

4. Crie usuários de suporte e supervisores em **Authentication → Users** e cadastre cada UUID em `public.profiles`. Funções aceitas: `admin`, `support` e `supervisor`. Não há criação pública de contas.
5. Copie a **Project URL** e a **publishable/anon key** para `url` e `anonKey` em [supabase-config.js](./supabase-config.js). São valores públicos do navegador; nunca use a `service_role` key nesse arquivo ou no site.
6. Publique o site e configure o domínio como **Site URL** em **Authentication → URL Configuration**.
7. Entre como `admin` ou `support` para importar a base. Supervisores veem apenas campos de diretório; CPF/CNPJ e as colunas completas ficam restritos ao suporte/admin. O suporte acompanha e atualiza os pedidos; supervisores criam e acompanham os próprios pedidos.
8. Em projetos Supabase já existentes, execute novamente o schema atualizado para criar o sinal de mudanças do cadastro e habilitar as tabelas no canal Realtime.

O banco aplica Row Level Security, incluindo validação da ordem de aceite. A chave anônima é segura para uso público somente com o schema e as políticas instaladas. Não compartilhe senhas ou service-role keys.

Com o Supabase configurado, solicitações, histórico de status e alterações no cadastro atualizam os painéis conectados em tempo real. Se o canal Realtime ficar indisponível, o site continua tentando atualizar a cada 60 segundos e ao retornar para a aba. O indicador no topo e a nota no rodapé mostram o estado da sincronização.

## Fluxo de uso

1. Em **Base de cadastro**, importe a planilha `.xlsx`, `.xls` ou `.csv`.
2. A planilha deve ter uma linha de cabeçalho com pelo menos Vendedor, Supervisor, Código, Nome Fantasia e Adquirente. O cabeçalho pode estar entre as primeiras 20 linhas da primeira aba. As demais colunas priorizadas abaixo são importadas quando disponíveis; nomes extras também são preservados. Cabeçalhos são comparados sem diferença de acento ou espaços.
3. Use **Atualizar por código** para incluir clientes novos e atualizar os já cadastrados sem remover os demais. Use **Substituir base** para trocar todos os clientes; o painel pede confirmação antes da substituição. Códigos vazios ou duplicados são recusados para evitar associação incorreta.
4. Em **Nova solicitação**, informe o código do cliente. Quando localizado, nome, vendedor, supervisor e adquirente são preenchidos com os dados da planilha; os campos continuam editáveis, exceto o supervisor autenticado no modo compartilhado.
5. Informe a quantidade de máquinas e registre o pedido. A fila é ordenada pela data e hora de criação e o suporte só pode aceitar o pedido pendente mais antigo. Pedidos podem ser pesquisados e filtrados por texto, status e adquirente; use **Exportar CSV** para baixar a lista filtrada.
6. Na fila de suporte, aceite os pedidos em ordem de criação. O fluxo é **Aguardando suporte → Aceita pelo suporte → Em processo → Pronta**. O suporte pode recusar o pedido, informando o motivo; cada mudança e seu horário ficam no histórico. O painel registra o tempo de espera e o tempo de atendimento.
7. Use os filtros globais de período, supervisor, vendedor/rota, cidade, bairro, adquirente e status para analisar o mesmo recorte em todo o painel. A busca e os filtros de status/adquirente também estão disponíveis na lista de solicitações.
8. Em **Ranking & rotas**, compare os volumes mensais de vendedores e supervisores, veja a projeção de fechamento, o crescimento de cada rota e o desempenho do suporte. Alertas destacam pedidos aguardando e oportunidades de clientes sem movimentação recente. Rankings e tabelas de solicitações podem ser exportados em CSV ou Excel; **Imprimir / PDF** abre a impressão do navegador.
9. Na base, busque, pagine e abra **Detalhes** para consultar as colunas importadas. O histórico de importações registra data, arquivo, modo, resultado e erros encontrados; ele é local ao navegador mesmo quando a operação está conectada ao Supabase. **Exportar CSV**, **Excel** e **Imprimir / PDF** estão disponíveis para a base.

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

Sem credenciais em `supabase-config.js`, o modo local salva solicitações e cadastros no `localStorage` do navegador. Abas abertas no mesmo navegador/origem são atualizadas, mas os dados não são compartilhados entre dispositivos ou pessoas e não há autenticação.

Com Supabase configurado, solicitações e base são compartilhadas, permissões por perfil são aplicadas no banco e a fila é validada para aceitar somente o pedido pendente mais antigo. A criação e associação de contas é administrativa, pelo painel do Supabase; o site não oferece uma tela de administração de usuários. O histórico de importações e os dados em modo local não são compartilhados. Avalie backups, retenção e políticas de privacidade antes do uso operacional. Não use o modo local para dados pessoais ou financeiros sensíveis em dispositivos compartilhados.

O leitor/exportador de Excel e o cliente Supabase são carregados pelo CDN jsDelivr. Sem conexão com o CDN, login e recursos Excel podem ficar indisponíveis; CSV permanece disponível quando carregado pelo navegador. A exportação PDF usa a função de impressão do navegador (selecione **Salvar como PDF**). Os arquivos CSV exportados são compatíveis com Excel e protegem células que possam ser interpretadas como fórmulas.

## Limitações conhecidas

- No modo local, a sincronização fica restrita às abas da mesma origem no navegador; use Supabase para compartilhar dados entre pessoas ou dispositivos.
- O suporte/admin pode recusar solicitações com justificativa. Uma exceção gerencial para furar a ordem da fila ou ignorar a prevenção de pedidos duplicados não está disponível.
- Feriados nacionais são considerados no cálculo da projeção; não há tela para cadastrar feriados locais.
- A publicação documentada é para hospedagem estática (GitHub Pages ou Netlify). A aplicação não inclui backend próprio nem configuração de deploy para Railway.
