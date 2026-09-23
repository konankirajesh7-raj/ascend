import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-[#0A0A1A] text-white flex items-center justify-center p-8">
      <div className="max-w-2xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-white/60 hover:text-white mb-8">
          <ArrowLeft size={16} /> Back to Ascend
        </Link>
        <h1 className="text-4xl font-extrabold mb-4">Terms of Service</h1>
        <p className="text-white/60 leading-relaxed">Our terms of service are being finalized. By using Ascend, you agree to use the platform responsibly and in accordance with applicable laws. We reserve the right to suspend accounts that violate community standards. Full terms coming soon.</p>
      </div>
    </main>
  );
}
