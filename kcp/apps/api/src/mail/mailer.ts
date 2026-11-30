import nodemailer from 'nodemailer';
import type { Env } from '../config/env.js';

type Transporter = ReturnType<typeof nodemailer.createTransport>;

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  readonly kind: 'console' | 'smtp';
  send(message: MailMessage): Promise<void>;
}

/** Local development alternative: prints the message (and its links) in the server log. */
export class ConsoleMailer implements Mailer {
  readonly kind = 'console' as const;

  async send(message: MailMessage): Promise<void> {
    console.log(
      `\n[kcp-mail] À : ${message.to}\n[kcp-mail] Objet : ${message.subject}\n${message.text}\n`,
    );
  }
}

export class SmtpMailer implements Mailer {
  readonly kind = 'smtp' as const;
  private readonly transport: Transporter;
  private readonly from: string;

  constructor(env: Env) {
    this.from = env.MAIL_FROM;
    this.transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } } : {}),
    });
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.from, ...message });
  }
}

export function createMailer(env: Env): Mailer {
  return env.MAIL_DRIVER === 'smtp' ? new SmtpMailer(env) : new ConsoleMailer();
}
