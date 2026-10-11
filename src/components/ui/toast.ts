import { toast, type ExternalToast } from 'sonner';

/**
 * Typed toast helpers. <AppToaster> supplies the surface; the type picks the
 * icon and its colour (see the [data-sonner-toast] rules in globals.css), so
 * the colour carries meaning instead of every toast looking alike.
 */

/** Task completed, data exported, anything that went right. */
export function toastSuccess(message: string, options?: ExternalToast) {
  return toast.success(message, options);
}

/** Goal created and other "something new exists now" moments. */
export function toastAccent(message: string, options?: ExternalToast) {
  return toast.message(message, options);
}

/** Settings saved, preferences applied, neutral confirmations. */
export function toastInfo(message: string, options?: ExternalToast) {
  return toast.info(message, options);
}

export function toastError(message: string, options?: ExternalToast) {
  return toast.error(message, options);
}

/**
 * "Done — Undo". Stays a little longer than a normal toast so there is time to
 * read it and reach the button.
 */
export function undoToast(message: string, onUndo: () => void | Promise<void>, options?: ExternalToast) {
  return toast.success(message, {
    duration: 8000,
    ...options,
    action: { label: 'Undo', onClick: () => void onUndo() },
  });
}
