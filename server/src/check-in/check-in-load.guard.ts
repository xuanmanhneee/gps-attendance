import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { ConcurrencyGate } from '../common/concurrency/concurrency-gate';

@Injectable()
export class CheckInLoadGuard implements CanActivate {
  // Hai bước dùng chung hàng đợi FIFO trước khi JWT lấy kết nối PostgreSQL.
  private readonly gate = new ConcurrencyGate(128, 10_000);

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const response = context.switchToHttp().getResponse<Response>();
    await this.gate.acquire();
    if (response.destroyed) {
      this.gate.release();
      return false;
    }
    response.once('close', () => this.gate.release());
    return true;
  }
}
