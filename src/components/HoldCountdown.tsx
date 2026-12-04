import { Clock, Lock } from 'lucide-react';
import { useEffect, useState } from 'react';

interface HoldCountdownProps {
  expiresAt: number;
  serverTimeOffsetMs: number;
  variant?: 'panel' | 'badge';
}

function formatTimer(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function HoldCountdown({
  expiresAt,
  serverTimeOffsetMs,
  variant = 'panel',
}: HoldCountdownProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [expiresAt]);

  const secondsLeft = Math.max(
    0,
    Math.floor((expiresAt - (nowMs + serverTimeOffsetMs)) / 1000),
  );

  if (variant === 'badge') {
    return (
      <div className="flex items-center gap-2 px-3.5 py-2 bg-[#111622] border border-[#232B3E] rounded-lg text-xs">
        <Clock className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
        <span className="text-slate-300">Hold expires in</span>
        <span className="font-mono tabular-nums font-semibold text-amber-300">
          {formatTimer(secondsLeft)}
        </span>
      </div>
    );
  }

  return (
    <div className="mt-3 flex items-center justify-between px-3 py-2 bg-[#07090E] border border-white/[0.08] rounded-lg text-xs">
      <span className="inline-flex items-center gap-1.5 text-slate-300">
        <Lock className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
        Seats held for you
      </span>
      <span className="font-mono tabular-nums font-semibold text-amber-300">
        {formatTimer(secondsLeft)}
      </span>
    </div>
  );
}
