export type Residence = 'hostel' | 'day_scholar';
export type SummaryLanguage = 'en' | 'te';

export interface AcademicProfile {
  user_id: string;
  college: string | null;
  university: string | null;
  program: string | null;
  branch: string | null;
  year_of_study: number | null;
  semester: number | null;
  section: string | null;
  roll_number: string | null;
  cgpa: number | null;
  residence: Residence | null;
  scholarship: string | null;
  summary_language: SummaryLanguage;
  term_start: string | null;
  term_end: string | null;
  attendance_threshold: number;
  created_at: string;
  updated_at: string;
}

type AcademicTermInput = Pick<AcademicProfile, 'term_start' | 'term_end' | 'attendance_threshold'>;

/**
 * Term settings are optional so older callers (notably compact onboarding)
 * continue to compile and do not have to collect timetable preferences.
 */
export type AcademicProfileInput = Omit<AcademicProfile, 'user_id' | 'created_at' | 'updated_at' | keyof AcademicTermInput> &
  Partial<AcademicTermInput>;

export const ROUTINE_KINDS = [
  'class',
  'lab',
  'commute',
  'meal',
  'sleep',
  'study',
  'work',
  'exercise',
  'other',
] as const;

export type RoutineKind = (typeof ROUTINE_KINDS)[number];

export interface RoutineBlock {
  id: string;
  user_id: string;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  /** "HH:mm:ss" from Postgres; "HH:mm" when written by the app. */
  start_time: string;
  end_time: string;
  kind: RoutineKind;
  label: string;
  location: string | null;
  source: 'manual' | 'timetable_photo';
  created_at: string;
}

/** A block before it is saved — from the editor or a timetable photo. */
export type RoutineBlockDraft = Pick<RoutineBlock, 'weekday' | 'start_time' | 'end_time' | 'kind' | 'label'> & {
  location?: string | null;
  source?: RoutineBlock['source'];
};

export const DOCUMENT_KINDS = [
  'aadhaar',
  'pan',
  'passport_photo',
  'college_id',
  'marksheet_10',
  'marksheet_12',
  'semester_marksheet',
  'transfer_certificate',
  'bonafide',
  'income_certificate',
  'caste_certificate',
  'residence_certificate',
  'bank_passbook',
  'fee_receipt',
  'other',
] as const;

export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export interface VaultDocument {
  id: string;
  user_id: string;
  kind: DocumentKind;
  title: string;
  file_path: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  issued_on: string | null;
  expires_on: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}
