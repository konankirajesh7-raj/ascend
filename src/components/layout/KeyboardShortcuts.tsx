'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

const COMPLETE_BUTTON = 'button[aria-label="Complete task"]';
const SKIP_BUTTON = 'button[aria-label="Skip task"]';

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl K', 'Add tasks by typing, voice or photo'],
  ['/', 'Search notices, tasks, documents and chats'],
  ['J', 'Move to the next task'],
  ['K', 'Move to the previous task'],
  ['Enter', 'Complete the focused task'],
  ['S', 'Skip the focused task'],
  ['N', 'Add a routine to today'],
  ['G', 'Go to goals'],
  ['C', 'Open coach'],
  ['H', 'Dashboard'],
  ['?', 'Show this help'],
];

/**
 * Mounted once, in the dashboard layout. The task shortcuts drive the rendered
 * task cards through their accessible names rather than through a store, so
 * they work on every list that renders a TaskCard without each list having to
 * register itself.
 */
export default function KeyboardShortcuts() {
  const router = useRouter();
  const [help, setHelp] = useState(false);
  const focusTimer = useRef<number | null>(null);

  const taskButtons = useCallback(
    () =>
      Array.from(document.querySelectorAll<HTMLButtonElement>(COMPLETE_BUTTON)).filter(
        (button) => !button.disabled && button.offsetParent !== null
      ),
    []
  );

  const moveFocus = useCallback(
    (step: 1 | -1) => {
      const buttons = taskButtons();
      if (buttons.length === 0) return;

      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        current === -1
          ? step === 1
            ? 0
            : buttons.length - 1
          : Math.min(Math.max(current + step, 0), buttons.length - 1);

      const target = buttons[next];
      target.focus();
      target.scrollIntoView({ block: 'nearest' });
    },
    [taskButtons]
  );

  const focusedTaskButtons = useCallback(() => {
    const active = document.activeElement;
    if (!(active instanceof HTMLButtonElement)) return null;
    if (active.getAttribute('aria-label') !== 'Complete task') return null;
    const skip = active.parentElement?.querySelector<HTMLButtonElement>(SKIP_BUTTON) ?? null;
    return { complete: active, skip };
  }, []);

  const openQuickAdd = useCallback(() => {
    const card = document.getElementById('today-tasks');
    if (!card) return false;

    const toggle = Array.from(card.querySelectorAll('button')).find((button) =>
      /quick add/i.test(button.textContent ?? '')
    );
    if (!toggle) return false;

    toggle.click();
    if (focusTimer.current) window.clearTimeout(focusTimer.current);
    focusTimer.current = window.setTimeout(() => {
      card.querySelector<HTMLInputElement>('form input')?.focus();
    }, 60);
    return true;
  }, []);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const key = event.key.toLowerCase();

      if (key === 'escape') {
        setHelp(false);
        return;
      }

      if (key === '?') {
        event.preventDefault();
        setHelp((value) => !value);
        return;
      }

      // A Modal locks body scroll while it is open; shortcuts must not fire
      // underneath one (the skip-reason dialog, for instance).
      if (help || document.body.style.overflow === 'hidden') return;

      switch (key) {
        case 'j':
          event.preventDefault();
          moveFocus(1);
          break;
        case 'k':
          event.preventDefault();
          moveFocus(-1);
          break;
        case 'enter': {
          // A focused button already gets a native activation from Enter —
          // handling it again here would complete the task twice.
          if (target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement) return;
          const focused = focusedTaskButtons();
          if (!focused) return;
          event.preventDefault();
          focused.complete.click();
          break;
        }
        case 's': {
          const focused = focusedTaskButtons();
          if (!focused?.skip) return;
          event.preventDefault();
          focused.skip.click();
          break;
        }
        case 'n':
          event.preventDefault();
          if (!openQuickAdd()) router.push('/goals/new');
          break;
        case 'g':
          router.push('/goals');
          break;
        case 'c':
          router.push('/coach');
          break;
        case 'h':
          router.push('/dashboard');
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [router, help, moveFocus, focusedTaskButtons, openQuickAdd]);

  useEffect(
    () => () => {
      if (focusTimer.current) window.clearTimeout(focusTimer.current);
    },
    []
  );

  if (!help) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"
      onClick={() => setHelp(false)}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#121629] p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="text-lg font-semibold">Keyboard shortcuts</h2>
        <p className="mt-1 text-xs text-white/45">
          J and K move between today&apos;s tasks; Enter and S act on the one in focus.
        </p>
        <ul className="mt-4 space-y-2 text-sm text-white/70">
          {SHORTCUTS.map(([key, label]) => (
            <li key={key} className="flex items-center justify-between gap-4">
              <span>{label}</span>
              <kbd className="rounded bg-white/10 px-2 py-0.5 text-white">{key}</kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
