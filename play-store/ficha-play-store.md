# Guia de Publicação — Google Play Console (Meu Busão)

## 1. Arquivo para Upload (Produção / Teste Fechado)
- **Arquivo exigido pelo Play Console:** `play-store/MeuBusao-v2.0.0-release.aab` (Android App Bundle assinado, `versionCode 11`, `versionName 2.0.0`, `targetSdk 36`, `minSdk 24`).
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
  `Meu Busão - Horários de Ônibus`

- **Descrição curta (máx. 80 caracteres):**
  `Horários de ônibus, GPS ao vivo no ponto, relatos, notícias e +320 bares em BH!`

- **Notas da versão (O que há de novo na v2.0.0 — máx. 500 caracteres):**
```text
Novidades da v2.0.0:
• GPS ao vivo no "Meu Ponto": distância real e tempo até o ônibus chegar.
• Relatos ao vivo (Top 5 mais sinalizados) com nº opcional do veículo.
• Explore BH ampliado: agora com mais de 320 bares e restaurantes + 18 pontos turísticos!
• "Como Ir" busca até 1 km, "Perto" com raios de 750 m e 1 km, Notícias PBH e atalho à Ouvidoria.
• Sentido/modalidade salvos automaticamente nas linhas favoritas.
```

- **Descrição completa (máx. 4.000 caracteres):**
```text
Chega de perder o ônibus ou esperar no ponto sem saber quando ele vem! Com o Meu Busão, você consulta em segundos o próximo horário exato, acompanha ônibus ao vivo pelo GPS, descobre quais linhas pegar para qualquer destino e vê em tempo real como está o ônibus pelo relato de outros passageiros.

Atualmente com cobertura completa de Belo Horizonte (todas as 326 linhas e 9.757 pontos oficiais) e arquitetura preparada para receber novas capitais brasileiras nas próximas atualizações!

PRINCIPAIS RECURSOS:
• GPS ao vivo direto no "Meu Ponto": marque o seu ponto de embarque no itinerário e veja em quantos minutos o próximo ônibus real chega pela posição GPS da frota (com estimativa oficial como plano B offline).
• Relatos ao vivo dos passageiros (sem texto livre): saiba antes de embarcar se o ônibus está vazio, lotado, atrasado, com ar-condicionado ou com algum imprevisto. Colabore em 1 toque (inclusive informando o número do veículo) e ajude quem ainda está no ponto!
• Como Ir de Ônibus (GPS → Destino): informe onde você está ou use seu GPS e digite para onde quer ir para descobrir exatamente quais linhas pegar — ônibus diretos ou com 1 baldeação — com busca automática em até 1 km, tempo estimado e rota no Google Maps.
• Perto de Mim (300 m, 500 m, 750 m e 1 km): descubra na hora quais pontos e linhas passam perto da sua localização atual.
• Explore BH de Ônibus (+320 bares, restaurantes e turismo): guia completo com 18 pontos turísticos e mais de 320 bares, botecos e restaurantes famosos de Belo Horizonte, mostrando as linhas que passam pertinho e como chegar de ônibus da sua localização.
• Ônibus ao vivo no mapa: acompanhe a localização em tempo real dos veículos da linha diretamente sobre o trajeto oficial.
• Notícias Oficiais do Transporte: fique por dentro de avisos urgentes, desvios, alterações de horários e comunicados oficiais de mobilidade em tempo real.
• Reclamações e Sugestões Oficiais: atalho direto ao final do quadro de horários para registrar ocorrências no canal oficial de serviços e ouvidoria.
• Busca inteligente e Favoritos com memória: todas as linhas (MOVE, Alimentadoras, Convencionais e Suplementares) com modalidades explícitas (Direta, Semi-Expressa, Paradora e Madrugão), salvando automaticamente seu sentido e modalidade preferidos nas linhas favoritas.
• Feriados automáticos, Alarmes e WhatsApp: reconhece automaticamente Dia Útil, Sábado e Domingo/Feriado (inclusive feriados municipais), envia alertas antes do ônibus sair e permite compartilhar o próximo horário no WhatsApp em 1 toque.
• Funciona offline com atualização diária automática: seus quadros de horários se atualizam sozinhos quando há internet e continuam disponíveis mesmo sem sinal no ponto.

AVISO DE INDEPENDÊNCIA E FONTE DOS DADOS:
O Meu Busão é um aplicativo independente e NÃO representa nem possui vínculo oficial com a Prefeitura de Belo Horizonte (PBH), SUMOB, BHTrans ou qualquer órgão governamental. Os dados de quadros de horários, itinerários, notícias e GPS da frota são obtidos de fontes públicas abertas oficiais disponibilizadas pela Prefeitura de Belo Horizonte (https://portalsumob.pbh.gov.br/quadrodehorario e Portal de Dados Abertos PBH — licença CC-BY-4.0).
```

- **Categoria:** Mapas e navegação (ou *Transporte* / *Viagem e local*)
- **E-mail de contato:** `contato@meubusao.app` *(redireciona via Cloudflare Email Routing para `routegenpro@gmail.com`)*
- **Site do app:** `https://meubusao.app`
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
