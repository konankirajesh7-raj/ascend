import { create } from 'zustand';
import type { Task } from '@/types/tasks';

interface TaskState {
  tasks: Task[];
  isLoading: boolean;
  setTasks: (tasks: Task[]) => void;
  addTask: (task: Task) => void;
  updateTask: (id: string, updates: Partial<Task>) => void;
  removeTask: (id: string) => void;
  setLoading: (loading: boolean) => void;
}

function sameTask(a: Task, b: Task) {
  const keys = Object.keys(b) as Array<keyof Task>;
  if (keys.length !== Object.keys(a).length) return false;
  return keys.every((key) => a[key] === b[key]);
}

/**
 * One store, one scope.
 *
 * `useTasks(goalId?, date?)` writes every fetch into this single list, so two
 * differently-filtered instances mounted at the same time used to overwrite
 * each other in a loop: the dashboard's date-filtered list would be replaced by
 * an unfiltered one a tick later, and back again. Fixing that properly means
 * only one component per route may drive the store, and every consumer filters
 * the list down to what it actually wants to render. The dashboard now does
 * exactly that — `TodayTasks` is the sole writer and derives today's rows with
 * `selectTasksForDate`, while the week chart reads the shared progress snapshot
 * in `useProgressStats()`, which never writes here.
 *
 * `setTasks` reuses the previous objects for rows that did not change, so a
 * second writer re-sending identical data no longer re-renders (and therefore
 * no longer re-triggers) every subscriber.
 */
export const useTaskStore = create<TaskState>((set) => ({
  tasks: [],
  isLoading: true,
  setTasks: (incoming) =>
    set((state) => {
      const previous = new Map(state.tasks.map((task) => [task.id, task]));
      const next = incoming.map((task) => {
        const existing = previous.get(task.id);
        return existing && sameTask(existing, task) ? existing : task;
      });
      const unchanged =
        next.length === state.tasks.length &&
        next.every((task, index) => task === state.tasks[index]);
      return unchanged ? state : { tasks: next };
    }),
  addTask: (task) =>
    set((state) =>
      state.tasks.some((existing) => existing.id === task.id)
        ? state
        : { tasks: [...state.tasks, task] }
    ),
  updateTask: (id, updates) =>
    set((state) => {
      let changed = false;
      const tasks = state.tasks.map((task) => {
        if (task.id !== id) return task;
        const merged = { ...task, ...updates };
        if (sameTask(task, merged)) return task;
        changed = true;
        return merged;
      });
      return changed ? { tasks } : state;
    }),
  removeTask: (id) =>
    set((state) => {
      const tasks = state.tasks.filter((task) => task.id !== id);
      return tasks.length === state.tasks.length ? state : { tasks };
    }),
  setLoading: (isLoading) => set((state) => (state.isLoading === isLoading ? state : { isLoading })),
}));

/** Rows scheduled on a single `yyyy-MM-dd` day, sorted by time then title. */
export function selectTasksForDate(tasks: Task[], date: string): Task[] {
  return tasks
    .filter((task) => task.scheduled_date === date)
    .sort((a, b) => {
      if (a.scheduled_time && b.scheduled_time) {
        return a.scheduled_time.localeCompare(b.scheduled_time);
      }
      if (a.scheduled_time) return -1;
      if (b.scheduled_time) return 1;
      return a.title.localeCompare(b.title);
    });
}

/** Rows scheduled inside an inclusive `yyyy-MM-dd` range. */
export function selectTasksInRange(tasks: Task[], from: string, to: string): Task[] {
  return tasks.filter((task) => task.scheduled_date >= from && task.scheduled_date <= to);
}
