/** Presentation timer with pause/resume. Pure, unit-tested. Times in ms. */

export type TimerState = {
  startedAt: number;
  /** Set while paused. */
  pausedAt: number | null;
  /** Total paused time before the current pause. */
  pausedTotal: number;
};

export const startTimer = (now: number): TimerState => ({
  startedAt: now,
  pausedAt: null,
  pausedTotal: 0,
});

export const elapsedMs = (state: TimerState, now: number) =>
  Math.max(0, (state.pausedAt ?? now) - state.startedAt - state.pausedTotal);

export const pauseTimer = (state: TimerState, now: number): TimerState =>
  state.pausedAt !== null ? state : { ...state, pausedAt: now };

export const resumeTimer = (state: TimerState, now: number): TimerState =>
  state.pausedAt === null
    ? state
    : {
        ...state,
        pausedAt: null,
        pausedTotal: state.pausedTotal + (now - state.pausedAt),
      };

/** "4:07", "12:30", "1:02:03". */
export const formatDuration = (ms: number) => {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = String(seconds).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}`
    : `${minutes}:${ss}`;
};
