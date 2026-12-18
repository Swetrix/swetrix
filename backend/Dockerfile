FROM mcr.microsoft.com/playwright:v1.66.0-noble AS base
# The Playwright image ships Node 26; keep the API on the same Node 24 as web/Dockerfile.
ARG NODE_VERSION=24.22.2
RUN NODE_ARCHIVE="node-v${NODE_VERSION}-linux-$(dpkg --print-architecture | sed 's/amd64/x64/').tar.gz" && \
    curl -fsSL -o "/tmp/${NODE_ARCHIVE}" "https://nodejs.org/dist/v${NODE_VERSION}/${NODE_ARCHIVE}" && \
    curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt" | grep " ${NODE_ARCHIVE}\$" | (cd /tmp && sha256sum -c -) && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/include/node && \
    tar -xzf "/tmp/${NODE_ARCHIVE}" -C /usr/local --strip-components=1 --no-same-owner --exclude='*.md' --exclude=LICENSE && \
    rm "/tmp/${NODE_ARCHIVE}" && \
    apt-get update && \
    DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --with-new-pkgs --no-install-recommends && \
    rm -rf /var/lib/apt/lists/*

#Stage 1: Build
FROM base AS build
WORKDIR /build
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY package*.json ./
COPY scripts/patch-rrvideo.js ./scripts/patch-rrvideo.js
RUN npm ci --force
COPY . .
RUN npm run deploy:community
RUN node ./meta/dbip-free-sync.js
RUN npm prune --omit=dev --force

#Stage 2: Runtime
FROM base AS run
LABEL maintainer="swetrix.com <contact@swetrix.com>"

ENV TZ=UTC \
    NODE_ENV=production \
    NPM_CONFIG_OMIT=dev

ENV REDIS_HOST=localhost \
    REDIS_PORT=6379 \
    CLICKHOUSE_HOST=http://localhost \
    CLICKHOUSE_USER=default \
    CLICKHOUSE_PORT=8123 \
    CLICKHOUSE_DATABASE=analytics

ENV OIDC_ENABLED=false \
    OIDC_ONLY_AUTH=false

ENV IS_PRIMARY_NODE=true

ENV OIDC_CLIENT_ID='' \
    OIDC_DISCOVERY_URL='' \
    OIDC_CLIENT_SECRET=''

# Install video tooling and configure timezone
RUN apt-get update && \
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ffmpeg tzdata && \
    test -f "/usr/share/zoneinfo/$TZ" && \
    ln -snf "/usr/share/zoneinfo/$TZ" /etc/localtime && \
    echo "$TZ" > /etc/timezone && \
    rm -rf /var/lib/apt/lists/*

# Use non-root numeric user
USER 999
WORKDIR /app

# Copy files (updated to remove user:group ownership since we're not creating them)
COPY --from=build /build/package*.json ./
COPY --from=build /build/dist/ ./dist/
COPY --from=build /build/ip-geolocation-db.mmdb ./ip-geolocation-db.mmdb
COPY --from=build /build/migrations ./migrations
COPY --from=build /build/node_modules/ ./node_modules/

EXPOSE 5005
HEALTHCHECK --interval=30s --timeout=5s \
    CMD wget -nv -t1 --spider 'http://localhost:5005/ping' || exit 1

CMD [ "npm", "run", "start:prod" ]
