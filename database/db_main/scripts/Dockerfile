FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY import_xlsx.py import_gened.py ./
USER 65534
CMD ["python","import_xlsx.py"]
