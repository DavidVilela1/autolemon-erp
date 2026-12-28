# Manual do operador e do administrador — AutoLemon WMS v0.6.31

Módulo responsável: WMS / formação. Público: operadores de armazém, chefes de armazém e
administradores da empresa. Este manual descreve o que a aplicação faz **hoje**; não substitui a
formação prática nem o piloto com a equipa (critério O-06 do gate de lançamento).

## 1. Entrar no sistema

1. Abra o endereço indicado pelo administrador (em desenvolvimento: `http://localhost:5173`).
2. Primeira vez: abra o **link de convite** que recebeu, defina uma palavra-passe com pelo menos
   12 caracteres (pode ser uma frase), adicione a chave à aplicação autenticadora (Google ou
   Microsoft Authenticator, etc.) e **guarde os 10 códigos de recuperação** em local seguro.
3. Nas vezes seguintes: e-mail + palavra-passe, depois **Usar chave de acesso** (impressão
   digital, rosto, PIN do Windows Hello ou chave USB) **ou** o código de 6 dígitos.
4. Ações sensíveis (exportar, ajustar, libertar quarentena, reverter, gerir chaves) pedem
   **Confirmar identidade** — use a chave de acesso ou um código novo.
5. Sessões terminam após 30 min sem atividade ou 12 h no total. Use sempre **Sair** em
   computadores partilhados.

**Chave de acesso (recomendado):** _A minha conta_ → nome (ex.: "Portátil do armazém") →
_Registar chave de acesso_. Administradores em produção **têm** de usar chave de acesso.

## 2. O meu armazém

Cada operador vê apenas o armazém que lhe foi atribuído. Só o Administrador da empresa pode
mudar de armazém (seletor no topo). Se não vê um menu, não tem essa permissão — fale com o
chefe de armazém.

## 3. Tarefas do dia a dia

| Tarefa                    | Onde                                                 | Passos essenciais                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encontrar qualquer coisa  | **Stock**                                            | escreva ou leia a referência (com ou sem espaços), Referência 2, TecDoc, referência equivalente, código de barras ou descrição; filtre por marca, família ou disponibilidade (_Sem stock_, _Stock baixo_ = igual ou abaixo do mínimo, _Em stock_). Clique no artigo para abrir a **ficha**: dados, último fornecedor, última entrada/saída, preços (administradores), stock por localização (com _Mover_ e _Estado_), todos os armazéns e equivalências. Documentos, localizações e caixas aparecem em _Outros resultados_ → _Ir para…_                                                                                                                                                                                                                                                  |
| Receber mercadoria        | **Receção**                                          | escolher a entrada (ou criar entrada não prevista) → zona de receção → ler o código de barras → quantidade (uma leitura de caixa conta as unidades da caixa) → marcar danificado se for o caso → _Fechar_ quando terminar (faltas e excessos ficam registados)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Fornecedores e custos     | **Receção**                                          | _Novo fornecedor_ para acrescentar à lista; escolha o _Fornecedor_ na nova entrada. **Só administradores**: _Custo unitário s/ IVA_ na nova entrada, ou depois (quando chega a fatura) em _Guardar custos_ na entrada aberta. O último custo e o último fornecedor do artigo vêm da receção mais recente                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Arrumar                   | **Arrumação**                                        | tarefa → destino → **ler a etiqueta do destino** → confirmar. Se a etiqueta lida não for a do destino escolhido, o sistema recusa                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Mover stock / caixas      | **Stock** → _Mover_; **Estrutura** → caixa → _Mover_ | escolher destino e **ler a etiqueta do destino**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Separar (picking)         | **Saídas**                                           | pedido → _Alocar_ → lista de separação por localização → ler o artigo → quantidade → zona de embalagem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Embalar e expedir         | **Saídas**                                           | _Novo volume_ → _Embalar aqui_ → _Expedir_ volumes → guia interna                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Corrigir uma separação    | **Saídas**                                           | _Retirar_ (tira do volume) → _Anular separação_ (devolve à prateleira) → se o cliente desistiu, _Cancelar_                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Transferir entre armazéns | **Transferências**                                   | origem: criar → _Reservar stock_ (guarda o stock para a transferência; nenhum pedido de saída o pode usar) → lista de separação → _Expedir daqui_ → _Expedir_ (o lote acompanha). Destino: _Receber_ (pode escolher o lote) → arrumar. Origem pode _Anular_ antes de expedir (liberta as reservas)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Devoluções                | **Devoluções**                                       | receber → inspecionar → decidir: repor, quarentena, danificado/abate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Quarentena / libertar     | **Stock** → _Estado_                                 | bloquear (quarentena, danificado, inspeção) com motivo; libertar para Disponível exige confirmação de identidade e uma prateleira de destino                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Contagens                 | **Contagens**                                        | criar (cíclica ou total) → contar às cegas (o sistema não mostra o esperado) → recontar se necessário → submeter. **Outra pessoa** aprova; quem contou nunca aprova                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Reposição                 | **Reposição**                                        | regras mínimo/alvo por localização de picking → _Executar_ → levar o artigo → **ler a etiqueta do destino**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Etiquetas                 | **Etiquetas**                                        | artigos, localizações, caixas → imprimir (navegador)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Artigos                   | **Artigos**                                          | um artigo é **Marca + Referência** (a mesma referência pode existir noutra marca; espaços, pontos e traços não contam: `0 986 494 123` = `0986494123`). Pesquise por qualquer referência (também Referência 2, TecDoc ou uma referência equivalente), código de barras ou descrição; filtre por marca e família. _Editar_: dados, família, peso, **stock mínimo deste armazém** (igual ou abaixo = stock baixo) e **equivalências** (referências de outras marcas, em stock ou não; equivalente de equivalente também conta). **Famílias**: crie famílias e subfamílias (dois níveis); só se removem sem artigos. **Só administradores** veem custo, margem e preços: _Margem (%)_ é sobre o custo (custo 10 € + 30 % = 13,00 € s/ IVA; com IVA 23 % = 15,99 €); sem margem não há preço |

## 4. Histórico, correções e relatórios

- **Histórico**: todos os movimentos (nunca se apagam). _Reverter_ anula um movimento uma única
  vez (confirmação de identidade); _Ajustar_ exige motivo e confirmação.
- **Exportar movimentos**: Histórico → datas _De/Até_ (máximo 366 dias) → _Exportar movimentos
  do período_. **Exportar stock**: Relatórios. Todas as exportações ficam registadas na auditoria.
- **Relatórios**: reconciliação (deve dizer que saldos e reservas coincidem; é rápida mesmo com
  muito histórico — a verificação completa de todo o histórico faz-se pela API com `?full=true`), faltas/excessos na
  receção, diferenças de contagem, em trânsito, **validades a expirar** (lotes que expiram nos
  próximos _N_ dias, 30 por omissão, e lotes já expirados assinalados a vermelho — os expirados
  nunca são alocados; ponha-os em quarentena ou abata-os).

## 5. Mensagens frequentes

| Mensagem                                                     | Significado                          | O que fazer                                                |
| ------------------------------------------------------------ | ------------------------------------ | ---------------------------------------------------------- |
| "O código lido não corresponde ao destino escolhido"         | leu a etiqueta errada                | vá à localização certa ou escolha o destino que está a ler |
| "Artigo lido não corresponde à linha"                        | artigo errado                        | confirme o artigo; não force a quantidade                  |
| "Confirme a sua identidade…" / caixa _Confirmar identidade_  | ação sensível                        | use a chave de acesso ou um código novo                    |
| "Existe stock nesta localização ou abaixo dela"              | tentou desativar localização ocupada | mova o stock e as caixas primeiro                          |
| "Existem unidades separadas ou expedidas"                    | cancelar pedido já separado          | _Retirar_ / _Anular separação_ primeiro                    |
| "Mais de 100000 movimentos no período"                       | exportação demasiado grande          | reduza o intervalo de datas                                |
| "A origem ainda tem stock reservado para esta transferência" | destino tentou fechar cedo           | peça à origem para expedir ou anular a transferência       |

## 5a. Vendas (com a permissão _Vendas_)

- **Tabelas de preços** (só Administradores): nome e desconto sobre o preço de venda (ex.:
  _Oficinas_ 10 %, _Revenda_ 15 %). Mudar o desconto vale para as novas encomendas. Uma tabela
  desativada deixa de poder ser escolhida.
- **Clientes**: _Novo cliente_ → tipo, NIF (verificado; estrangeiro com o prefixo do país, ex.:
  `ESB12345678`), nome; país, distrito/região, cidade, morada, telefone, e-mail (morada, telefone
  e e-mail guardados cifrados); comercial, tabela de preços, faturação (_Fatura_ com prazo de
  pagamento, 30 dias por omissão, ou _Fatura-Recibo_, paga no ato) e plafond. Clique num cliente
  para ver a ficha: cliente desde, última visita, última compra, último pagamento (chega com a
  faturação), gasto este ano e o histórico por ano (encomendas confirmadas, com IVA; o ano
  recomeça a 1 de janeiro e os anteriores ficam). _Registar visita_ guarda a data e o que
  aconteceu. Filtre a lista por comercial. Um cliente desativado não recebe encomendas.
- O plafond ainda não bloqueia encomendas: o valor em dívida só existe com a faturação.
- **Encomendas** (no armazém ativo): escolha o cliente → _Procurar artigo_ (mostra o stock
  disponível e o preço com IVA) → _Adicionar_ → ajuste quantidade, preço (vazio = preço do
  artigo) e desconto (vazio = desconto do cliente) → _Criar encomenda_ (rascunho). Depois
  _Confirmar e reservar stock_: o armazém recebe uma saída com o número da encomenda e o stock
  fica reservado (veja _Reservado_ por linha; o que faltar não fica reservado). _Anular
  encomenda_ liberta a reserva (não é possível depois de separada).
- **Atenção:** a encomenda é um **documento interno**. Não a imprima nem a envie ao cliente como
  orçamento ou nota de encomenda — em Portugal esses documentos têm de sair de um programa
  certificado, tal como as faturas. A faturação será um módulo próprio.
- Confirmar e anular também pedem a permissão de gerir saídas do armazém.
- **Do veículo à venda:** depois de identificar o veículo, _Procurar peças para este veículo_ abre
  a pesquisa com o cliente e o veículo; em cada artigo, _Adicionar à encomenda_. A faixa
  «Encomenda em preparação» leva a _Encomendas_, onde o formulário já tem o cliente, o veículo e
  as linhas: _Criar encomenda_ (rascunho) ou **_Venda ao balcão_** (cria e confirma de uma vez; se
  faltar stock, fica em rascunho com o aviso). A encomenda mostra o veículo; a lista encontra
  encomendas pela matrícula. A encomenda em preparação perde-se se recarregar a página.
- **Devoluções do cliente:** numa encomenda confirmada com artigos expedidos, painel _Devoluções do
  cliente_ → quantidade por linha e zona de inspeção → _Registar devolução_. Os artigos entram no
  armazém em inspeção (Armazém → Devoluções decide se voltam a stock) e o valor com IVA fica como
  crédito por emitir na ficha do cliente. Não se devolve mais do que foi expedido.
- **Dados pessoais (RGPD, só Administradores):** na ficha do cliente, _Exportar dados do cliente_
  descarrega um ficheiro com tudo o que se guarda sobre ele; _Apagar dados pessoais_ (escreva o
  número do cliente para confirmar) retira nome, NIF, contactos, morada, notas e visitas; as
  encomendas ficam como «Cliente apagado». Não é possível apagar enquanto houver cascos por
  devolver, crédito por emitir ou encomendas em rascunho. Ambos pedem nova verificação (MFA). Em
  _Definições_, «Guardar o histórico de identificação (dias)» apaga automaticamente as pesquisas
  mais antigas (vazio = guardar sempre).
- **Identificação** (veículo do cliente): escolha o cliente (opcional) → escreva a **matrícula**
  (AA-00-00, 00-00-AA, 00-AA-00 ou AA-00-AA, com ou sem traços) ou o **VIN** (17 caracteres) →
  _Identificar_. Se o veículo já estiver registado, aparecem marca, modelo, versão, ano, motor,
  combustível e VIN. Se não, preencha a ficha uma vez (a marca e o ano vêm do VIN quando
  possível; o ano do VIN é só indicativo) → _Guardar veículo_: a próxima pesquisa encontra-o.
  Cada pesquisa fica no histórico com a data, quem pesquisou, o cliente e o resultado. Ainda não
  há ligação a uma base de dados nacional de matrículas (o IMT não tem consulta aberta) nem ao
  TecDoc: ver _Definições_.
- **Pesquisa de peças**: escreva uma referência — de origem (OEM), de outra marca ou antiga — e
  carregue em _Pesquisar_. Aparecem as referências substituídas ou obsoletas (com o artigo que
  as substitui), todos os equivalentes (origem primeiro) e os artigos do catálogo com o stock
  disponível no armazém ativo e o preço com IVA. Para filtrar por medidas, escolha a **família**
  e preencha os mínimos/máximos (ex.: altura, largura, amperagem) ou o valor de texto.
- **Cascos**: um artigo com casco (valor definido pelo Administrador, em _Cascos_ → _Valores de
  casco por artigo_) cobra a caução na encomenda (linha _Casco_ e total _Cascos (caução)_; o IVA
  incide sobre artigo + caução). Ao confirmar a encomenda abre-se o casco «por devolver». Quando
  o cliente o devolve: _Cascos_ → _Abrir_ → quantidade e resultado da inspeção → _Registar
  devolução_. O crédito fica «por emitir» (a nota de crédito chega com a faturação) e aparece na
  ficha do cliente com os cascos ainda por devolver. Uma encomenda com cascos já devolvidos não
  pode ser anulada.
- **Definições** (só Administradores) — como a empresa trata os cascos:
  - _Opção 1_ (sempre ativa, por omissão): caução na venda, crédito total por cada casco
    aceite.
  - _Opção 2_: devolver os cascos aceites ao fornecedor/reconstrutor e registar o crédito que
    ele dá (_Cascos_ → _Abrir_ → _Enviar_; depois _Registar crédito_ em _Cascos enviados a
    fornecedores_).
  - _Opção 3_: na inspeção, rejeitar o casco (sem crédito) ou dar crédito parcial.
  - **Como mudar:** marque ou desmarque a opção e carregue em _Guardar definições_. Vale de
    imediato para as encomendas confirmadas **a partir daí**; os cascos já em curso continuam
    com as opções com que foram vendidos (cada casco mostra-as ao abri-lo).
  - _Integrações de dados_: TecDoc e identificação por matrícula estão preparados mas sem
    conector nesta versão (botão _Ativar_ desligado).
- **Artigos** (Armazém): na edição do artigo, as equivalências têm o tipo _Origem (OEM)_ ou
  _Aftermarket_; _Referências antigas_ liga referências substituídas ou obsoletas a este artigo;
  _Atributos técnicos_ guarda as medidas (criadas no painel _Atributos técnicos_ da página,
  por família ou para todas).

## 6. Administração (só Administradores)

- **Início** (menu principal): é o primeiro ecrã do Administrador depois de entrar. Em
  _Módulos_ escolhe onde trabalhar — **Armazém** abre o stock; **Vendas** aparece como _Em
  desenvolvimento_ e ainda não abre. Por baixo, o painel da empresa (atualiza sozinho a cada
  minuto; _Atualizar_ força já):
  - _Armazém_: valor do stock ao último custo, artigos abaixo do mínimo e sem stock disponível,
    trabalho em aberto, saídas concluídas nos últimos 30 dias, gráfico de unidades recebidas e
    expedidas nos últimos 14 dias (passe o rato por cima de um dia ou abra _Ver tabela_), uma
    linha por armazém e o estado do catálogo (artigos sem custo ou sem margem não têm preço de
    venda).
  - _Sistema_: pedidos à API, tempos de resposta, erros, base de dados, segurança das últimas
    24 h, utilizadores (atenção a _Ativos sem MFA_) e servidor. Os números de tráfego são deste
    servidor desde o último arranque; não substituem a monitorização da produção.
  - Dentro do Armazém, _Menu principal_ (topo da barra lateral) volta ao Início. Utilizadores,
    Auditoria e Segurança estão agora no menu do Início, em _Empresa_.

- **Utilizadores**: criar (um armazém por operador, permissões mínimas necessárias), desativar,
  _Terminar sessões_ (termina todas as sessões dessa pessoa, por exemplo um tablet perdido),
  _Repor MFA_ quando alguém perde o telemóvel/chave (antes, confirme a identidade da pessoa e
  registe como o fez — presencialmente, videochamada, chamada de volta para o número da ficha ou
  confirmação pelo responsável; não pode repor o seu próprio acesso) (remove códigos, autenticador **e chaves de
  acesso**; entregue o novo link por um canal verificado), _Repor palavra-passe_.
- **Auditoria**: consulta e _Verificar cadeia_ (deve dar OK). Uma falha é um incidente grave —
  ver `docs/runbooks/RUNBOOKS.md` §4.
- **Segurança**: alertas calculados automaticamente (muitas entradas falhadas, códigos de
  recuperação usados, autenticação reposta, muitas exportações ou consultas de dados pessoais,
  cadeia de auditoria quebrada…) e contadores do período. Investigue cada alerta e use _Marcar
  como visto_ (pede confirmação de identidade; fica registado e não se pode desfazer). Um alerta
  **Crítico** é um incidente — `RUNBOOKS.md` §4. Em caso de suspeita generalizada, _Terminar
  todas as sessões_ obriga todos (exceto si) a voltar a entrar.
- **Chaves de cifra**: _Rodar chaves_ anualmente ou em caso de suspeita.
- **A minha conta**: mantenha pelo menos duas chaves de acesso (ex.: portátil + chave USB) e os
  códigos de recuperação guardados fora do computador. Se perder tudo, siga o procedimento de
  emergência (`RUNBOOKS.md` §3) — exige outra pessoa.
- **Revisão trimestral**: quem tem _exportar_, _ajustar_ e _aprovar contagens_; desativar quem saiu.

## 7. Boas práticas de segurança

Nunca partilhe a palavra-passe, a chave de acesso ou códigos. Não aprove uma confirmação de
identidade que não pediu. Exportações contêm dados da empresa: guarde-as apenas em locais
autorizados e apague-as quando já não forem necessárias. Reporte de imediato comportamentos
estranhos ao administrador.
