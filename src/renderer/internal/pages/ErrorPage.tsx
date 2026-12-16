import { CloudOff, ShieldAlert, WifiOff } from 'lucide-react';

const params = new URLSearchParams(location.search);
const code = Number(params.get('code') ?? '0');
const description = params.get('description') ?? 'UNKNOWN_ERROR';
const failedUrl = params.get('url') ?? '';
const safeUrl = /^https?:\/\//i.test(failedUrl) ? failedUrl : null;

function explain(): { title: string; text: string; icon: typeof WifiOff } {
  if (code <= -200 && code > -300) return { title: 'This connection is not private', text: 'The site’s security certificate could not be verified, so Aether stopped loading it.', icon: ShieldAlert };
  if (code === -106 || code === -21) return { title: 'No internet connection', text: 'Check your network connection and try again.', icon: WifiOff };
  if (code === -105 || code === -137) return { title: 'This site can’t be found', text: 'The server address could not be found. Check the address for typos.', icon: CloudOff };
  if (code === -102 || code === -118 || code === -7) return { title: 'This site can’t be reached', text: 'The server refused the connection or took too long to respond.', icon: CloudOff };
  return { title: 'This page couldn’t be loaded', text: 'Something went wrong while loading the page.', icon: CloudOff };
}

export default function ErrorPage() {
  const { title, text, icon: Icon } = explain();
  let host: string;
  try {
    host = failedUrl ? new URL(failedUrl).host : '';
  } catch {
    host = failedUrl;
  }
  document.title = host || 'Error';
  return (
    <div className="min-h-screen flex items-center justify-center p-8">
      <div className="max-w-lg w-full glass rim ae-card p-8">
        <Icon size={36} className="text-[var(--ae-warning)] mb-4" />
        <h1 className="text-2xl font-semibold mb-2">{title}</h1>
        <p className="text-sm text-muted mb-4">{text}</p>
        {host ? <p className="text-sm mb-4 break-all select-text">{host}</p> : null}
        <p className="text-xs text-muted font-mono mb-6 select-text">
          {description} ({code})
        </p>
        {safeUrl && !(code <= -200 && code > -300) ? (
          <a className="ae-btn primary inline-flex" href={safeUrl}>
            Try again
          </a>
        ) : null}
      </div>
    </div>
  );
}
