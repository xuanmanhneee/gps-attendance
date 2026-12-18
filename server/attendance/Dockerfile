# Stage 1: Build base
FROM node:22-alpine AS builder

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@11.12.0 --activate

# Copy root workspace manifests
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json ./
COPY packages/shared/package.json ./packages/shared/
COPY server/attendance/package.json ./server/attendance/
COPY client/admin-dashboard/package.json ./client/admin-dashboard/
COPY client/mobile-client/package.json ./client/mobile-client/
COPY server/attendance/prisma ./server/attendance/prisma
COPY server/attendance/prisma.config.ts ./server/attendance/prisma.config.ts

# Install dependencies
RUN pnpm install --filter @gps-attendance/attendance... --frozen-lockfile

# Copy source files
COPY packages/shared ./packages/shared
COPY server/attendance ./server/attendance

# Build shared package
RUN pnpm --filter @gps-attendance/shared build

# Generate Prisma client and build NestJS application
WORKDIR /app/server/attendance
RUN npx prisma generate
RUN NODE_OPTIONS=--max-old-space-size=4096 pnpm build

# Stage 2: Production runner
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

RUN corepack enable && corepack prepare pnpm@11.12.0 --activate

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml /app/pnpm-lock.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/server/attendance/package.json ./server/attendance/
COPY --from=builder /app/server/attendance/node_modules ./server/attendance/node_modules
COPY --from=builder /app/server/attendance/dist ./server/attendance/dist
COPY --from=builder /app/server/attendance/prisma ./server/attendance/prisma
COPY --from=builder /app/server/attendance/prisma.config.ts ./server/attendance/prisma.config.ts

EXPOSE 3000

WORKDIR /app/server/attendance

USER node

CMD ["node", "dist/main.js"]
