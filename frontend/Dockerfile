# syntax=docker/dockerfile:1.7

FROM node:24-alpine AS build

RUN corepack enable

WORKDIR /app

# Copy workspace manifests first for better Docker layer caching.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json ./apps/web/package.json

RUN pnpm install --frozen-lockfile --filter @school-saas/web...

# Copy the frontend source.
COPY apps/web ./apps/web

ARG VITE_API_ROOT=/api
ARG VITE_REGISTRATION_REQUEST_ENDPOINT=""
ARG VITE_PUBLIC_ORGANIZATION_NAME="منارة القرآن"
ARG VITE_PUBLIC_CONTACT_EMAIL=""
ARG VITE_PUBLIC_CONTACT_PHONE=""
ARG VITE_PUBLIC_CONTACT_ADDRESS=""
ARG VITE_PUBLIC_WHATSAPP=""
ARG VITE_DONATION_URL=""

ENV VITE_API_ROOT=${VITE_API_ROOT} \
    VITE_REGISTRATION_REQUEST_ENDPOINT=${VITE_REGISTRATION_REQUEST_ENDPOINT} \
    VITE_PUBLIC_ORGANIZATION_NAME=${VITE_PUBLIC_ORGANIZATION_NAME} \
    VITE_PUBLIC_CONTACT_EMAIL=${VITE_PUBLIC_CONTACT_EMAIL} \
    VITE_PUBLIC_CONTACT_PHONE=${VITE_PUBLIC_CONTACT_PHONE} \
    VITE_PUBLIC_CONTACT_ADDRESS=${VITE_PUBLIC_CONTACT_ADDRESS} \
    VITE_PUBLIC_WHATSAPP=${VITE_PUBLIC_WHATSAPP} \
    VITE_DONATION_URL=${VITE_DONATION_URL}

RUN pnpm --filter @school-saas/web build

FROM nginx:1.27-alpine AS runtime

ENV API_UPSTREAM=http://backend:8000 \
    PLATFORM_API_UPSTREAM=http://platform:8001

COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY apps/web/nginx/default.conf.template /etc/nginx/templates/default.conf.template

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]