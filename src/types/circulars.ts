import type { CircularExtraction, Priority } from '@/lib/circulars/schema';
import type { ItemKind } from '@/lib/circulars/logic';

export type CircularStatus = 'processing' | 'ready' | 'failed' | 'committed' | 'dismissed' | 'superseded';

export interface Circular {
  id: string;
  user_id: string;
  title: string;
  source: 'upload' | 'paste' | 'whatsapp' | 'notice_board' | 'sample';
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
