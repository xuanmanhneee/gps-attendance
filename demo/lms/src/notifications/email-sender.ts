import type { LmsEmailDeliveryStatus } from "../database/lms.repository.ts";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  metadata?: Record<string, unknown>;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<LmsEmailDeliveryStatus>;
}

export interface SmtpConfig {
  host: string;
  port: number;
  from: string;
  user?: string;
  pass?: string;
  secure?: boolean;
  starttls?: boolean;
}

function toBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function encodeHeaderUtf8(value: string): string {
  // Dùng RFC 2047 Base64 để tiêu đề tiếng Việt hiển thị chuẩn trên MailHog & Gmail
  return `=?UTF-8?B?${toBase64Utf8(value)}?=`;
}

function escapeSmtpBody(body: string): string {
  return body.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
}

class SmtpLineReader {
  private buffer = "";
  private readonly decoder = new TextDecoder();

  constructor(private readonly conn: Deno.Conn) {}

  async readResponse(): Promise<{ code: number; lines: string[] }> {
    const lines: string[] = [];
    while (true) {
      const idx = this.buffer.indexOf("\n");
      if (idx === -1) {
        const chunk = new Uint8Array(4096);
        const n = await this.conn.read(chunk);
        if (n === null) {
          throw new Error("SMTP connection closed unexpectedly");
        }
        this.buffer += this.decoder.decode(chunk.subarray(0, n), {
          stream: true,
        });
        continue;
      }
      const rawLine = this.buffer.slice(0, idx).replace(/\r$/, "");
      this.buffer = this.buffer.slice(idx + 1);
      lines.push(rawLine);
      // Multi-line response has "-" after 3-digit code; final line has space
      if (/^\d{3} /.test(rawLine)) {
        return { code: Number(rawLine.slice(0, 3)), lines };
      }
    }
  }
}

export class SmtpEmailSender implements EmailSender {
  private readonly encoder = new TextEncoder();

  constructor(private readonly config: SmtpConfig) {}

  private async writeCommand(conn: Deno.Conn, command: string): Promise<void> {
    const data = this.encoder.encode(`${command}\r\n`);
    let written = 0;
    while (written < data.length) {
      written += await conn.write(data.subarray(written));
    }
  }

  private async expectCode(
    reader: SmtpLineReader,
    allowedCodes: number[],
    step: string,
  ): Promise<{ code: number; lines: string[] }> {
    const res = await reader.readResponse();
    if (!allowedCodes.includes(res.code)) {
      throw new Error(
        `SMTP ${step} failed (${res.code}): ${res.lines.join(" | ")}`,
      );
    }
    return res;
  }

  async send(message: EmailMessage): Promise<LmsEmailDeliveryStatus> {
    if (!message.to.trim()) return "no_email";
    let conn: Deno.Conn | null = null;
    try {
      const useImplicitTls = this.config.secure ?? this.config.port === 465;
      conn = useImplicitTls
        ? await Deno.connectTls({
          hostname: this.config.host,
          port: this.config.port,
        })
        : await Deno.connect({
          hostname: this.config.host,
          port: this.config.port,
        });

      let reader = new SmtpLineReader(conn);
      await this.expectCode(reader, [220], "greeting");

      await this.writeCommand(conn, "EHLO dlu-lms.local");
      let ehlo = await this.expectCode(reader, [250], "EHLO");

      const supportsStartTls = ehlo.lines.some((line) =>
        line.toUpperCase().includes("STARTTLS")
      );
      if (
        !useImplicitTls &&
        supportsStartTls &&
        this.config.starttls !== false
      ) {
        await this.writeCommand(conn, "STARTTLS");
        await this.expectCode(reader, [220], "STARTTLS");
        conn = await Deno.startTls(conn as Deno.TcpConn, {
          hostname: this.config.host,
        });
        reader = new SmtpLineReader(conn);
        await this.writeCommand(conn, "EHLO dlu-lms.local");
        ehlo = await this.expectCode(reader, [250], "EHLO after STARTTLS");
      }

      if (this.config.user && this.config.pass) {
        await this.writeCommand(conn, "AUTH LOGIN");
        await this.expectCode(reader, [334], "AUTH LOGIN");
        await this.writeCommand(conn, toBase64Utf8(this.config.user));
        await this.expectCode(reader, [334], "AUTH USER");
        await this.writeCommand(conn, toBase64Utf8(this.config.pass));
        await this.expectCode(reader, [235], "AUTH PASS");
      }

      await this.writeCommand(conn, `MAIL FROM:<${this.config.from}>`);
      await this.expectCode(reader, [250], "MAIL FROM");

      await this.writeCommand(conn, `RCPT TO:<${message.to.trim()}>`);
      await this.expectCode(reader, [250, 251], "RCPT TO");

      await this.writeCommand(conn, "DATA");
      await this.expectCode(reader, [354], "DATA");

      const dateHeader = new Date().toUTCString();
      const mimeHeaders = [
        `From: DLU LMS <${this.config.from}>`,
        `To: <${message.to.trim()}>`,
        `Subject: ${encodeHeaderUtf8(message.subject)}`,
        `Date: ${dateHeader}`,
        "MIME-Version: 1.0",
        'Content-Type: text/plain; charset="UTF-8"',
        "Content-Transfer-Encoding: base64",
      ].join("\r\n");

      const bodyBase64 = toBase64Utf8(message.text)
        .replace(/.{1,76}/g, "$&\r\n")
        .trimEnd();
      const payload = `${mimeHeaders}\r\n\r\n${escapeSmtpBody(bodyBase64)}\r\n.`;
      await this.writeCommand(conn, payload);
      await this.expectCode(reader, [250], "DATA end");

      await this.writeCommand(conn, "QUIT");
      try {
        await reader.readResponse();
      } catch {
        // Một số SMTP server đóng socket ngay sau QUIT
      }
      return "sent";
    } catch (error) {
      console.error(
        `[LMS-MAIL][smtp-failed] host=${this.config.host}:${this.config.port} to=${message.to}:`,
        error instanceof Error ? error.message : error,
      );
      return "failed";
    } finally {
      if (conn) {
        try {
          conn.close();
        } catch {
          // ignore
        }
      }
    }
  }
}

export class WebhookEmailSender implements EmailSender {
  constructor(
    private readonly webhookUrl = Deno.env.get("LMS_MAIL_WEBHOOK_URL") ?? "",
    private readonly apiKey = Deno.env.get("LMS_MAIL_WEBHOOK_KEY") ?? "",
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async send(message: EmailMessage): Promise<LmsEmailDeliveryStatus> {
    if (!message.to.trim()) return "no_email";
    if (!this.webhookUrl.trim()) {
      // Môi trường local/demo chưa cấu hình SMTP/mail gateway: ghi nhận trạng thái simulated
      console.info(
        `[LMS-MAIL][simulated] to=${message.to} subject="${message.subject}"`,
      );
      return "simulated";
    }
    try {
      const headers: Record<string, string> = {
        "content-type": "application/json",
      };
      if (this.apiKey.trim()) {
        headers["authorization"] = `Bearer ${this.apiKey.trim()}`;
      }
      const response = await this.fetcher(this.webhookUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(5_000),
      });
      return response.ok ? "sent" : "failed";
    } catch {
      return "failed";
    }
  }
}

/**
 * Chọn kênh gửi email theo biến môi trường:
 * 1. SMTP (MailHog local hoặc SMTP thật như Gmail/Brevo/Mailtrap) khi có SMTP_HOST
 * 2. Webhook mail gateway khi có LMS_MAIL_WEBHOOK_URL
 * 3. Fallback simulated nếu chưa cấu hình
 */
export function createDefaultEmailSender(): EmailSender {
  const smtpHost = Deno.env.get("SMTP_HOST")?.trim();
  if (smtpHost) {
    const port = Number(Deno.env.get("SMTP_PORT") ?? 1025);
    const from = Deno.env.get("SMTP_FROM")?.trim() || "no-reply@dlu.edu.vn";
    const user = Deno.env.get("SMTP_USER")?.trim() || undefined;
    const pass = Deno.env.get("SMTP_PASS")?.trim() || undefined;
    const secureEnv = Deno.env.get("SMTP_SECURE")?.trim().toLowerCase();
    const starttlsEnv = Deno.env.get("SMTP_STARTTLS")?.trim().toLowerCase();
    return new SmtpEmailSender({
      host: smtpHost,
      port: Number.isFinite(port) ? port : 1025,
      from,
      user,
      pass,
      secure: secureEnv ? secureEnv === "true" : undefined,
      starttls: starttlsEnv ? starttlsEnv !== "false" : undefined,
    });
  }
  return new WebhookEmailSender();
}
