# Roadmap e Especificação de Requisitos — Meu Busão (v1.5+)

Documento de referência com todas as funcionalidades planejadas para a evolução do **Meu Busão — Horários BH** (`br.com.meubusao.bh`) após o lançamento da versão `v1.4.2`.

---

## 1. Módulo Turista — "Explore BH de Ônibus" *(Prioridade Alta — v1.5.0)*

Aba ou atalho dedicado no aplicativo (**`🗺️ Explore BH`** / **`Turismo & Bares`**) pensado para turistas e moradores descobrirem os principais lugares de Belo Horizonte e saberem **exatamente qual ônibus pegar para chegar lá**.

### 1.1 Pontos Turísticos de Belo Horizonte
- **Objetivo:** Permitir visualizar os principais cartões-postais e circuitos culturais de BH organizados por região e categoria.
- **Categorias iniciais:**
  - *Pampulha (Patrimônio UNESCO)*: Igreja São Francisco de Assis, Museu de Arte da Pampulha (MAP), Casa do Baile, Mineirão, Parque Ecológico.
  - *Circuito Liberdade & Centro*: Praça da Liberdade, CCBB BH, MM Gerdau, Memorial Minas Gerais Vale, Mercado Central, Mercado Novo, Parque Municipal, Praça da Estação, Palácio das Artes.
  - *Mirantes & Parques*: Praça do Papa, Parque das Mangabeiras, Parque Municipal Américo Renné Giannetti, Rua do Amendoim.
- **Dados de cada ponto:** nome, categoria, região/bairro, descrição curta, horário habitual de funcionamento, endereço, coordenadas (`lat`, `lon`), ícone/ilustração e lista das paradas de ônibus mais próximas.

### 1.2 Bares e Restaurantes Conhecidos ("Capital Nacional dos Botecos")
- **Objetivo:** Destacar bares tradicionais, botecos premiados e restaurantes icônicos de BH com acesso fácil por transporte público.
- **Regiões e exemplos para curadoria inicial:**
  - *Centro & Mercados*: Mercado Central (Bar da Lora, Casa Cheia), Mercado Novo, Café Palhares.
  - *Santa Tereza & Floresta*: Bar do Orlando, Bolão Santa Tereza, Juramento 202, Rua Sapucaí.
  - *Savassi & Lourdes*: Dona Lucinha, Glouton, bares da Praça da Savassi e Rua Sergipe.
  - *Pampulha & Tradicionais*: Xapuri, Bar do Antônio (Pé de Cana).
- **Dados de cada local:** nome, tipo (*Boteco Tradicional*, *Restaurante Mineiro*, *Gastronomia / Cervejaria*), bairro, especialidade da casa, faixa de preço (`$`, `$$`, `$$$`), endereço e coordenadas (`lat`, `lon`).

### 1.3 "Como Chegar de Ônibus" (Integração nativa com a base SUMOB/BHTrans)
- **Cruzamento automático no `sync_gtfs.py`:** cruzar as coordenadas `(lat, lon)` de cada ponto turístico e bar/restaurante com todas as paradas oficiais de `itinerary_stops` na base SQLite (raio configurável de **350 m a 500 m**), gerando automaticamente:
  - As **linhas de ônibus que passam mais perto** do local (priorizando linhas MOVE/troncais e linhas partindo do Centro/Savassi/Estações).
  - O **nome exato do ponto de desembarque** e a **distância a pé** (em metros e minutos de caminhada) do ponto até o local.
- **Na tela do local selecionado:**
  - Lista de linhas recomendadas com o **próximo horário agora** em tempo real.
  - Botão **`Ver horários e trajeto`**: abre a linha direto no Meu Busão destacando a parada de desembarque no itinerário.
  - Botão **`Como chegar agora (Google Maps — Ônibus)`**: abre o Google Maps já configurado no modo transporte público (`travelmode=transit`) usando a origem atual do turista até o destino.
- **Filtros rápidos:** busca por nome/bairro + chips (*Todos*, *Pontos Turísticos*, *Bares & Botecos*, *Restaurantes*, *Pampulha*, *Centro/Savassi*, *Santa Tereza*).
- **Funciona offline:** o catálogo curado + mapeamento de linhas será embutido no `data/explore_bh.json` (carregamento instantâneo sem depender de API paga).

---

## 2. Evoluções de Mobilidade e Experiência do Usuário *(v1.5+)*

### 2.1 Atualização Silenciosa da Base de Horários no Android *(v1.5.0)*
- **Requisito:** Ao abrir o app Android com internet, verificar `https://tircsis.github.io/meu-busao/data/status.json`; se `feed_version` for mais recente do que a base embutida no APK, baixar e armazenar em cache local (`IndexedDB` / `Cache API`) os horários atualizados em segundo plano.
- **Benefício:** Horários sempre sincronizados com a SUMOB/BHTrans sem precisar gerar nova versão `.aab` na Google Play.
- **Fallback:** Se estiver offline, continua usando 100% os dados embutidos no app.

### 2.2 Calendário Automático de Feriados de BH e Nacionais *(v1.5.0)*
- **Requisito:** Incluir tabela anual de feriados nacionais + municipais de Belo Horizonte (ex.: 15/08 Assunção de Nossa Senhora, 08/12 Imaculada Conceição, Sexta-Feira Santa, Corpus Christi, Carnaval, etc.).
- **Comportamento:** Nesses dias, o app seleciona automaticamente a aba **Dom / Feriado** e exibe um selo discreto (ex.: `Feriado em BH • Tabela de Domingo`).

### 2.3 Compartilhar Horário no WhatsApp *(v1.5.0)*
- **Requisito:** Botão compacto **`Compartilhar`** no card da linha / janela verde.
- **Comportamento:** Usa `navigator.share` (ou `Intent.ACTION_SEND` no Android) para enviar texto pronto:
  > *"🚌 Linha 51 (Paradora) — próximo ônibus às 19:30 (passa no meu ponto às 19:42). Veja horários em tempo real no Meu Busão BH: https://play.google.com/store/apps/details?id=br.com.meubusao.bh"*

### 2.4 "Linhas Perto de Mim" — GPS Opcional sob Demanda *(v1.6.0)*
- **Requisito:** Botão **`📍 Perto de mim`** na busca principal e na aba **Explore BH**.
- **Comportamento:** Solicita permissão de localização **apenas quando o usuário clicar** (somente em primeiro plano, nunca em segundo plano), encontra paradas num raio de 350 m usando índice espacial das paradas da SUMOB e lista as linhas com o próximo horário agora.

### 2.5 Ônibus ao Vivo no Mapa — Tempo Real GPS PBH *(v1.6.0)*
- **Requisito:** Integrar o feed público de localização GPS em tempo real dos ônibus de Belo Horizonte (Portal de Dados Abertos PBH / SUMOB) quando acessível, exibindo marcadores animados dos ônibus em circulação sobre o trajeto no mapa (com fallback elegante para o modo horário oficial caso o servidor da PBH esteja indisponível).

---

## 3. Requisitos de Segurança, Privacidade e Google Play (v1.5+)

- **Sem coleta desnecessária:** Manter o app sem login/cadastro e com preferências 100% locais.
- **Quando adicionar GPS sob demanda (`v1.6.0`):**
  - Declarar `ACCESS_COARSE_LOCATION` / `ACCESS_FINE_LOCATION` no `AndroidManifest.xml` (nunca `ACCESS_BACKGROUND_LOCATION`).
  - Atualizar a seção **Segurança dos dados (Data Safety)** no Google Play Console e a [Política de Privacidade](https://tircsis.github.io/meu-busao/privacidade.html) informando uso efêmero de localização apenas para encontrar pontos próximos.
- **Compatibilidade e Monetização:** Manter `targetSdk >= 36`, `Google Play Billing >= 8.3.0` (`remove_ads`), `allowBackup="false"`, `MIXED_CONTENT_NEVER_ALLOW` e `Content-Security-Policy` atualizada.

---

## 4. Plano de Entregas Sugerido

| Versão | Escopo Principal |
| --- | --- |
| **v1.5.0** | **Modo Turista ("Explore BH de Ônibus": Pontos Turísticos + Bares/Restaurantes + Como Chegar)** + Atualização silenciosa de horários + Feriados automáticos de BH + Compartilhar no WhatsApp |
| **v1.6.0** | **"Linhas perto de mim" (GPS sob demanda)** + **Ônibus ao vivo no mapa (GPS PBH)** + Widget Android na tela inicial |
