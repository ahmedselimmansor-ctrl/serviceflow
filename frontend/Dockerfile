# syntax=docker/dockerfile:1.7
# ---------- Stage 1: build the static bundle ----------
FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --prefer-offline --no-audit --no-fund \
      --fetch-retries=6 \
      --fetch-retry-mintimeout=5000 \
      --fetch-retry-maxtimeout=60000 \
      --fetch-timeout=600000

COPY . .

ARG VITE_API_BASE_URL=/api
ARG VITE_SOCKET_URL=
ARG VITE_API_DOCS_URL=/docs
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_SOCKET_URL=$VITE_SOCKET_URL \
    VITE_API_DOCS_URL=$VITE_API_DOCS_URL

RUN npm run build

# ---------- Stage 2: serve with nginx + reverse proxy ----------
FROM nginx:1.27-alpine AS runner
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
