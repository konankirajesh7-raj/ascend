import { Suspense } from 'react';
import GlassCard from '@/components/ui/GlassCard';
import PageTransition from '@/components/ui/PageTransition';
import GmailConnections from '@/components/connections/GmailConnections';
import WhatsAppConnections from '@/components/connections/WhatsAppConnections';
import { hasValidIntegrationKeyring } from '@/lib/crypto/secretbox';
import { safeAppOrigin } from '@/lib/gmail/origin';

export const dynamic = 'force-dynamic';

const REQUIRED_GMAIL_CONFIG = [
  'NEXT_PUBLIC_APP_URL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'INTEGRATIONS_KEY',
] as const;

function hasGmailConfigValue(name: (typeof REQUIRED_GMAIL_CONFIG)[number]) {
  if (name === 'INTEGRATIONS_KEY') return hasValidIntegrationKeyring();
  const value = process.env[name]?.trim();
  if (!value || /^your[-_]/i.test(value)) return false;
  if (name === 'NEXT_PUBLIC_APP_URL') return safeAppOrigin() !== null;
  return true;
}

export default function ConnectionsPage() {
  // Only pass missing variable names to the browser; credential values stay server-side.
  const missingGmailConfig = REQUIRED_GMAIL_CONFIG.filter((name) => !hasGmailConfigValue(name));

  return (
    <PageTransition className="min-h-screen bg-bg p-4 md:p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <header>
          <h1 className="text-3xl font-extrabold text-fg">Connections</h1>
          <p className="mt-1 text-sm text-muted">
            See which external services are linked to ASCEND.
          </p>
        </header>

        <GlassCard className="space-y-6 p-5 md:p-6" hoverLift={false}>
          <Suspense fallback={<p className="text-sm text-muted" role="status">Loading Gmail settings…</p>}>
            <GmailConnections missingConfiguration={missingGmailConfig} />
          </Suspense>

          <div className="border-t border-border" />

          <WhatsAppConnections />
        </GlassCard>
      </div>
    </PageTransition>
  );
}
