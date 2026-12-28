FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv libgomp1 ca-certificates && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv .translator && .translator/bin/pip install --no-cache-dir ctranslate2==4.9.5 sentencepiece==0.2.3 opencc-python-reimplemented==0.1.7
ADD --checksum=sha256:62e7af5a3a48b530e47b7b3e5c78c2de79073ecd815750d2bf3ab35b4a67da2d https://argos-net.com/v1/translate-zh_en-1_9.argosmodel /tmp/zh.zip
RUN python3 -m zipfile -e /tmp/zh.zip .translator && rm /tmp/zh.zip
COPY sonnets-for-tetris.mjs ./
COPY tetris/translate.py tetris/
COPY web/ web/
USER node
CMD ["node","web/server.mjs"]
