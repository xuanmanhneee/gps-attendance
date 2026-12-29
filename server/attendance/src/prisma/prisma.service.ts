// Re-export PrismaService dùng chung từ DatabaseModule để toàn bộ ứng dụng chỉ mở 1 pg.Pool duy nhất.
export { PrismaService } from '../common/database/prisma.service';
