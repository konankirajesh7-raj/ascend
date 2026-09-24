'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, Layers } from 'lucide-react';

const MESSAGES: Record<string, string> = {
  'too-large': 'That share was too large (over 4 MB). Open ASCEND and upload the file here instead — photos are shrunk before sending.',
  unsupported: 'That file type cannot be read. Share a PDF or a photo (JPG, PNG, WebP).',
  empty: 'Nothing readable came with that share. Share the notice itself — the photo, PDF or message text.',
  unreadable: 'That share could not be opened. Try sharing it again.',
  limit: 'You have added a lot of notices this hour. Try again a little later.',
  failed: 'Something went wrong with that share. Try again, or upload it here.',
};

/** Explains why a "Share → ASCEND" from another app did not become a notice. */
export default function SharedStatus() {
  const reason = useSearchParams().get('shared');
  const message = reason ? MESSAGES[reason] : null;
  if (!message) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3 text-sm text-amber-100">
      <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" /> {message}
    </p>
  );
}

/** After a photo of a notice board: the other notices in it wait in the inbox. */
export function AlsoFound() {
  const also = Number(useSearchParams().get('also'));
  if (!Number.isInteger(also) || also < 1 || also > 6) return null;
  return (
    <p role="status" className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#64FFDA]/30 bg-[#64FFDA]/5 p-3 text-sm text-white/85">
      <Layers size={16} className="flex-shrink-0 text-[#64FFDA]" />
      This photo had {also + 1} separate notices. This is the first —
      <Link href="/inbox" className="font-medium text-[#64FFDA] underline-offset-2 hover:underline">
        {also === 1 ? 'the other one is' : `the other ${also} are`} in your inbox
      </Link>
    </p>
  );
}
