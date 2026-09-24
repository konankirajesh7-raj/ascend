'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { CalendarRange, FolderLock, GraduationCap } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import PageTransition from '@/components/ui/PageTransition';
import ErrorBoundary from '@/components/ui/ErrorBoundary';
import { CardSkeleton } from '@/components/ui/Skeletons';
import AcademicForm from '@/components/profile/AcademicForm';
import RoutineEditor from '@/components/profile/RoutineEditor';
import DocumentsVault from '@/components/profile/DocumentsVault';
import { useAcademicProfile, useDocuments, useRoutine } from '@/lib/hooks/useStudentProfile';

const TABS = [
  { value: 'academic', label: 'Academic', Icon: GraduationCap },
  { value: 'routine', label: 'Routine', Icon: CalendarRange },
  { value: 'documents', label: 'Documents', Icon: FolderLock },
] as const;

type Tab = (typeof TABS)[number]['value'];

const isTab = (value: string | null): value is Tab => TABS.some((tab) => tab.value === value);

function ProfileSections() {
  const router = useRouter();
  const params = useSearchParams();
  const initial = params.get('tab');
  const [tab, setTab] = useState<Tab>(isTab(initial) ? initial : 'academic');

  const academic = useAcademicProfile();
  const routine = useRoutine();
  const documents = useDocuments();

  const choose = (next: Tab) => {
    setTab(next);
    router.replace(`/profile?tab=${next}`, { scroll: false });
  };

  return (
    <PageTransition className="min-h-screen bg-[#0A192F] p-4 md:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="space-y-4">
          <div>
            <h1 className="text-3xl font-extrabold text-white">My profile</h1>
            <p className="mt-1 text-sm text-white/60">
              What ASCEND knows about your studies, your week and your papers — so college notices turn into the
              right tasks at the right time.
            </p>
          </div>
          <div role="tablist" aria-label="Profile sections" className="flex w-full gap-1 rounded-2xl border border-white/10 bg-white/5 p-1 sm:w-fit">
            {TABS.map(({ value, label, Icon }) => (
              <button
                key={value}
                role="tab"
                type="button"
                aria-selected={tab === value}
                onClick={() => choose(value)}
                className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition sm:flex-none ${
                  tab === value ? 'bg-[#64FFDA]/15 text-[#64FFDA]' : 'text-white/60 hover:text-white'
                }`}
              >
                <Icon size={15} />
                {label}
              </button>
            ))}
          </div>
        </header>

        <GlassCard className="p-5 md:p-6" hoverLift={false}>
          {tab === 'academic' && (
            <ErrorBoundary section="Academic profile">
              {academic.isLoading ? (
                <CardSkeleton />
              ) : (
                <AcademicForm key={academic.profile?.updated_at ?? 'new'} profile={academic.profile} onSave={academic.save} />
              )}
            </ErrorBoundary>
          )}
          {tab === 'routine' && (
            <ErrorBoundary section="Weekly routine">
              {routine.isLoading ? <CardSkeleton /> : <RoutineEditor blocks={routine.blocks} onSave={routine.replaceAll} />}
            </ErrorBoundary>
          )}
          {tab === 'documents' && (
            <ErrorBoundary section="Documents vault">
              {documents.isLoading ? (
                <CardSkeleton />
              ) : (
                <DocumentsVault
                  documents={documents.documents}
                  onAdd={documents.add}
                  onRemove={documents.remove}
                  onOpen={documents.openFile}
                />
              )}
            </ErrorBoundary>
          )}
        </GlassCard>
      </div>
    </PageTransition>
  );
}

/** useSearchParams needs a Suspense boundary so the page can still be prerendered. */
export default function ProfilePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0A192F]" />}>
      <ProfileSections />
    </Suspense>
  );
}
