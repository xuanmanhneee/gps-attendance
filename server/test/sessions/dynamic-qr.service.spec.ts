import { issueQr, verifyQr } from '../../src/sessions/dynamic-qr.service';

it('QR dùng chung đúng phiên, hết hạn sau 30 giây và chống sửa', () => {
  const previous = process.env.ATTENDANCE_QR_SECRET;
  try {
    process.env.ATTENDANCE_QR_SECRET = 'x'.repeat(31);
    expect(() => issueQr(1)).toThrow();
    process.env.ATTENDANCE_QR_SECRET = 'x'.repeat(32);
    const now = Date.now();
    const { token } = issueQr(1, now);
    expect(verifyQr(token, 1, now)).toBe(true);
    expect(verifyQr(token, 1, now + 29999)).toBe(true);
    expect(verifyQr(token, 1, now + 30000)).toBe(false);
    expect(verifyQr(token, 2, now)).toBe(false);
    expect(verifyQr(token, 1, now - 1)).toBe(false);
    expect(verifyQr(token + 'x', 1, now)).toBe(false);
    expect(verifyQr(token.replace(/^\d+/, String(now - 1)), 1, now)).toBe(
      false,
    );
  } finally {
    if (previous === undefined) delete process.env.ATTENDANCE_QR_SECRET;
    else process.env.ATTENDANCE_QR_SECRET = previous;
  }
});
