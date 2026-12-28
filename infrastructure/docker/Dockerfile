# ShopsYard images, built from one file:
#   (default)          shopsyard-app: the API, the admin (website + merchant admin) and the
#                      storefront. compose.yml runs each part as its own container from it
#                      (see entrypoint.sh for the roles).
#   --target app-<key>   shopsyard-app-<key>: one store app on its own (API only, no admin,
#                      storefront or ffmpeg): app-popups, app-wishlist, app-reviews. Rebuilt only when
#                      something it uses changed (images.yml), so a change to one app
#                      restarts only that app's container.
#
#   docker build -f infrastructure/docker/Dockerfile -t shopsyard-app .
#   docker build -f infrastructure/docker/Dockerfile --target app-popups -t shopsyard-app-popups .

FROM node:22-bookworm-slim AS deps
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
COPY apps/worker/package.json apps/worker/
COPY packages/checkout-engine/package.json packages/checkout-engine/
COPY packages/config/package.json packages/config/
COPY packages/database/package.json packages/database/
COPY packages/database/prisma packages/database/prisma
COPY packages/server-kit/package.json packages/server-kit/
COPY packages/theme-engine/package.json packages/theme-engine/
COPY packages/types/package.json packages/types/
COPY packages/ui/package.json packages/ui/
COPY packages/validation/package.json packages/validation/
COPY store-apps/popups/package.json store-apps/popups/
COPY store-apps/wishlist/package.json store-apps/wishlist/
COPY store-apps/reviews/package.json store-apps/reviews/
RUN pnpm install --frozen-lockfile

# The API alone, for an app's own image: the admin and storefront are neither built nor kept.
FROM deps AS build-api
COPY . .
RUN pnpm turbo run build --filter=@cartforge/api && rm -rf apps/admin apps/storefront

FROM deps AS build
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
      --filter=@cartforge/api --filter=@cartforge/admin --filter=@cartforge/storefront; } \
  && (build || (echo "Build failed; retrying once" && sleep 20 && build)) \
  && rm -rf apps/admin/.next/cache apps/storefront/.next/cache

FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY infrastructure/docker/entrypoint.sh /usr/local/bin/shopsyard
RUN chmod +x /usr/local/bin/shopsyard && mkdir -p /data/storage && chown -R node:node /data
ENTRYPOINT ["/usr/local/bin/shopsyard"]

FROM runtime AS app-popups
COPY --from=build-api /app /app
ARG GIT_SHA=
ENV SHOPSYARD_COMMIT=$GIT_SHA
LABEL org.opencontainers.image.revision=$GIT_SHA
CMD ["app", "popups"]

FROM runtime AS app-wishlist
COPY --from=build-api /app /app
ARG GIT_SHA=
ENV SHOPSYARD_COMMIT=$GIT_SHA
LABEL org.opencontainers.image.revision=$GIT_SHA
CMD ["app", "wishlist"]

FROM runtime AS app-reviews
COPY --from=build-api /app /app
ARG GIT_SHA=
ENV SHOPSYARD_COMMIT=$GIT_SHA
LABEL org.opencontainers.image.revision=$GIT_SHA
CMD ["app", "reviews"]

# The default image (last, so a plain `docker build` makes it).
FROM runtime AS app
# ffmpeg: uploaded videos are compressed in the background (apps/api/src/media/video-compressor.ts).
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build /app /app
# The commit this image was built from: /api/v1/health reports it, so anyone can see what's live.
ARG GIT_SHA=
ENV SHOPSYARD_COMMIT=$GIT_SHA
LABEL org.opencontainers.image.revision=$GIT_SHA
# compose runs it with `init: true`, so signals and child processes are handled.
CMD ["api"]
