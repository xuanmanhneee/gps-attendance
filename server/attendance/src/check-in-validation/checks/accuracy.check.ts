import { Injectable } from '@nestjs/common';

import type { Location } from '@gps-attendance/shared';

import type { AccuracyCheckResult } from '../attendance-validation.types';

// Luật bán kính đã từ chối accuracy lớn hơn bán kính phiên, nên ngưỡng này chỉ
// có tác dụng khi accuracy nằm giữa ngưỡng và bán kính (vd 60 m với phiên 100 m).
const DEFAULT_MAX_ACCURACY_METERS = 50;

/**
 * Độ chính xác GPS do client tự khai. Hai trường hợp đáng ngờ:
 * - quá thấp (sai số lớn): vị trí không đủ tin để tự động chấp nhận;
 * - `<= 0`: thiết bị thật không báo sai số bằng 0, thường là dữ liệu bịa để
 *   lọt qua điều kiện `khoảng cách + accuracy <= bán kính`.
 * Cả hai chuyển organizer duyệt, không từ chối cứng vì trong nhà GPS hay lệch.
 */
@Injectable()
export class AccuracyCheck {
  private readonly maxAccuracyMeters = readMaxAccuracy();

  evaluate(location: Location): AccuracyCheckResult {
    const { accuracy } = location;
    return {
      isSuspicious:
        !Number.isFinite(accuracy) ||
        accuracy <= 0 ||
        accuracy > this.maxAccuracyMeters,
    };
  }
}

function readMaxAccuracy(): number {
  const value = Number(process.env.ATTENDANCE_MAX_ACCURACY_M);
  return Number.isFinite(value) && value > 0
    ? value
    : DEFAULT_MAX_ACCURACY_METERS;
}
