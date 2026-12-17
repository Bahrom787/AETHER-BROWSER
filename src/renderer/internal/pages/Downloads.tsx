import { Download, FolderOpen } from 'lucide-react';
import { DownloadItem } from '@common/DownloadItem';
import { useEffect, useState } from 'react';
import type { DownloadInfo } from '@shared/types';
import { call, on } from '@common/api';
import { Empty } from '@common/ui';
import { PageHeader } from '../Shell';

export { formatBytes } from '@shared/downloads';

export default function Downloads() {
  const [items, setItems] = useState<DownloadInfo[]>([]);
  const [query, setQuery] = useState('');
  useEffect(() => {
    void call('downloads:list').then(setItems);
    return on('downloads', setItems);
  }, []);
  const shown = items.filter((d) => !query || d.filename.toLowerCase().includes(query.toLowerCase()) || d.url.includes(query)).sort((a, b) => b.startedAt - a.startedAt);
  return (
    <div className="max-w-4xl mx-auto px-8 py-10">
      <PageHeader
        title="Downloads"
        icon={<Download size={26} />}
        actions={
          <div className="flex gap-2">
            <input className="ae-input !w-64" placeholder="Search downloads" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button className="ae-btn subtle" onClick={() => void call('downloads:openFolder')}>
              <FolderOpen /> Open folder
            </button>
            <button className="ae-btn subtle" onClick={() => void call('downloads:clear')}>
              Clear finished
            </button>
          </div>
        }
      />
      <div className="glass rim ae-card p-2">
        {shown.length === 0 ? <Empty icon={<Download size={24} />} title="No downloads" /> : null}
        {shown.map((d) => (
          <DownloadItem key={d.id} d={d} />
        ))}
      </div>
    </div>
  );
}
