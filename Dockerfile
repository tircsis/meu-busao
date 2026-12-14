FROM python:3.12-slim

WORKDIR /app

COPY sync_gtfs.py server.py export_static.py ./
COPY public ./public

# Baixa e indexa os horários oficiais da SUMOB/BHTrans no build da imagem
RUN python3 sync_gtfs.py --force && rm -f /app/data/GTFSBHTRANS.zip

ENV PORT=8080
ENV HOST=0.0.0.0
EXPOSE 8080

CMD ["python3", "server.py"]
