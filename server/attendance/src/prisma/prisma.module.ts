import { Global, Module } from '@nestjs/common';
import { DatabaseModule } from '../common/database/database.module';

/**
 * Re-export DatabaseModule để giữ tương thích import cũ nhưng đảm bảo chỉ tồn tại
 * duy nhất 1 singleton PrismaService và 1 pg.Pool trên mỗi process Node.js.
 */
@Global()
@Module({
  imports: [DatabaseModule],
  exports: [DatabaseModule],
})
export class PrismaModule {}
