import { Braces } from 'lucide-react';
import { useState } from 'react';

/** A local JSON formatter. Works offline and never sends anything anywhere. */
export default function JsonViewer() {
  const [input, setInput] = useState('');
  const [indent, setIndent] = useState(2);
  let output = '';
  let error: string | null = null;
  if (input.trim()) {
    try {
      output = JSON.stringify(JSON.parse(input), null, indent);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  document.title = 'JSON formatter';
  return (
    <div className="max-w-6xl mx-auto p-8 h-screen flex flex-col gap-4">
      <h1 className="text-2xl font-semibold flex items-center gap-3">
        <Braces className="text-[var(--ae-accent)]" /> JSON formatter
      </h1>
      <div className="flex items-center gap-2 text-sm">
        Indent
        <select className="ae-input !w-auto" value={indent} onChange={(e) => setIndent(Number(e.target.value))}>
          <option value={0}>Minified</option>
          <option value={2}>2 spaces</option>
          <option value={4}>4 spaces</option>
        </select>
        <button className="ae-btn subtle" disabled={!output} onClick={() => void navigator.clipboard.writeText(output)}>
          Copy result
        </button>
      </div>
      <div className="grid grid-cols-2 gap-4 flex-1 min-h-0">
        <textarea className="ae-input !h-full font-mono !text-[12px] p-3" placeholder="Paste JSON here" value={input} onChange={(e) => setInput(e.target.value)} spellCheck={false} />
        <pre className={`glass rounded-[var(--ae-radius)] p-3 overflow-auto text-[12px] select-text ${error ? 'text-[var(--ae-danger)]' : ''}`}>{error ?? output}</pre>
      </div>
    </div>
  );
}
