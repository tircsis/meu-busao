# Guia de Publicação — Google Play Console (Meu Busão)

## 1. Arquivo para Upload (Produção / Teste Fechado)
- **Arquivo exigido pelo Play Console:** `play-store/MeuBusao-v2.0.0-release.aab` (Android App Bundle assinado, `versionCode 10`, `versionName 2.0.0`, `targetSdk 36`, `minSdk 24`).
- **Pacote:** `br.com.meubusao.bh`
- **Chave de Upload (GUARDE COM SEGURANÇA!):** `android/meubusao-release.jks` (backup privado e credenciais armazenados na pasta privada do Google Drive; defina `KEYSTORE_PASSWORD` ao compilar). *Play App Signing ativado no Console.*

## 2. Google AdMob + Compra no App (`remove_ads`)
- **ID do aplicativo AdMob:** `ca-app-pub-9195249549051056~6819212604`
- **ID do bloco Banner (rodapé):** `ca-app-pub-9195249549051056/5015176345`
- **ID do bloco Intersticial (1×/sessão + 15 min cooldown em Explore/Notícias):** `ca-app-pub-9195249549051056/4782868325`
- **Produto de compra única (Google Play Billing 8.3.0):** ID exato **`remove_ads`** (em *Monetizar com o Google Play → Produtos → Produtos no app / Produtos de compra única*).
- **Classificação de conteúdo:** marque **Sim** na pergunta *"A aplicação permite que os utilizadores comprem artigos digitais?"*.
- **Após o app ser aprovado na Google Play:** volte em **AdMob → Apps → Meu Busão → Configurações do app** e vincule à Google Play Store.

---

## 3. Textos Prontos para a Ficha da Loja (Português — Brasil)

- **Nome do app (máx. 30 caracteres):**
  `Meu Busão — Horários BH`

- **Descrição curta (máx. 80 caracteres):**
  `Horários BH, GPS ao vivo no seu ponto, relatos dos passageiros e notícias PBH.`

- **Notas da versão (O que há de novo na v2.0.0):**
```text
Novidades da versão 2.0.0:
• GPS ao vivo direto no "Meu Ponto": quando há ônibus da linha transmitindo GPS pela PBH a caminho do seu ponto, o app calcula a distância real e mostra em quantos minutos ele chega (mantendo a estimativa oficial como plano B offline).
• Relatos ao vivo dos passageiros com nº do veículo: veja e reporte lotação, atraso, ar-condicionado, motorista e segurança em 1 toque (opções pré-definidas, sem texto livre, com opção de informar ou selecionar o nº do veículo — 5 dígitos Convencional/MOVE ou até 4 para Suplementar).
• Aba Notícias Oficiais em Tempo Real: comunicados oficiais da PBH / SUMOB / BHTrans com destaque urgente no topo para paralisações, desvios e operações especiais.
• Reclamações e Sugestões Oficiais: atalho direto ao final do quadro de horários para o Portal de Serviços PBH / SUMOB e Ouvidoria 156.
• Arquitetura Multi-Cidades pronta: escolha sua cidade no primeiro acesso ou nas Configurações (Belo Horizonte ativa + próximas capitais em preparação).
```

- **Descrição completa:**
```text
Consulte de forma rápida, leve e prática os quadros de horários, o próximo ônibus agora, como chegar a qualquer ponto de BH, ônibus ao vivo no mapa e os melhores pontos turísticos, bares e restaurantes de Belo Horizonte!

PRINCIPAIS RECURSOS:
• Como Chegar de Ônibus (GPS → Destino): informe onde você está (ou toque em Meu GPS) e para onde vai para ver exatamente quais linhas pegar (ônibus diretos ou com 1 baldeação), onde embarcar, tempo estimado e rota no Google Maps.
• Explore BH de Ônibus: guia com 18 pontos turísticos e 50 bares e restaurantes famosos de Belo Horizonte, mostrando as linhas que passam pertinho e como chegar da sua localização atual.
• Linhas Perto de Mim (300 m): descubra rapidamente quais pontos e ônibus passam a até 300 m ou 500 m de onde você está.
• Ônibus ao vivo no mapa (GPS PBH): acompanhe a posição em tempo real dos veículos da linha diretamente sobre o trajeto oficial.
• Busca inteligente e lista completa: todas as 326 linhas de Belo Horizonte (MOVE amarelo, Alimentadoras/Convencionais e Suplementares) com Direta, Semi-Expressa, Paradora e Madrugão explícitas, além de Ida e Retorno (Centro → Estação).
• Destaque do horário exato + Feriados de BH automáticos: reconhece automaticamente Dia Útil, Sábado e Domingo/Feriado (incluindo feriados municipais de BH 15/08 e 08/12), com compartilhamento do próximo horário em 1 toque no WhatsApp.
• Meu Ponto + Alarmes com notificação push + Tela Principal: marque seu ponto no itinerário, programe alertas antes de sair de casa e fixe suas linhas diárias na tela inicial.
• Atualização silenciosa diária e funcionamento offline: horários sempre atualizados automaticamente com fallback offline completo.

AVISO DE INDEPENDÊNCIA E FONTE DOS DADOS:
O Meu Busão é um aplicativo independente e NÃO representa nem possui vínculo oficial com a Prefeitura de Belo Horizonte (PBH), SUMOB ou BHTrans. Os dados de horários, itinerários e GPS da frota são obtidos de fontes públicas abertas oficiais disponibilizadas pela Prefeitura de Belo Horizonte (https://portalsumob.pbh.gov.br/quadrodehorario e Portal de Dados Abertos PBH — licença CC-BY-4.0).
```

- **Categoria:** Mapas e navegação (ou *Transporte* / *Viagem e local*)
- **E-mail de contato:** `routegenpro@gmail.com` *(ou `contato@meubusao.app` se ativar Cloudflare Email Routing)*
- **Site do app:** `https://meubusao.app` *(atualizar no Play Console após a aprovação da 1.5.0)*
- **URL da Política de Privacidade:** `https://meubusao.app/privacidade.html`
- **API Edge oficial (Cloudflare Workers + D1):** `https://api.meubusao.app`

---

## 4. Artes Gráficas Obrigatórias (já geradas!)
- **Ícone do app (512×512 PNG):** `play-store/icon-512x512.png`
- **Gráfico de recursos / Feature Graphic (1024×500 PNG):** `play-store/feature-graphic-1024x500.png`

---

## 5. Declarações do Play Console (Conteúdo do app — ATUALIZAÇÃO v1.5.0)
- **Anúncios:** *Sim, meu app contém anúncios.*
- **ID de publicidade (Advertising ID / `AD_ID`):** *Sim* → Marcar **Publicidade ou marketing** e **Análise / prevenção de fraudes**.
- **Apps governamentais:** *Não* (app independente que usa dados abertos públicos da PBH/SUMOB com aviso explícito na descrição e dentro do app).
- **Segurança dos dados (Data Safety) — IMPORTANTE PARA v1.5.0:**
  - Coleta ou compartilha dados? **Sim** (SDK do Google AdMob + localização opcional em primeiro plano).
  - **IDs de dispositivo ou outros IDs:** coletado e compartilhado para *Publicidade ou marketing*, criptografado em trânsito.
  - **Localização (Localização precisa e aproximada):** opcional, processada apenas **efemeramente no dispositivo** (não enviada a servidor próprio e não compartilhada) para **Funcionalidade do app** (*Como Chegar* e *Perto de Mim*). **Não** usa localização em segundo plano.
- **Acesso ao app:** *Todas as funcionalidades estão disponíveis sem acesso especial* (não exige login).
- **Público-alvo:** *13 anos ou mais* (recomendado para apps com AdMob padrão sem restrições COPPA/Família).
