'use client';

import { useEffect } from 'react';
import 'driver.js/dist/driver.css';

const TOUR_KEY = 'ascend:today-tour:v1';

const steps = [
  {
    element: '[data-tour="today-overview"]',
    popover: {
      title: 'Your day, at a glance',
      description: 'Start here for the short version of what matters today.',
      side: 'bottom' as const,
      align: 'start' as const,
    },
  },
  {
    element: '[data-tour="today-setup"]',
    popover: {
      title: 'Set up the essentials',
      description: 'Add a timetable and choose whether you want reminders. Unavailable integrations are labelled clearly.',
      side: 'bottom' as const,
      align: 'start' as const,
    },
  },
  {
    element: '[data-tour="today-timeline"]',
    popover: {
      title: 'Follow the timeline',
      description: 'Classes, planned work, and open time appear in the order your day unfolds.',
      side: 'top' as const,
      align: 'start' as const,
    },
  },
  {
    element: '[data-tour="today-add"]',
    popover: {
      title: 'Capture something quickly',
      description: 'Add a task or note without leaving Today.',
      side: 'top' as const,
      align: 'end' as const,
    },
  },
  {
    element: '[data-tour="today-progress"]',
    popover: {
      title: 'Notice your progress',
      description: 'Small completed actions add up. Your fuller trends live in Progress.',
      side: 'top' as const,
      align: 'start' as const,
    },
  },
];

const targets = steps.map((step) => step.element);

/**
 * Mount this on Today. It waits for all five parent-owned anchors before
 * starting, so a missing dashboard section never consumes the one-time tour.
 */
export default function TodayTour() {
  useEffect(() => {
    if (window.localStorage.getItem(TOUR_KEY)) return;

    let cancelled = false;
    let started = false;
    let destroyTour: (() => void) | undefined;

    const startWhenReady = async () => {
      if (cancelled || started || !targets.every((selector) => document.querySelector(selector))) return;
      started = true;
      observer.disconnect();

      try {
        const { driver } = await import('driver.js');
        if (cancelled) return;

        const tour = driver({
          animate: true,
          allowClose: true,
          overlayOpacity: 0.55,
          showProgress: true,
          progressText: '{{current}} of {{total}}',
          nextBtnText: 'Next',
          prevBtnText: 'Back',
          doneBtnText: 'Done',
          popoverClass: 'ascend-tour-popover',
          steps,
        });
        window.localStorage.setItem(TOUR_KEY, 'seen');
        destroyTour = () => tour.destroy();
        tour.drive();
      } catch (error) {
        console.error('Could not start the Today tour:', error);
      }
    };

    const observer = new MutationObserver(() => void startWhenReady());
    observer.observe(document.body, { childList: true, subtree: true });
    void startWhenReady();

    return () => {
      cancelled = true;
      observer.disconnect();
      destroyTour?.();
    };
  }, []);

  return (
    <style jsx global>{`
      .driver-popover.ascend-tour-popover {
        color: var(--fg);
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: 14px;
        box-shadow: var(--shadow-pop-value);
      }
      .driver-popover.ascend-tour-popover .driver-popover-title { color: var(--fg); }
      .driver-popover.ascend-tour-popover .driver-popover-description,
      .driver-popover.ascend-tour-popover .driver-popover-progress-text { color: var(--muted); }
      .driver-popover.ascend-tour-popover .driver-popover-navigation-btns button {
        border-radius: 8px;
        text-shadow: none;
      }
      .driver-popover.ascend-tour-popover .driver-popover-next-btn {
        color: white;
        background: var(--primary);
        border-color: var(--primary);
      }
      .driver-popover.ascend-tour-popover .driver-popover-prev-btn {
        color: var(--fg-soft);
        background: var(--surface);
        border-color: var(--border);
      }
    `}</style>
  );
}
