'use client';

import { useState, type FormEvent } from 'react';
import { GraduationCap, Loader2, Save } from 'lucide-react';
import { toastError, toastSuccess } from '@/components/ui/toast';
import type { AcademicProfile, AcademicProfileInput, Residence, SummaryLanguage } from '@/types/profile';

const PROGRAMS = ['B.Tech', 'B.E.', 'B.Sc', 'B.Com', 'B.A.', 'BBA', 'BCA', 'B.Pharm', 'Diploma', 'M.Tech', 'M.Sc', 'MBA', 'MCA'];
const BRANCHES = ['CSE', 'CSE (AI & ML)', 'CSE (Data Science)', 'IT', 'ECE', 'EEE', 'Mechanical', 'Civil', 'Chemical', 'AI & DS'];

export const inputClass =
  'w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white outline-none placeholder:text-white/30 focus:border-[#64FFDA]/50 focus:ring-1 focus:ring-[#64FFDA]/30';
export const labelClass = 'mb-1.5 block text-xs font-medium text-white/60';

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
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const cgpaValue = cgpa === '' ? null : Number(cgpa);
    if (cgpaValue !== null && (Number.isNaN(cgpaValue) || cgpaValue < 0 || cgpaValue > 10)) {
      toastError('CGPA must be between 0 and 10.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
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
      });
      toastSuccess('Profile saved.');
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <p className="flex items-start gap-2 text-xs text-white/50">
        <GraduationCap size={14} className="mt-0.5 flex-shrink-0 text-[#64FFDA]" />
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
              className={`min-h-10 rounded-xl border px-3 text-sm transition ${residence === value ? 'border-[#64FFDA]/50 bg-[#64FFDA]/15 text-[#64FFDA]' : 'border-white/10 bg-white/5 text-white/70 hover:text-white'}`}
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
              className={`min-h-10 rounded-xl border px-3 text-sm transition ${language === value ? 'border-[#64FFDA]/50 bg-[#64FFDA]/15 text-[#64FFDA]' : 'border-white/10 bg-white/5 text-white/70 hover:text-white'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>

      <button
        type="submit"
        disabled={saving}
        className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#64FFDA] px-5 text-sm font-semibold text-[#0A192F] transition hover:bg-[#8affe3] disabled:opacity-60"
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
        {submitLabel}
      </button>
    </form>
  );
}
