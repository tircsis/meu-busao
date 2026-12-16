# Roadmap e Especificação de Requisitos — Meu Busão (v2.0)

Documento oficial de especificação funcional e técnica para a evolução do **Meu Busão** (`br.com.meubusao.bh`) para a versão **2.0**, após a publicação da `v1.5.0`.

---

## 1. Interação entre Usuários — Reportes em Tempo Real por Linha / Horário

### 1.1 Fluxo e Regras de Segurança
- **Acesso rápido:** dentro da tela da linha (no card da próxima saída ou tocando em um horário específico da grade), permitir abrir a janela **Reportar / Ver relatos dos passageiros**.
- **Seleção pré-marcada / pré-preenchida:** o usuário escolhe 1 ou mais chips de status pré-definidos (por categoria) vinculados à `city_id`, `line_code`, `direction_key` e `departure_time` (opcional).
- **Bloqueio total de texto livre:** **zero campos de digitação manual** nos reportes públicos — impede ofensas, spam, dados pessoais indevidos e dispensa moderação manual pesada (além de simplificar a conformidade com políticas da Google Play para conteúdo gerado por usuários).
- **Efeito de rede:** quanto mais passageiros reportam e confirmam alertas na mesma linha/horário, maior a confiabilidade do status em tempo real exibido para quem ainda está no ponto.

### 1.2 Mensagem de Incentivo ao Feedback
Sempre exibir no topo da janela de reporte uma mensagem curta e motivadora (alternando ou fixando uma das opções abaixo):
- *"Seu relato ajuda outros passageiros agora! Compartilhe como está o ônibus e colabore para dar visibilidade à real situação do transporte público."*
- *"Em segundos, seu feedback ajuda quem ainda está no ponto e contribui para melhorar a transparência do transporte público."*

### 1.3 Categorias e Opções Pré-Preenchidas (25 opções)

#### Lotação *(TTL curto: 30–45 min)*
1. Ônibus vazio
2. Lugares disponíveis (dá para ir sentado)
3. Ônibus cheio
4. Superlotado (não está parando nos pontos)

#### Pontualidade e Trajeto *(TTL curto/médio: 30–90 min)*
5. No horário *(30–45 min)*
6. Linha em atraso *(60–90 min)*
7. Trânsito lento *(30–45 min)*
8. Desvio de rota *(60–90 min)*
9. Ônibus quebrou / problema mecânico *(60–90 min)*

#### Conforto e Estrutura *(TTL longo: 2–4 horas)*
10. Ônibus limpo
11. Ônibus sujo
12. Mau cheiro dentro do ônibus
13. Ar-condicionado funcionando
14. Ar-condicionado desligado ou quebrado
15. Goteira / entrando água (dias de chuva)
16. Validador / catraca com defeito
17. Elevador PCD com defeito

#### Motorista *(TTL médio: 60–90 min)*
18. Motorista educado
19. Motorista mal-educado
20. Motorista acelerando demais / freadas bruscas
21. Motorista não parou no ponto

#### Segurança e Convivência *(TTL curto: 30–45 min)*
22. Viagem tranquila
23. Confusão dentro do ônibus
24. Atenção redobrada (risco de furto)
25. Som alto / barulho excessivo

### 1.4 Regras de Expiração (TTL), Confirmação e Histórico
- **Expiração dinâmica por tipo de alerta:**
  - **Passageiros (`35–45 min`):** lotação, trânsito lento, no horário, viagem tranquila, confusão, risco de furto, som alto.
  - **Viagem / Horário (`60–90 min`, ou tempo médio da viagem da linha):** linha em atraso, desvio de rota, ônibus quebrou, comportamento do motorista.
  - **Estruturais (`120–240 min` / turno):** limpeza, mau cheiro, ar-condicionado, goteira, validador/catraca, elevador PCD.
- **Renovação por confirmação (`+1 • Ainda está assim`):** se outro passageiro confirmar o mesmo alerta ativo, o `expires_at` é renovado automaticamente e o contador de confirmações é incrementado (com limite de 1 voto por aparelho/alerta para evitar abuso).
- **Indicador visual de tempo:** mostrar sempre `há X min` (ex.: *"há 6 min • 4 confirmações"*), reduzindo o destaque visual/opacidade quando faltar menos de 25% do TTL.
- **Limpeza automática + Histórico analítico:** alertas expirados deixam de aparecer na visualização em tempo real, mas permanecem arquivados na tabela de histórico no backend para gerar estatísticas agregadas da linha (ex.: *linhas mais atrasadas ou superlotadas por faixa horária*).

### 1.5 Arquitetura Recomendada para Reportes Compartilhados
- **Backend leve e escalável:** **Cloudflare Workers + Cloudflare D1 (SQLite na borda)** (ou Firebase Firestore).
  - Plano gratuito/básico suporta facilmente dezenas de milhares de acessos diários com latência muito baixa no Brasil.
  - Endpoints mínimos:
    - `GET /v2/reports?city=bh&line=51` → lista reportes ativos (`expires_at > now`) + resumo de confirmações.
    - `POST /v2/reports` → envia `{ city_id, line_code, direction_key, slot_time, tag_id, device_hash }` (somente `tag_id` de uma whitelist fixa de 25 códigos — texto livre impossível até no servidor!).
    - `POST /v2/reports/:id/confirm` → renova `expires_at` e incrementa `confirmations`.
  - **Anti-spam sem exigir login:** rate-limit por `device_hash` anônimo gerado localmente + IP no Worker.
  - **Privacidade:** nenhum dado pessoal coletado (sem nome, e-mail ou telefone).

---

## 2. Aba / Janela de Notícias Oficiais em Tempo Real

- **Objetivo:** manter o passageiro informado rapidamente sobre **paralisações, greves, desvios programados, alterações de quadros de horários, obras e interdições** a partir de fontes oficiais de mobilidade.
- **Fontes oficiais por cidade:**
  - **BH (`bh`):** Portal PBH Notícias (categoria Mobilidade / Trânsito), SUMOB e BHTRANS.
  - **Demais capitais:** portais oficiais de mobilidade de cada município/estado cadastrados em `cities.json`.
- **Exibição na interface:**
  - Nova aba/atalho **📰 Notícias** (ou alerta no topo + painel dedicado).
  - Cada item exibe: **título**, **data/hora de publicação**, **badge da fonte oficial** e **link para leitura completa** (ou resumo/visualização limpa dentro do app).
  - **Destaques urgentes (pin no topo):** classificação automática por palavras-chave críticas (*greve*, *paralisação*, *interdição*, *desvio*, *alteração de horário*, *emergência*) com banner vermelho/âmbar no topo da tela principal quando houver ocorrência ativa nas últimas 24h.
- **Atualização:** coletor automático via **Cloudflare Worker (cron a cada 15–30 min)** ou **GitHub Actions** gerando `data/<city_id>/news.json`.

---

## 3. Botão de Reclamações e Sugestões (Órgão Oficial)

- **Localização:** ao final do **Quadro de Horários** de qualquer linha (logo abaixo da grade de horários).
- **Comportamento:** botão claro e direto — ex.: **`🏛️ Registrar reclamação ou sugestão (PBH / SUMOB)`** — direcionando para o canal oficial do órgão responsável na cidade ativa:
  - **Belo Horizonte (`bh`):** Portal de Serviços da PBH / SUMOB / Ouvidoria 156 (`https://servicos.pbh.gov.br/` — seção Transporte Coletivo / Reclamações de Ônibus).
  - **Outras capitais:** URL oficial do respectivo órgão (SPTrans 156, Prefeitura Rio 1746, Ceturb-ES, URBS 156, EPTC 156, Participa-DF, etc.) configurada no registro de cada cidade.
- **Reforço de independência:** manter texto discreto explicando que o registro é feito diretamente no portal oficial do órgão público (em conformidade com a política de *Apps governamentais* da Google Play).

---

## 4. Expansão Multi-Cidades (Integração com Outras Capitais)

### 4.1 Seleção e Persistência de Cidade
- **Primeiro acesso:** exibir tela limpa de boas-vindas para escolha da cidade (com opção de detecção automática via GPS ou seleção manual).
- **Persistência:** salvar `selected_city_id` em `localStorage`, permitindo trocar de cidade a qualquer momento em **Configurações** (ou por um seletor discreto no topo).

### 4.2 Arquitetura Padronizada por `city_id`
Criar uma camada de abstração unificada em `cities/registry.json` + adaptadores por cidade (`adapters/<city_id>.py`), onde todas as cidades exportam exatamente o **mesmo contrato JSON**:
- `data/<city_id>/status.json`
- `data/<city_id>/lines.json`
- `data/<city_id>/lines/<CODE>.json`
- `data/<city_id>/stops_index.json`
- `data/<city_id>/explore.json` *(opcional por cidade)*
- `data/<city_id>/news.json`
- Metadados por cidade: nome, UF, fuso horário, feriados municipais, cores/arte de frota, URL do órgão oficial de ouvidoria/reclamação e adaptador de GPS em tempo real (quando disponível).

### 4.3 Download Sob Demanda e Isolamento de Dados
- **Sem inflar o `.aab`:** o app embute apenas a configuração base (e opcionalmente BH como padrão) e baixa sob demanda o pacote offline da cidade escolhida direto da CDN (**Cloudflare R2** — tráfego gratuito/ilimitado), salvando em Cache Storage / IndexedDB.
- **Isolamento total por `city_id`:** todas as chaves locais passam a ser particionadas por cidade (`favorites[city_id]`, `startupLines[city_id]`, `myStops[city_id]`, `alarms[city_id]`), assim como os **reportes de usuários**, **notícias oficiais** e o **botão de ouvidoria**.

### 4.4 Fases Sugeridas de Expansão
1. **Fase 1 (Base v2.0 + BH consolidada):** refatorar toda a base para `city_id = "bh"`, implementar Reportes (Cloudflare Workers + D1), Notícias Oficiais PBH/SUMOB e Botão de Ouvidoria PBH.
2. **Fase 2 (Primeiras novas capitais — GTFS estruturado):**
   - **São Paulo (SP)** — SPTrans (GTFS + API Olho Vivo)
   - **Rio de Janeiro (RJ)** — Data.Rio / SMTR (GTFS + GPS ao vivo)
   - **Vitória / RMGV (ES)** — Ceturb-ES (Transcol)
3. **Fase 3 (Sul e Centro-Oeste):**
   - **Curitiba (PR)** — URBS
   - **Porto Alegre (RS)** — EPTC
   - **Brasília (DF)** — SEMOB / DFTrans
4. **Fase 4 (Nordeste e demais capitais):** Salvador, Recife, Fortaleza, Goiânia, Florianópolis.

---

## 5. Checklist de Conformidade Google Play (v2.0)

- **Conteúdo gerado por usuários (UGC):** como **não há texto livre** (apenas tags pré-definidas), o risco de abuso é mínimo; ainda assim, incluir botão discreto **"Sinalizar alerta incorreto"** e manter rate-limit no servidor.
- **Apps governamentais:** manter aviso claro de independência tanto na aba de **Notícias Oficiais** quanto no botão de **Reclamações/Ouvidoria**.
- **Marca na loja:** ao liberar a 2ª capital, atualizar o nome na Google Play de *"Meu Busão — Horários BH"* para **"Meu Busão — Horários e Rotas"** mantendo o mesmo pacote `br.com.meubusao.bh`.
