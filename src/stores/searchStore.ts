import { create } from 'zustand';

interface SearchState {
  open: boolean;
  show: () => void;
  hide: () => void;
}

/** The search palette is mounted once; "/" or the header button opens it. */
export const useSearchStore = create<SearchState>((set) => ({
  open: false,
  show: () => set({ open: true }),
  hide: () => set({ open: false }),
}));
