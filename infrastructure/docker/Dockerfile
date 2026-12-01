# ShopsYard application image: the API, the admin (website + merchant admin),
# the storefront and the POS register app, built once. infrastructure/docker/compose.yml runs each
# part as its own container from this image (see entrypoint.sh for the roles).
#
#   docker build -f infrastructure/docker/Dockerfile -t shopsyard-app .

FROM node:22-bookworm-slim AS build
# Prisma reads the OpenSSL version from the openssl command to pick its engines.
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable
WORKDIR /app
ENV CI=true NEXT_TELEMETRY_DISABLED=1

# Dependencies first, so a code change doesn't reinstall everything.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/admin/package.json apps/admin/
COPY apps/storefront/package.json apps/storefront/
COPY apps/pos/package.json apps/pos/
COPY apps/worker/package.json apps/worker/
COPY packages/checkout-engine/package.json packages/checkout-engine/
COPY packages/config/package.json packages/config/
COPY packages/database/package.json packages/database/
COPY packages/database/prisma packages/database/prisma
COPY packages/theme-engine/package.json packages/theme-engine/
COPY packages/types/package.json packages/types/
COPY packages/ui/package.json packages/ui/
COPY packages/validation/package.json packages/validation/
RUN pnpm install --frozen-lockfile

COPY . .
# Next.js fixes these at build time: the website's address, where its /api
# rewrites go (the compose service name) and which admin may frame the store
# preview. They must match infrastructure/docker/compose.yml.
ARG NEXT_PUBLIC_SITE_URL=https://shopsyard.com
ARG NEXT_PUBLIC_LICENSE_URL=
ARG API_URL=http://api:4000
ARG ADMIN_URL=$NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_LICENSE_URL=$NEXT_PUBLIC_LICENSE_URL \
    API_URL=$API_URL ADMIN_URL=$ADMIN_URL
# Built twice at most: next/font fetches Google Fonts and that occasionally fails.
RUN build() { pnpm turbo run build \
      --filter=@cartforge/api --filter=@cartforge/admin --filter=@cartforge/storefront \
      --filter=@cartforge/pos; } \
  && (build || (echo "Build failed; retrying once" && sleep 20 && build)) \
  && rm -rf apps/admin/.next/cache apps/storefront/.next/cache apps/pos/.next/cache

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app /app
COPY infrastructure/docker/entrypoint.sh /usr/local/bin/shopsyard
RUN chmod +x /usr/local/bin/shopsyard && mkdir -p /data/storage && chown -R node:node /data
# compose runs it with `init: true`, so signals and child processes are handled.
ENTRYPOINT ["/usr/local/bin/shopsyard"]
CMD ["api"]
