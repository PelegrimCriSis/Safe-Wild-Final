# SafeWild

Site estático (HTML, CSS e JavaScript). Os módulos ES exigem servidor local:

    python -m http.server 8000   # depois abra http://localhost:8000

Ou use a extensão Live Server do VS Code. No GitHub Pages funciona direto.

Etapa 02: interface principal e placeholders. Fotografia do hero: remova o atributo `hidden` da figura `.hero__photo` em `index.html` quando houver imagem licenciada.

Importar dados: botão no Panorama. Aceita URL de API, arquivo .json/.csv/.zip, texto colado (a URL precisa permitir CORS); aplica no navegador, sem backend. Use "Baixar JSON" e copie para `data/` para tornar permanente.

Etapas 03-04: dados em `data/` (ver `data/SCHEMA.md`), indicadores, gráficos e catálogo (fotos em `assets/img/`, com crédito e licença no JSON). A base está vazia de propósito.

## Admin (`/admin/`)

Abra `/admin/` no site (precisa de servidor ou GitHub Pages). Remova fontes, espécies, municípios e registros, edite informações do projeto e desfaça. As mudanças viram um **rascunho salvo no navegador** e já aparecem no site. Para valer para todos, preencha repositório e token do GitHub (permissão Contents: read/write) e clique em **Publicar**, ou use **Baixar os 5 arquivos** e substitua a pasta `data/`.
Segurança: a tela é pública; só quem tem o token publica. Não há login nem banco de dados.

## Cidades nos dados

- **Importação:** ao importar um JSON/CSV/API de registros, o site procura a cidade na coluna de município e, se ela estiver vazia, no texto das outras colunas (trecho, rodovia, observações). Variações como `NOVA ANDRADINA`, `Nova Andradina - MS` e `nova andradina/MS` viram uma só cidade. A prévia mostra quantos registros há de Nova Andradina e quais outras cidades foram achadas. Cidades de outros estados são mantidas como vieram.
- **Filtro no site:** em "Gráficos", digite uma cidade (ex.: `Bata` sugere Bataguassu e Batayporã). Os indicadores e gráficos passam a mostrar só aquela cidade. Se não houver registros, o site informa e lista as cidades que existem nos dados.
- Lista de municípios: `assets/js/municipios.js` (79 de MS; confira com o IBGE). Nomes ambíguos (Jardim, Bonito, Miranda…) só são aceitos em texto livre com "MS" ou "Mato Grosso do Sul" por perto.
- Não usa coordenadas: se o seu banco só tiver latitude/longitude, a cidade não é deduzida.

## GBIF por cidade

- Em "Gráficos" > "Ocorrências de fauna por cidade": escolha a cidade principal (padrão: Nova Andradina) e as vizinhas (padrão: Batayporã e Naviraí; o botão "Adicionar" aceita qualquer município de MS). Para outra cidade principal, as vizinhas sugeridas são as mais próximas pela malha do IBGE.
- A consulta usa o **contorno oficial do município (IBGE)** como filtro geográfico do GBIF (parâmetro `geometry`), só animais, sem registros com problema geoespacial. Não há busca por texto. Se o IBGE não responder, usa a caixa aproximada do OpenStreetMap e avisa na tela. O contorno é simplificado (até 90 pontos) por causa do limite da URL; se o GBIF recusar, refaz com a caixa e avisa.
- Os totais vêm da API (contagens do conjunto inteiro, facetas), não de uma amostra de 900 registros. Cada cartão mostra o total, o nº de espécies, as mais registradas, a área usada, a data e o link para a resposta da API.
- Aba de comparação: ocorrências por cidade e espécies registradas nas vizinhas que não aparecem na cidade principal (fauna da região; não confirma presença).
- Se algo falhar, a mensagem diz qual serviço não respondeu (api.gbif.org, servicodados.ibge.gov.br ou nominatim).

## Nova estrutura (v2)

Ordem da página: **Verificar risco** (endereço) → **Painel** (dashboard) → Animais → Mais ferramentas (GBIF por cidade, locais próximos) → Entenda → Como funciona → Fontes.

- **Verificar risco** (`assets/js/risk.js`): geocodifica o endereço (Nominatim), acha matas e rodovias (Overpass/OpenStreetMap), fauna registrada no raio (GBIF) e cruza com os alertas do banco importado. Alertas com latitude/longitude contam por distância; sem coordenada, contam pela cidade. Espécies de alertas de **outras cidades e estados** que também são registradas na região aparecem em "De outras regiões, mas presentes aqui".
- **Índice de atenção (0 a 100)**: mata por perto (até 30), fauna registrada (até 20), rodovia junto da mata (10), alertas do banco (até 30), espécies de alertas de fora presentes aqui (10). É um indicador, não uma probabilidade. Os pesos estão em `scoreRisk()` e podem ser ajustados.
- **Painel** (`assets/js/dashboard.js`): estilo da referência (`Modelo_Dash_APP_Musica.jpg`). Duas fontes: ocorrências importadas e fauna da região verificada. O botão "Ver exemplo fictício" mostra o layout sem dados (sempre rotulado).
- **Importador com dedução**: acha a lista de dados em qualquer chave (`data`, `dat`, `items`, objeto indexado por id, `columns`+`rows`, array de arrays com cabeçalho) e deduz data, espécie, cidade, latitude, longitude e grupo pelo **nome** e pelo **conteúdo** das colunas (datas dd/mm/aaaa, ISO e timestamp; coordenadas com vírgula; nomes de cidades de MS). A tela mostra o que foi deduzido.
- Tema: `assets/css/app.css` (os componentes antigos foram reaproveitados redefinindo as cores).

## Importar PDF, Word, Excel e outros formatos (v3)

- **Arquivos aceitos:** PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), OpenOffice/LibreOffice (.odt, .ods, .odp), RTF, HTML, EPUB, TXT, XML, CSV, JSON, GeoJSON e ZIP com qualquer um deles. Formatos antigos (.doc, .xls, .ppt) são lidos de forma **aproximada** (só o texto legível). Você também pode colar um texto qualquer na caixa de importação.
- **Como lê:** `assets/js/docs.js` extrai texto e tabelas no navegador (PDF usa pdf.js, em `assets/vendor/`, carregado só quando preciso; o resto é ZIP+XML). Se o arquivo tem uma **tabela com cabeçalho** que traz espécie (planilha, tabela do Word...), ela entra direto, com a mesma dedução de colunas do JSON/CSV.
- **Texto corrido:** `assets/js/textmine.js` procura espécies (nomes populares do dicionário + nomes científicos), cidades (MS e `Cidade/UF` de outros estados), datas (`12/03/2025`, `12 de março de 2025`, `2025-03-12`, mês/ano) e coordenadas (decimais e graus-minutos-segundos). Cada menção de espécie vira uma linha. A tela mostra o resumo, por exemplo "12 espécies (7 mamíferos, 3 répteis...) · 25 menções · 4 cidades · 9 datas".
- **Regras para não inventar:** nome científico fora do dicionário só vale se o GBIF confirmar (sem internet, é ignorado e a tela avisa). Data e cidade vêm do próprio trecho; se faltarem, herdam do trecho anterior (e o resumo conta quantas foram herdadas). Sem data nenhuma, use o campo "Data padrão"; sem ela, a menção é descartada.
- **Limites:** PDF escaneado (imagem) não tem OCR; o site avisa. Para adicionar espécies ao dicionário, edite `EXTRA` e `ALIAS` em `textmine.js` (os nomes populares básicos vêm de `PT` em `risk.js`).

## Nome popular, proximidade e mapa de satélite (v4)

- **Nome popular em destaque:** em toda lista de espécies o título é o nome popular (ex.: Onça-parda) e o nome científico fica pequeno, em itálico, ao lado. A fonte do nome popular é, nesta ordem, o dicionário `assets/js/names.js` e os nomes em português do GBIF (guardados no navegador). Se nenhum existir, aparece o científico com a observação "sem nome popular cadastrado". Espécies importadas só com nome científico ganham o popular do dicionário.
- **Qualquer cidade funciona:** o endereço é localizado no OpenStreetMap, esteja a cidade no banco ou não. Alertas do banco entram em três faixas: no raio escolhido (por coordenada, mesma cidade ou cidade com centro dentro do raio), em **cidades próximas até 150 km** (peso menor no índice) e "de outras regiões, mas presentes aqui". Cidades do banco sem coordenada que não são de MS (ex.: Rondônia) são localizadas pelo Nominatim (até 15 por consulta, 1 por segundo, com cache no navegador). O limite de 150 km é `REGION_KM` em `risk.js`.
- **Mapa:** `assets/js/map.js` (Leaflet em `assets/vendor/`). Fundos: Satélite (Esri World Imagery), Sentinel-2 sem nuvens 2024 (EOX, uso não comercial) e mapa de ruas. Por cima: rodovias (inclui estradas terciárias), matas e áreas naturais (inclui vegetação arbustiva) e alertas do banco, cada um com liga/desliga. Não existe fonte gratuita "sempre a mais recente": a data das imagens varia por local. Para conferir desmatamento recente, o mapa traz links para Google Maps (satélite), Google Earth, Global Forest Watch e MapBiomas Alerta. As camadas estão na lista `BASEMAPS` de `map.js`.
- A rodovia e a mata vêm do OpenStreetMap e podem faltar (estrada rural, mata nova). Nesta versão a consulta busca mais elementos (até 150 áreas e 300 trechos de rodovia) do que antes.

## Ajustes da v5

- **Mapa:** matas e áreas naturais em **verde**; **zonas de perigo em vermelho** = ruas e rodovias a até 400 m de mata (`DANGER_M` em `risk.js`), vias perto de alertas do banco com coordenada (`ALERT_M`, 500 m) e um círculo vermelho em volta desses alertas. Rodovias sem perigo ficam em branco. Cada camada liga/desliga.
- **Localização exata:** "Usar minha localização" liga o GPS em alta precisão e acompanha por até 15 s, ficando com a leitura mais exata. A tela mostra a precisão em metros e desenha o círculo de precisão no mapa. Só funciona em https ou localhost; computador sem GPS usa Wi-Fi/rede e pode errar por km (celular é bem mais exato).
- **Erros HTTP (GBIF, Nominatim, Overpass):** `assets/js/net.js` repete o pedido com pausa quando o serviço responde 429/5xx, troca de servidor do Overpass e limita pedidos simultâneos. Se uma parte falhar, o resto aparece e a tela diz qual parte e oferece "Tentar de novo".
- **Animais:** nome popular em destaque e o **científico embaixo** (`speciesui.js`). Dicionário ampliado em `names.js` (mamíferos, répteis, aves); o que faltar vem do GBIF.
- **Gráficos do GBIF por cidade** agora usam o estilo do Painel (cartões, tendência, rosca com legenda, ranking com nome popular + científico, época do ano). A legenda sem nomes era texto escuro sobre fundo escuro; corrigido.
- **Catálogo:** além das espécies da base/importação, lista a fauna registrada no GBIF pela verificação de endereço e pela busca por cidade (cartão marcado "ocorrências no GBIF", não atropelamentos). Vazio, mostra um botão para carregar a fauna de Nova Andradina.
