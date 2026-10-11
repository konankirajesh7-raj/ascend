'use client';

import { useState, type FormEvent } from 'react';
import { GraduationCap, Loader2, Save } from 'lucide-react';
import { toastError, toastSuccess } from '@/components/ui/toast';
import type { AcademicProfile, AcademicProfileInput, Residence, SummaryLanguage } from '@/types/profile';

const PROGRAMS = ['B.Tech', 'B.E.', 'B.Sc', 'B.Com', 'B.A.', 'BBA', 'BCA', 'B.Pharm', 'Diploma', 'M.Tech', 'M.Sc', 'MBA', 'MCA'];
const BRANCHES = ['CSE', 'CSE (AI & ML)', 'CSE (Data Science)', 'IT', 'ECE', 'EEE', 'Mechanical', 'Civil', 'Chemical', 'AI & DS'];

export const inputClass =
  'w-full rounded-xl border border-border bg-surface px-3 py-2.5 text-sm text-fg outline-none placeholder:text-subtle focus:border-primary/50 focus:ring-1 focus:ring-primary/30';
export const labelClass = 'mb-1.5 block text-xs font-medium text-muted';

interface AcademicFormProps {
  profile: AcademicProfile | null;
  onSave: (input: AcademicProfileInput) => Promise<unknown>;
  /** Onboarding shows a shorter form: who and where, not grades. */
  compact?: boolean;
  submitLabel?: string;
}

const text = (value: string) => value.trim() || null;
const whole = (value: string) => (value === '' ? null : Number(value));

/** The student's academic details. Every field is optional. */
export default function AcademicForm({ profile, onSave, compact = false, submitLabel = 'Save profile' }: AcademicFormProps) {
  const [college, setCollege] = useState(profile?.college ?? '');
  const [university, setUniversity] = useState(profile?.university ?? '');
  const [program, setProgram] = useState(profile?.program ?? '');
  const [branch, setBranch] = useState(profile?.branch ?? '');
  const [year, setYear] = useState(profile?.year_of_study?.toString() ?? '');
  const [semester, setSemester] = useState(profile?.semester?.toString() ?? '');
  const [section, setSection] = useState(profile?.section ?? '');
  const [roll, setRoll] = useState(profile?.roll_number ?? '');
  const [cgpa, setCgpa] = useState(profile?.cgpa?.toString() ?? '');
  const [residence, setResidence] = useState<Residence | ''>(profile?.residence ?? '');
  const [scholarship, setScholarship] = useState(profile?.scholarship ?? '');
  const [language, setLanguage] = useState<SummaryLanguage>(profile?.summary_language ?? 'en');
  const [termStart, setTermStart] = useState(profile?.term_start ?? '');
  const [termEnd, setTermEnd] = useState(profile?.term_end ?? '');
  const [attendanceThreshold, setAttendanceThreshold] = useState(String(profile?.attendance_threshold ?? 75));
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cgpaValue = cgpa === '' ? null : Number(cgpa);
    if (cgpaValue !== null && (Number.isNaN(cgpaValue) || cgpaValue < 0 || cgpaValue > 10)) {
      toastError('CGPA must be between 0 and 10.');
      return;
    }
    if (!compact && Boolean(termStart) !== Boolean(termEnd)) {
      toastError('Enter both term dates, or leave both empty.');
      return;
    }
    if (!compact && termStart && termEnd && termEnd < termStart) {
      toastError('The term end date must be on or after the start date.');
      return;
    }
    const threshold = Number(attendanceThreshold);
    if (!compact && (!Number.isInteger(threshold) || threshold < 1 || threshold > 100)) {
      toastError('Attendance threshold must be a whole number from 1 to 100.');
      return;
    }
    setSaving(true);
    try {
      const input: AcademicProfileInput = {
        college: text(college),
        university: text(university),
        program: text(program),
        branch: text(branch),
        year_of_study: whole(year),
        semester: whole(semester),
        section: text(section),
        roll_number: text(roll),
        cgpa: cgpaValue,
        residence: residence || null,
        scholarship: text(scholarship),
        summary_language: language,
      };
      if (!compact) {
        input.term_start = termStart || null;
        input.term_end = termEnd || null;
        input.attendance_threshold = threshold;
      }
      await onSave(input);
      toastSuccess('Profile saved.');
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <p className="flex items-start gap-2 text-xs text-muted">
        <GraduationCap size={14} className="mt-0.5 flex-shrink-0 text-primary-ink" />
        Used to tell which college notices apply to you and whether you are eligible. Every field is optional and
        only you can see it.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="college">College</label>
          <input id="college" className={inputClass} value={college} onChange={(e) => setCollege(e.target.value)} maxLength={200} placeholder="e.g. JNTU College of Engineering" />
        </div>
        {!compact && (
          <div className="sm:col-span-2">
            <label className={labelClass} htmlFor="university">University</label>
            <input id="university" className={inputClass} value={university} onChange={(e) => setUniversity(e.target.value)} maxLength={200} placeholder="e.g. JNTU Hyderabad" />
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="program">Program</label>
          <input id="program" list="programs" className={inputClass} value={program} onChange={(e) => setProgram(e.target.value)} maxLength={100} placeholder="B.Tech" />
          <datalist id="programs">{PROGRAMS.map((item) => <option key={item} value={item} />)}</datalist>
        </div>
        <div>
          <label className={labelClass} htmlFor="branch">Branch</label>
          <input id="branch" list="branches" className={inputClass} value={branch} onChange={(e) => setBranch(e.target.value)} maxLength={100} placeholder="CSE" />
          <datalist id="branches">{BRANCHES.map((item) => <option key={item} value={item} />)}</datalist>
        </div>
        <div>
          <label className={labelClass} htmlFor="year">Year</label>
          <select id="year" className={inputClass} value={year} onChange={(e) => setYear(e.target.value)}>
            <option value="">—</option>
            {[1, 2, 3, 4, 5, 6].map((value) => <option key={value} value={value}>Year {value}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="semester">Semester</label>
          <select id="semester" className={inputClass} value={semester} onChange={(e) => setSemester(e.target.value)}>
            <option value="">—</option>
            {Array.from({ length: 12 }, (_, index) => index + 1).map((value) => <option key={value} value={value}>Semester {value}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="section">Section</label>
          <input id="section" className={inputClass} value={section} onChange={(e) => setSection(e.target.value)} maxLength={20} placeholder="A" />
        </div>
        {!compact && (
          <>
            <div>
              <label className={labelClass} htmlFor="roll">Roll number</label>
              <input id="roll" className={inputClass} value={roll} onChange={(e) => setRoll(e.target.value)} maxLength={40} placeholder="21XX1A0501" />
            </div>
            <div>
              <label className={labelClass} htmlFor="cgpa">CGPA</label>
              <input id="cgpa" className={inputClass} value={cgpa} onChange={(e) => setCgpa(e.target.value)} inputMode="decimal" type="number" min={0} max={10} step={0.01} placeholder="8.2" />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass} htmlFor="scholarship">Scholarship</label>
              <input id="scholarship" className={inputClass} value={scholarship} onChange={(e) => setScholarship(e.target.value)} maxLength={200} placeholder="e.g. state fee reimbursement, merit scholarship" />
            </div>
            <div>
              <label className={labelClass} htmlFor="term-start">Term starts</label>
              <input id="term-start" className={inputClass} type="date" value={termStart} onChange={(e) => setTermStart(e.target.value)} />
            </div>
            <div>
              <label className={labelClass} htmlFor="term-end">Term ends</label>
              <input id="term-end" className={inputClass} type="date" value={termEnd} onChange={(e) => setTermEnd(e.target.value)} />
            </div>
            <div>
              <label className={labelClass} htmlFor="attendance-threshold">Attendance goal (%)</label>
              <input id="attendance-threshold" className={inputClass} type="number" min={1} max={100} step={1} value={attendanceThreshold} onChange={(e) => setAttendanceThreshold(e.target.value)} />
            </div>
          </>
        )}
      </div>

      <fieldset>
        <legend className={labelClass}>Where you stay</legend>
        <div className="flex flex-wrap gap-2">
          {([['hostel', 'Hostel'], ['day_scholar', 'Day scholar'], ['', 'Prefer not to say']] as const).map(([value, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => setResidence(value)}
              aria-pressed={residence === value}
              className={`min-h-10 rounded-xl border px-3 text-sm transition ${residence === value ? 'border-primary/50 bg-primary/15 text-primary-ink' : 'border-border bg-surface text-fg-soft hover:text-fg'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={labelClass}>Summaries of college notices</legend>
        <div className="flex flex-wrap gap-2">
          {([['en', 'English'], ['te', 'English + తెలుగు']] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setLanguage(value)}
              aria-pressed={language === value}
              className={`min-h-10 rounded-xl border px-3 text-sm transition ${language === value ? 'border-primary/50 bg-primary/15 text-primary-ink' : 'border-border bg-surface text-fg-soft hover:text-fg'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <button
        type="submit"
        disabled={saving}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-white transition hover:bg-primary-hover disabled:opacity-60"
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
        {submitLabel}
      </button>
    </form>
  );
}
