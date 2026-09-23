import { toast, type ExternalToast } from 'sonner';

/**
 * Typed toast helpers (plan P7-23). The global <Toaster> supplies the glass
 * base; these add the per-type accent the plan asks for — green for points and
 * completions, violet for goal creation, cyan for saved settings, rose for
 * errors — so the colour carries meaning instead of every toast looking alike.
 */

type ToastTone = 'success' | 'accent' | 'info' | 'error';

const tones: Record<ToastTone, { border: string; glow: string; text: string }> = {
  success: { border: 'rgba(16, 185, 129, 0.45)', glow: 'rgba(16, 185, 129, 0.22)', text: '#D1FAE5' },
  accent: { border: 'rgba(168, 85, 247, 0.45)', glow: 'rgba(168, 85, 247, 0.22)', text: '#F3E8FF' },
  info: { border: 'rgba(0, 212, 255, 0.45)', glow: 'rgba(0, 212, 255, 0.2)', text: '#CFFAFE' },
  error: { border: 'rgba(244, 63, 94, 0.5)', glow: 'rgba(244, 63, 94, 0.22)', text: '#FFE4E6' },
};

function styleFor(tone: ToastTone, options?: ExternalToast): ExternalToast {
  const { border, glow, text } = tones[tone];
  return {
    ...options,
    style: {
      border: `1px solid ${border}`,
      boxShadow: `0 8px 32px rgba(0,0,0,0.35), 0 0 24px ${glow}`,
      color: text,
      ...(options?.style ?? {}),
    },
  };
}

/** Task completed, data exported, anything that went right. */
export function toastSuccess(message: string, options?: ExternalToast) {
  return toast.success(message, styleFor('success', options));
}

/** Goal created and other "something new exists now" moments. */
export function toastAccent(message: string, options?: ExternalToast) {
  return toast.message(message, styleFor('accent', options));
}

/** Settings saved, preferences applied, neutral confirmations. */
export function toastInfo(message: string, options?: ExternalToast) {
  return toast.info(message, styleFor('info', options));
}

export function toastError(message: string, options?: ExternalToast) {
  return toast.error(message, styleFor('error', options));
}
