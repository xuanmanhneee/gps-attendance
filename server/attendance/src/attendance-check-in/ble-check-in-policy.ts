import type {
  AttendanceCheckInReason,
  AttendanceValidationStatus,
} from '@gps-attendance/shared';
import type { BleAssessment } from '../attendance-sessions/dynamic-ble-beacon.service';

export function resolveBleCheckInPolicy(input: {
  gpsStatus: AttendanceValidationStatus;
  gpsReasons: AttendanceCheckInReason[];
  ble: BleAssessment;
  bleEvidenceDetected: boolean;
  qrTokenVerified: boolean;
  locationAccuracy: number;
}): {
  status: AttendanceValidationStatus;
  reasons: AttendanceCheckInReason[];
  indoorQrOverride: boolean;
} {
  const { gpsStatus, gpsReasons, ble } = input;
  const reasons = [...gpsReasons];
  let status = gpsStatus;
  let indoorQrOverride = false;
  const gpsReviewHasOnlyLocationUncertainty =
    gpsStatus === 'REVIEW' &&
    gpsReasons.length > 0 &&
    gpsReasons.every(
      (reason) =>
        reason === 'UNCERTAIN_BOUNDARY' ||
        reason === 'LOW_LOCATION_ACCURACY',
    );

  if (
    gpsStatus === 'REJECTED' &&
    gpsReasons.length > 0 &&
    gpsReasons.every((reason) => reason === 'OUT_OF_RANGE') &&
    ble.passed
  ) {
    status = 'REVIEW';
    reasons.push('BLE_VERIFIED');
  } else if (
    ble.passed &&
    (gpsStatus === 'VALID' || gpsReviewHasOnlyLocationUncertainty)
  ) {
    status = 'VALID';
    reasons.push('BLE_VERIFIED');
  }

  if (ble.mode === 'REQUIRED' || input.bleEvidenceDetected) {
    if (
      ble.mode === 'REQUIRED' &&
      !ble.passed &&
      gpsStatus !== 'REJECTED'
    ) {
      status = 'REVIEW';
      reasons.push('BLE_REQUIRED');
    }
    if (ble.reason) reasons.push(ble.reason);
  }

  const qrCanResolveRequiredBle =
    ble.mode === 'REQUIRED' && !ble.passed && gpsStatus === 'VALID';
  const qrCanResolveIndoorLocation =
    gpsStatus === 'REVIEW' &&
    (gpsReasons.includes('UNCERTAIN_BOUNDARY') ||
      (input.locationAccuracy > 25 &&
        gpsReasons.includes('LOW_LOCATION_ACCURACY')));
  if (
    input.qrTokenVerified &&
    gpsStatus !== 'REJECTED' &&
    (qrCanResolveRequiredBle || qrCanResolveIndoorLocation)
  ) {
    status = 'VALID';
    indoorQrOverride = true;
  }

  return { status, reasons, indoorQrOverride };
}
