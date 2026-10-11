import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-bg text-fg flex items-center justify-center p-8">
      <div className="max-w-2xl">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-sm text-muted hover:text-fg mb-8"
        >
          <ArrowLeft size={16} /> Back to Ascend
        </Link>
        <h1 className="mb-4 text-4xl font-extrabold">Privacy Policy</h1>
        <p className="text-muted leading-relaxed">
          ASCEND uses information needed to provide your planning and notice-tracking features. We
          do not sell your personal data. This page explains what happens to your Gmail and WhatsApp
          data when you turn on those optional connections.
        </p>

        <section
          className="mt-8 space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-card"
          aria-labelledby="gmail-privacy-heading"
        >
          <div className="flex items-center gap-2 text-primary-ink">
            <ShieldCheck size={19} aria-hidden="true" />
            <h2 id="gmail-privacy-heading" className="font-semibold text-fg">
              Gmail connection
            </h2>
          </div>
          <p className="text-sm leading-6 text-muted">
            Gmail is optional. When you connect an account, ASCEND requests read-only Gmail access
            to identify college notices: it checks messages in Primary and messages matching college
            domains such as .ac.in and .edu.in (including a college domain you add). Promotions,
            Social, and Spam are skipped. The initial import is limited to the most recent 14 days
            and up to 50 messages per account; later checks use Gmail change history rather than a
            webhook.
          </p>
          <p className="text-sm leading-6 text-muted">
            ASCEND stores mailbox connection and sync status, plus metadata for processed messages
            such as sender, subject, date, classification, and any linked notice. It does not use
            Gmail to send or change messages. Relevant message text—and supported PDF or image
            notice attachments—may be processed by the AI providers configured for ASCEND to decide
            whether a notice contains a deadline and to extract its details. Files retained as
            notices are stored in ASCEND’s private notice storage.
          </p>
          <p className="text-sm leading-6 text-muted">
            Disconnecting stops future syncs and requests revocation of the Google connection. It
            does not necessarily remove notices or files already saved in ASCEND. Account exports
            should include mailbox and processed-message metadata, never OAuth tokens. Do not
            connect an account if you are not comfortable with this limited processing.
          </p>
        </section>

        <section
          className="mt-6 space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-card"
          aria-labelledby="whatsapp-privacy-heading"
        >
          <div className="flex items-center gap-2 text-primary-ink">
            <ShieldCheck size={19} aria-hidden="true" />
            <h2 id="whatsapp-privacy-heading" className="font-semibold text-fg">
              WhatsApp connection
            </h2>
          </div>
          <p className="text-sm leading-6 text-muted">
            WhatsApp is optional and uses Meta’s official WhatsApp Business Platform. When you
            connect a number, Meta sends ASCEND the one-to-one messages that number receives, and
            the replies you send from your phone. Group chats are never shared with ASCEND, and
            ASCEND never replies in a group.
          </p>
          <p className="text-sm leading-6 text-muted">
            Your chats appear in Messages for you alone. ASCEND replies automatically only to
            contacts you switch on, only about your availability, your own FAQs, or to take a
            message, and it signs those replies as coming from your assistant. To write a reply,
            the message and a short summary of the conversation are processed by the AI providers
            configured for ASCEND. Notices a contact sends you may be read into your Inbox.
          </p>
          <p className="text-sm leading-6 text-muted">
            Messages and media are deleted after 30 days, and the raw events Meta sends after 14
            days. Media is kept in private storage. The access token for your number is encrypted
            and is never shown in the app or included in an export. Disconnecting removes the
            stored chats and media and asks Meta to stop sending messages to ASCEND.
          </p>
        </section>

        <section className="mt-6 space-y-2" aria-labelledby="other-data-heading">
          <h2 id="other-data-heading" className="text-lg font-semibold text-fg">
            Other account information
          </h2>
          <p className="text-sm leading-6 text-muted">
            ASCEND also stores information you provide or create in the app, such as goals, tasks,
            routines, and progress, to provide its planning features. You can review account
            controls and data export in Settings.
          </p>
          <p className="text-xs leading-5 text-muted">
            Gmail connection depends on server-side Google OAuth and encryption configuration. If
            that setup is missing, ASCEND disables the connect action and does not import mailbox
            data.
          </p>
        </section>
      </div>
    </main>
  );
}
