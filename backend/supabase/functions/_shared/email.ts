// Email via SMTP (e.g. Hostinger mailbox). Set as function secrets:
//   SMTP_HOST=smtp.hostinger.com  SMTP_PORT=465  SMTP_USER=hr@yourdomain.com  SMTP_PASS=...
//   EMAIL_FROM="Boticx Lab HR <hr@yourdomain.com>"
// Note: Supabase Edge Functions block outbound ports 25 and 587 — use 465 (SSL).

import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

export interface EmailAttachment {
  filename: string;
  content: Uint8Array;
  contentType: string;
}

export function emailConfigured(): boolean {
  return ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM"].every((k) => Boolean(Deno.env.get(k)));
}

/** Opens one SMTP connection; call send() many times, then close(). */
export function createMailer() {
  if (!emailConfigured()) {
    throw new Error("Email is not configured: set SMTP_HOST, SMTP_USER, SMTP_PASS and EMAIL_FROM secrets");
  }
  const port = Number(Deno.env.get("SMTP_PORT") ?? 465);
  if (port === 25 || port === 587) {
    throw new Error("SMTP ports 25 and 587 are blocked on Supabase Edge Functions; use 465");
  }

  const client = new SMTPClient({
    connection: {
      hostname: Deno.env.get("SMTP_HOST")!,
      port,
      tls: true,
      auth: { username: Deno.env.get("SMTP_USER")!, password: Deno.env.get("SMTP_PASS")! },
    },
  });
  const from = Deno.env.get("EMAIL_FROM")!;

  return {
    async send(opts: { to: string; subject: string; html: string; attachments?: EmailAttachment[] }) {
      await client.send({
        from,
        to: opts.to,
        subject: opts.subject,
        html: opts.html,
        content: "auto",
        attachments: opts.attachments?.map((a) => ({
          filename: a.filename,
          content: a.content,
          contentType: a.contentType,
          encoding: "binary" as const,
        })),
      });
    },
    async close() {
      await client.close();
    },
  };
}
