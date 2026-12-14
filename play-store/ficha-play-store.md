# Guia de Publicação — Google Play Console (Meu Busão)

## 1. Arquivo para Upload (Produção / Teste Fechado)
- **Arquivo exigido pelo Play Console:** `releases/MeuBusao-v1.1.0-release.aab` (Android App Bundle assinado, `targetSdk 35`, `minSdk 24`).
- **Pacote:** `br.com.meubusao.bh`
- **Chave de Upload (GUARDE COM SEGURANÇA!):** `android/meubusao-release.jks` (Alias: `meubusao`, Senha padrão: `MeuBusaoBH2026`). *Ative o Play App Signing ao criar o app no Console.*

## 2. Configurar seus IDs reais do AdMob antes de publicar em Produção
> **Importante:** O build atual usa os **IDs oficiais de teste do Google AdMob** (para que o banner real de teste apareça sem risco de bloqueio). Antes de enviar a versão final de produção:
1. Acesse **https://admob.google.com** (com a mesma conta Google do seu AdSense).
2. Clique em **Apps → Adicionar app → Android** e crie o app **Meu Busão**.
3. Copie o **ID do app** (`ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY`).
4. Crie um bloco de anúncio do tipo **Banner** e copie o **ID do bloco** (`ca-app-pub-XXXXXXXXXXXXXXXX/ZZZZZZZZZZ`).
5. Atualize esses 2 valores em `android/ads.properties` e rode `bash android/build_apk.sh` para gerar o `.aab` de produção!
6. Atualize também o seu Publisher ID (`pub-XXXXXXXXXXXXXXXX`) em `public/app-ads.txt`, `public/ads.txt` e `public/ads-config.js` (para o banner AdSense na web `routegenpro.com`).

---

## 3. Textos Prontos para a Ficha da Loja (Português — Brasil)

- **Nome do app (máx. 30 caracteres):**
  `Meu Busão — Horários BH`

- **Descrição curta (máx. 80 caracteres):**
  `Horários de ônibus de BH em tempo real, itinerários e trajetos no Google Maps.`

- **Descrição completa:**
```text
Consulte de forma rápida, leve e prática os quadros de horários, o próximo ônibus agora, o itinerário completo e o trajeto no Google Maps de todas as linhas de ônibus de Belo Horizonte!

PRINCIPAIS RECURSOS:
• Busca inteligente e lista completa: encontre qualquer uma das 326 linhas de Belo Horizonte (convencionais, MOVE e suplementares) digitando o número, nome ou bairro, ou navegando pela lista organizada.
• Destaque do horário exato do momento: o Meu Busão identifica automaticamente o dia (Dia Útil, Sábado ou Domingo/Feriado) no fuso de Belo Horizonte e destaca o próximo ônibus com contagem regressiva, horário anterior e seguinte.
• Itinerário completo: visualize a lista de ruas (logradouros) e todos os pontos de parada com tempo estimado a partir da saída.
• Trajeto no Google Maps: veja o percurso completo traçado no mapa interativo com marcadores de início, fim e paradas clicáveis, além de abrir a rota diretamente no aplicativo Google Maps.
• Favoritas e acesso rápido: salve as linhas que você usa todo dia para abrir em um toque.
• Funciona mesmo sem internet para consultar horários e itinerários já embutidos no app.

AVISO DE INDEPENDÊNCIA E FONTE DOS DADOS:
O Meu Busão é um aplicativo independente e NÃO representa nem possui vínculo oficial com a Prefeitura de Belo Horizonte (PBH), SUMOB ou BHTrans. Os dados de horários e itinerários são obtidos de fontes públicas abertas oficiais disponibilizadas pela Prefeitura de Belo Horizonte (https://portalsumob.pbh.gov.br/quadrodehorario e Portal de Dados Abertos PBH — licença CC-BY-4.0).
```

- **Categoria:** Mapas e navegação (ou *Transporte* / *Viagem e local*)
- **E-mail de contato:** `tiagorangelc@gmail.com`
- **Site do app:** `https://routegenpro.com`
- **URL da Política de Privacidade:** `https://routegenpro.com/privacidade.html`

---

## 4. Artes Gráficas Obrigatórias (já geradas!)
- **Ícone do app (512×512 PNG):** `play-store/icon-512x512.png`
- **Gráfico de recursos / Feature Graphic (1024×500 PNG):** `play-store/feature-graphic-1024x500.png`

---

## 5. Declarações do Play Console (Conteúdo do app)
- **Anúncios:** *Sim, meu app contém anúncios.*
- **ID de publicidade (Advertising ID / `AD_ID`):** *Sim* → Marcar **Publicidade ou marketing** e **Análise / prevenção de fraudes**.
- **Apps governamentais:** *Não* (app independente que usa dados abertos públicos da PBH/SUMOB com aviso explícito na descrição e dentro do app).
- **Segurança dos dados (Data Safety):**
  - Coleta ou compartilha dados? **Sim** (por causa do SDK do Google AdMob).
  - Tipo de dados: **IDs de dispositivo ou outros IDs** (coletado e compartilhado para *Publicidade ou marketing*, criptografado em trânsito, coleta efêmera/opcional pelo usuário via configurações de anúncios do Android).
- **Acesso ao app:** *Todas as funcionalidades estão disponíveis sem acesso especial* (não exige login).
- **Público-alvo:** *13 anos ou mais* (recomendado para apps com AdMob padrão sem restrições COPPA/Família).
