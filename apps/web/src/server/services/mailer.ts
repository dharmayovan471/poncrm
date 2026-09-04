export interface Mailer {
  send(params: { to: string; subject: string; text: string }): Promise<void>;
}

/** Dev adapter — logs instead of sending. Swap for a real SMTP/API adapter later behind this same interface. */
class ConsoleMailer implements Mailer {
  async send(params: { to: string; subject: string; text: string }): Promise<void> {
    console.log(`[mailer] to=${params.to} subject="${params.subject}"\n${params.text}`);
  }
}

export const mailer: Mailer = new ConsoleMailer();
