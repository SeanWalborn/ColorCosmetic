import nodemailer from 'nodemailer';
import { environment } from '../config/environment.js';
import { HttpError } from '../middleware/errors.js';

export function requireMailer() {
  const { SMTP_URL, MAIL_FROM, ACCOUNT_FRONTEND_URL } = environment;
  if (!SMTP_URL || !MAIL_FROM || !ACCOUNT_FRONTEND_URL) throw new HttpError(503, 'Account email is unavailable.');
  const url = new URL(SMTP_URL);
  if (!['smtp:', 'smtps:'].includes(url.protocol)) throw new Error('Use an SMTP or SMTPS mail service.');
  const transport = nodemailer.createTransport({
    host: url.hostname,
    port: url.port ? Number(url.port) : url.protocol === 'smtps:' ? 465 : 587,
    secure: url.protocol === 'smtps:',
    requireTLS: environment.NODE_ENV === 'production' && url.protocol === 'smtp:',
    auth: url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : undefined,
    connectionTimeout: 5000, socketTimeout: 10000,
  });
  return async (to: string, action: 'reset' | 'invitation', token: string) => {
    const link = new URL(ACCOUNT_FRONTEND_URL);
    link.hash = `/account/${action}/${token}`;
    const subject = action === 'reset' ? 'Reset your Color Cosmetics password' : 'Join your Color Cosmetics company';
    await transport.sendMail({ from: MAIL_FROM, to, subject, text: `${subject}\n\n${link.href}\n\nIf you did not expect this email, you can ignore it.` });
  };
}
