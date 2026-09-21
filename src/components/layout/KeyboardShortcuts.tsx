'use client';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

export default function KeyboardShortcuts() {
  const router = useRouter();
  const pathname = usePathname();
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement) return;
      const key = event.key.toLowerCase();
      if (key === '?') { event.preventDefault(); setHelp((value) => !value); }
      else if (key === 'g') router.push('/goals');
      else if (key === 'c') router.push('/coach');
      else if (key === 'n') router.push('/goals/new');
      else if (key === 'h') router.push('/dashboard');
      else if (key === 'escape') setHelp(false);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [router, pathname]);
  if (!help) return null;
  return <div role="dialog" aria-label="Keyboard shortcuts" className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={() => setHelp(false)}>
    <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#121629] p-6" onClick={(event) => event.stopPropagation()}>
      <h2 className="text-lg font-semibold">Keyboard shortcuts</h2>
      <ul className="mt-4 space-y-2 text-sm text-white/70">{[['G','Go to goals'],['C','Open coach'],['N','New goal'],['H','Dashboard'],['?','Show this help']].map(([key, label]) => <li key={key} className="flex justify-between"><span>{label}</span><kbd className="rounded bg-white/10 px-2 py-0.5 text-white">{key}</kbd></li>)}</ul>
    </div>
  </div>;
}
