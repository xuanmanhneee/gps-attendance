import { riskLevel } from '@gps-attendance/shared';
import { riskKinds, activeRisk } from '../../src/risk/risk-policy';
import { RiskService } from '../../src/risk/risk.service';
import { requestEntries } from '../../src/audit-log/request-audit';
import type { RequestActivity } from '../../src/audit-log/request-activity';

describe('cờ rủi ro', () => {
  const attempt: RequestActivity = {
    member: true,
    userId: 5,
    sessionId: 2,
    result: 'REJECTED',
    device: 'verified',
  };
  it('chỉ ghi một lỗi trùng thiết bị cho người thử, không cộng thêm dùng chung', () => {
    const events = requestEntries('/v0/attendance/check-in', 201, {
      ...attempt,
      shared: true,
      reasons: ['DUPLICATE_DEVICE'],
    });
    expect(events.flatMap((e) => e.flags ?? [])).toEqual([
      { userId: 5, sessionId: 2, device: 'verified', kind: 'DUPLICATE_DEVICE' },
    ]);
  });
  it('không phạt lỗi mạng, vị trí xa, chữ ký thiếu hoặc nonce cũ', () => {
    for (const reason of [
      'OUT_OF_RANGE',
      'INTEGRITY_UNAVAILABLE',
      'INVALID_DEVICE_PROOF',
      'DEVICE_UNVERIFIED',
      'INVALID_CHALLENGE',
      'INTEGRITY_FAILED',
    ]) {
      expect(riskKinds({ ...attempt, reasons: [reason] })).toEqual([]);
    }
    expect(
      riskKinds({ ...attempt, member: false, reasons: ['MOCK_LOCATION'] }),
    ).toEqual([]);
  });
  it('ghi đúng tín hiệu có bằng chứng', () => {
    expect(riskKinds({ ...attempt, reasons: ['MOCK_LOCATION'] })).toEqual([
      'MOCK_LOCATION',
    ]);
    expect(
      riskKinds({
        ...attempt,
        badSignature: true,
        reasons: ['INVALID_DEVICE_PROOF'],
      }),
    ).toEqual(['DEVICE_SIGNATURE']);
    expect(
      riskKinds({
        ...attempt,
        badCertificate: true,
        badDevice: true,
        reasons: ['INTEGRITY_FAILED'],
      }),
    ).toEqual(['APP_SIGNATURE', 'DEVICE_INTEGRITY']);
    expect(riskKinds({ ...attempt, shared: true, result: 'REVIEW' })).toEqual(
      [],
    );
  });
  it('chỉ tính các cờ đang mở và đã xác nhận trong 30 ngày', () => {
    const now = Date.now();
    const filter = activeRisk();
    expect(filter.createdAt.gt.getTime() - now).toBeCloseTo(-30 * 86400000, -2);
    expect(filter.status.in).toEqual(['OPEN', 'CONFIRMED']);
    expect([0, 19, 20, 39, 40, 69, 70, 99, 100].map(riskLevel)).toEqual([
      'normal',
      'normal',
      'warning',
      'warning',
      'review',
      'review',
      'high',
      'high',
      'critical',
    ]);
  });
  it('không cho người tham gia hay organizer tự xử lý', async () => {
    const change = jest.fn().mockResolvedValue(true);
    const service = new RiskService({
      alerts: jest.fn(),
      score: jest.fn(),
      list: jest.fn(),
      change,
    });
    for (const role of ['participant', 'organizer'] as const) {
      const actor = { userId: 5, username: 'demo', role };
      for (const action of [
        'LOCK',
        'UNLOCK',
        'DISMISS',
        'CONFIRM',
        'CLEAR',
      ] as const) {
        await expect(
          service.change(actor, 2, { action, note: 'test' }),
        ).rejects.toMatchObject({ status: 403 });
      }
    }
    expect(change).not.toHaveBeenCalled();
  });
});
