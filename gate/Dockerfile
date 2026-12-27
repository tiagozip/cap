FROM oven/bun:1-alpine
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile
COPY src ./src
COPY policies ./policies
COPY rules ./rules
COPY LICENSE NOTICE ./
COPY licenses ./licenses
USER bun
EXPOSE 8923
HEALTHCHECK --interval=30s --timeout=3s CMD ["bun", "src/cli.js", "--healthcheck"]
ENTRYPOINT ["bun", "src/cli.js"]
