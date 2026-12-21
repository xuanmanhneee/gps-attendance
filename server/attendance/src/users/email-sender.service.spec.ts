import * as nodemailer from 'nodemailer';
import { EmailSenderService } from './email-sender.service';

describe('EmailSenderService.sendAbsenceWarning', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sends the absence count through the configured SMTP sender', async () => {
    let sentMessage: nodemailer.SendMailOptions | undefined;
    const sendMail = jest.fn((message: nodemailer.SendMailOptions) => {
      sentMessage = message;
      return Promise.resolve();
    });
    jest
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({ sendMail } as never);
    const config = {
      get: jest.fn((key: string) => {
        const values: Record<string, string> = {
          EMAIL_SMTP_HOST: 'smtp.example.edu.vn',
          EMAIL_SMTP_PORT: '587',
          EMAIL_SMTP_SECURE: 'false',
          EMAIL_SMTP_USER: 'sender@example.edu.vn',
          EMAIL_SMTP_PASSWORD: 'local-test-password',
          EMAIL_FROM: 'sender@example.edu.vn',
        };
        return values[key];
      }),
    };
    const service = new EmailSenderService(config as never);

    await service.sendAbsenceWarning('student@example.edu.vn', {
      recipientType: 'student',
      studentName: 'Sinh viên A',
      studentCode: 'SV001',
      absenceCount: 3,
      courseName: 'Nhập môn CNTT',
      sectionCode: 'CT1101-A1',
    });

    expect(sentMessage).toMatchObject({
      from: 'sender@example.edu.vn',
      to: 'student@example.edu.vn',
      subject: 'Cảnh báo vắng học: SV001 · CT1101-A1',
    });
    expect(sentMessage?.text).toContain(
      'Hệ thống ghi nhận bạn đã vắng 3 buổi học trong lớp học phần Nhập môn CNTT (CT1101-A1).',
    );
  });
});
