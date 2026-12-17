import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** Copies text to the clipboard and says so for a moment. */
export function CopyButton({ text, label = 'Copy', className = '' }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`flex items-center gap-1 text-[11px] text-muted hover:text-[var(--ae-text)] ${className}`}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        });
      }}
    >
      {done ? <Check size={11} /> : <Copy size={11} />} {done ? 'Copied' : label}
    </button>
  );
}
