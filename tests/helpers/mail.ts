import { setCustomEmailSender, type EmailPayload } from '../../src/services/email.service.ts';

export interface MailCapture {
  readonly sent: EmailPayload[];
  /** El último código de 6 dígitos que se mandó por correo a esa dirección. */
  lastCode(to: string): string | undefined;
  restore(): void;
}

/** Sustituye el envío por Resend: guarda cada correo en memoria y no toca la red. */
export function captureMail(): MailCapture {
  const sent: EmailPayload[] = [];
  setCustomEmailSender(async (payload) => {
    sent.push(payload);
    return { id: `msg-${sent.length}` };
  });
  return {
    sent,
    lastCode(to) {
      const mail = [...sent].reverse().find((item) => item.to === to);
      return mail?.text.match(/\b(\d{6})\b/)?.[1] ?? mail?.html.match(/\b(\d{6})\b/)?.[1];
    },
    restore() {
      setCustomEmailSender(null);
    },
  };
}
