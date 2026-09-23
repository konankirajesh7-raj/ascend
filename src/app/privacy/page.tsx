import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[#0A0A1A] text-white flex items-center justify-center p-8">
      <div className="max-w-2xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-white/60 hover:text-white mb-8">
          <ArrowLeft size={16} /> Back to Ascend
        </Link>
        <h1 className="text-4xl font-extrabold mb-4">Privacy Policy</h1>
        <p className="text-white/60 leading-relaxed">Our privacy policy is being finalized. Ascend collects only data necessary to provide its service: your goals, tasks, and progress. We do not sell your data. Full policy coming soon.</p>
      </div>
    </main>
  );
}
