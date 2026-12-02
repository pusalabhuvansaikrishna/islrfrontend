# ---- Base ----
FROM node:24-alpine AS base

# ---- Dependencies ----
FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- Build ----
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* values are baked into the JS bundle at BUILD time, so they
# must be passed as build args (setting them on the running container has
# no effect). Example:
#   docker build --build-arg NEXT_PUBLIC_BASE_PATH=/isl --build-arg NEXT_PUBLIC_API_BASE_URL=/isl/api .
# NEXT_PUBLIC_BASE_PATH is the sub-path the proxy serves the site under
# (Next.js basePath); leave it empty only when served at the domain root.
ARG NEXT_PUBLIC_BASE_PATH=/isl
ARG NEXT_PUBLIC_API_BASE_URL
ARG NEXT_PUBLIC_GOPRO_AGENT_URL=http://localhost:8787
# Fail loudly instead of silently shipping an image that calls localhost:8000.
RUN test -n "$NEXT_PUBLIC_API_BASE_URL" || (echo "ERROR: build arg NEXT_PUBLIC_API_BASE_URL is required (e.g. /isl/api)" && exit 1)
ENV NEXT_PUBLIC_BASE_PATH=$NEXT_PUBLIC_BASE_PATH
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL
ENV NEXT_PUBLIC_GOPRO_AGENT_URL=$NEXT_PUBLIC_GOPRO_AGENT_URL
# Set to "1" to disable Next.js telemetry during build
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ---- Production runner ----
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public

# Leverage Next.js standalone output for a minimal runtime image
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["node", "server.js"]