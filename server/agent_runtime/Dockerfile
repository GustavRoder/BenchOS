FROM golang:1.22-bookworm AS benchos-cli-builder

WORKDIR /src

COPY benchos_cli/go.mod ./go.mod
COPY benchos_cli/main.go ./main.go

RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o /out/benchos-cli ./main.go

FROM node:22-bookworm-slim

WORKDIR /opt/benchos/runtime

COPY package*.json ./
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-pip python3-dev build-essential \
  && python3 -m pip install --no-cache-dir --break-system-packages pycorn==0.19 matplotlib==3.10.8 xlsxwriter==3.2.9 biopython==1.85 primer3-py==2.2.0 \
  && rm -rf /var/lib/apt/lists/* \
  && npm install --omit=dev

COPY run-agent-turn.mjs ./run-agent-turn.mjs
COPY --from=benchos-cli-builder /out/benchos-cli /usr/local/bin/benchos-cli

RUN useradd -m -s /bin/bash agent \
  && ln -s /usr/local/bin/benchos-cli /usr/local/bin/labbook-cli \
  && mkdir -p /workspace /opt/benchos/shared-skills /home/agent/.pi/agent/sessions \
  && chown -R agent:agent /workspace /opt/benchos /home/agent

USER agent

ENV NODE_ENV=production
ENV MPLBACKEND=Agg

CMD ["sleep", "infinity"]
