import type { CircularExtraction, Priority } from '@/lib/circulars/schema';
import type { ItemKind } from '@/lib/circulars/logic';

export type CircularStatus = 'processing' | 'ready' | 'failed' | 'committed' | 'dismissed' | 'superseded';

export type CircularSource = 'upload' | 'paste' | 'whatsapp' | 'notice_board' | 'sample' | 'gmail';

/** Where a notice that arrived on its own came from. Every key is optional. */
export interface CircularOrigin {
  /** The connected mailbox or WhatsApp number it arrived at. */
  account?: string;
  /** Who sent it: a mail address, a contact's name or number, a board's name. */
  sender?: string;
  subject?: string;
  /** A link back to the original: the mail in Gmail, the board's page. */
  url?: string;
  message_id?: string;
}

export interface Circular {
  id: string;
  user_id: string;
  title: string;
  source: CircularSource;
  status: CircularStatus;
  file_paths: string[];
  raw_text: string | null;
  issued_on: string | null;
  reference_no: string | null;
  department: string | null;
  summary_en: string | null;
  summary_te: string | null;
  priority: Priority | null;
  applies_to_me: 'yes' | 'no' | 'unclear' | null;
  extraction: CircularExtraction | null;
  provider: string | null;
  model: string | null;
  error: string | null;
  supersedes_id: string | null;
  goal_id: string | null;
  /** What the commit created, as one unit that undo_import() can take back. */
  import_batch_id: string | null;
  /** True when the planner added it without the student pressing anything. */
  auto_added: boolean;
  /** Why the planner left it for review, in words to show; null if it never looked. */
  auto_reason: string | null;
  auto_checked_at: string | null;
  origin: CircularOrigin | null;
  created_at: string;
  updated_at: string;
}

export interface CircularItem {
  id: string;
  circular_id: string;
  user_id: string;
  kind: ItemKind;
  title: string;
  details: string | null;
  due_date: string | null;
  due_time: string | null;
  amount: number | null;
  document_kind: string | null;
  done: boolean;
  done_at: string | null;
  task_id: string | null;
  source_page: number | null;
  source_quote: string | null;
  confidence: number | null;
  position: number;
  created_at: string;
}
