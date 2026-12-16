import { Injectable } from '@nestjs/common';
import type { AttendanceValidationReason } from '@gps-attendance/shared';

import {
  AttendanceValidationInput,
  AttendanceValidationResult,
} from './attendance-validation.types';
import { AccuracyCheck } from './checks/accuracy.check';
import { LocationCheck } from './checks/location.check';
import { LocationTimestampCheck } from './checks/location-timestamp.check';
import { MockLocationCheck } from './checks/mock-location.check';

type Reasons = [AttendanceValidationReason, ...AttendanceValidationReason[]];

const QR_MAX_ACCURACY_METERS = 75;

export function canResolveLowAccuracyWithQr(accuracy: number): boolean {
  return accuracy > 0 && accuracy <= QR_MAX_ACCURACY_METERS;
}

/**
 * Quyết định kết quả điểm danh bằng luật rõ ràng thay cho điểm số:
 *
 * - REJECTED: bằng chứng sai rõ ràng (vị trí giả, dữ liệu vị trí cũ, ngoài bán
 *   kính, integrity sai). Trả đủ mọi lý do để người dùng biết cần sửa gì.
 * - REVIEW: không chứng minh được nhưng cũng chưa chắc gian lận (GPS kém,
 *   thiết bị không có integrity). Organizer quyết định.
 * - VALID: không có tín hiệu nào ở trên.
 *
 * Bản cũ cộng điểm có trọng số; vì mọi hệ số đều nhị phân nên nhánh REVIEW
 * không bao giờ đạt được và một chuỗi integrity bất kỳ được tính là hợp lệ.
 */
@Injectable()
export class CheckInValidationService {
  constructor(
    private readonly mockLocationCheck: MockLocationCheck,
    private readonly locationCheck: LocationCheck,
    private readonly locationTimestampCheck: LocationTimestampCheck,
    private readonly accuracyCheck: AccuracyCheck,
  ) {}

  readonly qrMaxAccuracyMeters = QR_MAX_ACCURACY_METERS;

  get maxAccuracyMeters() {
    return this.accuracyCheck.maxAccuracyMeters;
  }

  validate(input: AttendanceValidationInput): AttendanceValidationResult {
    const rejected: AttendanceValidationReason[] = [];
    const review: AttendanceValidationReason[] = [];
    let inside = false;

    if (this.mockLocationCheck.evaluate(input.location).coefficient === 0) {
      rejected.push('MOCK_LOCATION');
    }

    const timestamp = this.locationTimestampCheck.evaluate(
      input.location,
      input.checkedInAt,
    );
    if (!timestamp.isValid) {
      rejected.push('INVALID_LOCATION_TIMESTAMP');
    }

    // Dữ liệu vị trí đã bị từ chối thì khoảng cách không còn ý nghĩa.
    if (rejected.length === 0) {
      const location = this.locationCheck.evaluate(
        input.location,
        input.session,
      );
      inside = location.coefficient === 1;
      if (location.coefficient === 0) {
        if (
          this.accuracyCheck.evaluate(input.location).isSuspicious ||
          location.distance - input.location.accuracy > input.session.radius
        )
          rejected.push('OUT_OF_RANGE');
        else if (!input.qrVerified) review.push('UNCERTAIN_BOUNDARY');
      }
    }

    if (input.signals.integrity === 'invalid') {
      rejected.push('INTEGRITY_FAILED');
    }

    if (rejected.length > 0) {
      return { status: 'REJECTED', reasons: rejected as Reasons };
    }

    if (this.accuracyCheck.evaluate(input.location).isSuspicious) {
      review.push('LOW_ACCURACY');
    }
    if (input.signals.integrity === 'unavailable') {
      review.push('INTEGRITY_UNAVAILABLE');
    }

    if (review.length > 0) {
      const { accuracy } = input.location;
      const weakGps =
        inside &&
        review.length === 1 &&
        review[0] === 'LOW_ACCURACY' &&
        canResolveLowAccuracyWithQr(accuracy);
      // QR chỉ bù sai số khi toàn bộ vùng GPS nằm trong phiên.
      if (weakGps && input.qrVerified) return { status: 'VALID' };
      return {
        status: 'REVIEW',
        reasons: review as Reasons,

        ...(weakGps &&
          input.signals.cleanDevice && { gpsCandidate: true as const }),
      };
    }
    return { status: 'VALID' };
  }
}
