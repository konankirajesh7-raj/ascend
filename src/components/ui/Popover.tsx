'use client';

import {
  FloatingFocusManager,
  FloatingPortal,
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
  type Placement,
} from '@floating-ui/react';
import { cn } from '@/lib/utils/cn';

interface PopoverProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button that opens it. Spread the props on it: `(props) => <button {...props}>`. */
  trigger: (props: Record<string, unknown>) => React.ReactNode;
  children: React.ReactNode;
  placement?: Placement;
  role?: 'dialog' | 'menu';
  'aria-label'?: string;
  className?: string;
}

/**
 * A menu or panel anchored to a button. It is rendered in a portal on <body>
 * (z-50, above the navigation, below dialogs), so no card or header can paint
 * over it; it flips and shifts to stay on screen, never grows past the
 * viewport, and closes on an outside press or Escape.
 */
export default function Popover({
  open,
  onOpenChange,
  trigger,
  children,
  placement = 'bottom-end',
  role = 'dialog',
  'aria-label': ariaLabel,
  className,
}: PopoverProps) {
  // The setters are callback refs; destructured so they are passed on as plain
  // functions rather than read off an object named like a ref.
  const {
    refs: { setReference, setFloating },
    floatingStyles,
    context,
  } = useFloating({
    open,
    onOpenChange,
    placement,
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(8),
      flip({ padding: 12 }),
      shift({ padding: 12 }),
      size({
        padding: 12,
        apply({ availableWidth, availableHeight, elements }) {
          Object.assign(elements.floating.style, {
            maxWidth: `${Math.max(240, availableWidth)}px`,
            maxHeight: `${Math.max(200, availableHeight)}px`,
          });
        },
      }),
    ],
  });

  const { getReferenceProps, getFloatingProps } = useInteractions([
    useClick(context),
    // pointerdown, not click: iOS only synthesises click for elements it
    // considers clickable, so taps on plain page areas would not close it.
    useDismiss(context, { outsidePressEvent: 'pointerdown' }),
    useRole(context, { role }),
  ]);

  return (
    <>
      {trigger(getReferenceProps({ ref: setReference }))}
      {open && (
        <FloatingPortal>
          <FloatingFocusManager context={context} modal={false}>
            <div
              ref={setFloating}
              style={floatingStyles}
              aria-label={ariaLabel}
              className={cn(
                'z-50 overflow-y-auto rounded-xl border border-border bg-surface text-fg shadow-pop outline-none',
                className
              )}
              {...getFloatingProps()}
            >
              {children}
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      )}
    </>
  );
}
