import { create } from 'zustand';

export type CaptureMode = 'type' | 'voice' | 'photo';

interface CaptureState {
  open: boolean;
  /** How it was opened: straight into listening, or the photo picker. */
  mode: CaptureMode;
  /** Text to plan at once (e.g. a photo already read in the coach chat). */
  text: string | null;
  /** Bumped on every open, so the same mode twice still restarts it. */
  nonce: number;
  show: (mode?: CaptureMode, text?: string | null) => void;
  hide: () => void;
}

/** The capture bar is mounted once; any button anywhere can open it. */
export const useCaptureStore = create<CaptureState>((set) => ({
  open: false,
  mode: 'type',
  text: null,
  nonce: 0,
  show: (mode = 'type', text = null) => set((state) => ({ open: true, mode, text, nonce: state.nonce + 1 })),
  hide: () => set({ open: false }),
}));
