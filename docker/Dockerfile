# syntax=docker/dockerfile:1
# nginx with the finished web page. It also passes /api to PHP-FPM of the backend (service "app").
# Build it from the frontend folder: docker build -f docker/Dockerfile -t sbs-web .

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# The page and the API share one address, so no address is built in. Sample data is never built in.
ENV VITE_API_URL=/api/v1 VITE_USE_MOCK=false
RUN npm run build

FROM nginx:1.30-alpine
# Security fixes that are newer than the base image
RUN apk upgrade --no-cache
# The access log of the image is removed: it writes whole addresses, also the code of a Google sign-in.
# The only access log is the one in conf/common.conf.
RUN rm -rf /usr/share/nginx/html/* /etc/nginx/conf.d/default.conf \
    && sed -i '/^ *access_log /d' /etc/nginx/nginx.conf && ! grep -q '^ *access_log' /etc/nginx/nginx.conf
COPY docker/nginx/conf/ /etc/nginx/sbs/
COPY --chmod=755 docker/nginx/05-sbs.sh /docker-entrypoint.d/05-sbs.sh
COPY --from=build /app/dist /usr/share/nginx/html

# Given by docker/release/build.sh of the backend project, so that everybody can see which code is inside
ARG VERSION=dev REVISION=unknown
LABEL org.opencontainers.image.title="Angkor Mart frontend (nginx)" \
      org.opencontainers.image.version="$VERSION" \
      org.opencontainers.image.revision="$REVISION"
EXPOSE 80 443
