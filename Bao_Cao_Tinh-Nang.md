# Tài liệu Chuyển giao Kỹ thuật — 6 Điểm Mạnh Cốt Lõi (`Bao_Cao_Tinh-Nang.md`)

> **Nguồn trích xuất:** Monorepo `gps-attendance` (kiểm chứng trực tiếp từ mã nguồn thực tế của `server/attendance`, `client/admin-dashboard`, `client/mobile-client`, `packages/shared`, `packages/attendance-client`, `docs/integration/`).
>
> **Mục tiêu tài liệu:** Đóng gói đầy đủ nguyên lý thiết kế, đường dẫn file, dependencies, mã nguồn nguyên bản và cảnh báo rủi ro khi chuyển giao 6 năng lực kỹ thuật cốt lõi sang một hệ thống GPS Attendance khác (hệ thống đích).

---

## Mục lục

1. [Tối ưu Tầng Mạng & Redis Hot Path (Chịu tải Burst < 1s & Read < 20ms)](#1-tối-ưu-tầng-mạng--redis-hot-path-chịu-tải-burst--1s--read--20ms)
2. [Bảo mật Phiên đăng nhập với Refresh Token Rotation](#2-bảo-mật-phiên-đăng-nhập-với-refresh-token-rotation)
3. [Bộ lọc Người tham gia linh hoạt (`UserFilterCriteria` & `UnitForest`)](#3-bộ-lọc-người-tham-gia-linh-hoạt-userfiltercriteria--unitforest)
4. [Admin Dashboard — Bản đồ số Leaflet & Khóa trường thông minh](#4-admin-dashboard--bản-đồ-số-leaflet--khóa-trường-thông-minh)
5. [Mobile Client & Shared Packages (Chịu lỗi mạng & Đồng bộ thời gian)](#5-mobile-client--shared-packages-chịu-lỗi-mạng--đồng-bộ-thời-gian)
6. [Bộ hợp đồng Tích hợp LMS (`/v1/integration`) & Bộ đo tải k6](#6-bộ-hợp-đồng-tích-hợp-lms-v1integration--bộ-đo-tải-k6)

---

## 1. Tối ưu Tầng Mạng & Redis Hot Path (Chịu tải Burst < 1s & Read < 20ms)

### (a) Mục đích & Nguyên lý hoạt động

Khi cả lớp hoặc hội trường (ví dụ 1.000+ sinh viên) bấm điểm danh cùng lúc ngay thời điểm phiên mở, kiến trúc ghi trực tiếp xuống PostgreSQL sẽ nhanh chóng nghẽn kết nối và khóa hàng (*row lock*). Hệ thống giải quyết bằng 4 lớp tối ưu:

1. **Chống rơi gói SYN ở tầng TCP/Proxy:**
   - Node.js mặc định đặt `listen()` backlog ở mức `511`. Khi 1.000 kết nối ập đến cùng lúc, kernel bỏ gói SYN làm client phải chờ retransmit ~1s. `main.ts` nâng `HTTP_BACKLOG` lên `4096` (mặc định), kết hợp Nginx `listen 80 backlog=4096`, `keepalive 128` tới upstream API, và `sysctls` (`net.core.somaxconn=4096`, `net.ipv4.tcp_max_syn_backlog=4096`) trong Compose.
   - `PrismaService` giới hạn pool kết nối qua `DB_POOL_MAX` (mặc định `15`, `connectionTimeoutMillis: 5000`) để tổng `(replicas × pool)` không vượt ngưỡng `max_connections` (mặc định `100`) của PostgreSQL.
2. **Redis-first Hot Path & Lua Atomic Scripts (`RedisAttendanceRecordBuffer`):**
   - Toàn bộ roster của phiên đang mở nằm trong Redis Hash `attendance:buffer:{sessionId}`.
   - `INSERT_RECORDS_IF_ABSENT_SCRIPT`: Khởi tạo roster theo lô **500 bản ghi/lần** bằng `HSETNX` (retry không ghi đè người đã điểm danh) và `SADD` vào tập chỉ mục `attendance:open-buffers` trong cùng một thao tác nguyên tử.
   - `MARK_PRESENT_SCRIPT`: Kiểm tra không đang flush (`attendance:buffer-flushing:{sessionId}`), xác nhận record còn `absent` và `updateBy == null`, kiểm tra trùng thiết bị (`attendance:device:{sessionId}:{deviceId}`), rồi cập nhật thành `present` và khóa `deviceId` có `TTL` trong **1 thao tác Lua duy nhất**.
   - `FIND_BY_USER_SCRIPT`: `GET /v0/attendance-sessions/me` đọc `SMEMBERS attendance:open-buffers` rồi chạy một script Lua lấy `HGET` trên các buffer đang mở (chỉ **2 round-trip**, loại bỏ `SCAN` toàn bộ keyspace vốn chứa hàng chục nghìn key `attendance:device:*` làm `p95` tăng lên `528 ms`). Khi khởi động (`onModuleInit`), hệ thống `SCAN` 1 lần để nạp các buffer cũ còn sót.
   - `BEGIN_SESSION_FLUSH_SCRIPT` & `COMPLETE_SESSION_FLUSH_SCRIPT`: Flush 2 pha — đặt cờ `flushing` và snapshot toàn bộ buffer nguyên tử; chỉ sau khi `bulkUpsert` PostgreSQL thành công mới xóa buffer và `SREM` khỏi `attendance:open-buffers`.
   - `TRY_RECORD_ATTEMPT_SCRIPT` (`RedisAttendanceCheckInAttemptRepository`): Giới hạn cửa sổ trượt (mặc định `3` lần / `120s`) dựa trên `redis.call('TIME')` thay vì đồng hồ app/Node lệch nhau.
3. **Bộ lập lịch phân tán trên Redis (`RedisJobSchedulerService`):**
   - Quét mỗi `10s` (`@Interval(10_000)`), nhận tối đa `50` job mỗi tick bằng `CLAIM_SCRIPT` kèm lease lock `120s`, tự gia hạn mỗi `30s` (`RENEW_SCRIPT`), xóa sau khi thành công (`ACK_SCRIPT`), và backoff lũy tiến tuyến tính `60s × min(attempts, 5)` khi lỗi (`RETRY_SCRIPT`).

### (b) Danh sách file & Dependencies cần cài đặt

- **Danh sách file nguồn:**
  - `server/attendance/src/main.ts`
  - `server/attendance/src/prisma/prisma.service.ts`
  - `server/attendance/src/redis/redis.module.ts`
  - `server/attendance/src/redis/redis.service.ts`
  - `server/attendance/perf/nginx.conf`
  - `docker-compose.perf.yml`
  - `server/attendance/src/attendance-record/infra/redis/redis-attendance-record-buffer.ts`
  - `server/attendance/src/attendance-record/attendance-records.service.ts`
  - `server/attendance/src/job-scheduler/redis-job-scheduler.service.ts`
  - `server/attendance/src/attendance-check-in/infra/redis/redis-attendance-checkin-attempt.repository.ts`
- **Dependencies (`server/attendance/package.json`):**
  - `@nestjs/common` (`^11.0.1`), `@nestjs/core` (`^11.0.1`), `@nestjs/platform-express` (`^11.0.1`), `@nestjs/schedule` (`^12.0.2`), `@nestjs/config` (`^4.0.4`), `@nestjs/swagger` (`^11.4.6`)
  - `ioredis` (`^6.0.0`)
  - `@prisma/client` (`^7.10.0`), `@prisma/adapter-pg` (`^7.10.0`), `pg` (`^8.23.0`)
  - Hạ tầng Docker: `redis:7.4-alpine` (AOF `everysec` + `--maxmemory-policy noeviction`), `postgres:16-alpine`, `nginx:1.28-alpine`

### (c) Mã nguồn chi tiết kèm chú thích các tham số cấu hình

#### 1. Cấu hình `HTTP_BACKLOG` & Bootstrap (`server/attendance/src/main.ts`)

```typescript
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exception.filter';
import { AppBootstrapLogger } from './common/logging/app-bootstrap.logger';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';

function printBanner(url: string, docsUrl: string) {
  const lines = [
    `🚀  Server is running (Ctrl + C to stop)`,
    ``,
    `   Local:   ${url}`,
    `   Docs :   ${docsUrl}`,
    `   Env  :   ${process.env.NODE_ENV ?? 'development'}`,
  ];

  const width = Math.max(...lines.map((l) => l.length)) + 4;
  const top = `╭${'─'.repeat(width)}╮`;
  const bottom = `╰${'─'.repeat(width)}╯`;

  const cyan = (s: string) => `\x1b[36m${s}\x1b[0m`;
  const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;

  console.log(cyan(top));
  for (const line of lines) {
    const padded = line.padEnd(width - 2);
    console.log(cyan('│') + '  ' + bold(padded) + cyan('│'));
  }
  console.log(cyan(bottom));
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    logger: new AppBootstrapLogger(),
  });

  app.useGlobalInterceptors(new ResponseInterceptor());
  app.enableCors();

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('Attendance API')
    .setDescription('API cho hệ thống điểm danh')
    .setVersion('1.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api-docs', app, document);

  const port = process.env.PORT ?? 3000;
  // Tham số cấu hình: HTTP_BACKLOG (mặc định 4096) — phải <= net.core.somaxconn của OS/container.
  const backlog = Number(process.env.HTTP_BACKLOG ?? 4096);
  if (!Number.isSafeInteger(backlog) || backlog < 1) {
    throw new Error('HTTP_BACKLOG must be a positive integer');
  }
  await (
    app.listen as (
      port: number | string,
      ...args: unknown[]
    ) => Promise<unknown>
  ).call(app, port, '0.0.0.0', backlog);

  const url = await app.getUrl();
  printBanner(url, `${url}/api-docs`);
}
bootstrap();
```

#### 2. Pool PostgreSQL (`server/attendance/src/prisma/prisma.service.ts`) & Redis Client (`server/attendance/src/redis/redis.module.ts`, `redis.service.ts`)

```typescript
// server/attendance/src/prisma/prisma.service.ts
import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from './generated/client';
import { PrismaPg } from '@prisma/adapter-pg';

// Tham số cấu hình: DB_POOL_MAX (mặc định 15). Giữ (replicas × DB_POOL_MAX) < PostgreSQL max_connections.
const DEFAULT_DB_POOL_MAX = 15;

function readPoolMax(): number {
  const raw = process.env.DB_POOL_MAX;
  if (raw === undefined || raw === '') return DEFAULT_DB_POOL_MAX;

  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error('DB_POOL_MAX must be a positive integer');
  }
  return value;
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    const adapter = new PrismaPg({
      connectionString: process.env.DATABASE_URL!,
      max: readPoolMax(),
      connectionTimeoutMillis: 5_000, // Timeout chờ connection từ pool: 5s
      idleTimeoutMillis: 30_000,      // Đóng connection rảnh sau 30s
    });
    super({ adapter });
  }

  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
```

```typescript
// server/attendance/src/redis/redis.module.ts
import { Global, Logger, Module } from '@nestjs/common';
import Redis from 'ioredis';
import { RedisService } from './redis.service';

@Global()
@Module({
  providers: [
    {
      provide: 'REDIS',
      useFactory: () => {
        // Tham số cấu hình: REDIS_HOST (mặc định localhost), REDIS_PORT (mặc định 6370 ở local dev)
        const host = process.env.REDIS_HOST ?? 'localhost';
        const port = Number(process.env.REDIS_PORT ?? 6370);
        const redis = new Redis({ host, port });
        const logger = new Logger('Redis');

        redis.on('error', (error) => {
          logger.warn(`Redis unavailable at ${host}:${port}: ${error.message}`);
        });

        return redis;
      },
    },
    RedisService,
  ],
  exports: [RedisService],
})
export class RedisModule {}
```

```typescript
// server/attendance/src/redis/redis.service.ts
import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  constructor(
    @Inject('REDIS')
    private readonly redis: Redis,
  ) {}

  get(key: string): Promise<string | null> {
    return this.redis.get(key);
  }

  set(
    key: string,
    value: string,
    options?: { ttlSec?: number; ifNotExists?: boolean },
  ): Promise<string | null> {
    const { ttlSec, ifNotExists } = options ?? {};

    if (ttlSec !== undefined && ifNotExists) {
      return this.redis.set(key, value, 'EX', ttlSec, 'NX');
    }
    if (ttlSec !== undefined) {
      return this.redis.set(key, value, 'EX', ttlSec);
    }
    if (ifNotExists) {
      return this.redis.set(key, value, 'NX');
    }
    return this.redis.set(key, value);
  }

  del(key: string): Promise<number> {
    return this.redis.del(key);
  }

  exists(key: string): Promise<number> {
    return this.redis.exists(key);
  }

  expire(key: string, ttlSec: number): Promise<number> {
    return this.redis.expire(key, ttlSec);
  }

  ttl(key: string): Promise<number> {
    return this.redis.ttl(key);
  }

  incr(key: string): Promise<number> {
    return this.redis.incr(key);
  }

  hget(key: string, field: string): Promise<string | null> {
    return this.redis.hget(key, field);
  }

  hset(key: string, field: string, value: string): Promise<number> {
    return this.redis.hset(key, field, value);
  }

  hsetnx(key: string, field: string, value: string): Promise<number> {
    return this.redis.hsetnx(key, field, value);
  }

  hdel(key: string, field: string): Promise<number> {
    return this.redis.hdel(key, field);
  }

  hgetall(key: string): Promise<Record<string, string>> {
    return this.redis.hgetall(key);
  }

  eval(script: string, keys: string[], args: string[]): Promise<unknown> {
    return this.redis.eval(script, keys.length, ...keys, ...args);
  }

  scan(
    cursor: string,
    matchPattern: string,
    count: number,
  ): Promise<[string, string[]]> {
    return this.redis.scan(cursor, 'MATCH', matchPattern, 'COUNT', count);
  }

  sadd(key: string, ...members: string[]): Promise<number> {
    return this.redis.sadd(key, ...members);
  }

  smembers(key: string): Promise<string[]> {
    return this.redis.smembers(key);
  }

  zadd(key: string, score: number, member: string): Promise<number> {
    return this.redis.zadd(key, score, member);
  }

  zrem(key: string, member: string): Promise<number> {
    return this.redis.zrem(key, member);
  }

  zrangebyscore(
    key: string,
    min: number | '-inf',
    max: number | '+inf',
    limitOffset: number,
    limitCount: number,
  ): Promise<string[]> {
    return this.redis.zrangebyscore(
      key,
      min,
      max,
      'LIMIT',
      limitOffset,
      limitCount,
    );
  }

  ping(): Promise<string> {
    return this.redis.ping();
  }

  async onModuleDestroy(): Promise<void> {
    await this.redis.quit();
  }
}
```

#### 3. Cấu hình Nginx & Stack đa replica (`server/attendance/perf/nginx.conf`, `docker-compose.perf.yml`)

```nginx
# server/attendance/perf/nginx.conf
worker_processes auto;

events {
  worker_connections 4096;
}

http {
  # Resolver của Docker (127.0.0.11) cập nhật động danh sách instance khi scale `api`.
  upstream attendance_api {
    zone attendance_api 64k;
    resolver 127.0.0.11 valid=5s ipv6=off;
    server api:3000 resolve max_fails=3 fail_timeout=5s;
    # Giữ kết nối tới API để tránh TCP handshake lặp lại cho mỗi request.
    keepalive 128;
  }

  server {
    listen 80 backlog=4096;

    location = /healthz {
      proxy_pass http://attendance_api/health;
      proxy_http_version 1.1;
      proxy_set_header Connection "";
    }

    location / {
      proxy_pass http://attendance_api;
      proxy_http_version 1.1;
      proxy_set_header Connection "";
      proxy_set_header Host $host;
      proxy_set_header X-Real-IP $remote_addr;
      proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      proxy_set_header X-Forwarded-Proto $scheme;
      proxy_connect_timeout 3s;
      proxy_read_timeout 30s;
      # Header phục vụ tách độ trễ proxy vs API trong k6.
      add_header X-Proxy-First-Byte-Time $request_time always;
      add_header X-Upstream-Connect-Time $upstream_connect_time always;
      add_header X-Upstream-Header-Time $upstream_header_time always;
    }
  }
}
```

```yaml
# docker-compose.perf.yml
name: gps-attendance-perf

services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: perf
      POSTGRES_PASSWORD: perf
      POSTGRES_DB: perf
    volumes:
      - perf_postgres:/var/lib/postgresql/data
    cpus: "${PERF_DB_CPUS:-2.0}"
    mem_limit: "${PERF_DB_MEMORY:-2g}"
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U perf -d perf"]
      interval: 5s
      timeout: 3s
      retries: 12

  redis:
    image: redis:7.4-alpine
    command:
      - redis-server
      - --appendonly
      - "yes"
      - --appendfsync
      - everysec
      - --aof-use-rdb-preamble
      - "yes"
      - --maxmemory
      - "${PERF_REDIS_MAXMEMORY:-384mb}"
      - --maxmemory-policy
      - noeviction
    volumes:
      - perf_redis:/data
    cpus: "${PERF_REDIS_CPUS:-1.0}"
    mem_limit: "${PERF_REDIS_MEMORY:-512m}"
    restart: unless-stopped
    stop_grace_period: 30s
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 12
      start_period: 5s

  api:
    image: gps-attendance-perf-api:local
    build:
      context: .
      dockerfile: server/attendance/Dockerfile.perf
    environment: &api_environment
      DATABASE_URL: postgresql://perf:perf@postgres:5432/perf
      REDIS_HOST: redis
      REDIS_PORT: "6379"
      JWT_SECRET: "${PERF_JWT_SECRET:-local-performance-test-secret}"
      PORT: "3000"
      DB_POOL_MAX: "${PERF_DB_POOL_MAX:-15}"
    scale: ${PERF_API_REPLICAS:-1}
    cpus: "${PERF_API_CPUS:-2.0}"
    mem_limit: "${PERF_API_MEMORY:-2g}"
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
      interval: 5s
      timeout: 3s
      retries: 20

  migrate:
    image: gps-attendance-perf-api:local
    build:
      context: .
      dockerfile: server/attendance/Dockerfile.perf
    command: ["pnpm", "exec", "prisma", "migrate", "deploy"]
    environment: *api_environment
    depends_on:
      postgres:
        condition: service_healthy
    restart: "no"

  load-balancer:
    image: nginx:1.28-alpine
    ports:
      - "127.0.0.1:3100:80"
    sysctls:
      net.core.somaxconn: "4096"
      net.ipv4.tcp_max_syn_backlog: "4096"
    volumes:
      - ./server/attendance/perf/nginx.conf:/etc/nginx/nginx.conf:ro
    depends_on:
      api:
        condition: service_healthy
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1"]
      interval: 5s
      timeout: 3s
      retries: 20

  prepare:
    image: gps-attendance-perf-api:local
    profiles: ["tools"]
    command: ["pnpm", "exec", "tsx", "scripts/prepare-load.ts"]
    environment:
      <<: *api_environment
      LOAD_USERS: "${LOAD_USERS:-1000}"
      LOAD_SESSION_MINUTES: "${LOAD_SESSION_MINUTES:-10}"
      LOAD_DATA_PATH: /perf-data/load-data.json
    volumes:
      - perf_data:/perf-data
    depends_on:
      api:
        condition: service_healthy

  verify:
    image: gps-attendance-perf-api:local
    profiles: ["tools"]
    command: ["pnpm", "exec", "tsx", "scripts/verify-load.ts"]
    environment:
      <<: *api_environment
      LOAD_DATA_PATH: /perf-data/load-data.json
      VERIFY_PHASE: "${VERIFY_PHASE:-before-flush}"
    volumes:
      - perf_data:/perf-data:ro
    depends_on:
      api:
        condition: service_healthy

  roster:
    image: gps-attendance-perf-api:local
    profiles: ["tools"]
    command: ["pnpm", "exec", "tsx", "scripts/measure-roster-init.ts"]
    environment:
      <<: *api_environment
      API_URL: http://load-balancer
      ROSTER_RUNS: "${ROSTER_RUNS:-5}"
    depends_on:
      load-balancer:
        condition: service_healthy

  load:
    image: grafana/k6:latest
    profiles: ["load"]
    entrypoint: ["k6", "run", "/scripts/check-in.js"]
    environment:
      API_URL: http://load-balancer
      LOAD_TIME_UNIT: "${LOAD_TIME_UNIT:-1m}"
      LOAD_VUS: "${LOAD_VUS:-100}"
      LOAD_MODE: "${LOAD_MODE:-rate}"
      P95_MS: "${PERF_P95_MS:-1000}"
    volumes:
      - perf_data:/data:ro
      - ./server/attendance/perf:/scripts:ro
    depends_on:
      load-balancer:
        condition: service_healthy

  read:
    image: grafana/k6:latest
    profiles: ["load"]
    entrypoint: ["k6", "run", "/scripts/read-api.js"]
    environment:
      API_URL: http://load-balancer
      READ_DURATION: "${READ_DURATION:-1m}"
      READ_PARTICIPANT_RATE: "${READ_PARTICIPANT_RATE:-100}"
      READ_ORGANIZER_RATE: "${READ_ORGANIZER_RATE:-10}"
      P95_MS: "${PERF_P95_MS:-1000}"
    volumes:
      - perf_data:/data:ro
      - ./server/attendance/perf:/scripts:ro
    depends_on:
      load-balancer:
        condition: service_healthy

volumes:
  perf_postgres:
  perf_redis:
  perf_data:
```

#### 4. Redis Buffer & Lua Scripts (`server/attendance/src/attendance-record/infra/redis/redis-attendance-record-buffer.ts` & `attendance-records.service.ts`)

```typescript
// server/attendance/src/attendance-record/infra/redis/redis-attendance-record-buffer.ts
import { Injectable, OnModuleInit } from '@nestjs/common';

import {
  AttendanceRecord,
  MarkPresentInput,
} from '../../attendance-record.model';
import {
  IAttendanceRecordBuffer,
  MarkPresentResult,
  ResolveAttendanceReviewRecordResult,
} from '../../attendance-record.buffer';
import { RedisService } from '../../../redis/redis.service';

const keyFor = (sessionId: number) => `attendance:buffer:${sessionId}`;
// Tập sessionId đang có buffer. findByUser đọc tập này thay vì SCAN toàn bộ keyspace.
const OPEN_BUFFERS_KEY = 'attendance:open-buffers';
const flushingKeyFor = (sessionId: number) =>
  `attendance:buffer-flushing:${sessionId}`;
const deviceKeyFor = (sessionId: number, deviceId: string) =>
  `attendance:device:${sessionId}:${deviceId}`;

// KEYS: [bufferKey, deviceKey, flushingKey] | ARGV: [userId, jsonRecord, deviceTtlSeconds]
const MARK_PRESENT_SCRIPT = `
  if redis.call('EXISTS', KEYS[3]) == 1 then return 4 end
  local existing = redis.call('HGET', KEYS[1], ARGV[1])
  if not existing then return 0 end
  local rec = cjson.decode(existing)
  if rec.status == 'present' then return 1 end
  if rec.status ~= 'absent' or (rec.updateBy ~= nil and rec.updateBy ~= cjson.null) then return 5 end
  if redis.call('EXISTS', KEYS[2]) == 1 then return 2 end
  redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
  redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[3])
  return 3
`;

// KEYS: [bufferKey, flushingKey] | ARGV: [userId, decision, resolverId, checkedInAtIso, updatedAtIso]
const RESOLVE_REVIEW_RECORD_SCRIPT = `
  if redis.call('EXISTS', KEYS[2]) == 1 then return {4} end
  local existing = redis.call('HGET', KEYS[1], ARGV[1])
  if not existing then return {0} end
  local rec = cjson.decode(existing)
  if rec.updateBy ~= nil and rec.updateBy ~= cjson.null then return {1} end
  if rec.status ~= 'absent' then return {1} end
  local previousStatus = rec.status
  if ARGV[2] == 'approve' then rec.status = 'present' else rec.status = 'absent' end
  if ARGV[2] == 'approve' then
    rec.checkedInAt = ARGV[4]
  end
  rec.updateBy = tonumber(ARGV[3])
  rec.updatedAt = ARGV[5]
  redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(rec))
  return {3, previousStatus, cjson.encode(rec)}
`;

// KEYS: [bufferKey, OPEN_BUFFERS_KEY] | ARGV: [sessionId, userId1, json1, userId2, json2, ...]
const INSERT_RECORDS_IF_ABSENT_SCRIPT = `
  redis.call('SADD', KEYS[2], ARGV[1])
  for i = 2, #ARGV, 2 do
    redis.call('HSETNX', KEYS[1], ARGV[i], ARGV[i + 1])
  end
  return 0
`;

// KEYS: [bufferKey1, bufferKey2, ...] | ARGV: [userId]
const FIND_BY_USER_SCRIPT = `
  local result = {}
  for i, key in ipairs(KEYS) do
    result[i] = redis.call('HGET', key, ARGV[1]) or ''
  end
  return result
`;

// Tham số cấu hình: kích thước mỗi lô ghi vào Redis để không khóa event loop Redis quá lâu.
const INSERT_BATCH_SIZE = 500;

// KEYS: [bufferKey, flushingKey]
const BEGIN_SESSION_FLUSH_SCRIPT = `
  redis.call('SET', KEYS[2], '1')
  return redis.call('HVALS', KEYS[1])
`;

// KEYS: [bufferKey, flushingKey, OPEN_BUFFERS_KEY] | ARGV: [sessionId]
const COMPLETE_SESSION_FLUSH_SCRIPT = `
  redis.call('SREM', KEYS[3], ARGV[1])
  return redis.call('DEL', KEYS[1], KEYS[2])
`;

@Injectable()
export class RedisAttendanceRecordBuffer
  implements IAttendanceRecordBuffer, OnModuleInit
{
  constructor(private readonly redisService: RedisService) {}

  async onModuleInit(): Promise<void> {
    const sessionIds: string[] = [];
    let cursor = '0';
    do {
      const [next, keys] = await this.redisService.scan(
        cursor,
        'attendance:buffer:[0-9]*',
        1000,
      );
      cursor = next;
      for (const key of keys) {
        sessionIds.push(key.slice('attendance:buffer:'.length));
      }
    } while (cursor !== '0');

    if (sessionIds.length > 0) {
      await this.redisService.sadd(OPEN_BUFFERS_KEY, ...sessionIds);
    }
  }

  async getRecord(
    sessionId: number,
    userId: number,
  ): Promise<AttendanceRecord | null> {
    const raw = await this.redisService.hget(keyFor(sessionId), String(userId));
    return raw ? this.deserialize(raw) : null;
  }

  async findByUser(userId: number): Promise<AttendanceRecord[]> {
    const sessionIds = await this.redisService.smembers(OPEN_BUFFERS_KEY);
    if (sessionIds.length === 0) return [];

    const result = await this.redisService.eval(
      FIND_BY_USER_SCRIPT,
      sessionIds.map((id) => keyFor(Number(id))),
      [String(userId)],
    );
    if (!Array.isArray(result)) {
      throw new Error(`Unexpected find-by-user result: ${String(result)}`);
    }

    return result
      .map(String)
      .filter((raw) => raw !== '')
      .map((raw) => this.deserialize(raw));
  }

  async findBySession(sessionId: number): Promise<AttendanceRecord[]> {
    const all = await this.redisService.hgetall(keyFor(sessionId));
    return Object.values(all).map((raw) => this.deserialize(raw));
  }

  async upsertRecord(
    record: Omit<AttendanceRecord, 'updatedAt'>,
  ): Promise<void> {
    const full: AttendanceRecord = { ...record, updatedAt: new Date() };
    await this.redisService.hset(
      keyFor(record.sessionId),
      String(record.userId),
      JSON.stringify(full),
    );
    await this.redisService.sadd(OPEN_BUFFERS_KEY, String(record.sessionId));
  }

  async insertRecordsIfAbsent(
    records: Omit<AttendanceRecord, 'updatedAt'>[],
  ): Promise<void> {
    const updatedAt = new Date();
    const bySession = new Map<number, string[]>();
    for (const record of records) {
      const args = bySession.get(record.sessionId) ?? [];
      const full: AttendanceRecord = { ...record, updatedAt };
      args.push(String(record.userId), JSON.stringify(full));
      bySession.set(record.sessionId, args);
    }

    for (const [sessionId, args] of bySession) {
      for (let i = 0; i < args.length; i += INSERT_BATCH_SIZE * 2) {
        await this.redisService.eval(
          INSERT_RECORDS_IF_ABSENT_SCRIPT,
          [keyFor(sessionId), OPEN_BUFFERS_KEY],
          [String(sessionId), ...args.slice(i, i + INSERT_BATCH_SIZE * 2)],
        );
      }
    }
  }

  async tryMarkPresentAndClaimDevice(
    input: MarkPresentInput,
    deviceId: string,
    deviceTtlSeconds: number,
  ): Promise<MarkPresentResult> {
    const record: AttendanceRecord = {
      sessionId: input.sessionId,
      userId: input.userId,
      status: 'present',
      checkedInAt: input.checkedInAt,
      latitude: input.latitude,
      longitude: input.longitude,
      accuracy: input.accuracy,
      updateBy: input.updateBy,
      updatedAt: new Date(),
    };
    const result = await this.redisService.eval(
      MARK_PRESENT_SCRIPT,
      [
        keyFor(input.sessionId),
        deviceKeyFor(input.sessionId, deviceId),
        flushingKeyFor(input.sessionId),
      ],
      [String(input.userId), JSON.stringify(record), String(deviceTtlSeconds)],
    );

    switch (result) {
      case 0:
        return 'record-missing';
      case 1:
        return 'already-present';
      case 2:
        return 'device-used';
      case 3:
        return 'present';
      case 4:
        return 'session-flushing';
      case 5:
        return 'locked';
      default:
        throw new Error(`Unexpected check-in commit result: ${String(result)}`);
    }
  }

  async resolveReviewRecord(
    sessionId: number,
    userId: number,
    decision: 'approve' | 'reject',
    resolverId: number,
    candidateCreatedAt: Date,
  ): Promise<ResolveAttendanceReviewRecordResult> {
    const result = await this.redisService.eval(
      RESOLVE_REVIEW_RECORD_SCRIPT,
      [keyFor(sessionId), flushingKeyFor(sessionId)],
      [
        String(userId),
        decision,
        String(resolverId),
        candidateCreatedAt.toISOString(),
        new Date().toISOString(),
      ],
    );
    if (!Array.isArray(result)) {
      throw new Error(`Unexpected review resolution result: ${String(result)}`);
    }
    const code = Number(result[0]);
    if (code === 3) {
      return {
        status: 'resolved',
        previousStatus: String(result[1]) as AttendanceRecord['status'],
        record: this.deserialize(String(result[2])),
      };
    }
    switch (code) {
      case 0:
        return { status: 'record-missing' };
      case 1:
        return { status: 'locked' };
      case 4:
        return { status: 'session-flushing' };
      default:
        throw new Error(
          `Unexpected review resolution result: ${String(result)}`,
        );
    }
  }

  async beginSessionFlush(sessionId: number): Promise<AttendanceRecord[]> {
    const result = await this.redisService.eval(
      BEGIN_SESSION_FLUSH_SCRIPT,
      [keyFor(sessionId), flushingKeyFor(sessionId)],
      [],
    );
    if (!Array.isArray(result)) {
      throw new Error(`Unexpected session flush result: ${String(result)}`);
    }

    return result.map((raw) => this.deserialize(String(raw)));
  }

  async completeSessionFlush(sessionId: number): Promise<void> {
    await this.redisService.eval(
      COMPLETE_SESSION_FLUSH_SCRIPT,
      [keyFor(sessionId), flushingKeyFor(sessionId), OPEN_BUFFERS_KEY],
      [String(sessionId)],
    );
  }

  async clearSession(sessionId: number): Promise<void> {
    await this.completeSessionFlush(sessionId);
  }

  private deserialize(raw: string): AttendanceRecord {
    const parsed = JSON.parse(raw);
    return {
      ...parsed,
      checkedInAt: parsed.checkedInAt ? new Date(parsed.checkedInAt) : null,
      updateBy: parsed.updateBy === 0 ? null : parsed.updateBy,
      updatedAt: new Date(parsed.updatedAt),
    };
  }
}
```

```typescript
// server/attendance/src/attendance-record/attendance-records.service.ts (trích đoạn flush & merge 2 tầng)
  async flushSessionToDb(sessionId: number): Promise<void> {
    const records =
      await this.attendanceRecordBuffer.beginSessionFlush(sessionId);

    if (records.length === 0) {
      await this.attendanceRecordBuffer.completeSessionFlush(sessionId);
      this.logger.warn(
        `Flush session ${sessionId}: không có record nào trong buffer`,
      );
      return;
    }

    // Chỉ complete (xóa buffer) sau khi PostgreSQL ghi thành công.
    await this.attendanceRecordRepository.bulkUpsert(records);
    await this.attendanceRecordBuffer.completeSessionFlush(sessionId);

    this.logger.log(
      `Flushed ${records.length} record(s) xuống DB cho session ${sessionId}`,
    );
  }

  async findByUser(userId: number): Promise<AttendanceRecord[]> {
    const [buffered, persisted] = await Promise.all([
      this.attendanceRecordBuffer.findByUser(userId),
      this.attendanceRecordRepository.findByUser(userId),
    ]);

    const bufferedSessionIds = new Set(buffered.map((r) => r.sessionId));
    const persistedOnly = persisted.filter(
      (r) => !bufferedSessionIds.has(r.sessionId),
    );

    return [...buffered, ...persistedOnly];
  }
```

#### 5. Job Scheduler phân tán & Attempt Rate Limit (`redis-job-scheduler.service.ts` & `redis-attendance-checkin-attempt.repository.ts`)

```typescript
// server/attendance/src/job-scheduler/redis-job-scheduler.service.ts
import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';

import { IJobScheduler } from './job-scheduler.interface';
import { JobEnvelope } from './redis-job-scheduler.types';
import { LOGGER_FACTORY } from '../common/logging/logger.token';
import { ILogger } from '../common/logging/logger.interface';
import { ILoggerFactory } from '../common/logging/logger.factory';
import { RedisService } from '../redis/redis.service';

const INDEX_KEY = 'scheduler:index';
const DATA_KEY = 'scheduler:data';
const lockKeyFor = (id: string) => `scheduler:lock:${id}`;

// Các tham số cấu hình scheduler:
const TICK_BATCH_SIZE = 50;     // Số job tối đa nhận mỗi lượt quét 10s
const LEASE_MS = 120_000;       // Thời hạn lease lock (2 phút)
const LEASE_RENEWAL_MS = 30_000;// Chu kỳ gia hạn lease (30s)
const RETRY_BACKOFF_MS = 60_000;// Delay cơ sở khi retry (60s)
const MAX_BACKOFF_STEPS = 5;    // Tối đa 60s * 5 = 5 phút

const CLAIM_SCRIPT = `
  local score = redis.call('ZSCORE', KEYS[1], ARGV[1])
  if not score or tonumber(score) > tonumber(ARGV[3]) then return nil end
  local raw = redis.call('HGET', KEYS[2], ARGV[1])
  if not raw then
    redis.call('ZREM', KEYS[1], ARGV[1])
    return nil
  end
  if not redis.call('SET', KEYS[3], ARGV[2], 'NX', 'PX', ARGV[4]) then return nil end
  return raw
`;

const RENEW_SCRIPT = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
  return redis.call('PEXPIRE', KEYS[1], ARGV[2])
`;

const ACK_SCRIPT = `
  if redis.call('GET', KEYS[3]) ~= ARGV[2] then return 0 end
  if redis.call('HGET', KEYS[2], ARGV[1]) ~= ARGV[3] then
    redis.call('DEL', KEYS[3])
    return 0
  end
  redis.call('ZREM', KEYS[1], ARGV[1])
  redis.call('HDEL', KEYS[2], ARGV[1])
  redis.call('DEL', KEYS[3])
  return 1
`;

const RETRY_SCRIPT = `
  if redis.call('GET', KEYS[3]) ~= ARGV[2] then return 0 end
  if redis.call('HGET', KEYS[2], ARGV[1]) ~= ARGV[3] then
    redis.call('DEL', KEYS[3])
    return 0
  end
  redis.call('HSET', KEYS[2], ARGV[1], ARGV[4])
  redis.call('ZADD', KEYS[1], ARGV[5], ARGV[1])
  redis.call('DEL', KEYS[3])
  return 1
`;

const RELEASE_SCRIPT = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
  return redis.call('DEL', KEYS[1])
`;

const SCHEDULE_SCRIPT = `
  redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
  redis.call('ZADD', KEYS[1], ARGV[3], ARGV[1])
  return 1
`;

const CANCEL_SCRIPT = `
  redis.call('ZREM', KEYS[1], ARGV[1])
  redis.call('HDEL', KEYS[2], ARGV[1])
  return 1
`;

@Injectable()
export class RedisJobSchedulerService implements IJobScheduler {
  private readonly logger: ILogger;
  private readonly handlers = new Map<
    string,
    (payload: any) => Promise<void>
  >();
  private ticking = false;

  constructor(
    private readonly redisService: RedisService,
    @Inject(LOGGER_FACTORY) loggerFactory: ILoggerFactory,
  ) {
    this.logger = loggerFactory.create(RedisJobSchedulerService.name);
  }

  onJob<T>(type: string, handler: (payload: T) => Promise<void>): void {
    if (this.handlers.has(type)) {
      this.logger.warn(`Handler cho type="${type}" bị ghi đè`);
    }
    this.handlers.set(type, handler);
  }

  async schedule<T>(
    type: string,
    runAt: Date,
    payload: T,
    id?: string,
  ): Promise<void> {
    const jobId = id ?? this.generateId(type);
    const envelope: JobEnvelope<T> = {
      id: jobId,
      type,
      payload,
      attempts: 0,
      generation: randomUUID(),
    };
    await this.redisService.eval(
      SCHEDULE_SCRIPT,
      [INDEX_KEY, DATA_KEY],
      [jobId, JSON.stringify(envelope), String(runAt.getTime())],
    );
  }

  async cancel(id: string): Promise<void> {
    await this.redisService.eval(CANCEL_SCRIPT, [INDEX_KEY, DATA_KEY], [id]);
  }

  @Interval(10_000)
  private async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.processDueJobs();
    } catch (err) {
      this.logger.error(
        `Lỗi khi xử lý tick scheduler: ${(err as Error).message}`,
      );
    } finally {
      this.ticking = false;
    }
  }

  private async processDueJobs(): Promise<void> {
    const dueIds = await this.redisService.zrangebyscore(
      INDEX_KEY,
      '-inf',
      Date.now(),
      0,
      TICK_BATCH_SIZE,
    );

    for (const jobId of dueIds) {
      const lockKey = lockKeyFor(jobId);
      const owner = randomUUID();
      const raw = await this.redisService.eval(
        CLAIM_SCRIPT,
        [INDEX_KEY, DATA_KEY, lockKey],
        [jobId, owner, String(Date.now()), String(LEASE_MS)],
      );
      if (typeof raw !== 'string') continue;

      const renewal = setInterval(() => {
        void this.redisService
          .eval(RENEW_SCRIPT, [lockKey], [owner, String(LEASE_MS)])
          .catch((err: Error) =>
            this.logger.error(
              `Không gia hạn được lease job ${jobId}: ${err.message}`,
            ),
          );
      }, LEASE_RENEWAL_MS);
      renewal.unref();

      try {
        const envelope = JSON.parse(raw) as JobEnvelope;
        const handler = this.handlers.get(envelope.type);
        if (!handler) {
          throw new Error(`Không có handler cho type="${envelope.type}"`);
        }
        await handler(envelope.payload);

        const acknowledged = await this.redisService.eval(
          ACK_SCRIPT,
          [INDEX_KEY, DATA_KEY, lockKey],
          [jobId, owner, raw],
        );
        if (acknowledged !== 1) {
          this.logger.warn(
            `Job ${jobId} đã chạy nhưng không thể xác nhận; sẽ thử lại`,
          );
        }
      } catch (err) {
        await this.retry(jobId, owner, raw, err as Error);
      } finally {
        clearInterval(renewal);
        await this.redisService.eval(RELEASE_SCRIPT, [lockKey], [owner]);
      }
    }
  }

  private async retry(
    jobId: string,
    owner: string,
    raw: string,
    err: Error,
  ): Promise<void> {
    let nextRaw = raw;
    let attempts = 1;
    try {
      const envelope = JSON.parse(raw) as JobEnvelope;
      attempts = envelope.attempts + 1;
      nextRaw = JSON.stringify({ ...envelope, attempts });
    } catch {
      // Giữ nguyên payload hỏng để điều tra.
    }

    const delay = RETRY_BACKOFF_MS * Math.min(attempts, MAX_BACKOFF_STEPS);
    this.logger.error(
      `Job ${jobId} lỗi lần ${attempts}, thử lại sau ${delay}ms: ${err.message}`,
    );
    await this.redisService.eval(
      RETRY_SCRIPT,
      [INDEX_KEY, DATA_KEY, lockKeyFor(jobId)],
      [jobId, owner, raw, nextRaw, String(Date.now() + delay)],
    );
  }

  private generateId(type: string): string {
    return `${type}:${Date.now()}:${randomUUID()}`;
  }
}
```

```typescript
// server/attendance/src/attendance-check-in/infra/redis/redis-attendance-checkin-attempt.repository.ts
import { Injectable } from '@nestjs/common';

import { IAttendanceCheckInAttemptRepository } from '../../repositories/attendance-check-in-attempt.repository';
import { RedisService } from '#redis/redis.service';

const keyFor = (sessionId: number, userId: number) =>
  `attendance:attempt-window:v2:${sessionId}:${userId}`;

// KEYS: [attemptKey] | ARGV: [windowMs, maxAttempts]
const TRY_RECORD_ATTEMPT_SCRIPT = `
local time = redis.call('TIME')
local nowMs = time[1] * 1000 + math.floor(time[2] / 1000)
local windowMs = tonumber(ARGV[1])
local maxAttempts = tonumber(ARGV[2])
local cutoff = nowMs - windowMs

redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', cutoff)

local count = redis.call('ZCARD', KEYS[1])
if count >= maxAttempts then
  return 0
end

local member = time[1] .. ':' .. time[2] .. ':' .. count
redis.call('ZADD', KEYS[1], nowMs, member)
redis.call('PEXPIRE', KEYS[1], windowMs)
return 1
`;

@Injectable()
export class RedisAttendanceCheckInAttemptRepository implements IAttendanceCheckInAttemptRepository {
  constructor(private readonly redisService: RedisService) {}

  async tryRecordAttempt(
    sessionId: number,
    userId: number,
    maxAttempts: number,
    windowSeconds: number,
  ): Promise<boolean> {
    const result = await this.redisService.eval(
      TRY_RECORD_ATTEMPT_SCRIPT,
      [keyFor(sessionId, userId)],
      [String(windowSeconds * 1000), String(maxAttempts)],
    );

    return Number(result) === 1;
  }
}
```

### (d) Các lưu ý ràng buộc / rủi ro khi tách sang hệ thống khác

- **Giới hạn Lua & Redis Cluster:** Các script dùng nhiều `KEYS[...]` (`MARK_PRESENT_SCRIPT`, `INSERT_RECORDS_IF_ABSENT_SCRIPT`, `FIND_BY_USER_SCRIPT`, `CLAIM_SCRIPT`...) giả định **single-instance Redis**. Nếu hệ thống đích dùng Redis Cluster, bắt buộc phải thêm hash tag `{...}` đồng nhất vào key hoặc tách thao tác để tránh lỗi `CROSSSLOT`.
- **Chi phí `FIND_BY_USER_SCRIPT` theo số phiên mở cùng lúc:** Đọc `GET /me` chỉ mất 2 round-trip nhưng vẫn `HGET` tới tất cả phiên trong `attendance:open-buffers`. Nếu hệ thống đích có **hàng nghìn phiên mở đồng thời**, cần chuyển sang chỉ mục theo `userId`.
- **Rủi ro mất `criteria` / job nếu Redis mất dữ liệu:** Hiện tại `participantCriteria` và `scheduler:index`/`scheduler:data` chỉ nằm trên Redis (không có bảng bền vững hay DB reconciler), nên Redis bắt buộc phải bật **AOF `everysec` + `noeviction`**. Khi chuyển giao sang production nên bổ sung lưu `participantCriteria` xuống PostgreSQL và cơ chế reconciler đối soát DB ↔ Redis.
- **Không mang theo stub `IntegrityCheck` và ngưỡng mặc định chưa hiệu chỉnh:** Trọng số `35 / 25 / 40` với stub `0.5 / 0.7` trong `AttendanceValidationService` tạo điểm tối đa `82.5` (khi hợp lệ) và `42.5` (khi ngoài vùng), làm nhánh `REVIEW` (60–79) không có đường đi tự nhiên.
- **Giới hạn scale `DB_POOL_MAX`:** Khi tăng `PERF_API_REPLICAS`, phải đảm bảo `(replicas × DB_POOL_MAX) + kết nối migration/admin < PostgreSQL max_connections`. Ngoài ra, khi giảm số replica, phải `restart` Nginx (hoặc chờ DNS TTL `valid=5s`) để tránh `502`.

---
## 2. Bảo mật Phiên đăng nhập với Refresh Token Rotation

### (a) Mục đích & Nguyên lý hoạt động

Hệ thống tách bạch định danh nghiệp vụ (`User`) khỏi thông tin đăng nhập (`Account`), đồng thời sử dụng cặp token ngắn hạn + dài hạn có xoay vòng một lần (*Single-use Refresh Token Rotation*):

1. **Tách `Account` và `User`:**
   - `Account` chỉ chứa `username`, `passwordHash` (`bcrypt`), `status` (`active | locked | disabled`), và `userId` (quan hệ 1-1 tới `User`).
   - JWT `accessToken` có hạn **`15m`**, payload `sub` mang **`User.id`** (không phải `Account.id`), giúp tầng nghiệp vụ điểm danh không phụ thuộc vào bảng tài khoản nội bộ (thuận tiện khi tích hợp SSO/LMS).
2. **Sinh và băm `RefreshToken` (`AuthService`):**
   - `refreshToken` gồm `32 bytes` ngẫu nhiên mã hóa `base64url` (hạn **`30 ngày`** = `REFRESH_TOKEN_LIFETIME_MS`).
   - Không lưu token thô xuống DB — chỉ lưu **SHA-256 hex (64 ký tự)** vào `refresh_sessions.token_hash` (đánh `@unique`).
3. **Xoay vòng nguyên tử trong Transaction (`UnitOfWork` + `PrismaRefreshSessionRepository.rotate`):**
   - Khi client gọi `POST /v0/user/auth/refresh` (chỉ `participant`) hoặc `POST /v0/admin/auth/refresh` (chỉ `admin | organizer`):
   - Bên trong `PrismaUnitOfWork.runInTransaction()`, repository tìm bản ghi theo `currentHash`, thực hiện **`updateMany` có điều kiện (`id`, `revokedAt: null`, `expiresAt > now`)** để set `revokedAt = now`.
   - Kiểm tra `result.count === 1` để chống race condition nếu 2 request replay cùng một `refreshToken` đồng thời — chỉ 1 request thắng, request còn lại thất bại với `401`.
   - Tạo bản ghi `RefreshSession` mới với `nextHash` ngay trong cùng transaction, rồi kiểm tra lại `account.status === 'active'` và `allowedRoles.includes(user.role)` trước khi cấp cặp token mới.
4. **Tách cổng đăng nhập & Guard toàn cục:**
   - `/v0/user/auth/*` khóa cho `participant`, `/v0/admin/auth/*` khóa cho `admin | organizer`.
   - `JwtAuthGuard` kết hợp `RolesGuard` đọc metadata `@Roles(...)` qua `Reflector`.

### (b) Danh sách file & Dependencies cần cài đặt

- **Danh sách file nguồn:**
  - `server/attendance/prisma/schema.prisma` (enum `AccountStatus`, `UserRole`; model `Account`, `RefreshSession`)
  - `server/attendance/src/auth/auth.module.ts`
  - `server/attendance/src/auth/auth.service.ts`
  - `server/attendance/src/auth/controllers/user-auth.controller.ts`
  - `server/attendance/src/auth/controllers/admin-auth.controller.ts`
  - `server/attendance/src/auth/refresh-session.repository.ts`
  - `server/attendance/src/auth/infra/prisma/prisma-refresh-session.repository.ts`
  - `server/attendance/src/auth/strategies/jwt.strategy.ts`
  - `server/attendance/src/auth/strategies/local.strategy.ts`
  - `server/attendance/src/auth/guards/roles.guard.ts`
  - `server/attendance/src/common/unit-of-work/prisma-unit-of-work.ts`
- **Dependencies (`server/attendance/package.json`):**
  - `@nestjs/jwt` (`^11.0.2`), `@nestjs/passport` (`^11.0.5`), `passport` (`^0.7.0`), `passport-jwt` (`^4.0.1`), `passport-local` (`^1.0.0`)
  - `bcrypt` (`^6.0.0`), `@types/bcrypt` (`^6.0.0`), `@types/passport-jwt` (`^4.0.1`), `@types/passport-local` (`^1.0.38`)
  - `node:crypto` (built-in Node.js `>= 20`)
  - `@prisma/client` (`^7.10.0`)

### (c) Mã nguồn chi tiết kèm chú thích các tham số cấu hình

#### 1. Prisma Schema (`server/attendance/prisma/schema.prisma`)

```prisma
enum AccountStatus {
  active
  locked
  disabled
}

enum UserRole {
  admin
  organizer
  participant
}

model Account {
  id           Int           @id @default(autoincrement()) @map("id")
  username     String        @unique @map("username")
  passwordHash String        @map("password_hash")
  status       AccountStatus @default(active) @map("status")
  createdAt    DateTime      @default(now()) @map("created_at")
  updatedAt    DateTime      @updatedAt @map("updated_at")

  userId Int  @unique @map("user_id")
  user   User @relation(fields: [userId], references: [id])

  refreshSessions RefreshSession[]

  @@map("accounts")
}

model RefreshSession {
  id        String    @id @default(uuid()) @db.Uuid
  tokenHash String    @unique @map("token_hash") @db.Char(64)
  accountId Int       @map("account_id")
  expiresAt DateTime  @map("expires_at")
  revokedAt DateTime? @map("revoked_at")
  createdAt DateTime  @default(now()) @map("created_at")

  account Account @relation(fields: [accountId], references: [id], onDelete: Cascade)

  @@index([accountId])
  @@index([expiresAt])
  @@map("refresh_sessions")
}
```

#### 2. `AuthModule` & `AuthService` (`server/attendance/src/auth/`)

```typescript
// server/attendance/src/auth/auth.module.ts
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AdminAuthController } from './controllers/admin-auth.controller';
import { UserAuthController } from './controllers/user-auth.controller';
import { AuthService } from './auth.service';
import { UsersModule } from '../users/users.module';
import { AccountModule } from '../account/account.module';
import { JwtStrategy } from './strategies/jwt.strategy';
import { LocalStrategy } from './strategies/local.strategy';
import { REFRESH_SESSION_REPOSITORY } from './refresh-session.repository.token';
import { PrismaRefreshSessionRepository } from './infra/prisma/prisma-refresh-session.repository';

@Module({
  imports: [
    UsersModule,
    AccountModule,

    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        // Tham số cấu hình: bắt buộc có JWT_SECRET trong .env
        secret: configService.getOrThrow<string>('JWT_SECRET'),
        signOptions: {
          expiresIn: '15m', // Hạn accessToken: 15 phút
        },
      }),
    }),
  ],

  controllers: [AdminAuthController, UserAuthController],
  providers: [
    AuthService,
    JwtStrategy,
    LocalStrategy,
    {
      provide: REFRESH_SESSION_REPOSITORY,
      useClass: PrismaRefreshSessionRepository,
    },
  ],
})
export class AuthModule {}
```

```typescript
// server/attendance/src/auth/auth.service.ts
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AccountService } from '../account/account.service';
import { UsersService } from '../users/users.service';
import type { AuthenticatedUser } from './types/authenticated-user.type';
import { JwtPayload } from './strategies/jwt.strategy';
import {
  AuthErrorCode,
  type LoginResponse,
  type Role,
} from '@gps-attendance/shared';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'node:crypto';
import { REFRESH_SESSION_REPOSITORY } from './refresh-session.repository.token';
import type { IRefreshSessionRepository } from './refresh-session.repository';
import { UNIT_OF_WORK } from '#common/unit-of-work/unit-of-work.token';
import type { IUnitOfWork } from '#common/unit-of-work/unit-of-work.interface';

// Tham số cấu hình: thời hạn refresh token = 30 ngày
const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly accountService: AccountService,
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    @Inject(REFRESH_SESSION_REPOSITORY)
    private readonly refreshSessions: IRefreshSessionRepository,
    @Inject(UNIT_OF_WORK)
    private readonly unitOfWork: IUnitOfWork,
  ) {}

  async validateUser(
    username: string,
    password: string,
  ): Promise<AuthenticatedUser> {
    const account = await this.accountService.findByUsername(username);

    const isPasswordValid =
      account && (await bcrypt.compare(password, account.passwordHash));

    if (!isPasswordValid || account.status !== 'active') {
      throw new UnauthorizedException('Sai tài khoản hoặc mật khẩu');
    }

    const user = await this.usersService.findById(account.userId);

    if (!user) {
      throw new UnauthorizedException('Tài khoản chưa được liên kết với user');
    }

    return {
      userId: user.id,
      username: account.username,
      role: user.role,
    };
  }

  private createAccessToken(user: AuthenticatedUser): string {
    const payload: JwtPayload = {
      sub: user.userId,
      username: user.username,
      role: user.role,
    };

    return this.jwtService.sign(payload);
  }

  async login(user: AuthenticatedUser): Promise<LoginResponse> {
    const account = await this.accountService.findByUserId(user.userId);
    if (!account || account.status !== 'active') {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Tài khoản không hoạt động',
      });
    }

    const refreshToken = randomBytes(32).toString('base64url');
    await this.refreshSessions.create(
      account.id,
      hashRefreshToken(refreshToken),
      new Date(Date.now() + REFRESH_TOKEN_LIFETIME_MS),
    );
    return { accessToken: this.createAccessToken(user), refreshToken };
  }

  async refresh(
    refreshToken: string,
    allowedRoles: readonly Role[] = ['participant'],
  ): Promise<LoginResponse> {
    const nextToken = randomBytes(32).toString('base64url');
    const accountId = await this.unitOfWork.runInTransaction((ctx) =>
      this.refreshSessions.rotate(
        hashRefreshToken(refreshToken),
        hashRefreshToken(nextToken),
        new Date(Date.now() + REFRESH_TOKEN_LIFETIME_MS),
        ctx,
      ),
    );
    if (accountId === undefined) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_TOKEN,
        message: 'Refresh token không hợp lệ hoặc đã hết hạn',
      });
    }

    const account = await this.accountService.findById(accountId);
    const user = account && (await this.usersService.findById(account.userId));
    if (
      !account ||
      account.status !== 'active' ||
      !user ||
      !allowedRoles.includes(user.role)
    ) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_TOKEN,
        message: 'Tài khoản không còn được phép đăng nhập',
      });
    }

    return {
      accessToken: this.createAccessToken({
        userId: user.id,
        username: account.username,
        role: user.role,
      }),
      refreshToken: nextToken,
    };
  }
}
```

#### 3. Repository Rotation & `UnitOfWork` (`prisma-refresh-session.repository.ts`, `prisma-unit-of-work.ts`)

```typescript
// server/attendance/src/auth/refresh-session.repository.ts
import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';

export interface IRefreshSessionRepository {
  create(accountId: number, tokenHash: string, expiresAt: Date): Promise<void>;

  rotate(
    currentHash: string,
    nextHash: string,
    nextExpiresAt: Date,
    ctx: ITransactionContext,
  ): Promise<number | undefined>;
}
```

```typescript
// server/attendance/src/auth/infra/prisma/prisma-refresh-session.repository.ts
import { Injectable } from '@nestjs/common';
import { PrismaService } from '#prisma/prisma.service';
import type { ITransactionContext } from '#common/unit-of-work/unit-of-work.interface';
import { PrismaTransactionContext } from '#common/unit-of-work/prisma-transaction-context';
import type { IRefreshSessionRepository } from '../../refresh-session.repository';

@Injectable()
export class PrismaRefreshSessionRepository implements IRefreshSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  private client(ctx: ITransactionContext) {
    if (!(ctx instanceof PrismaTransactionContext)) {
      throw new Error('Refresh token rotation requires a Prisma transaction');
    }
    return ctx.tx;
  }

  async create(
    accountId: number,
    tokenHash: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.prisma.refreshSession.create({
      data: { accountId, tokenHash, expiresAt },
    });
  }

  async rotate(
    currentHash: string,
    nextHash: string,
    nextExpiresAt: Date,
    ctx: ITransactionContext,
  ): Promise<number | undefined> {
    const tx = this.client(ctx);
    const current = await tx.refreshSession.findUnique({
      where: { tokenHash: currentHash },
    });
    if (!current) return undefined;

    // Atomic compare-and-swap trong DB: chỉ thu hồi được 1 lần duy nhất
    const result = await tx.refreshSession.updateMany({
      where: {
        id: current.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      data: { revokedAt: new Date() },
    });
    if (result.count !== 1) return undefined;

    await tx.refreshSession.create({
      data: {
        accountId: current.accountId,
        tokenHash: nextHash,
        expiresAt: nextExpiresAt,
      },
    });
    return current.accountId;
  }
}
```

```typescript
// server/attendance/src/common/unit-of-work/prisma-unit-of-work.ts
import { Injectable } from '@nestjs/common';
import { PrismaService } from '#prisma/prisma.service';
import type {
  IUnitOfWork,
  ITransactionContext,
} from './unit-of-work.interface';
import { PrismaTransactionContext } from './prisma-transaction-context';

@Injectable()
export class PrismaUnitOfWork implements IUnitOfWork {
  constructor(private readonly prisma: PrismaService) {}

  async runInTransaction<T>(
    work: (ctx: ITransactionContext) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction((tx) =>
      work(new PrismaTransactionContext(tx)),
    );
  }
}
```

#### 4. Controllers, Strategies & Guards (`user-auth.controller.ts`, `admin-auth.controller.ts`, `jwt.strategy.ts`, `local.strategy.ts`, `roles.guard.ts`)

```typescript
// server/attendance/src/auth/controllers/user-auth.controller.ts
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';

import { AuthErrorCode, type LoginResponse } from '@gps-attendance/shared';

import { AuthService } from '../auth.service';
import { CurrentUser } from '../decorators/current-user.decorator';
import { LocalAuthGuard } from '../guards/local-auth.guard';
import type { AuthenticatedUser } from '../types/authenticated-user.type';
import { LoginDto } from '../dto/login.dto';
import { RefreshTokenDto } from '../dto/refresh-token.dto';

@ApiTags('user-auth')
@Controller('v0/user/auth')
export class UserAuthController {
  constructor(private readonly authService: AuthService) {}

  @ApiOperation({
    summary: 'User đăng nhập, trả về access token và refresh token',
  })
  @Post('login')
  @UseGuards(LocalAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: LoginDto })
  async login(@CurrentUser() user: AuthenticatedUser): Promise<LoginResponse> {
    if (user.role !== 'participant') {
      throw new UnauthorizedException({
        code: AuthErrorCode.ROLE_NOT_ALLOWED,
        message: 'Tài khoản không được phép đăng nhập bằng user endpoint',
      });
    }

    return this.authService.login(user);
  }

  @ApiOperation({ summary: 'Đổi refresh token lấy cặp token mới' })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: RefreshTokenDto })
  refresh(@Body() request: RefreshTokenDto): Promise<LoginResponse> {
    return this.authService.refresh(request.refreshToken);
  }
}
```

```typescript
// server/attendance/src/auth/controllers/admin-auth.controller.ts
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiTags } from '@nestjs/swagger';

import type { LoginResponse } from '@gps-attendance/shared';

import { AuthService } from '../auth.service';
import { CurrentUser } from '../decorators/current-user.decorator';
import { LocalAuthGuard } from '../guards/local-auth.guard';
import type { AuthenticatedUser } from '../types/authenticated-user.type';
import { LoginDto } from '../dto/login.dto';
import { RefreshTokenDto } from '../dto/refresh-token.dto';

@ApiTags('admin-auth')
@Controller('v0/admin/auth')
export class AdminAuthController {
  constructor(private readonly authService: AuthService) {}

  @ApiOperation({
    summary: 'Admin hoặc organizer đăng nhập, trả về access và refresh token',
  })
  @Post('login')
  @UseGuards(LocalAuthGuard)
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: LoginDto })
  async login(@CurrentUser() user: AuthenticatedUser): Promise<LoginResponse> {
    if (user.role !== 'admin' && user.role !== 'organizer') {
      throw new UnauthorizedException({
        code: 'AUTH_ROLE_NOT_ALLOWED',
        message: 'Tài khoản không được phép đăng nhập bằng admin endpoint',
      });
    }

    return this.authService.login(user);
  }

  @ApiOperation({ summary: 'Làm mới phiên đăng nhập admin hoặc organizer' })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiBody({ type: RefreshTokenDto })
  refresh(@Body() request: RefreshTokenDto): Promise<LoginResponse> {
    return this.authService.refresh(request.refreshToken, [
      'admin',
      'organizer',
    ]);
  }
}
```

```typescript
// server/attendance/src/auth/strategies/jwt.strategy.ts
import { ConfigService } from '@nestjs/config';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthenticatedUser } from '../types/authenticated-user.type';
import { Role, ROLES } from '@gps-attendance/shared';

export interface JwtPayload {
  sub: number;
  username: string;
  role: Role;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(configService: ConfigService) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    if (!ROLES.includes(payload.role)) {
      throw new UnauthorizedException();
    }

    return {
      userId: payload.sub,
      username: payload.username,
      role: payload.role,
    };
  }
}
```

```typescript
// server/attendance/src/auth/strategies/local.strategy.ts
import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-local';

import { AuthService } from './../auth.service';
import { AuthenticatedUser } from '../types/authenticated-user.type';

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly authService: AuthService) {
    super({
      usernameField: 'username',
      passwordField: 'password',
    });
  }

  async validate(
    username: string,
    password: string,
  ): Promise<AuthenticatedUser> {
    return this.authService.validateUser(username, password);
  }
}
```

```typescript
// server/attendance/src/auth/guards/roles.guard.ts
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role, AuthErrorCode } from '@gps-attendance/shared';

import { ROLES_KEY } from '../decorators/roles.decorator';
import type { AuthenticatedUser } from '../types/authenticated-user.type';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles) {
      return true;
    }

    const request = context.switchToHttp().getRequest<{
      user?: AuthenticatedUser;
    }>();

    const user = request.user;

    if (!user) {
      return false;
    }

    if (!requiredRoles.includes(user.role)) {
      throw new ForbiddenException({
        code: AuthErrorCode.ROLE_NOT_ALLOWED,
        message: 'Tài khoản không có quyền thực hiện thao tác này',
      });
    }

    return true;
  }
}
```

### (d) Các lưu ý ràng buộc / rủi ro khi tách sang hệ thống khác

- **Chưa có endpoint `/logout` & thu hồi `RefreshSession`:** Cả `UserAuthController` và `AdminAuthController` hiện mới có `login` và `refresh`. Khi sang hệ thống đích, cần bổ sung endpoint `POST /logout` để đặt `revokedAt = now()` trên DB và job dọn `refresh_sessions` hết hạn.
- **Nhiều controller phụ trợ trong repo gốc đang thiếu Guard:** Không copy nguyên trạng các controller chưa gắn `JwtAuthGuard`/`RolesGuard` ở repo gốc gồm `UnitController` (`/units`), `UserController` (`GET /v0/users`, `GET /v0/users/:id`, `POST /v0/users/test-filter`), `AccountController.findById` (`GET /v0/accounts/:id`), cũng như `GET /v0/attendance-sessions` và `POST /v0/attendance/check-in` (mới gắn `JwtAuthGuard`, chưa có `RolesGuard`).
- **Rate-limit brute force login/refresh:** Repo hiện chưa có rate limit trên `/login` và `/refresh`; nên gắn `@nestjs/throttler` hoặc Redis sliding window trước khi đưa ra public.
- **Lưu ý `AdminAuthController` dùng chuỗi `'AUTH_ROLE_NOT_ALLOWED'` thay vì `AuthErrorCode.ROLE_NOT_ALLOWED`**, và `User.id` vs `Account.id` luôn phải phân biệt rõ khi viết service mới (`JwtPayload.sub` là `User.id`).

---

## 3. Bộ lọc Người tham gia linh hoạt (`UserFilterCriteria` & `UnitForest`)

### (a) Mục đích & Nguyên lý hoạt động

Thay vì ép giảng viên chọn thủ công từng sinh viên khi tạo phiên, hệ thống cho phép mô tả tập người tham gia qua biểu thức tổ hợp `UserFilterCriteria` gồm 3 chiều: `unitFilter` (theo cây tổ chức), `tagFilter` (theo nhãn riêng của người tạo phiên), và `codeFilter` (theo mã SV/GV cụ thể):

1. **Nguyên lý tập hợp (`UserFilterService.resolveUserIds`):**
   - Tất cả tập `include` của `unitFilter`, `tagFilter`, `codeFilter` được **hợp (`UNION`)** lại vào một `Set<number>`.
   - Tất cả tập `exclude` của cả 3 bộ lọc được **trừ (`DIFFERENCE`) sau cùng**, đảm bảo điều kiện loại trừ luôn có độ ưu tiên cao nhất (ví dụ: chọn cả Khoa CNTT nhưng trừ Lớp K20-A hoặc trừ 1 sinh viên cụ thể).
2. **Bảo mật quyền sở hữu Tag (`assertTagsOwnedBy`):**
   - Trước khi cho phép tạo/sửa phiên, service kiểm tra toàn bộ `tagFilter.include` và `tagFilter.exclude` xem có thuộc `ownerId = createdBy` không. Nếu có tag của người khác hoặc không tồn tại, trả chung một lỗi `INVALID_TAG` để tránh rò rỉ ID tag của giảng viên khác.
3. **Cấu trúc cây đa gốc `UnitForest` (`UnitTree`, `UnitNode`):**
   - Dựng cây trên bộ nhớ từ danh sách phẳng `Unit[]` với chỉ mục `Map<number, UnitNode>` cho phép tra cứu node theo ID trong **$O(1)$**.
   - Hỗ trợ `isAncestorOf`, `getLeafIds`, `getAncestorPath`, `countDescendants`, và chống tạo chu trình (`assertNoCycle`) khi cập nhật `parentId`.

### (b) Danh sách file & Dependencies cần cài đặt

- **Danh sách file nguồn:**
  - `packages/shared/src/types/users/user-filter.types.ts`
  - `packages/shared/src/types/users/user-filter.validator.ts`
  - `server/attendance/src/users/dto/user-filter.dto.ts`
  - `server/attendance/src/users/user-filter.service.ts`
  - `server/attendance/src/units/unit.model.ts`
  - `server/attendance/src/units/unit-tree.model.ts`
  - `server/attendance/src/units/units.service.ts`
- **Dependencies:**
  - `@gps-attendance/shared`: TypeScript thuần (`5.9.3`), không phụ thuộc thư viện ngoài.
  - `server/attendance`: `class-validator` (`^0.15.1`), `class-transformer` (`^0.5.1`), `@nestjs/common` (`^11.0.1`).

### (c) Mã nguồn chi tiết kèm chú thích các tham số cấu hình

#### 1. Shared Type & Validator (`packages/shared/src/types/users/`)

```typescript
// packages/shared/src/types/users/user-filter.types.ts
export interface UnitFilterStep {
  /** Chọn Unit và tự kéo theo toàn bộ Unit con. */
  include: number[];

  /** Loại bỏ Unit con và toàn bộ subtree của chúng. */
  exclude: number[];
}

export interface TagFilterStep {
  /** Cộng thêm user có các tag này vào tập kết quả. */
  include: number[];

  /** Loại bỏ user có các tag này khỏi tập kết quả. */
  exclude: number[];
}

export interface CodeFilterStep {
  /** Cộng thêm user có các code này vào tập kết quả. */
  include?: string[];

  /** Loại bỏ user có các code này khỏi tập kết quả. */
  exclude?: string[];
}

/**
 * Tiêu chí lọc user.
 * Include của các filter được UNION.
 * Exclude luôn được áp dụng sau cùng.
 */
export type UserFilterCriteria = {
  unitFilter?: UnitFilterStep;
  tagFilter?: TagFilterStep;
  codeFilter?: CodeFilterStep;
};
```

```typescript
// packages/shared/src/types/users/user-filter.validator.ts
import type { UserFilterCriteria } from './user-filter.types';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isIdList = (v: unknown): v is number[] =>
  Array.isArray(v) && v.every((x) => Number.isInteger(x) && x > 0);

const isCodeList = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.every((x) => typeof x === 'string' && x.trim().length > 0);

const size = (v: unknown): number => (Array.isArray(v) ? v.length : 0);

export function isValidUserFilterCriteria(
  input: unknown,
): input is UserFilterCriteria {
  if (!isObject(input)) return false;

  const { unitFilter, tagFilter, codeFilter } = input;
  let hasCondition = false;

  for (const step of [unitFilter, tagFilter]) {
    if (step === undefined) continue;
    if (!isObject(step) || !isIdList(step.include) || !isIdList(step.exclude)) {
      return false;
    }
    if (size(step.include) + size(step.exclude) > 0) hasCondition = true;
  }

  if (codeFilter !== undefined) {
    if (!isObject(codeFilter)) return false;

    for (const list of [codeFilter.include, codeFilter.exclude]) {
      if (list !== undefined && !isCodeList(list)) return false;
    }
    if (size(codeFilter.include) + size(codeFilter.exclude) > 0) {
      hasCondition = true;
    }
  }

  return hasCondition;
}
```

#### 2. Backend DTO & `UserFilterService` (`server/attendance/src/users/`)

```typescript
// server/attendance/src/users/dto/user-filter.dto.ts
import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';

export class UnitFilterStepDto {
  @IsArray()
  @IsInt({ each: true })
  include!: number[];

  @IsArray()
  @IsInt({ each: true })
  exclude!: number[];
}

export class TagFilterStepDto {
  @IsArray()
  @IsInt({ each: true })
  include!: number[];

  @IsArray()
  @IsInt({ each: true })
  exclude!: number[];
}

export class CodeFilterStepDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  include?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  exclude?: string[];
}

export class UserFilterDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => UnitFilterStepDto)
  unitFilter?: UnitFilterStepDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => TagFilterStepDto)
  tagFilter?: TagFilterStepDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => CodeFilterStepDto)
  codeFilter?: CodeFilterStepDto;
}
```

```typescript
// server/attendance/src/users/user-filter.service.ts
import { BadRequestException, Injectable } from '@nestjs/common';
import { AttendanceSessionErrorCode, type UserFilterCriteria } from '@gps-attendance/shared';

import { UsersService } from './users.service';
import { TagService } from '../tags/tag.service';
import { UnitService } from '#units/units.service';

@Injectable()
export class UserFilterService {
  constructor(
    private readonly usersService: UsersService,
    private readonly tagService: TagService,
    private readonly unitService: UnitService,
  ) {}

  async assertTagsOwnedBy(
    criteria: UserFilterCriteria,
    ownerId: number,
  ): Promise<void> {
    const tagIds = [
      ...new Set([
        ...(criteria.tagFilter?.include ?? []),
        ...(criteria.tagFilter?.exclude ?? []),
      ]),
    ];

    if (tagIds.length === 0) {
      return;
    }

    const ownedTags = await this.tagService.findByOwner(ownerId);
    const ownedIds = new Set(ownedTags.map((tag) => tag.id));

    if (!tagIds.every((id) => ownedIds.has(id))) {
      throw new BadRequestException({
        code: AttendanceSessionErrorCode.INVALID_TAG,
        message: 'Tag không hợp lệ',
      });
    }
  }

  async resolveUserIds(criteria: UserFilterCriteria): Promise<number[]> {
    const result = new Set<number>();

    // Include: Unit
    if (criteria.unitFilter) {
      const unitIds = await this.resolveUnitFilter(criteria.unitFilter);
      const users = await this.usersService.findByUnitIds(unitIds);

      users.forEach((user) => result.add(user.id));
    }

    // Include: Tag
    if (criteria.tagFilter?.include.length) {
      const userIds = await this.resolveTags(criteria.tagFilter.include);

      userIds.forEach((id) => result.add(id));
    }

    // Include: Code
    if (criteria.codeFilter?.include?.length) {
      const userIds = await this.resolveCodes(criteria.codeFilter.include);

      userIds.forEach((id) => result.add(id));
    }

    // Exclude: Unit
    if (criteria.unitFilter?.exclude.length) {
      const unitIds = await this.resolveUnitLeafIds(
        criteria.unitFilter.exclude,
      );

      const users = await this.usersService.findByUnitIds(unitIds);

      users.forEach((user) => result.delete(user.id));
    }

    // Exclude: Tag
    if (criteria.tagFilter?.exclude.length) {
      const userIds = await this.resolveTags(criteria.tagFilter.exclude);

      userIds.forEach((id) => result.delete(id));
    }

    // Exclude: Code
    if (criteria.codeFilter?.exclude?.length) {
      const userIds = await this.resolveCodes(criteria.codeFilter.exclude);

      userIds.forEach((id) => result.delete(id));
    }

    return Array.from(result);
  }

  private async resolveTags(tagIds: number[]): Promise<number[]> {
    const userIdsPerTag = await Promise.all(
      tagIds.map((tagId) => this.tagService.findUserIdsByTag(tagId)),
    );

    return userIdsPerTag.flat();
  }

  private async resolveCodes(codes: string[]): Promise<number[]> {
    const users = await Promise.all(
      codes.map((code) => this.usersService.findByCode(code)),
    );

    return users
      .filter((user): user is NonNullable<typeof user> => user != null)
      .map((user) => user.id);
  }

  private async resolveUnitFilter(
    unitFilter: NonNullable<UserFilterCriteria['unitFilter']>,
  ): Promise<number[]> {
    const includedLeafIds = new Set(
      await this.resolveUnitLeafIds(unitFilter.include),
    );

    const excludedLeafIds = await this.resolveUnitLeafIds(unitFilter.exclude);

    excludedLeafIds.forEach((id) => includedLeafIds.delete(id));

    return Array.from(includedLeafIds);
  }

  private async resolveUnitLeafIds(unitIds: number[]): Promise<number[]> {
    if (!unitIds.length) {
      return [];
    }

    const forest = await this.unitService.getForest();
    const leafIds = new Set<number>();

    for (const unitId of unitIds) {
      const node = forest.find(unitId);

      if (!node) {
        continue;
      }

      node.getLeafIds().forEach((id) => leafIds.add(id));
    }

    return Array.from(leafIds);
  }
}
```

#### 3. Mô hình cây `UnitForest` & `UnitService` (`server/attendance/src/units/`)

```typescript
// server/attendance/src/units/unit.model.ts
export interface Unit {
  id: number;
  name: string;
  parentId: number | null;
  level: number;
}

export interface CreateUnitInput {
  name: string;
  parentId?: number | null;
}

export interface UpdateUnitInput {
  name?: string;
  parentId?: number | null;
}

export interface AssignUsersInput {
  userIds: number[];
}
```

```typescript
// server/attendance/src/units/unit-tree.model.ts
import { Unit } from './unit.model';

export class UnitNode implements Unit {
  id: number;
  name: string;
  parentId: number | null;
  level: number;
  children: UnitNode[] = [];
  parent: UnitNode | null = null;

  constructor(unit: Unit) {
    this.id = unit.id;
    this.name = unit.name;
    this.parentId = unit.parentId;
    this.level = unit.level;
  }

  addChild(child: UnitNode): void {
    child.parent = this;
    this.children.push(child);
  }

  isLeaf(): boolean {
    return this.children.length === 0;
  }

  find(id: number): UnitNode | null {
    if (this.id === id) return this;
    for (const child of this.children) {
      const found = child.find(id);
      if (found) return found;
    }
    return null;
  }

  getLeafIds(excludeId?: number): number[] {
    if (excludeId !== undefined && this.id === excludeId) return [];
    if (this.isLeaf()) return [this.id];
    return this.children.flatMap((child) => child.getLeafIds(excludeId));
  }

  isAncestorOf(node: UnitNode): boolean {
    let current = node.parent;
    while (current) {
      if (current.id === this.id) return true;
      current = current.parent;
    }
    return false;
  }

  getAncestorPath(): UnitNode[] {
    const path: UnitNode[] = [this];
    let current = this.parent;
    while (current) {
      path.unshift(current);
      current = current.parent;
    }
    return path;
  }

  countDescendants(): number {
    return 1 + this.children.reduce((sum, c) => sum + c.countDescendants(), 0);
  }
}

export class UnitTree {
  readonly root: UnitNode;
  private nodeMap = new Map<number, UnitNode>();

  constructor(root: UnitNode) {
    this.root = root;
    this.indexNode(root);
  }

  private indexNode(node: UnitNode): void {
    this.nodeMap.set(node.id, node);
    node.children.forEach((child) => this.indexNode(child));
  }

  find(id: number): UnitNode | null {
    return this.nodeMap.get(id) ?? null;
  }

  get size(): number {
    return this.nodeMap.size;
  }
}

export class UnitForest {
  trees: UnitTree[] = [];
  private nodeMap = new Map<number, UnitNode>();

  constructor(units: Unit[]) {
    const rawNodeMap = new Map<number, UnitNode>();
    units.forEach((u) => rawNodeMap.set(u.id, new UnitNode(u)));

    const roots: UnitNode[] = [];
    units.forEach((u) => {
      const node = rawNodeMap.get(u.id)!;
      if (u.parentId === null) {
        roots.push(node);
      } else {
        const parent = rawNodeMap.get(u.parentId);
        if (!parent) {
          throw new Error(
            `Đơn vị id=${u.id} tham chiếu tới parentId=${u.parentId} không tồn tại`,
          );
        }
        parent.addChild(node);
      }
    });

    this.trees = roots.map((root) => new UnitTree(root));
    rawNodeMap.forEach((node, id) => this.nodeMap.set(id, node));
  }

  find(id: number): UnitNode | null {
    return this.nodeMap.get(id) ?? null;
  }

  get treeCount(): number {
    return this.trees.length;
  }

  get size(): number {
    return this.nodeMap.size;
  }
}
```

```typescript
// server/attendance/src/units/units.service.ts
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UnitErrorCode } from '@gps-attendance/shared';

import IUnitRepository from './unit.repository';
import { CreateUnitInput, Unit, UpdateUnitInput } from './unit.model';
import { UNIT_REPOSITORY } from './unit.repository.token';
import { UnitForest } from './unit-tree.model';

@Injectable()
export class UnitService {
  constructor(
    @Inject(UNIT_REPOSITORY)
    private readonly unitRepository: IUnitRepository,
  ) {}

  findById(id: number): Promise<Unit | null> {
    return this.unitRepository.findById(id);
  }

  findByIds(ids: number[]): Promise<Unit[]> {
    return this.unitRepository.findByIds(ids);
  }

  findAll(): Promise<Unit[]> {
    return this.unitRepository.findAll();
  }

  async getForest(): Promise<UnitForest> {
    const units = await this.findAll();
    return new UnitForest(units);
  }

  async create(input: CreateUnitInput): Promise<Unit> {
    let parentId: number | null = null;
    let level = 0;

    if (input.parentId !== undefined && input.parentId !== null) {
      const parent = await this.unitRepository.findById(input.parentId);

      if (!parent) {
        throw new NotFoundException({
          code: UnitErrorCode.PARENT_NOT_FOUND,
          message: 'Parent unit not found',
        });
      }

      parentId = parent.id;
      level = parent.level + 1;
    }

    return this.unitRepository.create({
      name: input.name,
      parentId,
      level,
    });
  }

  async update(id: number, input: UpdateUnitInput): Promise<Unit> {
    const unit = await this.unitRepository.findById(id);

    if (!unit) {
      throw new NotFoundException({
        code: UnitErrorCode.NOT_FOUND,
        message: 'Unit not found',
      });
    }

    let level = unit.level;

    if (input.parentId !== undefined) {
      if (input.parentId === null) {
        level = 0;
      } else {
        if (input.parentId === id) {
          throw new BadRequestException({
            code: UnitErrorCode.SELF_REFERENCE,
            message: 'Unit cannot be its own parent',
          });
        }

        const parent = await this.unitRepository.findById(input.parentId);

        if (!parent) {
          throw new NotFoundException({
            code: UnitErrorCode.PARENT_NOT_FOUND,
            message: 'Parent unit not found',
          });
        }

        await this.assertNoCycle(id, input.parentId);

        // TODO: Khi hỗ trợ move subtree, cần cập nhật level của descendants.
        level = parent.level + 1;
      }
    }

    return this.unitRepository.update(id, {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.parentId !== undefined && { parentId: input.parentId }),
      level,
    });
  }

  private async assertNoCycle(
    movingId: number,
    candidateParentId: number,
  ): Promise<void> {
    let currentId: number | null = candidateParentId;
    const visited = new Set<number>();

    while (currentId !== null) {
      if (currentId === movingId) {
        throw new BadRequestException({
          code: UnitErrorCode.CYCLE_DETECTED,
          message: 'Cannot move a unit under one of its own descendants',
        });
      }

      if (visited.has(currentId)) {
        throw new ConflictException({
          code: UnitErrorCode.HIERARCHY_CORRUPTED,
          message: 'Existing unit hierarchy contains a cycle',
        });
      }

      visited.add(currentId);

      const current = await this.unitRepository.findById(currentId);
      currentId = current?.parentId ?? null;
    }
  }
}
```

### (d) Các lưu ý ràng buộc / rủi ro khi tách sang hệ thống khác

- **Giới hạn `getLeafIds()` khi user gắn trực tiếp vào Unit cha:** `UserFilterService.resolveUnitLeafIds` gọi `node.getLeafIds()`, tức chỉ lấy **các node lá** của nhánh unit. Nếu hệ thống đích cho phép gắn `User.unitId` trực tiếp vào unit cấp trung gian (ví dụ Khoa hoặc Bộ môn có con), những user đó sẽ bị bỏ sót trừ khi sửa `getLeafIds` thành `getSubtreeIds` (lấy toàn bộ nhánh).
- **`UnitService.update()` chưa cập nhật `level` của cây con:** Dòng `TODO` ở `units.service.ts` chỉ cập nhật `level` của chính unit đang di chuyển, chưa cập nhật đệ quy `level` cho các node con cháu.
- **Lỗ hổng Guard ở `UnitController` & `UserController`:** Trong repo gốc, `POST/PATCH /units` và `POST /v0/users/test-filter` chưa gắn `JwtAuthGuard`/`RolesGuard`; khi mang sang hệ thống đích bắt buộc phải bổ sung guard.
- **Lưu `criteria` trên Redis trước khi init roster:** `AttendanceSessionsService.create()` lưu `participantCriteria` vào Redis (`attendance:session:{id}:criteria`) chứ chưa lưu xuống PostgreSQL; nếu Redis mất dữ liệu trước lúc `openAt - 5 phút`, job khởi tạo roster sẽ báo lỗi thiếu criteria.

---
## 4. Admin Dashboard — Bản đồ số Leaflet & Khóa trường thông minh

### (a) Mục đích & Nguyên lý hoạt động

1. **Bản đồ số Leaflet kéo thả tâm & bán kính mượt không giật (`SessionLocationMap` / `SessionLocationPickerModal`):**
   - Dùng `L.divIcon` vẽ marker bằng HTML/CSS thuần thay vì icon PNG mặc định của Leaflet (vốn dễ vỡ đường dẫn ảnh khi bundle qua Vite).
   - **Tách state kéo (`drag`) khỏi form (`dragend`) / ref cho `RadiusHandleMarker`:** Trong `SessionLocationPickerModal`, `RadiusHandleMarker` giữ `isDraggingRef` để React không ghi đè thuộc tính `position` trong lúc người dùng đang kéo, tránh hiện tượng marker bị giật ngược lại vị trí cũ. Giá trị bán kính được `snapRadius` về bội số của `RADIUS_STEP = 10 m` khi nhả chuột, kết hợp `ResizeObserver` (`MapInvalidator`) gọi `map.invalidateSize()` khi mở modal.
2. **Khóa trường thông minh theo vòng đời phiên (`SessionEditPage` & `buildUpdateSessionRequest`):**
   - Nếu phiên là `closed` hoặc `cancelled`: chặn chỉnh sửa toàn màn hình.
   - Nếu phiên là `open`: khóa (`disabled`) `title`, `openDate`, `openTime`, ẩn toàn bộ khối chỉnh vị trí GPS/bản đồ, và hàm `buildUpdateSessionRequest` **tuyệt đối chỉ đóng gói `closeAt`** nếu trường đóng bị sửa (`dirtyFields`), không bao giờ gửi lại các field bị khóa.
3. **Chống Race Condition không phụ thuộc thư viện ngoài (`createLoadTracker`, `createRequestScope`):**
   - `createLoadTracker` (`useAttendanceSessions`) gán số thứ tự tăng dần cho mỗi lần `reload()`. Khi người dùng đổi bộ lọc organizer nhanh, response cũ về sau bị `tracker.isActive(requestId)` từ chối.
   - `createRequestScope` (`useTagAssignment`) gắn cặp `{ key, sequence }` theo `tag.id`; khi đổi tag hoặc đóng panel, `scope.invalidate()` hủy quyền ghi state của mọi request đang bay.
4. **HTTP Client tích hợp `getCache` & Single-flight Token Refresh (`get-cache.ts`, `http.ts`):**
   - `createGetCache` dedupe luôn các request `GET` giống nhau đang bay (*in-flight promise*), lưu cache ngắn hạn theo TTL (`10_000 ms` cho `/v0/attendance-sessions` & `/v0/attendance/sessions/`, `60_000 ms` cho các endpoint khác), cô lập theo token scope (`setScope`) và xóa sạch cache kèm tăng `generation` mỗi khi có mutation (`POST/PUT/PATCH/DELETE`) để request cũ không ghi ngược vào cache sau logout/mutation.

### (b) Danh sách file & Dependencies cần cài đặt

- **Danh sách file nguồn:**
  - `client/admin-dashboard/package.json`
  - `client/admin-dashboard/src/utils/attendance-sessions/session-form.ts`
  - `client/admin-dashboard/src/components/sessions/SessionLocationMap.tsx`
  - `client/admin-dashboard/src/components/sessions/SessionLocationPickerModal.tsx`
  - `client/admin-dashboard/src/components/sessions/SessionLocationFields.tsx`
  - `client/admin-dashboard/src/components/sessions/SessionFormLocationCard.tsx`
  - `client/admin-dashboard/src/pages/SessionCreatePage.tsx`
  - `client/admin-dashboard/src/pages/SessionEditPage.tsx`
  - `client/admin-dashboard/src/utils/attendance-sessions/session-filter.ts` (`createLoadTracker`)
  - `client/admin-dashboard/src/hooks/useAttendanceSessions.ts`
  - `client/admin-dashboard/src/utils/request-scope.ts` (`createRequestScope`)
  - `client/admin-dashboard/src/hooks/useTagAssignment.ts`
  - `client/admin-dashboard/src/api/get-cache.ts`
  - `client/admin-dashboard/src/api/http.ts`
- **Dependencies (`client/admin-dashboard/package.json`):**
  - Core & Routing: `react` (`19.1.0`), `react-dom` (`19.1.0`), `react-router-dom` (`^7.18.2`), `react-hook-form` (`^7.86.0`)
  - Bản đồ: `leaflet` (`^1.9.4`), `react-leaflet` (`^5.0.0`), `@types/leaflet` (`^1.9.22`)
  - UI & Tiện ích: `react-icons` (`^5.7.0`), `react-toastify` (`^11.1.0`), `@gps-attendance/shared` (`workspace:*`), `tailwindcss` (`^4.3.3`), `@tailwindcss/vite` (`^4.3.3`), `vite` (`^8.2.0`)
  - *(Ghi chú: `package.json` có khai báo thêm `axios` `^1.19.0` và `xlsx` `^0.18.5`, nhưng tầng `api/http.ts` thực tế dùng `@gps-attendance/shared` `FetchHttpClient`, còn `xlsx` chưa được sử dụng trong UI).*

### (c) Mã nguồn chi tiết kèm chú thích các tham số cấu hình

#### 1. Logic thuần & Ràng buộc form (`client/admin-dashboard/src/utils/attendance-sessions/session-form.ts`)

```typescript
// client/admin-dashboard/src/utils/attendance-sessions/session-form.ts
import type {
  CreateAttendanceSessionRequest,
  SessionStatus,
  UpdateAttendanceSessionRequest,
} from '@gps-attendance/shared';

import type { TranslationKey } from '../../i18n/translation-keys';

export type SessionFormValues = {
  title: string;
  latitude: number;
  longitude: number;
  radius: number;
  openDate: string;
  openTime: string;
  closeDate: string;
  closeTime: string;

  unitInclude: number[];
  unitExclude: number[];
  tagInclude: number[];
  tagExclude: number[];
  codeIncludeText: string;
  codeExcludeText: string;
};

export type SessionFormField =
  | 'title'
  | 'latitude'
  | 'longitude'
  | 'radius'
  | 'closeTime'
  | 'codeIncludeText';

export const SESSION_FORM_FIELDS: readonly SessionFormField[] = [
  'title',
  'latitude',
  'longitude',
  'radius',
  'closeTime',
  'codeIncludeText',
];

export type SessionFormErrors = Partial<
  Record<SessionFormField, TranslationKey>
>;

export const toLocalDateTimeInput = (date: Date): string => {
  const pad = (value: number) => value.toString().padStart(2, '0');

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const createDefaultSessionFormValues = (
  now: Date = new Date(),
): SessionFormValues => {
  const closeAt = new Date(now.getTime() + 2 * 60 * 60 * 1000); // Mặc định mở ngay, đóng sau 2 giờ
  const [openDate, openTime] = toLocalDateTimeInput(now).split('T');
  const [closeDate, closeTime] = toLocalDateTimeInput(closeAt).split('T');

  return {
    title: '',
    latitude: Number.NaN,
    longitude: Number.NaN,
    radius: 50, // Bán kính mặc định: 50 m
    openDate: openDate ?? '',
    openTime: openTime ?? '',
    closeDate: closeDate ?? '',
    closeTime: closeTime ?? '',
    unitInclude: [],
    unitExclude: [],
    tagInclude: [],
    tagExclude: [],
    codeIncludeText: '',
    codeExcludeText: '',
  };
};

export const parseParticipantCodes = (raw: string): string[] => {
  const seen = new Set<string>();

  for (const part of raw.split(/[,;\s]+/)) {
    const code = part.trim();
    if (code) seen.add(code);
  }

  return Array.from(seen);
};

export const combineLocalDateTime = (date: string, time: string): string =>
  date && time ? `${date}T${time}` : '';

export const isCloseAfterOpen = (openAt: string, closeAt: string): boolean => {
  const open = Date.parse(openAt);
  const close = Date.parse(closeAt);

  return Number.isFinite(open) && Number.isFinite(close) && close > open;
};

const validateRange = (
  value: number,
  min: number,
  max: number,
  requiredKey: TranslationKey,
  invalidKey: TranslationKey,
): TranslationKey | undefined => {
  if (!Number.isFinite(value)) return requiredKey;
  if (value < min || value > max) return invalidKey;

  return undefined;
};

export const validateSessionForm = (
  values: SessionFormValues,
): SessionFormErrors => {
  const errors: SessionFormErrors = {};

  if (values.title.trim().length === 0) {
    errors.title = 'sessions.form.titleRequired';
  }

  const latitudeError = validateRange(
    values.latitude,
    LATITUDE_MIN,
    LATITUDE_MAX,
    'sessions.form.latitudeRequired',
    'sessions.form.latitudeInvalid',
  );

  if (latitudeError) errors.latitude = latitudeError;

  const longitudeError = validateRange(
    values.longitude,
    LONGITUDE_MIN,
    LONGITUDE_MAX,
    'sessions.form.longitudeRequired',
    'sessions.form.longitudeInvalid',
  );

  if (longitudeError) errors.longitude = longitudeError;

  const radiusError = validateRange(
    values.radius,
    RADIUS_MIN,
    Number.MAX_SAFE_INTEGER,
    'sessions.form.radiusRequired',
    'sessions.form.radiusInvalid',
  );

  if (radiusError) errors.radius = radiusError;

  const openAt = combineLocalDateTime(values.openDate, values.openTime);
  const closeAt = combineLocalDateTime(values.closeDate, values.closeTime);

  if (!openAt) {
    errors.closeTime = 'sessions.form.openTimeRequired';
  } else if (!closeAt) {
    errors.closeTime = 'sessions.form.closeTimeRequired';
  } else if (!isCloseAfterOpen(openAt, closeAt)) {
    errors.closeTime = 'sessions.form.timeRangeInvalid';
  }

  if (
    parseParticipantCodes(values.codeIncludeText).length === 0 &&
    parseParticipantCodes(values.codeExcludeText).length === 0 &&
    values.unitInclude.length === 0 &&
    values.unitExclude.length === 0 &&
    values.tagInclude.length === 0 &&
    values.tagExclude.length === 0
  ) {
    errors.codeIncludeText = 'sessions.form.participantCodesRequired';
  }

  return errors;
};

export const buildCreateSessionRequest = (
  values: SessionFormValues,
): CreateAttendanceSessionRequest => {
  const includeCodes = parseParticipantCodes(values.codeIncludeText);
  const excludeCodes = parseParticipantCodes(values.codeExcludeText);

  return {
    title: values.title.trim(),
    latitude: values.latitude,
    longitude: values.longitude,
    radius: values.radius,
    openAt: combineLocalDateTime(values.openDate, values.openTime),
    closeAt: combineLocalDateTime(values.closeDate, values.closeTime),
    participantCriteria: {
      ...(values.unitInclude.length > 0 || values.unitExclude.length > 0
        ? {
            unitFilter: {
              include: values.unitInclude,
              exclude: values.unitExclude,
            },
          }
        : {}),
      ...(values.tagInclude.length > 0 || values.tagExclude.length > 0
        ? {
            tagFilter: {
              include: values.tagInclude,
              exclude: values.tagExclude,
            },
          }
        : {}),
      ...(includeCodes.length > 0 || excludeCodes.length > 0
        ? {
            codeFilter: {
              ...(includeCodes.length > 0 && { include: includeCodes }),
              ...(excludeCodes.length > 0 && { exclude: excludeCodes }),
            },
          }
        : {}),
    },
  };
};

export type SessionEditDirtyFields = Partial<
  Record<
    | 'title'
    | 'latitude'
    | 'longitude'
    | 'radius'
    | 'openDate'
    | 'openTime'
    | 'closeDate'
    | 'closeTime',
    boolean
  >
>;

/** Khóa cứng payload update khi phiên đang `open`: chỉ gửi `closeAt`. */
export const buildUpdateSessionRequest = (
  values: SessionFormValues,
  dirtyFields: SessionEditDirtyFields,
  status: SessionStatus,
): UpdateAttendanceSessionRequest => {
  const request: UpdateAttendanceSessionRequest = {};
  const openAt = combineLocalDateTime(values.openDate, values.openTime);
  const closeAt = combineLocalDateTime(values.closeDate, values.closeTime);

  if (status === 'open') {
    if (dirtyFields.closeDate || dirtyFields.closeTime) {
      request.closeAt = closeAt;
    }
    return request;
  }

  if (dirtyFields.title) request.title = values.title.trim();
  if (dirtyFields.latitude) request.latitude = values.latitude;
  if (dirtyFields.longitude) request.longitude = values.longitude;
  if (dirtyFields.radius) request.radius = values.radius;
  if (dirtyFields.openDate || dirtyFields.openTime) request.openAt = openAt;
  if (dirtyFields.closeDate || dirtyFields.closeTime) request.closeAt = closeAt;

  return request;
};

// Tham số cấu hình giới hạn form (khớp DTO backend):
export const LATITUDE_MIN = -90;
export const LATITUDE_MAX = 90;
export const LONGITUDE_MIN = -180;
export const LONGITUDE_MAX = 180;
export const RADIUS_MIN = 1;
export const RADIUS_STEP = 10; // Bước snap bán kính trên bản đồ/UI (mét)

export const snapRadius = (value: number): number => {
  if (!Number.isFinite(value)) return RADIUS_STEP;
  return Math.max(RADIUS_STEP, Math.round(value / RADIUS_STEP) * RADIUS_STEP);
};

export const resolveGeolocationErrorKey = (
  error: GeolocationPositionError,
): TranslationKey => {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return 'sessions.form.geolocationPermissionDenied';
    case error.POSITION_UNAVAILABLE:
      return 'sessions.form.geolocationUnavailable';
    case error.TIMEOUT:
      return 'sessions.form.geolocationTimeout';
    default:
      return 'sessions.form.geolocationUnavailable';
  }
};
```

#### 2. Bản đồ Leaflet kéo thả tâm/bán kính (`SessionLocationPickerModal.tsx`, `SessionLocationMap.tsx`, `SessionLocationFields.tsx`, `SessionFormLocationCard.tsx`)

```tsx
// client/admin-dashboard/src/components/sessions/SessionLocationPickerModal.tsx
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { MdClose, MdMyLocation } from 'react-icons/md';
import { Circle, MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';

import { useTranslation } from '../../hooks/useTranslation';
import { snapRadius } from '../../utils/attendance-sessions/session-form';

const METERS_PER_DEG_LAT = 111_320;
const metersToLatDelta = (meters: number): number =>
  meters / METERS_PER_DEG_LAT;

const CENTER_ICON = L.divIcon({
  className: '',
  html: '<div style="width:18px;height:18px;border-radius:50%;background:#0ea5e9;border:3px solid white;box-shadow:0 2px 6px rgba(0,0,0,0.35)"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

const RADIUS_HANDLE_ICON = L.divIcon({
  className: '',
  html: '<div style="width:14px;height:14px;border-radius:50%;background:white;border:3px solid #0ea5e9;box-shadow:0 1px 4px rgba(0,0,0,0.3);cursor:grab"></div>',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
});

const MapInvalidator = () => {
  const map = useMap();

  useEffect(() => {
    const initial = window.setTimeout(() => map.invalidateSize(), 50);

    const container = map.getContainer();
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
    });
    observer.observe(container);

    return () => {
      window.clearTimeout(initial);
      observer.disconnect();
    };
  }, [map]);

  return null;
};

const computeDistanceMeters = (
  center: [number, number],
  point: [number, number],
): number => {
  const dLat = point[0] - center[0];
  const dLng = point[1] - center[1];
  return Math.sqrt(
    (dLat * METERS_PER_DEG_LAT) ** 2 +
      (dLng * METERS_PER_DEG_LAT * Math.cos((center[0] * Math.PI) / 180)) ** 2,
  );
};

const RadiusHandleMarker = ({
  center,
  radius,
  onRadiusChange,
}: {
  center: [number, number];
  radius: number;
  onRadiusChange: (next: number) => void;
}) => {
  const markerRef = useRef<L.Marker | null>(null);
  const isDraggingRef = useRef(false);

  const initialPosition: [number, number] = [
    center[0] + metersToLatDelta(radius),
    center[1],
  ];

  useEffect(() => {
    if (isDraggingRef.current) return;
    const m = markerRef.current;
    if (!m) return;
    m.setLatLng([center[0] + metersToLatDelta(radius), center[1]]);
  }, [center, radius]);

  return (
    <Marker
      ref={markerRef}
      position={initialPosition}
      draggable
      icon={RADIUS_HANDLE_ICON}
      eventHandlers={{
        dragstart: () => {
          isDraggingRef.current = true;
        },
        drag: (e) => {
          const latlng = (e.target as L.Marker).getLatLng();
          const meters = computeDistanceMeters(center, [
            latlng.lat,
            latlng.lng,
          ]);
          onRadiusChange(snapRadius(meters));
        },
        dragend: (e) => {
          isDraggingRef.current = false;
          const latlng = (e.target as L.Marker).getLatLng();
          const meters = computeDistanceMeters(center, [
            latlng.lat,
            latlng.lng,
          ]);
          const snapped = snapRadius(meters);
          onRadiusChange(snapped);
          (e.target as L.Marker).setLatLng([
            center[0] + metersToLatDelta(snapped),
            center[1],
          ]);
        },
      }}
    />
  );
};

type Props = {
  initialLatitude: number;
  initialLongitude: number;
  initialRadius: number;
  onCancel: () => void;
  onConfirm: (next: {
    latitude: number;
    longitude: number;
    radius: number;
  }) => void;
};

export const SessionLocationPickerModal = ({
  initialLatitude,
  initialLongitude,
  initialRadius,
  onCancel,
  onConfirm,
}: Props) => {
  const { t } = useTranslation();

  const [center, setCenter] = useState<[number, number]>([
    initialLatitude,
    initialLongitude,
  ]);
  const [radius, setRadius] = useState(snapRadius(initialRadius));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const goToCurrentLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCenter([
          Number(pos.coords.latitude.toFixed(6)),
          Number(pos.coords.longitude.toFixed(6)),
        ]);
      },
      () => {},
      { enableHighAccuracy: true },
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3">
          <h3 className="text-[14px] font-bold text-ink">
            {t('sessions.form.pickLocationTitle')}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            className="rounded p-1 text-muted transition-colors hover:text-ink"
            aria-label={t('sessions.form.close')}
          >
            <MdClose />
          </button>
        </div>

        <div className="relative min-h-0 flex-1">
          <MapContainer
            center={center}
            zoom={16}
            style={{ height: '100%', width: '100%' }}
            scrollWheelZoom
          >
            <TileLayer
              url="https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png"
              attribution="&copy; OpenStreetMap contributors, Tiles style by HOT"
              subdomains={['a', 'b']}
              maxZoom={19}
            />

            <MapInvalidator />

            <Circle
              center={center}
              radius={radius}
              pathOptions={{
                color: '#0ea5e9',
                weight: 2,
                fillColor: '#0ea5e9',
                fillOpacity: 0.15,
              }}
            />

            <Marker
              position={center}
              draggable
              icon={CENTER_ICON}
              eventHandlers={{
                dragend: (e) => {
                  const latlng = (e.target as L.Marker).getLatLng();
                  setCenter([
                    Number(latlng.lat.toFixed(6)),
                    Number(latlng.lng.toFixed(6)),
                  ]);
                },
              }}
            />

            <RadiusHandleMarker
              center={center}
              radius={radius}
              onRadiusChange={setRadius}
            />
          </MapContainer>

          <button
            type="button"
            onClick={goToCurrentLocation}
            className="absolute right-3 top-3 z-[400] flex items-center gap-1.5 rounded-lg border border-line bg-surface/95 px-3 py-2 text-[12px] font-bold text-ink shadow-md backdrop-blur transition-colors hover:border-accent-strong hover:text-accent-strong"
          >
            <MdMyLocation aria-hidden="true" />
            {t('sessions.form.useCurrentLocation')}
          </button>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line px-5 py-3">
          <div className="text-[12px] text-muted">
            <p className="tabular-nums">
              {center[0].toFixed(6)}, {center[1].toFixed(6)}
            </p>
            <p className="font-bold text-ink">{radius} m</p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-line bg-surface px-3.5 py-2 text-[12px] font-bold text-ink transition-colors hover:border-accent-strong hover:text-accent-strong"
            >
              {t('sessions.form.cancel')}
            </button>
            <button
              type="button"
              onClick={() =>
                onConfirm({
                  latitude: center[0],
                  longitude: center[1],
                  radius,
                })
              }
              className="rounded-lg bg-accent-strong px-3.5 py-2 text-[12px] font-bold text-white transition-opacity hover:opacity-90"
            >
              {t('sessions.form.confirmLocation')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
```

```tsx
// client/admin-dashboard/src/components/sessions/SessionLocationMap.tsx
import { useEffect, useState } from 'react';
import L from 'leaflet';
import {
  Circle,
  MapContainer,
  Marker,
  TileLayer,
  useMap,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

import { useTranslation } from '../../hooks/useTranslation';

const DEFAULT_ZOOM = 16;
const METERS_PER_DEGREE_LATITUDE = 111_320;
const MIN_RADIUS = 1;

const CENTER_ICON = L.divIcon({
  className: '',
  html: '<div style="width:18px;height:18px;border-radius:9999px;background:#0284c7;border:3px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.4)"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

const RADIUS_HANDLE_ICON = L.divIcon({
  className: '',
  html: '<div style="width:14px;height:14px;border-radius:9999px;background:#ffffff;border:3px solid #0284c7;box-shadow:0 1px 4px rgba(0,0,0,0.35)"></div>',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
});

const roundCoordinate = (value: number): number => Number(value.toFixed(6));

const toRadiusHandlePosition = (
  latitude: number,
  longitude: number,
  radius: number,
): L.LatLngTuple => {
  const latitudeRadians = (latitude * Math.PI) / 180;
  const metersPerDegreeLongitude =
    METERS_PER_DEGREE_LATITUDE * Math.max(Math.cos(latitudeRadians), 0.01);

  return [latitude, longitude + radius / metersPerDegreeLongitude];
};

const RecenterMap = ({
  latitude,
  longitude,
}: {
  latitude: number;
  longitude: number;
}) => {
  const map = useMap();

  useEffect(() => {
    map.setView([latitude, longitude]);
  }, [map, latitude, longitude]);

  return null;
};

type RadiusHandleProps = {
  latitude: number;
  longitude: number;
  radius: number;
  onPreview: (radius: number) => void;
  onCommit: (radius: number) => void;
};

const RadiusHandle = ({
  latitude,
  longitude,
  radius,
  onPreview,
  onCommit,
}: RadiusHandleProps) => {
  const map = useMap();
  const center = L.latLng(latitude, longitude);

  const readRadius = (marker: L.Marker): number =>
    Math.max(MIN_RADIUS, Math.round(map.distance(center, marker.getLatLng())));

  return (
    <Marker
      position={toRadiusHandlePosition(latitude, longitude, radius)}
      draggable
      icon={RADIUS_HANDLE_ICON}
      eventHandlers={{
        drag: (event) => {
          onPreview(readRadius(event.target as L.Marker));
        },
        dragend: (event) => {
          onCommit(readRadius(event.target as L.Marker));
        },
      }}
    />
  );
};

type SessionLocationMapProps = {
  latitude: number;
  longitude: number;
  radius: number;
  onChange: (next: {
    latitude: number;
    longitude: number;
    radius: number;
  }) => void;
};

export const SessionLocationMap = ({
  latitude,
  longitude,
  radius,
  onChange,
}: SessionLocationMapProps) => {
  const { t } = useTranslation();
  const [circleCenter, setCircleCenter] = useState<L.LatLngTuple>([
    latitude,
    longitude,
  ]);
  const [circleRadius, setCircleRadius] = useState(radius);

  useEffect(() => {
    setCircleCenter([latitude, longitude]);
  }, [latitude, longitude]);

  useEffect(() => {
    setCircleRadius(radius);
  }, [radius]);

  return (
    <div className="relative z-0 h-[360px] w-full overflow-hidden rounded-xl border border-line">
      <MapContainer
        center={[latitude, longitude]}
        zoom={DEFAULT_ZOOM}
        scrollWheelZoom
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <RecenterMap latitude={latitude} longitude={longitude} />

        <Circle
          center={circleCenter}
          radius={circleRadius}
          pathOptions={{
            color: '#0284c7',
            fillColor: '#0284c7',
            fillOpacity: 0.15,
          }}
        />

        <Marker
          position={[latitude, longitude]}
          draggable
          icon={CENTER_ICON}
          eventHandlers={{
            drag: (event) => {
              const { lat, lng } = (event.target as L.Marker).getLatLng();
              setCircleCenter([lat, lng]);
            },
            dragend: (event) => {
              const { lat, lng } = (event.target as L.Marker).getLatLng();
              onChange({
                latitude: roundCoordinate(lat),
                longitude: roundCoordinate(lng),
                radius: circleRadius,
              });
            },
          }}
        />

        <RadiusHandle
          latitude={latitude}
          longitude={longitude}
          radius={radius}
          onPreview={setCircleRadius}
          onCommit={(nextRadius) => {
            onChange({ latitude, longitude, radius: nextRadius });
          }}
        />
      </MapContainer>

      <p className="pointer-events-none absolute right-2 bottom-2 left-2 z-[1000] rounded-md bg-surface/90 px-2 py-1 text-[11px] text-muted">
        {t('sessions.form.mapHint')}
      </p>
    </div>
  );
};
```

```tsx
// client/admin-dashboard/src/components/sessions/SessionLocationFields.tsx (trích phần logic form & disableOpenMap)
export const SessionLocationFields = ({
  latitude,
  longitude,
  isLocating,
  register,
  errors,
  onUseCurrentLocation,
  onOpenMap,
  disableOpenMap = false,
}: Props) => {
  const { t } = useTranslation();
  const hasCoords = Number.isFinite(latitude) && Number.isFinite(longitude);

  return (
    <section className="rounded-xl border border-line bg-surface-subtle p-4 sm:p-5">
      {/* ... inputs latitude (LATITUDE_MIN..LATITUDE_MAX), longitude (LONGITUDE_MIN..LONGITUDE_MAX), radius (min=RADIUS_MIN, step=10) ... */}
      <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
        <button
          type="button"
          onClick={onUseCurrentLocation}
          disabled={isLocating}
          className="..."
        >
          <MdMyLocation aria-hidden="true" />
          {isLocating ? t('sessions.form.locating') : t('sessions.form.useCurrentLocation')}
        </button>
        <button
          type="button"
          onClick={onOpenMap}
          disabled={disableOpenMap}
          className="..."
        >
          <MdMap aria-hidden="true" />
          {t('sessions.form.openMap')}
        </button>
      </div>
    </section>
  );
};
```

#### 3. Khóa trường trên `SessionEditPage.tsx` & Wizard `SessionCreatePage.tsx`

```tsx
// client/admin-dashboard/src/pages/SessionEditPage.tsx (trích phần logic khóa field theo status)
  if (session.status === 'closed' || session.status === 'cancelled') {
    return (
      <>
        {actionBar}
        <MessagePage
          variant="error"
          title={t('sessions.edit.unavailableTitle')}
          description={t('sessions.error.updateInvalidStatus')}
          actionLabel={t('sessions.edit.backToDetail')}
          onAction={() => navigate(buildSessionDetailPath(session.id))}
        />
      </>
    );
  }

  const isOpen = session.status === 'open';
  // Khi isOpen = true:
  // - <input ... disabled={isOpen} {...register('title', ...)} />
  // - <input type="date" disabled={isOpen} {...register('openDate', ...)} />
  // - <input type="time" disabled={isOpen} {...register('openTime', ...)} />
  // - {!isOpen && <SessionLocationFields ... />}  (ẩn hoàn toàn phần chỉnh GPS/map)
  // - Trong handleFormSubmit:
  //   const request = buildUpdateSessionRequest(values, dirtyFields, session.status);
  //   if (Object.keys(request).length === 0) return;
```

*(Chi tiết toàn bộ `SessionCreatePage.tsx` (638 dòng) xem trực tiếp tại `client/admin-dashboard/src/pages/SessionCreatePage.tsx` — gồm 2 bước: bước 0 nhập tiêu đề + vị trí + giờ mở/đóng kèm `aside` Draft Summary; bước 1 chỉnh `ParticipantCriteriaEditor` và chặn submit bằng phím Enter ở bước 0).*

#### 4. Race-Condition Guards (`createLoadTracker`, `createRequestScope`) & `getCache` HTTP Client

```typescript
// client/admin-dashboard/src/utils/attendance-sessions/session-filter.ts (trích LoadTracker)
export type LoadTracker = {
  begin: () => number;
  isActive: (requestId: number) => boolean;
};

export const createLoadTracker = (): LoadTracker => {
  let latestRequestId = 0;

  return {
    begin: () => {
      latestRequestId += 1;
      return latestRequestId;
    },
    isActive: (requestId: number) => latestRequestId === requestId,
  };
};
```

```typescript
// client/admin-dashboard/src/utils/request-scope.ts
export type RequestScopeToken = {
  key: number | null;
  sequence: number;
};

export type RequestScope = {
  begin: (key: number | null) => RequestScopeToken;
  isCurrent: (token: RequestScopeToken) => boolean;
  invalidate: () => void;
  currentKey: () => number | null;
};

export const createRequestScope = (): RequestScope => {
  let sequence = 0;
  let active: RequestScopeToken | null = null;

  return {
    begin(key) {
      sequence += 1;
      active = { key, sequence };
      return active;
    },

    isCurrent(token) {
      return (
        active !== null &&
        active.sequence === token.sequence &&
        active.key === token.key
      );
    },

    invalidate() {
      active = null;
    },

    currentKey() {
      return active ? active.key : null;
    },
  };
};
```

```typescript
// client/admin-dashboard/src/api/get-cache.ts
type Entry = {
  promise?: Promise<unknown>;
  value?: unknown;
  expiresAt?: number;
};

export const createGetCache = () => {
  const entries = new Map<string, Entry>();
  let scope: string | null = null;
  let generation = 0;

  const clear = () => {
    generation += 1;
    entries.clear();
  };

  const setScope = (nextScope: string | null) => {
    if (scope === nextScope) return;
    scope = nextScope;
    clear();
  };

  const get = <T>(
    key: string,
    load: () => Promise<T>,
    ttlMs: number,
    fresh = false,
  ): Promise<T> => {
    if (fresh) entries.delete(key);

    const existing = entries.get(key);
    if (existing?.promise) return existing.promise as Promise<T>;
    if (existing && existing.expiresAt && existing.expiresAt > Date.now()) {
      return Promise.resolve(existing.value as T);
    }

    const requestGeneration = generation;
    const promise = load().then(
      (value) => {
        // Request cũ không được tái tạo cache sau logout hoặc mutation.
        if (
          generation === requestGeneration &&
          entries.get(key)?.promise === promise
        ) {
          entries.set(key, { value, expiresAt: Date.now() + ttlMs });
        }
        return value;
      },
      (error: unknown) => {
        if (entries.get(key)?.promise === promise) entries.delete(key);
        throw error;
      },
    );

    entries.set(key, { promise });
    return promise;
  };

  return { get, clear, setScope };
};
```

```typescript
// client/admin-dashboard/src/api/http.ts
import {
  ApiError,
  createHttpClient,
  type HttpClient,
  type LoginResponse,
} from '@gps-attendance/shared';
import { tokenService } from '../services/token.service';
import { createGetCache } from './get-cache';

const baseUrl = import.meta.env.VITE_API_BASE_URL;
const authenticatedClient = createHttpClient(baseUrl, () => tokenService.get());
const anonymousClient = createHttpClient(baseUrl);
let refreshPromise: Promise<void> | null = null;
const getCache = createGetCache();

// Tham số cấu hình TTL cache GET: 10s cho sessions/reviews, 60s cho endpoint tĩnh hơn
const getTtlMs = (path: string) =>
  path.startsWith('/v0/attendance-sessions') ||
  path.startsWith('/v0/attendance/sessions/')
    ? 10_000
    : 60_000;

export const clearGetCache = () => getCache.clear();

const get = <T>(path: string, fresh = false): Promise<T> => {
  getCache.setScope(tokenService.get());
  return getCache.get(
    path,
    () => withRefresh(path, () => authenticatedClient.get<T>(path)),
    getTtlMs(path),
    fresh,
  );
};

const mutate = async <T>(
  path: string,
  request: () => Promise<T>,
): Promise<T> => {
  const result = await withRefresh(path, request);
  getCache.clear();
  return result;
};

const refreshAccessToken = (): Promise<void> => {
  if (!refreshPromise) {
    const refreshToken = tokenService.getRefresh();
    if (!refreshToken) return Promise.reject(new Error('No refresh token'));

    refreshPromise = anonymousClient
      .post<LoginResponse>('/v0/admin/auth/refresh', { refreshToken })
      .then((tokens) => {
        if (tokenService.getRefresh() !== refreshToken) {
          throw new Error('Remembered login changed during refresh');
        }
        tokenService.set(tokens.accessToken, tokens.refreshToken);
      })
      .finally(() => {
        refreshPromise = null;
      });
  }

  return refreshPromise;
};

const withRefresh = async <T>(
  path: string,
  request: () => Promise<T>,
): Promise<T> => {
  try {
    return await request();
  } catch (error) {
    if (
      !(error instanceof ApiError) ||
      error.status !== 401 ||
      path.startsWith('/v0/admin/auth/') ||
      !tokenService.getRefresh()
    ) {
      throw error;
    }

    const refreshToken = tokenService.getRefresh();
    try {
      await refreshAccessToken();
    } catch {
      if (tokenService.getRefresh() === refreshToken) {
        tokenService.remove();
        window.dispatchEvent(new Event('auth:expired'));
      }
      throw error;
    }

    return request();
  }
};

export const httpClient = {
  get: <T>(path: string) => get<T>(path),
  getFresh: <T>(path: string) => get<T>(path, true),
  post: <T>(path: string, body?: unknown) =>
    mutate(path, () => authenticatedClient.post<T>(path, body)),
  put: <T>(path: string, body?: unknown) =>
    mutate(path, () => authenticatedClient.put<T>(path, body)),
  patch: <T>(path: string, body?: unknown) =>
    mutate(path, () => authenticatedClient.patch<T>(path, body)),
  delete: <T>(path: string) =>
    mutate(path, () => authenticatedClient.delete<T>(path)),
} satisfies HttpClient & { getFresh: HttpClient['get'] };
```

### (d) Các lưu ý ràng buộc / rủi ro khi tách sang hệ thống khác

- **Phụ thuộc Tile Server OpenStreetMap:** `SessionLocationPickerModal` dùng `https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png` (`subdomains: ['a', 'b']`) còn `SessionLocationMap` dùng `https://tile.openstreetmap.org/{z}/{x}/{y}.png`. Khi triển khai production có lưu lượng lớn, nên dùng tile proxy/provider riêng có SLA thay vì gọi thẳng tile miễn phí công cộng.
- **Xấp xỉ mét → độ kinh/vĩ tuyến:** Công thức `METERS_PER_DEG_LAT = 111_320` chỉ dùng cho thao tác kéo trực quan bán kính vài chục đến vài trăm mét; backend vẫn tính khoảng cách chuẩn bằng công thức **Haversine** (`GeoService`).
- **Không phụ thuộc khóa UI thay bảo vệ backend:** Việc khóa các field trên `SessionEditPage` khi `status === 'open'` chỉ là UX; hệ thống đích phải giữ logic chặn ở backend (`AttendanceSessionsService.update()` trả `409 UPDATE_FIELD_LOCKED`).
- **Tài nguyên chưa hoàn thiện ở Dashboard không cần mang theo:** Không mang các trang placeholder (`/users`, `/statistics`), hoặc nhớ gỡ bỏ/nối lại `axios`/`xlsx` tùy nhu cầu thực tế của hệ thống đích.

---
## 5. Mobile Client & Shared Packages (Chịu lỗi mạng & Đồng bộ thời gian)

### (a) Mục đích & Nguyên lý hoạt động

1. **Chuẩn hóa lỗi mạng & tách retryable error (`@gps-attendance/shared`):**
   - `FetchHttpClient` gắn `AbortController` với timeout **`30_000 ms`** (`API_TIMEOUT`).
   - Mọi lỗi mạng (`fetch` reject), timeout (`controller.signal.aborted`), hoặc HTML 502/504 từ Nginx đều được chuẩn hóa thành `ApiError(code, message, status)`.
   - Hàm `isRetryableApiError()` phân biệt lỗi tạm thời (`REQUEST_TIMEOUT`, `NETWORK_ERROR`, HTTP `429`, `502`, `503`, `504`) với lỗi xác thực (`401`) hay lỗi nghiệp vụ (`400`/`409`).
2. **Đóng gói luồng điểm danh độc lập UI (`@gps-attendance/attendance-client`):**
   - Tách toàn bộ luồng thu thập ngữ cảnh thiết bị/GPS/integrity khỏi React Native qua interface `AttendancePlatformAdapters` (`getLocation`, `getDevice`, `getIntegrity`), gọi song song `getLocation()` và `getDevice()` bằng `Promise.all` rồi mới truyền sang `getIntegrity()`.
3. **Khả năng chịu lỗi xác thực trên Mobile (`auth-context.tsx` & `http.ts`):**
   - Lưu cặp `{ accessToken, refreshToken }` trong `expo-secure-store` (web dev fallback `localStorage`).
   - Khi mở app (`restoreAuth` → `loadProfile`), nếu gặp lỗi tạm thời (`isRetryableApiError`), mobile **không xóa token** mà retry tối đa **3 lần** (`PROFILE_MAX_ATTEMPTS = 3`) theo exponential backoff + jitter: `500 ms × 2^attempt × (0.5 + Math.random())`, rồi bật màn hình `profileUnavailable` ("Thử lại").
   - Chỉ xóa token khi `refreshSession()` thất bại với `401` (hoặc không còn `refreshToken`). Nếu nhiều request đồng loạt dính `401`, `refreshPromise` gom về một lần gọi `/v0/user/auth/refresh` duy nhất và các request bay song song dùng lại access token mới mà không xoay refresh token thêm lần nữa.
4. **Đồng bộ trạng thái phiên theo server (`useNow` + `home.tsx`):**
   - `useNow(boundaries)` đặt `setTimeout` đúng tới mốc `openAt` / `closeAt` gần nhất (+50ms) và lắng nghe `AppState` (`'active'`) khi app quay lại foreground; khi `now` thay đổi, `HomeScreen` gọi lại `GET /v0/attendance-sessions/me` để lấy trạng thái do server tính (`pending/open/closed/cancelled`), tránh lệch đồng hồ thiết bị.
5. **Định danh thiết bị bền vững & Lấy GPS an toàn (`device-id.ts`, `location.ts`):**
   - `getDeviceId()` ưu tiên `androidId` / `identifierForVendor`, fallback `Crypto.randomUUID()`, cache trên RAM + single-flight `pending` và lưu bền vững vào `SecureStore`.
   - `getCurrentLocation()` xin quyền foreground, lấy `Accuracy.High`, và đặt fallback `accuracy: loc.coords.accuracy ?? 9999` khi thiết bị trả `null` (tránh server hiểu nhầm `accuracy = 0`).

### (b) Danh sách file & Dependencies cần cài đặt

- **Danh sách file nguồn:**
  - `packages/shared/package.json`
  - `packages/shared/src/api/fetch-client.ts`
  - `packages/shared/src/api/create-http-client.ts`
  - `packages/shared/src/api/response/api-error.ts`
  - `packages/attendance-client/package.json`
  - `packages/attendance-client/src/index.ts`
  - `client/mobile-client/package.json`
  - `client/mobile-client/src/context/auth-context.tsx`
  - `client/mobile-client/src/api/http.ts`
  - `client/mobile-client/src/services/token.ts`
  - `client/mobile-client/src/services/storage.ts`
  - `client/mobile-client/src/hooks/use-now.ts`
  - `client/mobile-client/src/app/(tabs)/home.tsx`
  - `client/mobile-client/src/services/device-id.ts`
  - `client/mobile-client/src/services/device-info.ts`
  - `client/mobile-client/src/services/location.ts`
- **Dependencies:**
  - `@gps-attendance/shared` & `@gps-attendance/attendance-client`: TypeScript thuần (`5.9.3`), không phụ thuộc runtime ngoài (dùng `fetch` & `AbortController` chuẩn Web/RN).
  - `client/mobile-client/package.json`: `expo` (`~54.0.37`), `react` (`19.1.0`), `react-native` (`0.81.5`), `expo-router` (`~6.0.24`), `expo-location` (`~19.0.8`), `expo-device` (`~8.0.10`), `expo-application` (`~7.0.8`), `expo-secure-store` (`~15.0.8`), `expo-crypto` (`~15.0.9`).

### (c) Mã nguồn chi tiết kèm chú thích các tham số cấu hình

#### 1. `packages/shared` (`fetch-client.ts`, `create-http-client.ts`, `api-error.ts`)

```typescript
// packages/shared/src/api/fetch-client.ts
import type { HttpClient, TokenProvider } from './http-client';
import { ApiError, CommonErrorCode, type ApiResponse } from './response';

// Tham số cấu hình timeout cho mọi HTTP request: 30 giây
const API_TIMEOUT = 30000;

export class FetchHttpClient implements HttpClient {
  constructor(
    private readonly baseUrl: string,
    private readonly getToken?: TokenProvider,
    private readonly onUnauthorized?: () => void,
  ) {}

  async get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  }

  async post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  async put<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  async patch<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>(path, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  async delete<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'DELETE' });
  }

  private async request<T>(path: string, options: RequestInit): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string>),
    };
    const token = this.getToken?.();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), API_TIMEOUT);

    try {
      let response: Response;
      try {
        response = await fetch(`${this.baseUrl}${path}`, {
          ...options,
          headers,
          signal: controller.signal,
        });
      } catch {
        throw controller.signal.aborted
          ? new ApiError(
              CommonErrorCode.REQUEST_TIMEOUT,
              'Máy chủ phản hồi quá lâu. Vui lòng thử lại.',
              0,
            )
          : new ApiError(
              CommonErrorCode.NETWORK_ERROR,
              'Không kết nối được tới máy chủ. Vui lòng kiểm tra mạng và thử lại.',
              0,
            );
      }

      const result = (await response
        .json()
        .catch(() => null)) as ApiResponse<T> | null;

      if (!response.ok || !result || !result.success) {
        if (response.status === 401) {
          this.onUnauthorized?.();
        }

        if (result && !result.success) {
          throw new ApiError(result.code, result.message, response.status);
        }

        throw new ApiError(
          CommonErrorCode.UNKNOWN_ERROR,
          response.status >= 500 || response.status === 429
            ? 'Máy chủ đang bận. Vui lòng thử lại sau ít phút.'
            : `API request failed: ${response.status}`,
          response.status,
        );
      }

      return result.data;
    } finally {
      clearTimeout(timeout);
    }
  }
}
```

```typescript
// packages/shared/src/api/create-http-client.ts
import { FetchHttpClient } from './fetch-client';
import type { TokenProvider } from './http-client';
export function createHttpClient(
  baseUrl: string,
  getToken?: TokenProvider,
  onUnauthorized?: () => void,
) {
  return new FetchHttpClient(baseUrl, getToken, onUnauthorized);
}
```

```typescript
// packages/shared/src/api/response/api-error.ts
import { CommonErrorCode, type ApiErrorCode } from './codes';

export class ApiError extends Error {
  constructor(
    public readonly code: ApiErrorCode | null,
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);

export function isRetryableApiError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.code === CommonErrorCode.REQUEST_TIMEOUT ||
      error.code === CommonErrorCode.NETWORK_ERROR ||
      RETRYABLE_STATUSES.has(error.status))
  );
}
```

#### 2. `packages/attendance-client/src/index.ts`

```typescript
// packages/attendance-client/src/index.ts
import type {
  AttendanceStatus,
  CheckInRequest,
  CheckInResponse,
  Device,
  DeviceIntegrity,
  HttpClient,
  Location,
  MyAttendanceSessionResponse,
  SessionStatus,
} from '@gps-attendance/shared';

export type {
  AttendanceCheckInReason,
  AttendanceSessionResponse,
  AttendanceStatus,
  AttendanceValidationReason,
  AttendanceValidationStatus,
  CheckInRequest,
  CheckInResponse,
  Device,
  DeviceIntegrity,
  Location,
  MyAttendanceSessionResponse,
  SessionStatus,
} from '@gps-attendance/shared';

export type AttendanceIntegrityInput = Pick<
  CheckInRequest,
  'sessionId' | 'location' | 'device'
>;

export type AttendanceHttpClient = Pick<HttpClient, 'get' | 'post'>;

export interface AttendancePlatformAdapters {
  getLocation(): Promise<Location>;
  getDevice(): Promise<Device>;
  getIntegrity(input: AttendanceIntegrityInput): Promise<DeviceIntegrity>;
}

export interface AttendanceCheckInContext {
  location: Location;
  device: Device;
  integrity: DeviceIntegrity;
}

export interface AttendanceClient {
  collectCheckInContext(sessionId?: number): Promise<AttendanceCheckInContext>;
  buildCheckInPayload(sessionId: number): Promise<CheckInRequest>;
  getSessions(): Promise<MyAttendanceSessionResponse[]>;
  checkIn(sessionId: number): Promise<CheckInResponse>;
}

export type ParticipantSessionStatus =
  | Exclude<SessionStatus, 'open'>
  | AttendanceStatus;

export function getParticipantSessionStatus(
  session: MyAttendanceSessionResponse,
): ParticipantSessionStatus {
  return session.status === 'open'
    ? session.myAttendance.status
    : session.status;
}

export function canCheckIn(status: ParticipantSessionStatus): boolean {
  return status === 'absent';
}

export function createAttendanceClient(
  httpClient: AttendanceHttpClient,
  platform: AttendancePlatformAdapters,
): AttendanceClient {
  const collectCheckInContext = async (
    sessionId?: number,
  ): Promise<AttendanceCheckInContext> => {
    const [location, device] = await Promise.all([
      platform.getLocation(),
      platform.getDevice(),
    ]);
    return {
      location,
      device,
      integrity: sessionId === undefined
        ? { integrityToken: null }
        : await platform.getIntegrity({ sessionId, location, device }),
    };
  };

  const buildCheckInPayload = async (
    sessionId: number,
  ): Promise<CheckInRequest> => ({
    sessionId,
    ...(await collectCheckInContext(sessionId)),
  });

  return {
    collectCheckInContext,
    buildCheckInPayload,
    getSessions: () =>
      httpClient.get<MyAttendanceSessionResponse[]>(
        '/v0/attendance-sessions/me',
      ),
    checkIn: async (sessionId: number) =>
      httpClient.post<CheckInResponse>(
        '/v0/attendance/check-in',
        await buildCheckInPayload(sessionId),
      ),
  };
}
```

#### 3. Mobile Retry, Token Storage & Refresh (`auth-context.tsx`, `http.ts`, `token.ts`, `storage.ts`)

```tsx
// client/mobile-client/src/context/auth-context.tsx
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import {
  ApiError,
  isRetryableApiError,
  type UserProfileResponse,
} from '@gps-attendance/shared';

import { authApi } from '../api/auth.api';
import { userApi } from '../api/user.api';
import {
  removeTokens,
  restoreTokens,
  saveTokens,
  subscribeToAccessToken,
} from '../services/token';

interface AuthContextType {
  user: UserProfileResponse | null;
  token: string | null;
  isLoading: boolean;
  isSignedIn: boolean;
  profileUnavailable: boolean;
  retryProfile: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: UserProfileResponse | null) => void;
}

// Tham số cấu hình retry profile khi mở app: tối đa 3 lần, cơ sở 500ms * 2^attempt * jitter [0.5..1.5]
const PROFILE_MAX_ATTEMPTS = 3;
const PROFILE_BASE_DELAY_MS = 500;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const backoffDelay = (attempt: number) =>
  PROFILE_BASE_DELAY_MS * 2 ** attempt * (0.5 + Math.random());

function isAuthFailure(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfileResponse | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [profileUnavailable, setProfileUnavailable] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeToAccessToken((accessToken) => {
      setToken(accessToken);
      if (!accessToken) {
        setUser(null);
        setProfileUnavailable(false);
      }
    });

    void restoreAuth();
    return unsubscribe;
  }, []);

  const loadProfile = async () => {
    setProfileUnavailable(false);

    for (let attempt = 0; attempt < PROFILE_MAX_ATTEMPTS; attempt++) {
      try {
        setUser(await userApi.getProfile());
        return;
      } catch (error) {
        console.error('Failed to load profile:', error);

        if (isAuthFailure(error)) {
          await removeTokens();
          setToken(null);
          setUser(null);
          return;
        }

        const canRetry =
          isRetryableApiError(error) && attempt < PROFILE_MAX_ATTEMPTS - 1;
        if (!canRetry) {
          setProfileUnavailable(true);
          return;
        }
        await sleep(backoffDelay(attempt));
      }
    }
  };

  const restoreAuth = async () => {
    try {
      const savedTokens = await restoreTokens();
      if (savedTokens) await loadProfile();
    } finally {
      setIsLoading(false);
    }
  };

  const retryProfile = async () => {
    setIsLoading(true);
    try {
      await loadProfile();
    } finally {
      setIsLoading(false);
    }
  };

  const login = async (username: string, password: string) => {
    try {
      setIsLoading(true);

      const response = await authApi.login(username, password);

      await saveTokens(response);

      const profile = await userApi.getProfile();
      setUser(profile);
    } catch (error) {
      console.error('Login error:', error);

      await removeTokens();
      setToken(null);
      setUser(null);

      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = async () => {
    try {
      setIsLoading(true);

      // TODO(tạm thời): chưa gọi endpoint logout (/v0/user/auth/logout).
      // Bật lại khi cần: await authApi.logout();

      setUser(null);
      setToken(null);

      await removeTokens();
    } catch (error) {
      console.error('Logout error:', error);

      setUser(null);
      setToken(null);

      await removeTokens();

      throw error;
    } finally {
      setIsLoading(false);
    }
  };

  const value: AuthContextType = {
    user,
    token,
    isLoading,
    isSignedIn: !!user,
    profileUnavailable,
    retryProfile,
    login,
    logout,
    setUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);

  if (context === undefined) {
    throw new Error('useAuth must be used within AuthProvider');
  }

  return context;
}
```

```typescript
// client/mobile-client/src/api/http.ts
import {
  ApiError,
  createHttpClient,
  type HttpClient,
  type LoginResponse,
} from '@gps-attendance/shared';

import {
  getAccessToken,
  getRefreshToken,
  removeTokens,
  saveTokens,
} from '../services/token';

const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';
const authenticatedClient = createHttpClient(baseUrl, getAccessToken);

export const unauthenticatedHttpClient = createHttpClient(baseUrl);

let refreshPromise: Promise<void> | null = null;

function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

async function refreshSession(): Promise<void> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) throw new Error('Missing refresh token');

    const nextTokens = await unauthenticatedHttpClient.post<LoginResponse>(
      '/v0/user/auth/refresh',
      { refreshToken },
    );
    await saveTokens(nextTokens);
  })();

  try {
    await refreshPromise;
  } catch (error) {
    if (isUnauthorized(error) || !getRefreshToken()) await removeTokens();
    throw error;
  } finally {
    refreshPromise = null;
  }
}

async function requestWithRefresh<T>(request: () => Promise<T>): Promise<T> {
  const attemptedAccessToken = getAccessToken();

  try {
    return await request();
  } catch (error) {
    if (!isUnauthorized(error)) throw error;

    try {
      if (!attemptedAccessToken || getAccessToken() === attemptedAccessToken) {
        await refreshSession();
      }

      return await request();
    } catch (retryError) {
      if (isUnauthorized(retryError)) await removeTokens();
      throw retryError;
    }
  }
}

export const httpClient: HttpClient = {
  get: <T>(path: string) =>
    requestWithRefresh(() => authenticatedClient.get<T>(path)),
  post: <T>(path: string, body?: unknown) =>
    requestWithRefresh(() => authenticatedClient.post<T>(path, body)),
  put: <T>(path: string, body?: unknown) =>
    requestWithRefresh(() => authenticatedClient.put<T>(path, body)),
  patch: <T>(path: string, body?: unknown) =>
    requestWithRefresh(() => authenticatedClient.patch<T>(path, body)),
  delete: <T>(path: string) =>
    requestWithRefresh(() => authenticatedClient.delete<T>(path)),
};
```

```typescript
// client/mobile-client/src/services/storage.ts
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export async function setStored(key: string, value: string) {
  if (Platform.OS === 'web') {
    localStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function getStored(key: string) {
  if (Platform.OS === 'web') {
    return localStorage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

export async function deleteStored(key: string) {
  if (Platform.OS === 'web') {
    localStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
```

```typescript
// client/mobile-client/src/services/token.ts
import type { LoginResponse } from '@gps-attendance/shared';

import { deleteStored, getStored, setStored } from './storage';

const AUTH_TOKENS_KEY = 'auth_tokens';
const LEGACY_TOKEN_KEY = 'token';

type TokenListener = (accessToken: string | null) => void;

let tokens: LoginResponse | null = null;
const listeners = new Set<TokenListener>();

function isLoginResponse(value: unknown): value is LoginResponse {
  if (!value || typeof value !== 'object') return false;

  const candidate = value as Partial<LoginResponse>;
  return (
    typeof candidate.accessToken === 'string' &&
    candidate.accessToken.length > 0 &&
    typeof candidate.refreshToken === 'string' &&
    candidate.refreshToken.length > 0
  );
}

function notifyTokenChanged() {
  for (const listener of listeners) listener(tokens?.accessToken ?? null);
}

export async function saveTokens(value: LoginResponse): Promise<void> {
  await setStored(AUTH_TOKENS_KEY, JSON.stringify(value));
  tokens = value;
  notifyTokenChanged();
}

export function getAccessToken(): string | null {
  return tokens?.accessToken ?? null;
}

export function getRefreshToken(): string | null {
  return tokens?.refreshToken ?? null;
}

export async function restoreTokens(): Promise<LoginResponse | null> {
  const stored = await getStored(AUTH_TOKENS_KEY);

  try {
    const parsed: unknown = stored ? JSON.parse(stored) : null;
    tokens = isLoginResponse(parsed) ? parsed : null;
  } catch {
    tokens = null;
  }

  if (!tokens && stored) await deleteStored(AUTH_TOKENS_KEY);

  await deleteStored(LEGACY_TOKEN_KEY);
  notifyTokenChanged();
  return tokens;
}

export async function removeTokens(): Promise<void> {
  tokens = null;
  notifyTokenChanged();
  await Promise.all([
    deleteStored(AUTH_TOKENS_KEY),
    deleteStored(LEGACY_TOKEN_KEY),
  ]);
}

export function subscribeToAccessToken(listener: TokenListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
```

#### 4. Đồng bộ giờ Server, `deviceId` bền vững & GPS (`use-now.ts`, `home.tsx`, `device-id.ts`, `device-info.ts`, `location.ts`)

```typescript
// client/mobile-client/src/hooks/use-now.ts
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

export function useNow(boundaries: string[]): number {
  const [now, setNow] = useState(() => Date.now());
  const key = boundaries.join('|');

  useEffect(() => {
    const t = Date.now();
    const next = key
      .split('|')
      .map((b) => Date.parse(b))
      .filter((b) => b > t)
      .sort((a, b) => a - b)[0];

    if (next === undefined) return;

    // Giới hạn setTimeout tối đa 2^31 - 1 ms (tránh tràn 32-bit timer của JS/RN) + 50ms đệm
    const id = setTimeout(
      () => setNow(Date.now()),
      Math.min(next - t, 2 ** 31 - 1) + 50,
    );
    return () => clearTimeout(id);
  }, [key, now]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setNow(Date.now());
    });
    return () => sub.remove();
  }, []);

  return now;
}
```

```typescript
// client/mobile-client/src/app/(tabs)/home.tsx (trích đoạn đồng bộ server theo useNow)
  const boundaries = useMemo(
    () => sessions.flatMap((session) => [session.openAt, session.closeAt]),
    [sessions],
  );
  const now = useNow(boundaries);
  const syncedAtRef = useRef(now);

  useEffect(() => {
    if (syncedAtRef.current === now) {
      return;
    }
    syncedAtRef.current = now;
    void fetchSessions().catch(() => {});
  }, [now, fetchSessions]);
```

```typescript
// client/mobile-client/src/services/device-id.ts
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';
import { getStored, setStored } from './storage';

const DEVICE_ID_KEY = 'app_device_id';

let cached: string | null = null;
let pending: Promise<string> | null = null;

async function readStored(): Promise<string | null> {
  try {
    return await getStored(DEVICE_ID_KEY);
  } catch {
    return null;
  }
}

async function writeStored(id: string) {
  try {
    await setStored(DEVICE_ID_KEY, id);
  } catch {}
}

async function generate(): Promise<string> {
  try {
    if (Platform.OS === 'android') {
      const id = Application.getAndroidId();
      if (id) return `android-${id}`;
    } else if (Platform.OS === 'ios') {
      const id = await Application.getIosIdForVendorAsync();
      if (id) return `ios-${id}`;
    }
  } catch {}
  return Crypto.randomUUID();
}

export async function getDeviceId(): Promise<string> {
  if (cached) return cached;
  if (pending) return pending;

  pending = (async () => {
    let id = await readStored();
    if (!id) {
      id = await generate();
      await writeStored(id);
    }
    cached = id;
    return id;
  })();

  try {
    return await pending;
  } finally {
    pending = null;
  }
}

export async function resetDeviceId(): Promise<string> {
  const id = `debug-${Crypto.randomUUID()}`;
  await writeStored(id);
  cached = id;
  return id;
}
```

```typescript
// client/mobile-client/src/services/device-info.ts
import * as ExpoDevice from 'expo-device';
import { Platform } from 'react-native';
import type { Device } from '@gps-attendance/attendance-client';
import { getDeviceId } from './device-id';

export async function buildDeviceInfo(): Promise<Device> {
  return {
    deviceId: await getDeviceId(),
    platform: Platform.OS as Device['platform'],
    model: ExpoDevice.modelName ?? 'unknown',
  };
}
```

```typescript
// client/mobile-client/src/services/location.ts
import * as ExpoLocation from 'expo-location';
import type { Location } from '@gps-attendance/attendance-client';

export class LocationPermissionError extends Error {
  constructor() {
    super('Chưa cấp quyền vị trí');
    this.name = 'LocationPermissionError';
  }
}

export async function getCurrentLocation(): Promise<Location> {
  const { status } = await ExpoLocation.requestForegroundPermissionsAsync();
  if (status !== 'granted') throw new LocationPermissionError();

  const loc = await ExpoLocation.getCurrentPositionAsync({
    accuracy: ExpoLocation.Accuracy.High,
  });

  return {
    latitude: loc.coords.latitude,
    longitude: loc.coords.longitude,
    // Fallback 9999m khi accuracy null để tránh server hiểu nhầm là sai số 0m.
    accuracy: loc.coords.accuracy ?? 9999,
    timestamp: loc.timestamp,
    isMockLocation: loc.mocked ?? false, // iOS không cung cấp cờ mocked
  };
}
```

### (d) Các lưu ý ràng buộc / rủi ro khi tách sang hệ thống khác

- **Phải cấu hình `EXPO_PUBLIC_API_URL` đúng theo môi trường:** Mặc định fallback là `http://localhost:3000`, sẽ không chạy được trên điện thoại thật nếu không đặt LAN IP hoặc domain HTTPS.
- **Tài liệu hóa giới hạn chống giả mạo trên client:** `getIntegrity` hiện là stub (`{ integrityToken: null }`), cờ `loc.mocked` không tồn tại trên iOS (`false`), và `deviceId` có thể bị thay trên bản build dev (`src/app/dev.tsx` + `resetDeviceId()`). Khi đưa sang hệ thống đích, **bắt buộc cô lập hoặc loại bỏ `dev.tsx`** khỏi bản production build, và không gửi `Platform.OS === 'web'` trực tiếp nếu backend chỉ nhận `android | ios`.
- **Chú ý hành vi `logout`:** `AuthProvider.logout()` hiện có `TODO` chưa gọi server thu hồi `RefreshSession`; khi hệ thống đích bổ sung `/logout`, cần gọi API thu hồi trước (nhưng vẫn luôn `removeTokens()` kể cả khi mạng lỗi).
- **Lỗi mạng khi `restoreAuth` không có cache offline:** Hiện tại nếu mất mạng lúc mở app, app giữ token và hiện màn hình "Thử lại" (`profileUnavailable`), chưa lưu cache profile offline.

---
## 6. Bộ hợp đồng Tích hợp LMS (`/v1/integration`) & Bộ đo tải k6

### (a) Mục đích & Nguyên lý hoạt động

1. **Hợp đồng Tích hợp LMS (`/v1/integration` — Contract-First OpenAPI 3.1.0):**
   - Tách ranh giới tuyệt đối giữa **Hệ thống điểm danh** (quản lý phiên GPS, roster, check-in, review, kết quả) và **LMS** (quản lý học phần, nhóm học phần, lịch học, sinh viên/giảng viên): không chia sẻ DB hay Redis, giao tiếp 100% qua REST `/v1/integration` và webhook.
   - Dùng khóa nối trung tính (`externalCode` đơn vị, `code` sinh viên/giảng viên, `externalId` phiên) thay cho ID tự tăng nội bộ; hỗ trợ `PUT /units` (tối đa `2000` item, tự sắp xếp dù gửi con trước cha), `PUT /users` (tối đa `500` item, không tạo `Account`), `POST /sessions` (tối đa `5000` `studentCodes`, idempotent theo `externalId`), và webhook `session.finalized` ký `HMAC-SHA256(secret, X-Timestamp + "." + rawBody)` kèm retry backoff tối đa **8 lần** (timeout **10s**).
   - Trước khi nối API thật, LMS phải kiểm thử qua mock server Prism (`npx @stoplight/prism-cli mock integration-openapi.yaml`).
2. **Bộ đo tải k6 & Fixture cô lập (`perf/` & `scripts/`):**
   - `prepare-load.ts` tạo dữ liệu thử nghiệm tiền tố `LOAD`, nạp trực tiếp roster vào Redis và xuất JWT + `deviceId` ra `/perf-data/load-data.json` để cô lập hoàn toàn bài đo hot-path check-in (`check-in.js` chế độ `rate` / `burst`).
   - `check-in-race.js` dùng `http.batch` kiểm tra 2 điều kiện tranh chấp: 2 user dùng chung 1 `deviceId` và 1 user gửi 2 request song song.
   - `read-api.js` đo song song API đọc của `participant` (`100 req/s` mặc định) và `organizer` (`10 req/s` xoay vòng 4 endpoint).
   - `measure-roster-init.ts` đo chi phí `POST /v0/attendance-sessions` kèm khởi tạo roster ngay lập tức rồi gọi `/cancel` để dọn dữ liệu.
   - `verify-load.ts` đối soát tính toàn vẹn 2 pha `before-flush` (Redis = expected, PostgreSQL = 0) và `after-flush` (Redis = 0, PostgreSQL = expected).

### (b) Danh sách file & Dependencies cần cài đặt

- **Danh sách file nguồn:**
  - `docs/integration/integration-openapi.yaml`
  - `docs/integration/ke-hoach-tich-hop.md`
  - `server/attendance/perf/check-in.js`
  - `server/attendance/perf/check-in-race.js`
  - `server/attendance/perf/read-api.js`
  - `server/attendance/scripts/prepare-load.ts`
  - `server/attendance/scripts/verify-load.ts`
  - `server/attendance/scripts/measure-roster-init.ts`
- **Dependencies & Công cụ:**
  - Contract Mock: `@stoplight/prism-cli` (chạy qua `npx`)
  - Load runner: Docker image `grafana/k6:latest`
  - Scripts TypeScript: `tsx` (`^4.23.13`), `@nestjs/jwt` (`^11.0.2`), `bcrypt` (`^6.0.0`), `ioredis` (`^6.0.0`), `@prisma/client` / `@prisma/adapter-pg` (`^7.10.0`), `dotenv`

### (c) Mã nguồn chi tiết kèm chú thích các tham số cấu hình

#### 1. Hợp đồng OpenAPI 3.1.0 (`docs/integration/integration-openapi.yaml`)

```yaml
openapi: 3.1.0
info:
  title: GPS Attendance - Integration API
  version: 1.0.0
  description: |
    Hợp đồng giữa hệ thống điểm danh và LMS.

    **Phạm vi hiện tại**
    - Một LMS kết nối với hệ thống điểm danh.
    - `code` là mã người dùng duy nhất, ổn định và là khóa nối giữa hai hệ thống.
    - LMS không gửi hoặc lưu ID tự tăng nội bộ của hệ thống điểm danh.
    - LMS quản lý định danh người dùng trong chế độ tích hợp. API này không nhận
      username, password và không tạo account nội bộ.
    - Account nội bộ vẫn được dùng khi hệ thống điểm danh vận hành độc lập.

    **Response**
    - Thành công: `{ "success": true, "data": ... }`
    - Lỗi: `{ "success": false, "code": "...", "message": "..." }`

    **Giới hạn tốc độ**: 60 request/phút/API key. Request vượt giới hạn trả
    429 và header `Retry-After`.
servers:
  - url: http://127.0.0.1:4010/v1/integration
    description: Mock server cục bộ do Prism tạo; LMS phải dùng trước khi nối API thật.
  - url: http://localhost:3000/v1/integration
    description: API thật ở môi trường phát triển; chỉ dùng sau khi được xác nhận sẵn sàng.
security:
  - ApiKeyAuth: []
tags:
  - name: Directory
    description: Đồng bộ đơn vị và hồ sơ người dùng
  - name: Sessions
    description: Tạo phiên và lấy kết quả điểm danh
paths:
  /units:
    put:
      tags: [Directory]
      summary: Đồng bộ cây đơn vị
      description: |
        Upsert theo `externalCode`. Có thể gửi con trước cha; hệ thống điểm danh
        tự sắp xếp khi xử lý. Không xóa đơn vị vắng mặt trong request.
      operationId: syncUnits
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              additionalProperties: false
              required: [units]
              properties:
                units:
                  type: array
                  minItems: 1
                  maxItems: 2000
                  items:
                    $ref: '#/components/schemas/UnitInput'
      responses:
        '200':
          description: Đồng bộ xong
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/SyncResultEnvelope'
        '400':
          $ref: '#/components/responses/BadRequest'
        '401':
          $ref: '#/components/responses/Unauthorized'
        '429':
          $ref: '#/components/responses/TooManyRequests'
  /users:
    put:
      tags: [Directory]
      summary: Đồng bộ hồ sơ người dùng
      description: |
        Upsert theo `code`. API chỉ đồng bộ hồ sơ và không tạo account nội bộ.
        Mỗi phần tử được xử lý độc lập; phần tử lỗi nằm trong `failed` và không
        làm hỏng các phần tử hợp lệ khác.
      operationId: syncUsers
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              additionalProperties: false
              required: [users]
              properties:
                users:
                  type: array
                  minItems: 1
                  maxItems: 500
                  items:
                    $ref: '#/components/schemas/UserInput'
      responses:
        '200':
          description: Đồng bộ xong, có thể có phần tử thất bại
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/SyncResultEnvelope'
        '400':
          $ref: '#/components/responses/BadRequest'
        '401':
          $ref: '#/components/responses/Unauthorized'
        '429':
          $ref: '#/components/responses/TooManyRequests'
  /sessions:
    post:
      tags: [Sessions]
      summary: Tạo phiên điểm danh
      description: |
        Idempotent theo `externalId` trong phạm vi API client:
        - Chưa có: tạo mới và trả 201.
        - Đã có với cùng nội dung chuẩn hóa: trả 200 với phiên hiện có.
        - Đã có với nội dung khác: trả 409 `INTEGRATION_EXTERNAL_ID_CONFLICT`.

        Mọi mã trong `studentCodes` phải tồn tại và có role `participant`.
        `lecturerCode` phải tồn tại và có role `organizer`. Nếu validation thất
        bại thì không tạo phiên.
      operationId: createSession
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/CreateSessionRequest'
      responses:
        '201':
          description: Đã tạo
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/SessionEnvelope'
        '200':
          description: Phiên đã tồn tại với cùng nội dung
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/SessionEnvelope'
        '400':
          $ref: '#/components/responses/BadRequest'
        '401':
          $ref: '#/components/responses/Unauthorized'
        '409':
          description: externalId đã tồn tại với nội dung khác
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Error'
        '422':
          description: Mã người dùng hoặc giảng viên không hợp lệ
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Error422'
        '429':
          $ref: '#/components/responses/TooManyRequests'
  /sessions/{externalId}:
    get:
      tags: [Sessions]
      summary: Lấy trạng thái phiên
      operationId: getSession
      parameters:
        - $ref: '#/components/parameters/ExternalId'
      responses:
        '200':
          description: Thành công
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/SessionEnvelope'
        '401':
          $ref: '#/components/responses/Unauthorized'
        '404':
          $ref: '#/components/responses/NotFound'
        '429':
          $ref: '#/components/responses/TooManyRequests'
  /sessions/{externalId}/records:
    get:
      tags: [Sessions]
      summary: Lấy kết quả điểm danh
      description: |
        Có thể gọi bất cứ lúc nào. Trước khi `finalized = true`, kết quả chỉ là
        tạm thời và không được dùng làm số liệu chính thức.
      operationId: getSessionRecords
      parameters:
        - $ref: '#/components/parameters/ExternalId'
      responses:
        '200':
          description: Thành công
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/RecordsEnvelope'
        '401':
          $ref: '#/components/responses/Unauthorized'
        '404':
          $ref: '#/components/responses/NotFound'
        '429':
          $ref: '#/components/responses/TooManyRequests'
  /sessions/{externalId}/cancel:
    post:
      tags: [Sessions]
      summary: Hủy phiên
      description: |
        Chỉ hủy được phiên `pending` hoặc `open`. Gọi lại với phiên đã hủy trả
        200 và phiên hiện tại. Phiên đã đóng trả 409.
      operationId: cancelSession
      parameters:
        - $ref: '#/components/parameters/ExternalId'
      responses:
        '200':
          description: Đã hủy hoặc đã hủy từ trước
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/SessionEnvelope'
        '401':
          $ref: '#/components/responses/Unauthorized'
        '404':
          $ref: '#/components/responses/NotFound'
        '409':
          description: Phiên đã đóng và không thể hủy
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Error'
        '429':
          $ref: '#/components/responses/TooManyRequests'
webhooks:
  sessionFinalized:
    post:
      summary: Kết quả phiên đã được chốt
      description: |
        URL webhook được cấu hình khi cấp API key.

        Header:
        - `X-Event-Id`: UUID ổn định qua mọi lần retry của cùng một sự kiện.
        - `X-Event-Type`: `session.finalized`.
        - `X-Timestamp`: unix milliseconds của lần gửi hiện tại.
        - `X-Signature`: `sha256=<hex>` với
          `HMAC_SHA256(secret, X-Timestamp + "." + rawBody)`.

        LMS trả 2xx để xác nhận. Timeout (10s) hoặc response không phải 2xx được thử
        lại với backoff, tối đa 8 lần. LMS phải xử lý idempotent theo
        `X-Event-Id`. Nếu webhook không tới, LMS vẫn lấy được kết quả qua API GET.
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/SessionFinalizedEvent'
      responses:
        '200':
          description: LMS đã tiếp nhận
components:
  securitySchemes:
    ApiKeyAuth:
      type: apiKey
      in: header
      name: X-Api-Key
      description: API key server-to-server, riêng cho từng hệ thống ngoài.
  parameters:
    ExternalId:
      name: externalId
      in: path
      required: true
      schema:
        type: string
        minLength: 1
        maxLength: 100
  responses:
    BadRequest:
      description: Dữ liệu request không hợp lệ
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/Error'
    Unauthorized:
      description: Thiếu hoặc sai API key
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/Error'
    NotFound:
      description: Không tìm thấy phiên trong phạm vi API client
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/Error'
    TooManyRequests:
      description: Vượt giới hạn tốc độ
      headers:
        Retry-After:
          required: true
          schema:
            type: integer
            minimum: 1
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/Error'
  schemas:
    Error:
      type: object
      additionalProperties: false
      required: [success, code, message]
      properties:
        success:
          type: boolean
          const: false
        code:
          type: string
          minLength: 1
          description: |
            INTEGRATION_UNAUTHORIZED, INTEGRATION_RATE_LIMITED,
            INTEGRATION_VALIDATION_FAILED, INTEGRATION_SESSION_NOT_FOUND,
            INTEGRATION_EXTERNAL_ID_CONFLICT, INTEGRATION_UNKNOWN_CODES,
            INTEGRATION_LECTURER_INVALID, INTEGRATION_SESSION_NOT_CANCELLABLE,
            INTEGRATION_INVALID_TIME_RANGE.
        message:
          type: string
          minLength: 1
    Error422:
      allOf:
        - $ref: '#/components/schemas/Error'
        - type: object
          properties:
            unknownCodes:
              type: array
              uniqueItems: true
              items:
                type: string
    UnitInput:
      type: object
      additionalProperties: false
      required: [externalCode, name, level]
      properties:
        externalCode:
          type: string
          minLength: 1
          maxLength: 100
          example: KHOA-CNTT
        name:
          type: string
          minLength: 1
          maxLength: 150
          example: Khoa Công nghệ thông tin
        parentCode:
          type: [string, 'null']
          maxLength: 100
          description: externalCode của đơn vị cha; null với đơn vị gốc.
        level:
          type: integer
          minimum: 1
          maximum: 3
          description: 1 = trường, 2 = khoa, 3 = lớp hành chính.
    UserInput:
      type: object
      additionalProperties: false
      required: [code, fullname, role, unitCode]
      properties:
        code:
          type: string
          minLength: 1
          maxLength: 50
          example: '2312345'
        fullname:
          type: string
          minLength: 1
          maxLength: 150
          example: Nguyễn Văn A
        role:
          type: string
          enum: [participant, organizer]
        unitCode:
          type: string
          minLength: 1
          maxLength: 100
          description: externalCode của đơn vị người dùng.
    SyncResult:
      type: object
      additionalProperties: false
      required: [created, updated, unchanged, failed]
      properties:
        created:
          type: integer
          minimum: 0
        updated:
          type: integer
          minimum: 0
        unchanged:
          type: integer
          minimum: 0
        failed:
          type: array
          items:
            type: object
            additionalProperties: false
            required: [key, code, message]
            properties:
              key:
                type: string
              code:
                type: string
              message:
                type: string
    SyncResultEnvelope:
      type: object
      additionalProperties: false
      required: [success, data]
      properties:
        success:
          type: boolean
          const: true
        data:
          $ref: '#/components/schemas/SyncResult'
    CreateSessionRequest:
      type: object
      additionalProperties: false
      required:
        - externalId
        - lecturerCode
        - title
        - latitude
        - longitude
        - radius
        - openAt
        - closeAt
        - studentCodes
      properties:
        externalId:
          type: string
          minLength: 1
          maxLength: 100
        lecturerCode:
          type: string
          minLength: 1
          maxLength: 50
        title:
          type: string
          minLength: 1
          maxLength: 255
        latitude:
          type: number
          minimum: -90
          maximum: 90
        longitude:
          type: number
          minimum: -180
          maximum: 180
        radius:
          type: number
          exclusiveMinimum: 0
          description: Bán kính tính bằng mét.
        openAt:
          type: string
          format: date-time
        closeAt:
          type: string
          format: date-time
          description: Phải sau openAt và ở tương lai.
        studentCodes:
          type: array
          minItems: 1
          maxItems: 5000
          uniqueItems: true
          items:
            type: string
            minLength: 1
            maxLength: 50
    Session:
      type: object
      additionalProperties: false
      required:
        [externalId, title, status, openAt, closeAt, finalized, participantCount]
      properties:
        externalId:
          type: string
        title:
          type: string
        status:
          type: string
          enum: [pending, open, closed, cancelled]
        openAt:
          type: string
          format: date-time
        closeAt:
          type: string
          format: date-time
        participantCount:
          type: integer
          minimum: 0
        finalized:
          type: boolean
    SessionEnvelope:
      type: object
      additionalProperties: false
      required: [success, data]
      properties:
        success:
          type: boolean
          const: true
        data:
          $ref: '#/components/schemas/Session'
    AttendanceRecordResult:
      type: object
      additionalProperties: false
      required: [code, fullname, status, checkedInAt]
      properties:
        code:
          type: string
        fullname:
          type: string
        status:
          type: string
          enum: [absent, present, late, excused]
        checkedInAt:
          type: [string, 'null']
          format: date-time
    RecordsEnvelope:
      type: object
      additionalProperties: false
      required: [success, data]
      properties:
        success:
          type: boolean
          const: true
        data:
          type: object
          additionalProperties: false
          required: [externalId, finalized, records]
          properties:
            externalId:
              type: string
            finalized:
              type: boolean
            records:
              type: array
              items:
                $ref: '#/components/schemas/AttendanceRecordResult'
    SessionFinalizedEvent:
      type: object
      additionalProperties: false
      required: [eventId, type, occurredAt, data]
      properties:
        eventId:
          type: string
          format: uuid
        type:
          type: string
          const: session.finalized
        occurredAt:
          type: string
          format: date-time
        data:
          type: object
          additionalProperties: false
          required: [externalId, records]
          properties:
            externalId:
              type: string
            records:
              type: array
              items:
                $ref: '#/components/schemas/AttendanceRecordResult'
```

#### 2. Các kịch bản k6 (`check-in.js`, `check-in-race.js`, `read-api.js`)

```javascript
// server/attendance/perf/check-in.js
import http from 'k6/http';
import { check, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';

const fixture = JSON.parse(open('/data/load-data.json'));
const users = new SharedArray('load users', () => fixture.users);
// Tham số cấu hình: LOAD_TIME_UNIT='1m', LOAD_MODE='rate'|'burst', LOAD_VUS=100, P95_MS=1000
const timeUnit = __ENV.LOAD_TIME_UNIT || '1m';
const mode = __ENV.LOAD_MODE || 'rate';
const p95Ms = Number(__ENV.P95_MS || 1000);
const sent = new Counter('check_in_sent');
const proxyFirstByte = new Trend('proxy_first_byte_ms', true);
const upstreamConnect = new Trend('upstream_connect_ms', true);
const upstreamHeader = new Trend('upstream_header_ms', true);

const scenarios = {
  rate: {
    executor: 'constant-arrival-rate',
    rate: users.length,
    timeUnit,
    duration: timeUnit,
    preAllocatedVUs: Number(__ENV.LOAD_VUS || 100),
  },
  burst: {
    executor: 'per-vu-iterations',
    vus: users.length,
    iterations: 1,
    maxDuration: '60s',
  },
};
if (!scenarios[mode]) {
  throw new Error(`LOAD_MODE must be one of: ${Object.keys(scenarios)}`);
}

export const options = {
  scenarios: { check_in: scenarios[mode] },
  thresholds: {
    'http_req_duration{endpoint:check-in}': [`p(95)<${p95Ms}`],
    'http_req_failed{endpoint:check-in}': ['rate<0.01'],
    checks: ['rate>0.99'],
    dropped_iterations: ['count==0'],
    check_in_sent: [`count==${users.length}`],
  },
};

function recordProxyTimings(response) {
  const seconds = (name) => Number(response.headers[name]);
  const timings = [
    [proxyFirstByte, seconds('X-Proxy-First-Byte-Time')],
    [upstreamConnect, seconds('X-Upstream-Connect-Time')],
    [upstreamHeader, seconds('X-Upstream-Header-Time')],
  ];
  for (const [trend, value] of timings) {
    if (Number.isFinite(value)) trend.add(value * 1000);
  }
}

export default function () {
  if (mode === 'burst') sleep(2);
  const index = exec.scenario.iterationInTest;
  if (index >= users.length) return;
  const user = users[index];
  const response = http.post(
    `${__ENV.API_URL}/v0/attendance/check-in`,
    JSON.stringify({
      sessionId: fixture.sessionId,
      location: {
        latitude: fixture.latitude,
        longitude: fixture.longitude,
        accuracy: 10,
        timestamp: Date.now(),
        isMockLocation: false,
      },
      device: {
        deviceId: user.deviceId,
        platform: 'android',
        model: 'Performance test device',
      },
      integrity: { integrityToken: null },
    }),
    {
      headers: {
        Authorization: `Bearer ${user.token}`,
        'Content-Type': 'application/json',
      },
      tags: { endpoint: 'check-in' },
    },
  );
  sent.add(1);
  recordProxyTimings(response);

  check(response, {
    'check-in accepted': (r) => {
      if (r.status !== 201) return false;
      try {
        const body = r.json();
        return body.success === true && body.data.status === 'VALID';
      } catch (_) {
        return false;
      }
    },
  });
}
```

```javascript
// server/attendance/perf/check-in-race.js
import http from 'k6/http';
import { check } from 'k6';

const fixture = JSON.parse(open('/data/load-data.json'));
if (fixture.users.length < 3) throw new Error('Prepare at least three users');

export const options = {
  vus: 1,
  iterations: 1,
  thresholds: { checks: ['rate==1'] },
};

function requestFor(user, deviceId) {
  return [
    'POST',
    `${__ENV.API_URL}/v0/attendance/check-in`,
    JSON.stringify({
      sessionId: fixture.sessionId,
      location: {
        latitude: fixture.latitude,
        longitude: fixture.longitude,
        accuracy: 10,
        timestamp: Date.now(),
        isMockLocation: false,
      },
      device: {
        deviceId,
        platform: 'android',
        model: 'Race test device',
      },
      integrity: { integrityToken: null },
    }),
    {
      headers: {
        Authorization: `Bearer ${user.token}`,
        'Content-Type': 'application/json',
      },
    },
  ];
}

function outcome(response) {
  const body = response.json();
  if (body.success) return body.data.status;
  return body.code;
}

export default function () {
  const sharedDevice = `race-shared-${fixture.sessionId}`;
  const differentUsers = http.batch([
    requestFor(fixture.users[0], sharedDevice),
    requestFor(fixture.users[1], sharedDevice),
  ]);
  const deviceOutcomes = differentUsers.map(outcome).sort();
  check(deviceOutcomes, {
    'one student per device': (values) =>
      JSON.stringify(values) === JSON.stringify(['REJECTED', 'VALID']),
  });
  check(differentUsers, {
    'duplicate device reason': (responses) =>
      responses.some(
        (response) =>
          response.json().data?.reasons?.[0] === 'DUPLICATE_DEVICE',
      ),
  });

  const sameUser = http.batch([
    requestFor(fixture.users[2], `race-user-a-${fixture.sessionId}`),
    requestFor(fixture.users[2], `race-user-b-${fixture.sessionId}`),
  ]);
  const userOutcomes = sameUser.map(outcome).sort();
  check(userOutcomes, {
    'one check-in per student': (values) =>
      JSON.stringify(values) === JSON.stringify(['ATTENDANCE_REVIEW_ALREADY_CHECKED_IN', 'VALID']),
  });
}
```

```javascript
// server/attendance/perf/read-api.js
import http from 'k6/http';
import { check } from 'k6';
import { SharedArray } from 'k6/data';
import exec from 'k6/execution';

const fixture = JSON.parse(open('/data/load-data.json'));
const users = new SharedArray('load users', () => fixture.users);
if (!fixture.organizer) {
  throw new Error('Fixture thiếu organizer token, chạy lại `prepare`');
}

// Tham số cấu hình: READ_DURATION='1m', READ_PARTICIPANT_RATE=100, READ_ORGANIZER_RATE=10, P95_MS=1000
const apiUrl = (__ENV.API_URL || 'http://load-balancer').replace(/\/$/, '');
const duration = __ENV.READ_DURATION || '1m';
const participantRate = Number(__ENV.READ_PARTICIPANT_RATE || 100);
const organizerRate = Number(__ENV.READ_ORGANIZER_RATE || 10);
const p95Ms = Number(__ENV.P95_MS || 1000);
const sessionId = fixture.sessionId;

const organizerPaths = [
  ['created-by-me', '/v0/attendance-sessions/created-by-me'],
  ['session-detail', `/v0/attendance-sessions/${sessionId}`],
  ['session-reviews', `/v0/attendance/sessions/${sessionId}/reviews`],
  ['reviews-history', '/v0/attendance/reviews/history'],
];

const arrival = (rate, exec) => ({
  executor: 'constant-arrival-rate',
  rate,
  timeUnit: '1s',
  duration,
  preAllocatedVUs: Math.max(10, rate),
  maxVUs: Math.max(50, rate * 4),
  exec,
});

export const options = {
  scenarios: {
    participant: arrival(participantRate, 'participant'),
    organizer: arrival(organizerRate, 'organizer'),
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{endpoint:my-sessions}': [`p(95)<${p95Ms}`],
    ...Object.fromEntries(
      organizerPaths.map(([endpoint]) => [
        `http_req_duration{endpoint:${endpoint}}`,
        [`p(95)<${p95Ms}`],
      ]),
    ),
    checks: ['rate>0.99'],
    dropped_iterations: ['count==0'],
  },
};

function get(path, token, endpoint) {
  const response = http.get(`${apiUrl}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    tags: { endpoint },
  });
  check(response, { [`${endpoint} 200`]: (r) => r.status === 200 });
  return response;
}

export function participant() {
  const user = users[exec.scenario.iterationInTest % users.length];
  get('/v0/attendance-sessions/me', user.token, 'my-sessions');
}

export function organizer() {
  const [endpoint, path] =
    organizerPaths[exec.scenario.iterationInTest % organizerPaths.length];
  get(path, fixture.organizer.token, endpoint);
}
```

#### 3. Các script chuẩn bị, đối soát & đo roster (`prepare-load.ts`, `verify-load.ts`, `measure-roster-init.ts`)

```typescript
// server/attendance/scripts/prepare-load.ts
import 'dotenv/config';

import bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { PrismaPg } from '@prisma/adapter-pg';
import Redis from 'ioredis';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { PrismaClient, UserRole } from '../src/prisma/generated/client';

const parsePositiveInt = (name: string, fallback: number): number => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
};

// Tham số cấu hình: LOAD_USERS=1000, LOAD_SESSION_MINUTES=10, LOAD_DATA_PATH=/perf-data/load-data.json
const count = parsePositiveInt('LOAD_USERS', 1000);
const sessionMinutes = parsePositiveInt('LOAD_SESSION_MINUTES', 10);
const dataPath = process.env.LOAD_DATA_PATH ?? '/perf-data/load-data.json';
const secret = process.env.JWT_SECRET;
if (!secret) throw new Error('JWT_SECRET is required');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const redis = new Redis({
  host: process.env.REDIS_HOST ?? 'localhost',
  port: Number(process.env.REDIS_PORT ?? 6370),
});

const codeFor = (index: number) => `LOAD${String(index).padStart(6, '0')}`;
const usernameFor = (index: number) => `load-student-${String(index).padStart(6, '0')}`;

async function main(): Promise<void> {
  let unit = await prisma.unit.findFirst({ where: { name: 'PERF_TEST_UNIT' } });
  if (!unit) {
    unit = await prisma.unit.create({
      data: { name: 'PERF_TEST_UNIT', level: 0 },
    });
  }

  await prisma.user.createMany({
    data: [
      {
        code: 'LOAD_LECTURER',
        role: UserRole.organizer,
        fullname: 'Performance Test Lecturer',
        unitId: unit.id,
      },
    ],
    skipDuplicates: true,
  });
  const lecturer = await prisma.user.findUniqueOrThrow({
    where: { code: 'LOAD_LECTURER' },
  });

  for (let start = 1; start <= count; start += 250) {
    const end = Math.min(start + 249, count);
    await prisma.user.createMany({
      data: Array.from({ length: end - start + 1 }, (_, offset) => {
        const index = start + offset;
        return {
          code: codeFor(index),
          role: UserRole.participant,
          fullname: `Performance Test Student ${index}`,
          unitId: unit.id,
        };
      }),
      skipDuplicates: true,
    });
  }

  const codes = Array.from({ length: count }, (_, index) => codeFor(index + 1));
  const students = await prisma.user.findMany({
    where: { code: { in: codes } },
    orderBy: { code: 'asc' },
  });
  if (students.length !== count) {
    throw new Error(`Expected ${count} students, found ${students.length}`);
  }

  const passwordHash = await bcrypt.hash('performance-test-only', 4);
  for (let start = 0; start < count; start += 250) {
    await prisma.account.createMany({
      data: students.slice(start, start + 250).map((student, offset) => ({
        username: usernameFor(start + offset + 1),
        passwordHash,
        userId: student.id,
      })),
      skipDuplicates: true,
    });
  }

  const now = Date.now();
  const closeAt = new Date(now + sessionMinutes * 60_000);
  const session = await prisma.attendanceSession.create({
    data: {
      title: `PERF_TEST_${now}`,
      latitude: 10,
      longitude: 106,
      radius: 100,
      openAt: new Date(now - 60_000),
      closeAt,
      createdBy: lecturer.id,
    },
  });

  const bufferKey = `attendance:buffer:${session.id}`;
  const pipeline = redis.pipeline();
  const updatedAt = new Date();
  for (const student of students) {
    pipeline.hset(
      bufferKey,
      String(student.id),
      JSON.stringify({
        sessionId: session.id,
        userId: student.id,
        status: 'absent',
        checkedInAt: null,
        latitude: null,
        longitude: null,
        accuracy: null,
        updateBy: null,
        updatedAt,
      }),
    );
  }
  pipeline.sadd('attendance:open-buffers', String(session.id));
  const results = await pipeline.exec();
  if (!results || results.some(([error]) => error)) {
    throw new Error('Failed to populate Redis attendance buffer');
  }

  const flushId = `flush:${session.id}`;
  await redis.hset(
    'scheduler:data',
    flushId,
    JSON.stringify({
      id: flushId,
      type: 'attendance:flush',
      payload: { sessionId: session.id },
      attempts: 0,
    }),
  );
  await redis.zadd('scheduler:index', closeAt.getTime(), flushId);

  const jwt = new JwtService({ secret, signOptions: { expiresIn: '1h' } });
  const fixture = {
    sessionId: session.id,
    latitude: 10,
    longitude: 106,
    closeAt: closeAt.toISOString(),
    organizer: {
      userId: lecturer.id,
      token: jwt.sign({
        sub: lecturer.id,
        username: 'load-lecturer',
        role: 'organizer',
      }),
    },
    users: students.map((student, index) => ({
      userId: student.id,
      deviceId: `load-device-${String(index + 1).padStart(6, '0')}`,
      token: jwt.sign({
        sub: student.id,
        username: usernameFor(index + 1),
        role: 'participant',
      }),
    })),
  };
  mkdirSync(dirname(dataPath), { recursive: true });
  writeFileSync(dataPath, JSON.stringify(fixture));
  console.log(
    JSON.stringify({
      sessionId: session.id,
      students: students.length,
      closeAt: fixture.closeAt,
      dataPath,
    }),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.all([prisma.$disconnect(), redis.quit()]);
  });
```

```typescript
// server/attendance/scripts/verify-load.ts
import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';
import Redis from 'ioredis';
import { readFileSync } from 'node:fs';

import { PrismaClient } from '../src/prisma/generated/client';

// Tham số cấu hình: LOAD_DATA_PATH=/perf-data/load-data.json, VERIFY_PHASE='before-flush'|'after-flush'
const dataPath = process.env.LOAD_DATA_PATH ?? '/perf-data/load-data.json';
const phase = process.env.VERIFY_PHASE ?? 'before-flush';
if (phase !== 'before-flush' && phase !== 'after-flush') {
  throw new Error('VERIFY_PHASE must be before-flush or after-flush');
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');

const fixture = JSON.parse(readFileSync(dataPath, 'utf8')) as {
  sessionId: number;
  users: Array<{ userId: number }>;
};
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const redis = new Redis({
  host: process.env.REDIS_HOST ?? 'localhost',
  port: Number(process.env.REDIS_PORT ?? 6370),
});

async function main(): Promise<void> {
  const buffered = await redis.hgetall(`attendance:buffer:${fixture.sessionId}`);
  const bufferRecords = Object.values(buffered).map(
    (raw) => JSON.parse(raw) as { status: string },
  );
  const persisted = await prisma.attendanceRecord.findMany({
    where: { sessionId: fixture.sessionId },
    select: { status: true },
  });
  const expected = fixture.users.length;
  const counts = {
    sessionId: fixture.sessionId,
    phase,
    expected,
    buffer: bufferRecords.length,
    bufferPresent: bufferRecords.filter((record) => record.status === 'present')
      .length,
    postgres: persisted.length,
    postgresPresent: persisted.filter((record) => record.status === 'present')
      .length,
  };
  console.log(JSON.stringify(counts));

  if (phase === 'before-flush') {
    if (
      counts.buffer !== expected ||
      counts.bufferPresent !== expected ||
      counts.postgres !== 0
    ) {
      throw new Error('Check-in result does not match the expected roster');
    }
  } else if (
    counts.buffer !== 0 ||
    counts.postgres !== expected ||
    counts.postgresPresent !== expected
  ) {
    throw new Error('PostgreSQL flush result does not match the expected roster');
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.all([prisma.$disconnect(), redis.quit()]);
  });
```

```typescript
// server/attendance/scripts/measure-roster-init.ts
import 'dotenv/config';

import { JwtService } from '@nestjs/jwt';
import { PrismaPg } from '@prisma/adapter-pg';
import Redis from 'ioredis';

import { PrismaClient } from '../src/prisma/generated/client';

// Tham số cấu hình: API_URL=http://load-balancer, ROSTER_RUNS=5
const apiUrl = process.env.API_URL ?? 'http://load-balancer';
const runs = Number(process.env.ROSTER_RUNS ?? 5);
const secret = process.env.JWT_SECRET;
if (!secret) throw new Error('JWT_SECRET is required');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
if (!Number.isSafeInteger(runs) || runs < 1) {
  throw new Error('ROSTER_RUNS must be a positive integer');
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const redis = new Redis({
  host: process.env.REDIS_HOST ?? 'localhost',
  port: Number(process.env.REDIS_PORT ?? 6370),
});

async function main(): Promise<void> {
  const unit = await prisma.unit.findFirstOrThrow({
    where: { name: 'PERF_TEST_UNIT' },
  });
  const lecturer = await prisma.user.findUniqueOrThrow({
    where: { code: 'LOAD_LECTURER' },
  });
  const token = new JwtService({ secret }).sign(
    { sub: lecturer.id, username: 'load-lecturer', role: 'organizer' },
    { expiresIn: '10m' },
  );
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };

  const durations: number[] = [];
  for (let run = 1; run <= runs; run += 1) {
    const now = Date.now();
    const started = performance.now();
    const response = await fetch(`${apiUrl}/v0/attendance-sessions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title: `PERF_ROSTER_${now}`,
        latitude: 10,
        longitude: 106,
        radius: 100,
        openAt: new Date(now).toISOString(),
        closeAt: new Date(now + 10 * 60_000).toISOString(),
        participantCriteria: {
          unitFilter: { include: [unit.id], exclude: [] },
        },
      }),
    });
    const elapsed = performance.now() - started;
    const body = (await response.json()) as {
      success: boolean;
      data?: { id: number };
    };
    if (!response.ok || !body.success || !body.data) {
      throw new Error(`Create failed: ${response.status} ${JSON.stringify(body)}`);
    }

    const sessionId = body.data.id;
    const roster = await redis.hlen(`attendance:buffer:${sessionId}`);
    durations.push(elapsed);
    console.log(
      JSON.stringify({ run, sessionId, roster, ms: Math.round(elapsed) }),
    );

    await fetch(`${apiUrl}/v0/attendance-sessions/${sessionId}/cancel`, {
      method: 'PATCH',
      headers,
    });
  }

  const sorted = [...durations].sort((a, b) => a - b);
  const mean = durations.reduce((sum, value) => sum + value, 0) / runs;
  console.log(
    JSON.stringify({
      runs,
      minMs: Math.round(sorted[0]),
      medianMs: Math.round(sorted[Math.floor(runs / 2)]),
      meanMs: Math.round(mean),
      maxMs: Math.round(sorted[runs - 1]),
    }),
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.all([prisma.$disconnect(), redis.quit()]);
  });
```

### (d) Các lưu ý ràng buộc / rủi ro khi tách sang hệ thống khác

- **Trạng thái hiện thực của `/v1/integration`:** Các endpoint `/v1/integration` và `server/lms` hiện mới chỉ dừng ở tài liệu hợp đồng (`docs/integration/`); hệ thống đích phải tự viết module NestJS/Express hiện thực hóa hợp đồng này kèm bảng ánh xạ `externalCode`/`externalId` (vì Prisma schema hiện tại của `Unit` và `AttendanceSession` chưa có cột `externalCode`/`externalId`).
- **Xác thực người dùng ở chế độ tích hợp LMS:** Hợp đồng LMS quy định `PUT /users` **không tạo `Account` nội bộ**; do đó hệ thống đích cần bổ sung cơ chế xác minh danh tính từ LMS (ví dụ JWT/SSO có chữ ký của LMS ánh xạ qua `code` sang `User.id`) để sinh viên/giảng viên gọi được app điểm danh.
- **Lưu ý khác biệt trong `prepare-load.ts`:** `prepare-load.ts` đặt job `attendance:flush` tại đúng `closeAt.getTime()` (để test flush nhanh sau 10 phút), trong khi nghiệp vụ thật của `AttendanceSessionsService.create()` đặt job flush tại `closeAt + REVIEW_RESOLUTION_WINDOW_MS` (`+ 10 phút`). Ngoài ra, `prepare-load.ts` bỏ qua bước `POST /v0/attendance-sessions` và `initializeRoster`, nên cần kết hợp cùng `measure-roster-init.ts` để đánh giá đủ đường tạo phiên.
- **Không dùng `docker-compose.perf.yml` / `Dockerfile.perf` cho production:** File perf dùng mật khẩu mặc định (`perf`, `local-performance-test-secret`) và lưu token vào volume `perf_data`.
