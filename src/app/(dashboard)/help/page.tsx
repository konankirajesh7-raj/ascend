import Link from 'next/link';
import { Activity, BookOpen, CheckCircle2, ChevronRight } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import PageTransition from '@/components/ui/PageTransition';

const sections = [
  {
    title: 'Information',
    icon: BookOpen,
    intro: 'What ASCEND does',
    body: (
      <>
        <p>Today gives you a compact view of what needs attention. Inbox stores college notices and the dates or tasks you choose to track. Calendar and your profile timetable help you plan around classes.</p>
        <p className="mt-3">Gmail and WhatsApp connections are not available in this build. ASCEND will not show them as connected.</p>
      </>
    ),
  },
  {
    title: 'Action',
    icon: CheckCircle2,
    intro: 'A simple way to get started',
    body: (
      <ol className="list-inside list-decimal space-y-3 marker:font-semibold marker:text-primary-ink">
        <li>Add your weekly classes in <Link className="font-medium text-primary-ink underline-offset-4 hover:underline" href="/profile?tab=routine">Profile → Timetable</Link>.</li>
        <li>In <Link className="font-medium text-primary-ink underline-offset-4 hover:underline" href="/inbox">Inbox</Link>, add or upload a college notice, then review the dates and tasks ASCEND finds.</li>
        <li>Optionally enable device reminders in <Link className="font-medium text-primary-ink underline-offset-4 hover:underline" href="/settings">Settings</Link>.</li>
      </ol>
    ),
  },
  {
    title: 'Tracking',
    icon: Activity,
    intro: 'See what happened and what is next',
    body: (
      <p>Mark tasks complete as you go. Today reflects the work you finish, while Progress shows your longer-term activity. Keep notice dates current from Inbox and use Calendar to see them alongside your week.</p>
    ),
  },
];

export default function HelpPage() {
  return (
    <PageTransition className="mx-auto w-full max-w-4xl space-y-6 pb-10">
      <header>
        <p className="text-sm font-semibold uppercase tracking-wide text-primary-ink">Information → Action → Tracking</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-fg">How ASCEND works</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
          A short guide to the features available now and where to find them.
        </p>
      </header>

      <div className="grid gap-4">
        {sections.map(({ title, icon: Icon, intro, body }, index) => (
          <GlassCard key={title} className="p-5 sm:p-6" hoverLift={false}>
            <div className="flex items-start gap-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary-ink">
                <Icon size={19} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-fg">{title}</h2>
                  {index < sections.length - 1 ? <ChevronRight size={15} className="text-subtle" aria-hidden="true" /> : null}
                  <span className="text-sm text-muted">{intro}</span>
                </div>
                <div className="mt-3 text-sm leading-relaxed text-fg-soft">{body}</div>
              </div>
            </div>
          </GlassCard>
        ))}
      </div>
    </PageTransition>
  );
}
