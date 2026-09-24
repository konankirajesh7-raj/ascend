import { z } from 'zod';
import { DOCUMENT_KINDS } from '@/types/profile';

/**
 * What the AI must return for a college notice. Every fact carries where it
 * came from (page + exact quote) and how sure the model is, so the review
 * screen can show the source and flag shaky fields. Shared by the server
 * (validation) and the browser (types) — no server imports here.
 */

export const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];

const cited = {
  page: z.number().nullable().describe('1-based page number the fact is printed on, or null for a single-page notice'),
  quote: z.string().describe('The exact words from the notice that state this fact, at most 25 words'),
  confidence: z.number().describe('0 to 1: how clearly the notice states this'),
};

const date = z.string().nullable().describe('YYYY-MM-DD, or null if not stated');
const time = z.string().nullable().describe('24-hour HH:mm, or null if not stated');

export const circularSchema = z.object({
  is_notice: z.boolean().describe('False if the document is not a college notice/circular at all'),
  title: z.string().describe('Short title, e.g. "Post-matric scholarship renewal 2026-27"'),
  issued_on: date,
  reference_no: z.string().nullable(),
  department: z.string().nullable().describe('Issuing office or department, as printed'),
  contact: z.string().nullable().describe('Person, office, phone or email to contact, as printed'),
  summary: z.string().describe('2–3 plain sentences: what this is, who it is for, what to do by when'),
  summary_te: z.string().nullable().describe('The same summary in Telugu when asked for, else null'),
  priority: z.enum(PRIORITIES).describe('critical = missing it has serious consequences (exam, fee fine, scholarship loss)'),
  audience: z.object({
    everyone: z.boolean().describe('True if the notice is for all students'),
    programs: z.array(z.string()).describe('e.g. ["B.Tech"]; empty if not restricted'),
    branches: z.array(z.string()).describe('e.g. ["ECE", "CSE"]; empty if not restricted'),
    years: z.array(z.number()).describe('Years of study, e.g. [3]; empty if not restricted'),
    semesters: z.array(z.number()),
    sections: z.array(z.string()),
    notes: z.string().nullable().describe('Any other audience condition in words'),
  }),
  eligibility: z.object({
    criteria: z.array(z.string()).describe('Each eligibility condition in plain words'),
    min_cgpa: z.number().nullable(),
    max_family_income: z.number().nullable().describe('Annual family income limit in rupees, if stated'),
    hostel_only: z.boolean(),
    day_scholars_only: z.boolean(),
  }),
  deadlines: z.array(z.object({ label: z.string(), date, time, ...cited })),
  actions: z.array(
    z.object({
      title: z.string().describe('Imperative step for the student, e.g. "Submit the filled form at the exam cell"'),
      details: z.string().nullable(),
      due_date: date,
      due_time: time,
      minutes: z.number().describe('Realistic minutes it takes the student, e.g. 30'),
      ...cited,
    }),
  ),
  documents: z.array(
    z.object({
      name: z.string().describe('Document as printed, e.g. "Income certificate (latest)"'),
      kind: z.enum(DOCUMENT_KINDS).describe('Closest document type, "other" if none fits'),
      copies: z.number().nullable(),
      attested: z.boolean(),
      ...cited,
    }),
  ),
  fees: z.array(
    z.object({
      label: z.string(),
      amount: z.number().nullable().describe('Rupees, number only'),
      due_date: date,
      payment_mode: z.string().nullable(),
      late_fine: z.string().nullable(),
      ...cited,
    }),
  ),
  events: z.array(z.object({ title: z.string(), date, time, venue: z.string().nullable(), ...cited })),
  revises: z.string().nullable().describe('If this is a corrigendum or revised notice: the reference number or title of the notice it changes'),
});

export type CircularExtraction = z.infer<typeof circularSchema>;
