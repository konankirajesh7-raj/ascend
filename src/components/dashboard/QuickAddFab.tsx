'use client';

import { Plus } from 'lucide-react';

/**
 * The FAB and the add form live in different subtrees, so the button asks for
 * the form through a window event rather than threading a callback (or a new
 * global store slice) through the dashboard page.
 */
export const QUICK_ADD_EVENT = 'ascend:quick-add';

export function requestQuickAdd() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(QUICK_ADD_EVENT));
}

export function onQuickAdd(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(QUICK_ADD_EVENT, handler);
  return () => window.removeEventListener(QUICK_ADD_EVENT, handler);
}

export function QuickAddFab() {
  return (
    <button
      type="button"
      aria-label="Add a routine to today"
      onClick={() => {
        requestQuickAdd();
        document.getElementById('today-tasks')?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }}
      className="fixed bottom-24 right-6 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[#6C63FF] text-white shadow-lg shadow-[#6C63FF]/40 transition-all hover:scale-105 hover:bg-[#5B54E6] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6C63FF] md:bottom-8"
    >
      <Plus size={24} />
    </button>
  );
}

export default QuickAddFab;
