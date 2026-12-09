# Build stage runs on the native CI platform (amd64) regardless of target arch.
# Vite/TS output is pure JS — no need to compile on ARM via slow QEMU emulation.
ARG BUILDPLATFORM
FROM --platform=${BUILDPLATFORM} node:22-alpine AS builder
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

# Runtime stage uses the actual target platform (amd64 / arm64 / arm/v7).
# Only the server dependencies are installed (express, web-push): the front-end is
# already bundled in dist/.
FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app

# su-exec: drop root privileges after fixing the ownership of the data volume
RUN apk add --no-cache su-exec

COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server
COPY docker-entrypoint.sh /usr/local/bin/easydash-entrypoint
RUN sed -i 's/\r$//' /usr/local/bin/easydash-entrypoint \
    && chmod +x /usr/local/bin/easydash-entrypoint \
    && mkdir -p /app/data \
    && chown -R node:node /app/data

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/health" > /dev/null || exit 1

ENTRYPOINT ["easydash-entrypoint"]
CMD ["node", "dist-server/server.js"]
