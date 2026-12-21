import { ServiceUnavailableException } from '@nestjs/common';
import { AbsenceAlertService } from './absence-alert.service';

describe('AbsenceAlertService.sendManualWarnings', () => {
  const eligibleUser = {
    id: 1,
    role: 'participant',
    code: 'SV001',
    fullname: 'Sinh viên A',
    email: 'student@example.edu.vn',
    emailVerified: true,
  };
  const makeHistory = (
    sessionId: number,
    status: string,
    sessionStatus = 'closed',
  ) => ({ sessionId, status, sessionStatus });

  let service: AbsenceAlertService;
  let records: { findDetailedHistoryByUser: jest.Mock };
  let users: { findByIds: jest.Mock };
  let emailSender: { sendAbsenceWarning: jest.Mock };
  let redis: { get: jest.Mock; set: jest.Mock };
  let config: { get: jest.Mock };
  let deliveredKeys: Set<string>;

  beforeEach(() => {
    deliveredKeys = new Set();
    records = {
      findDetailedHistoryByUser: jest.fn().mockImplementation((userId) =>
        Promise.resolve(
          userId === eligibleUser.id
            ? [
                makeHistory(41, 'absent'),
                makeHistory(40, 'absent'),
                makeHistory(39, 'absent', 'pending'),
              ]
            : [makeHistory(41, 'absent')],
        ),
      ),
    };
    users = {
      findByIds: jest.fn().mockResolvedValue([
        eligibleUser,
        {
          id: 2,
          role: 'participant',
          code: 'SV002',
          fullname: 'Sinh viên B',
          email: 'unverified@example.edu.vn',
          emailVerified: false,
        },
      ]),
    };
    emailSender = {
      sendAbsenceWarning: jest.fn().mockResolvedValue(undefined),
    };
    redis = {
      get: jest.fn((key: string) =>
        Promise.resolve(deliveredKeys.has(key) ? 'sent' : null),
      ),
      set: jest.fn((key: string) => {
        deliveredKeys.add(key);
        return Promise.resolve('OK');
      }),
    };
    config = {
      get: jest.fn().mockReturnValue('admin1@example.edu.vn, admin2@example.edu.vn'),
    };
    service = new AbsenceAlertService(
      records as never,
      users as never,
      emailSender as never,
      redis as never,
      config as never,
    );
  });

  it('sends only selected students with two or more closed absences', async () => {
    const result = await service.sendManualWarnings([1, 2]);

    expect(result).toEqual({
      selectedStudentCount: 2,
      eligibleStudentCount: 1,
      sentStudentEmailCount: 1,
      sentAdminEmailCount: 2,
      skippedStudentEmailCount: 0,
      skippedStudentCount: 1,
      alreadySentCount: 0,
      failedDeliveryCount: 0,
    });
    expect(emailSender.sendAbsenceWarning).toHaveBeenCalledTimes(3);
    expect(emailSender.sendAbsenceWarning).toHaveBeenCalledWith(
      eligibleUser.email,
      expect.objectContaining({
        recipientType: 'student',
        absenceCount: 2,
        studentCode: eligibleUser.code,
      }),
    );
    expect(emailSender.sendAbsenceWarning).toHaveBeenCalledWith(
      'admin1@example.edu.vn',
      expect.objectContaining({ recipientType: 'admin', absenceCount: 2 }),
    );
    expect(
      records.findDetailedHistoryByUser.mock.calls.some(
        ([userId]) => userId === 2,
      ),
    ).toBe(true);
  });

  it('sends section feedback only for students with at least three absences', async () => {
    const unverifiedUser = {
      ...eligibleUser,
      id: 3,
      code: 'SV003',
      email: 'unverified@example.edu.vn',
      emailVerified: false,
    };
    users.findByIds.mockResolvedValue([eligibleUser, unverifiedUser]);

    const result = await service.sendSectionWarnings(
      { id: 14, code: 'CT1101-A1', courseName: 'Nhập môn CNTT' },
      [
        { id: eligibleUser.id, absentCount: 3 },
        { id: 2, absentCount: 2 },
        { id: unverifiedUser.id, absentCount: 4 },
        { id: 4, absentCount: 5 },
      ],
      [eligibleUser.id, unverifiedUser.id],
    );

    expect(result).toEqual({
      selectedStudentCount: 2,
      eligibleStudentCount: 2,
      sentStudentEmailCount: 1,
      sentAdminEmailCount: 0,
      skippedStudentEmailCount: 1,
      skippedStudentCount: 0,
      alreadySentCount: 0,
      failedDeliveryCount: 0,
    });
    expect(users.findByIds).toHaveBeenCalledWith([eligibleUser.id, 3]);
    expect(emailSender.sendAbsenceWarning).toHaveBeenCalledTimes(1);
    expect(emailSender.sendAbsenceWarning).toHaveBeenCalledWith(
      eligibleUser.email,
      expect.objectContaining({
        recipientType: 'student',
        absenceCount: 3,
        courseName: 'Nhập môn CNTT',
        sectionCode: 'CT1101-A1',
      }),
    );
  });

  it('lists section candidates with verified-email eligibility', async () => {
    users.findByIds.mockResolvedValue([
      eligibleUser,
      {
        id: 2,
        role: 'participant',
        code: 'SV002',
        fullname: 'Sinh viên B',
        email: null,
        emailVerified: false,
      },
    ]);

    await expect(
      service.listSectionWarningCandidates([
        { id: eligibleUser.id, absentCount: 3 },
        { id: 2, absentCount: 4 },
        { id: 3, absentCount: 2 },
      ]),
    ).resolves.toEqual([
      {
        userId: eligibleUser.id,
        studentCode: eligibleUser.code,
        fullname: eligibleUser.fullname,
        absentCount: 3,
        hasVerifiedEmail: true,
      },
      {
        userId: 2,
        studentCode: 'SV002',
        fullname: 'Sinh viên B',
        absentCount: 4,
        hasVerifiedEmail: false,
      },
    ]);
  });

  it('sends admin notice but skips a student whose email is unverified', async () => {
    users.findByIds.mockResolvedValue([
      { ...eligibleUser, emailVerified: false },
    ]);

    const result = await service.sendManualWarnings([1]);

    expect(result).toMatchObject({
      eligibleStudentCount: 1,
      sentStudentEmailCount: 0,
      sentAdminEmailCount: 2,
      skippedStudentEmailCount: 1,
    });
    expect(emailSender.sendAbsenceWarning).not.toHaveBeenCalledWith(
      eligibleUser.email,
      expect.anything(),
    );
  });

  it('sends the student email after verification without resending admin notices', async () => {
    users.findByIds
      .mockResolvedValueOnce([{ ...eligibleUser, emailVerified: false }])
      .mockResolvedValueOnce([{ ...eligibleUser, emailVerified: true }]);

    await service.sendManualWarnings([1]);
    const result = await service.sendManualWarnings([1]);

    expect(result).toMatchObject({
      sentStudentEmailCount: 1,
      sentAdminEmailCount: 0,
      skippedStudentEmailCount: 0,
      alreadySentCount: 2,
    });
    expect(emailSender.sendAbsenceWarning).toHaveBeenCalledTimes(3);
    expect(emailSender.sendAbsenceWarning).toHaveBeenLastCalledWith(
      eligibleUser.email,
      expect.objectContaining({ recipientType: 'student', absenceCount: 2 }),
    );
  });

  it('does not send duplicate emails for the same absence count', async () => {
    await service.sendManualWarnings([1]);
    const repeatedResult = await service.sendManualWarnings([1]);

    expect(repeatedResult.alreadySentCount).toBe(3);
    expect(emailSender.sendAbsenceWarning).toHaveBeenCalledTimes(3);
  });

  it('reports failed deliveries without marking them as sent', async () => {
    emailSender.sendAbsenceWarning.mockRejectedValue(new Error('SMTP failed'));

    const result = await service.sendManualWarnings([1]);

    expect(result.failedDeliveryCount).toBe(3);
    expect(result.sentStudentEmailCount).toBe(0);
    expect(redis.set).not.toHaveBeenCalled();
  });

  it('requires configured admin recipients before sending an eligible batch', async () => {
    config.get.mockReturnValue('');

    await expect(service.sendManualWarnings([1])).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(emailSender.sendAbsenceWarning).not.toHaveBeenCalled();
  });

  it('skips non-participant accounts even if they have absence records', async () => {
    users.findByIds.mockResolvedValue([{ ...eligibleUser, role: 'organizer' }]);

    const result = await service.sendManualWarnings([1]);

    expect(result.eligibleStudentCount).toBe(0);
    expect(result.skippedStudentCount).toBe(1);
    expect(emailSender.sendAbsenceWarning).not.toHaveBeenCalled();
  });
});
