/** Helpers shared by the download manager and the downloads UI. */

/**
 * Extensions of files that run code when opened on Windows, macOS or Linux. Aether never opens
 * downloads by itself; for these it asks a second time before opening one the user clicked.
 */
const EXECUTABLE = new Set([
  'exe', 'msi', 'msix', 'msixbundle', 'appx', 'appxbundle', 'bat', 'cmd', 'com', 'scr', 'pif', 'cpl', 'hta', 'jar', 'js', 'jse',
  'vbs', 'vbe', 'wsf', 'wsh', 'ps1', 'psm1', 'reg', 'lnk', 'inf', 'msc', 'dll', 'sys', 'gadget', 'application', 'appref-ms',
  'app', 'pkg', 'mpkg', 'dmg', 'command', 'tool', 'workflow', 'action', 'scpt', 'sh', 'bash', 'zsh', 'csh', 'run', 'bin',
  'deb', 'rpm', 'appimage', 'apk', 'py', 'pyw', 'pl', 'rb', 'desktop', 'xpi', 'crx',
]);

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function isExecutableFile(name: string): boolean {
  return EXECUTABLE.has(fileExtension(name.trim().replace(/[.\s]+$/, '')));
}

/** http from anything but this computer or a private network address. */
export function isInsecureDownload(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:') return false;
    const host = u.hostname.replace(/^\[|\]$/g, '');
    return !(host === 'localhost' || host === '::1' || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host));
  } catch {
    return false;
  }
}

/** Seconds left at the current speed, or null when it cannot be estimated. */
export function secondsLeft(total: number, received: number, speed: number): number | null {
  if (!total || total <= received || speed <= 0) return null;
  return Math.ceil((total - received) / speed);
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m} min ${seconds % 60 ? `${seconds % 60} s` : ''}`.trim();
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

/** One line of progress: size, speed and time left while running; size when done. */
export function downloadStatusText(d: { status: string; receivedBytes: number; totalBytes: number; speed: number }): string {
  const size = `${formatBytes(d.receivedBytes)}${d.totalBytes ? ` of ${formatBytes(d.totalBytes)}` : ''}`;
  switch (d.status) {
    case 'progressing': {
      const left = secondsLeft(d.totalBytes, d.receivedBytes, d.speed);
      return `${size}${d.speed ? ` · ${formatBytes(d.speed)}/s` : ''}${left !== null ? ` · ${formatDuration(left)} left` : ''}`;
    }
    case 'paused':
      return `Paused · ${size}`;
    case 'completed':
      return formatBytes(d.totalBytes || d.receivedBytes);
    case 'cancelled':
      return 'Cancelled';
    default:
      return 'Failed';
  }
}
