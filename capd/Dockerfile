# syntax=docker/dockerfile:1
ARG BUN_VERSION=1.5.0

FROM oven/bun:${BUN_VERSION}-slim AS base
WORKDIR /usr/src/app

FROM --platform=$BUILDPLATFORM oven/bun:${BUN_VERSION}-slim AS dashboard
WORKDIR /usr/src/app
COPY capd/package.json capd/bun.lock ./
RUN bun install --frozen-lockfile
COPY capd/vite.config.mjs ./
COPY capd/dashboard dashboard
COPY capd/src src
COPY core/package.json core.json
COPY core/src core
RUN rm -rf node_modules/capjs-core/src \
  && mv core node_modules/capjs-core/src \
  && mv core.json node_modules/capjs-core/package.json
ARG CAPD_REVISION=""
RUN CAPD_REVISION="${CAPD_REVISION}" bun run build
RUN bun build src/index.js src/events/duckdb2-convert.js \
  --target=bun --splitting --outdir=server --entry-naming='[name].js' \
  --external='@duckdb/*' --external=duckdb-v2 --external=javascript-obfuscator

FROM base AS deps
COPY capd/package.json capd/bun.lock ./
RUN bun install --frozen-lockfile --production \
  && rm -rf node_modules/@anthropic-ai
RUN apt-get update \
  && apt-get install -y --no-install-recommends binutils \
  && find node_modules -name 'libduckdb.so' -exec strip -s {} +
COPY core/package.json /tmp/capjs-core/package.json
COPY core/src /tmp/capjs-core/src
RUN rm -rf node_modules/capjs-core \
  && mv /tmp/capjs-core node_modules/capjs-core

FROM base AS release
ARG CAPD_VERSION=dev
ARG CAPD_REVISION=""
ARG CAPD_CREATED=""
LABEL org.opencontainers.image.version="${CAPD_VERSION}" \
  org.opencontainers.image.revision="${CAPD_REVISION}" \
  org.opencontainers.image.created="${CAPD_CREATED}" \
  org.opencontainers.image.source="https://github.com/tiagozip/cap" \
  org.opencontainers.image.url="https://trycap.dev" \
  org.opencontainers.image.title="cap" \
  org.opencontainers.image.description="capd, the Cap server: a lightweight, open-source proof-of-work captcha" \
  org.opencontainers.image.licenses="Apache-2.0"

ENV NODE_ENV=production \
  PORT=3000 \
  DATA_DIR=/usr/src/app/data

COPY --chown=bun:bun capd/package.json ./
COPY --from=deps --chown=bun:bun /usr/src/app/node_modules node_modules
COPY --from=dashboard --chown=bun:bun /usr/src/app/server src
COPY --chown=bun:bun capd/public public
COPY LICENSE NOTICE ./
COPY core/vendor/hashwx-LICENSE.txt core/vendor/hashwx-GPL-3.0.txt core/vendor/
COPY --from=dashboard --chown=bun:bun /usr/src/app/public/dist public/dist
RUN apt-get update \
  && apt-get upgrade -y --no-install-recommends \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p data && chown bun:bun data

USER bun
VOLUME ["/usr/src/app/data"]
EXPOSE 3000/tcp

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["bun", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 3000}/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

ENTRYPOINT ["bun", "run", "./src/index.js"]
