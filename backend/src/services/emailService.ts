// Zero-dependency TLS SMTP Email Service for FamilyGuard
import * as tls from 'tls';

export class EmailService {
  static async sendOtpEmail(to: string, otp: string, purpose: 'REGISTER' | 'RESET'): Promise<void> {
    const resendKey = process.env.RESEND_API_KEY;
    const subject =
      purpose === 'REGISTER'
        ? 'FamilyGuard - Verify Your Email (OTP)'
        : 'FamilyGuard - Password Reset OTP';

    const bodyText =
      purpose === 'REGISTER'
        ? `Your FamilyGuard registration OTP is: ${otp}\n\nThis code expires in 10 minutes.`
        : `Your FamilyGuard password reset OTP is: ${otp}\n\nThis code expires in 10 minutes. If you did not request this, ignore this email.`;

    if (resendKey) {
      const fromEmail = process.env.RESEND_FROM || 'FamilyGuard <onboarding@resend.dev>';
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [to],
          subject,
          text: bodyText,
        }),
      });
      if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`Resend API Error (${resp.status}): ${errText}`);
      }
      return;
    }

    const host = process.env.SMTP_HOST || 'smtp.gmail.com';
    const port = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 465;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (!user || !pass) {
      throw new Error('Email service is not configured (RESEND_API_KEY or SMTP_USER/SMTP_PASS missing on server)');
    }

    const message = [
      `From: "FamilyGuard" <${user}>`,
      `To: <${to}>`,
      `Subject: ${subject}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      '',
      bodyText,
      '.',
    ].join('\r\n');

    await new Promise<void>((resolve, reject) => {
      const socket = tls.connect(port, host, { servername: host }, () => {});
      socket.setTimeout(15000);

      let step = 0;
      let buffer = '';

      const send = (cmd: string) => {
        socket.write(cmd + '\r\n');
      };

      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        if (!buffer.endsWith('\n')) return;
        const lines = buffer.trim().split('\r\n');
        const lastLine = lines[lines.length - 1];
        buffer = '';

        // Wait for final line of multi-line SMTP response
        if (lastLine.length >= 4 && lastLine[3] === '-') return;

        const code = parseInt(lastLine.slice(0, 3), 10);
        if (code >= 400) {
          socket.destroy();
          reject(new Error(`SMTP Error (${code}): ${lastLine}`));
          return;
        }

        if (step === 0 && code === 220) {
          step = 1;
          send(`EHLO localhost`);
        } else if (step === 1 && code === 250) {
          step = 2;
          send('AUTH LOGIN');
        } else if (step === 2 && code === 334) {
          step = 3;
          send(Buffer.from(user).toString('base64'));
        } else if (step === 3 && code === 334) {
          step = 4;
          send(Buffer.from(pass).toString('base64'));
        } else if (step === 4 && code === 235) {
          step = 5;
          send(`MAIL FROM:<${user}>`);
        } else if (step === 5 && code === 250) {
          step = 6;
          send(`RCPT TO:<${to}>`);
        } else if (step === 6 && (code === 250 || code === 251)) {
          step = 7;
          send('DATA');
        } else if (step === 7 && code === 354) {
          step = 8;
          send(message);
        } else if (step === 8 && code === 250) {
          step = 9;
          send('QUIT');
          socket.end();
          resolve();
        }
      });

      socket.on('error', (err) => reject(err));
      socket.on('timeout', () => {
        socket.destroy();
        reject(new Error('SMTP connection timed out'));
      });
    });
  }
}
