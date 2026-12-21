import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Coffee, Pause, Play, RotateCcw, Timer, Volume2, VolumeX } from 'lucide-react';

export type PomodoroPhase = 'focus' | 'shortBreak' | 'longBreak';

const PHASE_PRESETS: Record<PomodoroPhase, { label: string; minutes: number }> = {
  focus: { label: 'Focus', minutes: 25 },
  shortBreak: { label: 'Pausa', minutes: 5 },
  longBreak: { label: 'Pausa lunga', minutes: 15 },
};

export interface PomodoroState {
  phase: PomodoroPhase;
  secondsLeft: number;
  running: boolean;
  completedSessions: number;
  soundEnabled: boolean;
  toggleRun: () => void;
  reset: () => void;
  selectPhase: (phase: PomodoroPhase) => void;
  toggleSound: () => void;
}

function playGentleChime() {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99]; // C5 - E5 - G5 soft chord
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.14;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.6);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.65);
    });
  } catch {
    // Ignore audio context errors when browser blocks autoplay
  }
}

export function usePomodoroTimer(): PomodoroState {
  const [phase, setPhase] = useState<PomodoroPhase>('focus');
  const [secondsLeft, setSecondsLeft] = useState(PHASE_PRESETS.focus.minutes * 60);
  const [running, setRunning] = useState(false);
  const [completedSessions, setCompletedSessions] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          if (soundRef.current) playGentleChime();
          setPhase((curPhase) => {
            if (curPhase === 'focus') {
              setCompletedSessions((c) => c + 1);
              setSecondsLeft(PHASE_PRESETS.shortBreak.minutes * 60);
              return 'shortBreak';
            }
            setSecondsLeft(PHASE_PRESETS.focus.minutes * 60);
            return 'focus';
          });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const toggleRun = useCallback(() => setRunning((r) => !r), []);

  const reset = useCallback(() => {
    setRunning(false);
    setSecondsLeft(PHASE_PRESETS[phase].minutes * 60);
  }, [phase]);

  const selectPhase = useCallback((nextPhase: PomodoroPhase) => {
    setRunning(false);
    setPhase(nextPhase);
    setSecondsLeft(PHASE_PRESETS[nextPhase].minutes * 60);
  }, []);

  const toggleSound = useCallback(() => setSoundEnabled((s) => !s), []);

  return {
    phase,
    secondsLeft,
    running,
    completedSessions,
    soundEnabled,
    toggleRun,
    reset,
    selectPhase,
    toggleSound,
  };
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const PomodoroTimer: React.FC<{ pomodoro: PomodoroState }> = ({ pomodoro }) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const totalSec = PHASE_PRESETS[pomodoro.phase].minutes * 60;
  const pct = Math.min(100, Math.max(0, ((totalSec - pomodoro.secondsLeft) / totalSec) * 100));

  return (
    <div ref={containerRef} className="relative shrink-0">
      <div
        className={`flex items-center rounded-lg border transition-colors overflow-hidden ${
          pomodoro.running
            ? 'border-blue-500/60 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
        }`}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="px-2 py-1.5 text-xs font-mono tabular-nums font-medium flex items-center gap-1.5 hover:bg-slate-100/70 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap"
          title={`Timer Pomodoro · ${PHASE_PRESETS[pomodoro.phase].label}`}
        >
          {pomodoro.phase === 'focus' ? (
            <Timer className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Coffee className="w-3.5 h-3.5 shrink-0 text-teal-600 dark:text-teal-400" />
          )}
          <span>{formatClock(pomodoro.secondsLeft)}</span>
        </button>

        <button
          type="button"
          onClick={pomodoro.toggleRun}
          className="px-1.5 py-1.5 border-l border-slate-200/80 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          title={pomodoro.running ? 'Metti in pausa' : 'Avvia Pomodoro'}
        >
          {pomodoro.running ? (
            <Pause className="w-3 h-3" />
          ) : (
            <Play className="w-3 h-3" />
          )}
        </button>
      </div>

      {open && (
        <div className="fixed md:absolute right-4 md:right-0 top-14 md:top-full mt-2 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl z-50 p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Timer Pomodoro
            </span>
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {pomodoro.completedSessions} {pomodoro.completedSessions === 1 ? 'sessione' : 'sessioni'}
            </span>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            {(['focus', 'shortBreak', 'longBreak'] as PomodoroPhase[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => pomodoro.selectPhase(p)}
                className={`py-1 px-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  pomodoro.phase === p
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {p === 'focus' ? '25m' : p === 'shortBreak' ? '5m' : '15m'}
              </button>
            ))}
          </div>

          {/* Clock + Progress */}
          <div className="text-center py-1">
            <div className="text-2xl font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatClock(pomodoro.secondsLeft)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {PHASE_PRESETS[pomodoro.phase].label}
            </div>
            <div className="mt-2.5 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-600 transition-all"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          {/* Controls */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={pomodoro.toggleRun}
              className="flex-1 py-1.5 px-3 rounded-lg bg-blue-600 text-white hover:bg-blue-700 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              {pomodoro.running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {pomodoro.running ? 'Pausa' : 'Avvia'}
            </button>
            <button
              type="button"
              onClick={pomodoro.reset}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Reimposta timer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={pomodoro.toggleSound}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              title={pomodoro.soundEnabled ? 'Disattiva suono fine timer' : 'Attiva suono fine timer'}
            >
              {pomodoro.soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
