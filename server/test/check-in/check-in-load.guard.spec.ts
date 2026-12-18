import type { ExecutionContext } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import { CheckInLoadGuard } from '../../src/check-in/check-in-load.guard';

it('trả chỗ khi đóng kết nối và bỏ qua người đã rời hàng chờ', async () => {
  const guard = new CheckInLoadGuard();
  const enter = (response: EventEmitter) =>
    guard.canActivate({
      switchToHttp: () => ({ getResponse: () => response }),
    } as unknown as ExecutionContext);
  const active = Array.from({ length: 128 }, () => new EventEmitter());
  await Promise.all(active.map(enter));
  const closed = Object.assign(new EventEmitter(), { destroyed: false });
  const waiting = enter(closed);
  closed.destroyed = true;
  const next = enter(new EventEmitter());
  active[0].emit('close');
  await expect(waiting).resolves.toBe(false);
  await expect(next).resolves.toBe(true);
});
