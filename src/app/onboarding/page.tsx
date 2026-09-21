'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';

export default function OnboardingPage() {
  const router = useRouter();
  const supabase = createClient();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [tone, setTone] = useState<'blunt' | 'balanced' | 'gentle'>('balanced');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const finish = async (skip = false) => {
    setBusy(true); setError('');
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { router.replace('/login'); return; }
    const response = await fetch('/api/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ full_name: name || undefined, coaching_tone: tone, onboarding_completed: true }) });
    if (!response.ok) { setError('We could not save your setup. Please try again.'); setBusy(false); return; }
    if (!skip && goal.trim()) await supabase.from('goals').insert({ user_id: user.id, title: goal.trim() });
    router.replace('/dashboard');
  };
  return <main className="min-h-screen bg-[#0A0A1A] px-4 py-10 text-white"><div className="mx-auto max-w-xl">
    <p className="text-sm text-cyan-300">Step {step} of 3</p>
    {step === 1 && <section className="mt-10"><h1 className="text-4xl font-bold">Welcome to ASCEND</h1><p className="mt-4 text-white/60">Turn goals into a schedule, then use your coach to stay accountable.</p><label className="mt-8 block text-sm text-white/70">What should we call you?<input value={name} onChange={(e) => setName(e.target.value)} className="mt-2 w-full rounded-lg border border-white/10 bg-white/5 p-3" /></label></section>}
    {step === 2 && <section className="mt-10"><h1 className="text-3xl font-bold">Your first goal</h1><p className="mt-3 text-white/60">Start small. You can add more anytime.</p><input autoFocus value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. Run a 5K" className="mt-8 w-full rounded-lg border border-white/10 bg-white/5 p-3" /></section>}
    {step === 3 && <section className="mt-10"><h1 className="text-3xl font-bold">Make ASCEND yours</h1><label className="mt-8 block text-sm">Coaching tone<select value={tone} onChange={(e) => setTone(e.target.value as typeof tone)} className="mt-2 w-full rounded-lg border border-white/10 bg-white/5 p-3"><option value="blunt">Blunt</option><option value="balanced">Balanced</option><option value="gentle">Gentle</option></select></label></section>}
    {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}<div className="mt-10 flex gap-3"><button disabled={busy} onClick={() => step < 3 ? setStep(step + 1) : void finish()} className="rounded-lg bg-cyan-500 px-5 py-3 font-semibold text-black">{step < 3 ? 'Continue' : "Let's go"}</button><button disabled={busy} onClick={() => void finish(true)} className="rounded-lg px-5 py-3 text-white/60 hover:text-white">Skip for now</button></div>
  </div></main>;
}
