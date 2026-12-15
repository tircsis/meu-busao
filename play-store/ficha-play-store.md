# Guia de Publicação — Google Play Console (Meu Busão)

## 1. Arquivo para Upload (Produção / Teste Fechado)
- **Arquivo exigido pelo Play Console:** `play-store/MeuBusao-v1.4.2-release.aab` (Android App Bundle assinado, `versionCode 8`, `versionName 1.4.2`, `targetSdk 36`, `minSdk 24`).
- **Pacote:** `br.com.meubusao.bh`
- **Chave de Upload (GUARDE COM SEGURANÇA!):** `android/meubusao-release.jks` (backup privado e credenciais armazenados na pasta privada do Google Drive; defina `KEYSTORE_PASSWORD` ao compilar). *Play App Signing ativado no Console.*

## 2. Google AdMob + Compra no App (`remove_ads`)
- **ID do aplicativo AdMob:** `ca-app-pub-9195249549051056~6819212604`
- **ID do bloco Banner (rodapé):** `ca-app-pub-9195249549051056/5015176345`
- **Produto de compra única (Google Play Billing 8.3.0):** ID exato **`remove_ads`** (em *Monetizar com o Google Play → Produtos → Produtos no app / Produtos de compra única*).
- **Classificação de conteúdo:** marque **Sim** na pergunta *"A aplicação permite que os utilizadores comprem artigos digitais?"*.
- **Após o app ser aprovado na Google Play:** volte em **AdMob → Apps → Meu Busão → Configurações do app** e vincule à Google Play Store.

---

## 3. Textos Prontos para a Ficha da Loja (Português — Brasil)

- **Nome do app (máx. 30 caracteres):**
  `Meu Busão — Horários BH`

- **Descrição curta (máx. 80 caracteres):**
  `Horários de ônibus de BH, direto/parador, meu ponto, alarmes e trajeto no mapa.`

- **Descrição completa:**
```text
Consulte de forma rápida, leve e prática os quadros de horários, o próximo ônibus agora, o itinerário completo e o trajeto no Google Maps de todas as linhas de ônibus de Belo Horizonte!

PRINCIPAIS RECURSOS:
• Busca inteligente e lista completa: encontre qualquer uma das 326 linhas de Belo Horizonte (MOVE amarelo, Alimentadoras/Convencionais e Suplementares) digitando o número, nome ou bairro, ou navegando pela lista organizada.
• Direto, Semi-Expresso, Parador e Madrugão explícitos: linhas com modalidades diferentes (como a linha 51) exibem abas claras separando Paradora, Direta Manhã, Direta Tarde, Semi-Expressa e Madrugão para você nunca confundir.
• Ida e Retorno (Centro → Estação): nas linhas radiais de ponto de controle único, alterne com 1 toque entre Ida e Retorno com previsão de saída do Centro de volta para a estação e itinerário separado.
• Destaque do horário exato do momento: o Meu Busão identifica automaticamente o dia (Dia Útil, Sábado ou Domingo/Feriado) no fuso de Belo Horizonte e destaca o próximo ônibus com contagem regressiva, horário anterior e seguinte.
• Meu Ponto (tempo até o ônibus chegar): marque no itinerário a rua/ponto onde você embarca e veja automaticamente quanto tempo falta para o próximo ônibus chegar exatamente ao seu ponto.
• Alarmes com som e notificação push: programe alertas para o horário do seu ônibus favorito (na hora ou 5 a 30 min antes) para ser avisado ao sair de casa.
• Trajeto no Google Maps: veja o percurso completo traçado no mapa interativo com marcadores de início, fim e paradas clicáveis, além de abrir a rota diretamente no aplicativo Google Maps.
• Funciona mesmo sem internet para consultar horários e itinerários já embutidos no app.

AVISO DE INDEPENDÊNCIA E FONTE DOS DADOS:
O Meu Busão é um aplicativo independente e NÃO representa nem possui vínculo oficial com a Prefeitura de Belo Horizonte (PBH), SUMOB ou BHTrans. Os dados de horários e itinerários são obtidos de fontes públicas abertas oficiais disponibilizadas pela Prefeitura de Belo Horizonte (https://portalsumob.pbh.gov.br/quadrodehorario e Portal de Dados Abertos PBH — licença CC-BY-4.0).
```

- **Categoria:** Mapas e navegação (ou *Transporte* / *Viagem e local*)
- **E-mail de contato:** `tiagorangelc@gmail.com`
- **Site do app:** `https://tircsis.github.io/meu-busao/`
- **URL da Política de Privacidade:** `https://tircsis.github.io/meu-busao/privacidade.html`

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
