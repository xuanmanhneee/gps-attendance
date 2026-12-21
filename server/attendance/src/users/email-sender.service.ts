import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import {
  AttendanceSessionErrorCode,
  AuthErrorCode,
  UserErrorCode,
} from '@gps-attendance/shared';

export interface AbsenceWarningEmail {
  recipientType: 'student' | 'admin';
  studentName: string;
  studentCode: string;
  absenceCount: number;
  courseName?: string;
  sectionCode?: string;
}

@Injectable()
export class EmailSenderService {
  private readonly logger = new Logger(EmailSenderService.name);
  private transporter?: Transporter;
  private fromAddress?: string;

  constructor(private readonly configService: ConfigService) {}

  assertAvailable(): void {
    this.getTransporter();
  }

  async sendEmailChangeCode(email: string, code: string): Promise<void> {
    const transporter = this.getTransporter();

    try {
      await transporter.sendMail({
        from: this.fromAddress,
        to: email,
        subject: 'Xác minh địa chỉ email GPS Attendance',
        text: `Mã xác minh email của bạn là ${code}. Mã có hiệu lực trong 10 phút. Nếu bạn không yêu cầu thay đổi này, hãy bỏ qua email.`,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send an email verification message (${
          error instanceof Error ? error.name : 'Unknown SMTP error'
        })`,
      );
      throw new ServiceUnavailableException({
        code: UserErrorCode.EMAIL_VERIFICATION_UNAVAILABLE,
        message: 'Không thể gửi email xác minh lúc này.',
      });
    }
  }

  async sendPasswordResetCode(email: string, code: string): Promise<void> {
    const transporter = this.getTransporter();

    try {
      await transporter.sendMail({
        from: this.fromAddress,
        to: email,
        subject: 'Mã xác nhận đặt lại mật khẩu',
        text: `Mã xác nhận đặt lại mật khẩu GPS Attendance của bạn là ${code}. Mã có hiệu lực trong 5 phút. Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.`,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send a password reset email (${error instanceof Error ? error.name : 'Unknown SMTP error'})`,
      );
      throw new ServiceUnavailableException({
        code: AuthErrorCode.PASSWORD_RESET_UNAVAILABLE,
        message: 'Không thể gửi mã đặt lại mật khẩu lúc này.',
      });
    }
  }

  async sendAbsenceWarning(
    email: string,
    warning: AbsenceWarningEmail,
  ): Promise<void> {
    const transporter = this.getTransporter();
    const subject = warning.sectionCode
      ? `Cảnh báo vắng học: ${warning.studentCode} · ${warning.sectionCode}`
      : `Cảnh báo vắng học: ${warning.studentCode}`;
    const text =
      warning.recipientType === 'student'
        ? warning.courseName && warning.sectionCode
          ? `Chào ${warning.studentName},\n\nHệ thống ghi nhận bạn đã vắng ${warning.absenceCount} buổi học trong lớp học phần ${warning.courseName} (${warning.sectionCode}).\n\nNếu thông tin chưa chính xác, vui lòng liên hệ giảng viên phụ trách để được kiểm tra.`
          : `Chào ${warning.studentName},\n\nHệ thống ghi nhận bạn đã vắng ${warning.absenceCount} buổi học.\n\nNếu thông tin chưa chính xác, vui lòng liên hệ quản trị viên.`
        : `Cảnh báo vắng học\n\nSinh viên: ${warning.studentName} (${warning.studentCode})\nTổng số buổi vắng đã ghi nhận: ${warning.absenceCount}.`;

    try {
      await transporter.sendMail({
        from: this.fromAddress,
        to: email,
        subject,
        text,
      });
    } catch (error) {
      this.logger.error(
        `Failed to send an attendance absence alert (${error instanceof Error ? error.name : 'Unknown SMTP error'})`,
      );
      throw new ServiceUnavailableException({
        code: AttendanceSessionErrorCode.ABSENCE_ALERT_EMAIL_UNAVAILABLE,
        message: 'Không thể gửi cảnh báo vắng học lúc này.',
      });
    }
  }

  private getTransporter(): Transporter {
    if (this.transporter) return this.transporter;

    const host = this.configService.get<string>('EMAIL_SMTP_HOST')?.trim();
    const from = this.configService.get<string>('EMAIL_FROM')?.trim();
    const portValue =
      this.configService.get<string>('EMAIL_SMTP_PORT') ?? '587';
    const secureValue = this.configService.get<string>('EMAIL_SMTP_SECURE');
    const user = this.configService.get<string>('EMAIL_SMTP_USER')?.trim();
    const password = this.configService.get<string>('EMAIL_SMTP_PASSWORD');
    const port = Number(portValue);

    if (
      !host ||
      !from ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      (secureValue !== undefined &&
        !['true', 'false'].includes(secureValue.toLowerCase())) ||
      Boolean(user) !== Boolean(password)
    ) {
      throw new ServiceUnavailableException({
        code: UserErrorCode.EMAIL_VERIFICATION_UNAVAILABLE,
        message: 'Dịch vụ gửi email xác minh chưa được cấu hình đầy đủ.',
      });
    }

    this.fromAddress = from;
    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: secureValue ? secureValue.toLowerCase() === 'true' : port === 465,
      ...(user && password ? { auth: { user, pass: password } } : {}),
    });

    return this.transporter;
  }
}
