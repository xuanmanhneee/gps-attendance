import { AttendanceRecordController } from './attendance-record.controller';

describe('AttendanceRecordController.findStudentHistory', () => {
  it('returns the selected student attendance history', async () => {
    const history = [
      {
        id: 8,
        sessionId: 12,
        sessionTitle: 'Lập trình di động',
        sessionStatus: 'closed' as const,
        openAt: '2026-12-01T01:00:00.000Z',
        closeAt: '2026-12-01T02:00:00.000Z',
        radius: 50,
        sessionLatitude: 10,
        sessionLongitude: 106,
        status: 'absent' as const,
        checkedInAt: null,
        deviceId: null,
        latitude: null,
        longitude: null,
        accuracy: null,
        distanceMeters: null,
      },
    ];
    const attendanceRecordsService = {
      findDetailedHistoryByUser: jest.fn().mockResolvedValue(history),
    };
    const absenceAlertService = { sendManualWarnings: jest.fn() };
    const controller = new AttendanceRecordController(
      attendanceRecordsService as never,
      absenceAlertService as never,
    );

    await expect(controller.findStudentHistory(2312631)).resolves.toEqual({
      success: true,
      data: history,
    });
    expect(
      attendanceRecordsService.findDetailedHistoryByUser,
    ).toHaveBeenCalledWith(2312631);
  });

  it('sends a manual alert batch for the selected students', async () => {
    const result = {
      selectedStudentCount: 2,
      eligibleStudentCount: 2,
      sentStudentEmailCount: 2,
      sentAdminEmailCount: 2,
      skippedStudentEmailCount: 0,
      skippedStudentCount: 0,
      alreadySentCount: 0,
      failedDeliveryCount: 0,
    };
    const attendanceRecordsService = { findDetailedHistoryByUser: jest.fn() };
    const absenceAlertService = {
      sendManualWarnings: jest.fn().mockResolvedValue(result),
    };
    const controller = new AttendanceRecordController(
      attendanceRecordsService as never,
      absenceAlertService as never,
    );

    await expect(
      controller.sendAbsenceAlerts({ userIds: [1, 2] }),
    ).resolves.toEqual({ success: true, data: result });
    expect(absenceAlertService.sendManualWarnings).toHaveBeenCalledWith([1, 2]);
  });
});
