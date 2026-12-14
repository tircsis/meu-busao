# Meu Busão — Quadro de Horários e Itinerários de Belo Horizonte

Sistema web **mobile-first** para consultar quadros de horários, horário vigente em tempo real, itinerários (ruas e paradas) e trajeto no **Google Maps** das linhas de ônibus de Belo Horizonte (SUMOB / BHTrans).

## Funcionalidades

- **Seleção dupla de linhas**: busque digitando o número ou bairro (ex.: `5102`, `63`, `Savassi`, `Pampulha`, `S50`) **ou** navegue pela lista completa filtrada por *Convencional*, *Suplementar* e *Favoritas*.
- **Destaque do horário exato do momento**: relógio sincronizado no fuso horário de Belo Horizonte (`America/Sao_Paulo`), destacando automaticamente o próximo ônibus (com contagem regressiva, barra de intervalo, ônibus anterior e posterior) tanto no card principal quanto na grade completa.
- **Itinerário completo**: alterne entre lista de **Ruas (Logradouros)** e **Pontos de Parada** com tempo estimado a partir da saída e busca interna.
- **Trajeto no Google Maps**: visualização interativa do trajeto oficial completo (polilinha georreferenciada + pontos de parada clicáveis), modo **Google Maps integrado**, suporte opcional à **Google Maps JavaScript API** (via `GOOGLE_MAPS_API_KEY` ou nas configurações) e botão direto **Abrir trajeto no Google Maps** com origem, destino e waypoints reais da linha.
- **Dados oficiais SUMOB / BHTrans**: sincronizados a partir do feed oficial GTFS da SUMOB/BHTrans (licença CC-BY-4.0, atualizado diariamente), com link direto de cada linha para o portal `https://portalsumob.pbh.gov.br/quadrodehorario`.

## Como executar

Requisito: **Python 3.10+** (não exige instalação de dependências externas).

```bash
# 1. Sincronizar a base oficial da SUMOB/BHTrans (gera data/meubusao.db)
python3 sync_gtfs.py --force

# 2. Iniciar o servidor web (padrão: porta 8080)
python3 server.py
```

Acesse no celular (na mesma rede) ou computador: `http://localhost:8080`

### Variáveis de ambiente opcionais

- `PORT`: porta HTTP (padrão `8080`).
- `HOST`: endereço de bind (padrão `0.0.0.0`).
- `GOOGLE_MAPS_API_KEY`: chave opcional da Google Maps JavaScript API para renderizar o trajeto diretamente no SDK nativo do Google Maps.
