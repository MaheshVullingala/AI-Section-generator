# Imagio app image, for the RHEL 9 VM (Podman; Docker works too). See deploy/vm/README.md.
#
# The browser needs the Supabase URL and key, and Next.js bakes NEXT_PUBLIC_* values in at
# build time, so pass them as build args:
#   podman build -t localhost/imagio:latest \
#     --build-arg NEXT_PUBLIC_SUPABASE_URL=https://imagio-api.example.com \
#     --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<ANON_KEY from the Imagio Supabase .env> .
# Server-only secrets (the AI API key, model overrides) go in at run time with --env-file.
# Base images are fully qualified (docker.io/...) because Podman on RHEL refuses short names
# it cannot resolve without asking.

FROM docker.io/library/node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM docker.io/library/node:22-alpine AS build
WORKDIR /app
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM docker.io/library/node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN addgroup -S imagio && adduser -S imagio -G imagio
COPY --from=build --chown=imagio:imagio /app/.next/standalone ./
COPY --from=build --chown=imagio:imagio /app/.next/static ./.next/static
USER imagio
EXPOSE 3000
CMD ["node", "server.js"]
