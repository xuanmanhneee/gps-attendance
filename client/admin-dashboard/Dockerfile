# Stage 1: Build dashboard
FROM node:22-alpine AS builder

WORKDIR /app

ARG VITE_GOOGLE_CLIENT_ID=
ARG VITE_API_BASE_URL=http://127.0.0.1:3000
ENV VITE_GOOGLE_CLIENT_ID=${VITE_GOOGLE_CLIENT_ID}
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

RUN corepack enable && corepack prepare pnpm@11.12.0 --activate

# Copy root workspace manifests
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY client/admin-dashboard/package.json ./client/admin-dashboard/
COPY client/mobile-client/package.json ./client/mobile-client/
COPY server/attendance/package.json ./server/attendance/

# Install dependencies
RUN pnpm install --filter @gps-attendance/admin-dashboard... --frozen-lockfile

# Copy source code
COPY packages/shared ./packages/shared
COPY client/admin-dashboard ./client/admin-dashboard
COPY client/mobile-client/assets/images ./client/mobile-client/assets/images

# Build shared package then dashboard
RUN pnpm --filter @gps-attendance/shared build
RUN pnpm --filter @gps-attendance/admin-dashboard build

# Stage 2: Nginx runner
FROM nginx:alpine AS runner

COPY --from=builder /app/client/admin-dashboard/dist /usr/share/nginx/html
COPY client/admin-dashboard/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
