FROM node:24-bookworm-slim AS builder
WORKDIR /app/demo/lms
RUN corepack enable
COPY demo/lms/package.json demo/lms/pnpm-lock.yaml demo/lms/pnpm-workspace.yaml ./
COPY demo/lms/lms-web/package.json ./lms-web/
RUN pnpm install --frozen-lockfile --filter @gps-attendance/lms-web
COPY packages/shared/src/api/permissions /app/packages/shared/src/api/permissions
COPY demo/lms/src ./src
COPY demo/lms/mobile-client/assets/images/logo-dlu.png ./mobile-client/assets/images/logo-dlu.png
COPY demo/lms/lms-web ./lms-web
RUN pnpm -C lms-web build

FROM nginx:alpine
COPY --from=builder /app/demo/lms/lms-web/dist /usr/share/nginx/html
COPY demo/lms/lms-web/nginx.conf /etc/nginx/conf.d/default.conf
