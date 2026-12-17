/**
 * Where an AI server lives, judged from its address alone. Used to decide whether plain http
 * is acceptable and whether to ask before page text or files leave this computer.
 *
 * - this-device: loopback only. Nothing leaves the computer.
 * - private-network: LAN, VPN and mesh addresses (RFC 1918, 100.64.0.0/10 as used by
 *   Tailscale, IPv6 unique-local and link-local, .local, .ts.net, .lan, .home.arpa,
 *   .internal, single-label names). Data leaves the computer but not onto the internet.
 * - internet: everything else.
 */
export type AiNetwork = 'this-device' | 'private-network' | 'internet';

function ipv4(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n <= 255) ? parts : null;
}

export function networkOfHost(rawHost: string): AiNetwork {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return 'internet';
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return 'this-device';
  const v4 = ipv4(host);
  if (v4) {
    const [a, b] = v4 as [number, number, number, number];
    if (a === 127) return 'this-device';
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private-network';
    if (a === 100 && b >= 64 && b <= 127) return 'private-network';
    if (a === 169 && b === 254) return 'private-network';
    return 'internet';
  }
  if (host.includes(':')) {
    // IPv6: ::ffff:127.0.0.1 style mapped addresses, unique-local fc00::/7, link-local fe80::/10.
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host);
    if (mapped) return networkOfHost(mapped[1]!);
    if (/^f[cd][0-9a-f]{0,2}:/.test(host)) return 'private-network';
    if (/^fe[89ab][0-9a-f]?:/.test(host)) return 'private-network';
    return 'internet';
  }
  if (/\.(local|ts\.net|lan|home\.arpa|internal|intranet|corp)$/.test(host)) return 'private-network';
  if (!host.includes('.')) return 'private-network';
  return 'internet';
}

export function networkOfUrl(raw: string): AiNetwork {
  try {
    return networkOfHost(new URL(raw).hostname);
  } catch {
    return 'internet';
  }
}

/** Tailscale addresses: 100.64.0.0/10, fd7a:115c:a1e0::/48 and MagicDNS names. */
export function isTailscaleHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
  if (host.endsWith('.ts.net')) return true;
  if (host.startsWith('fd7a:115c:a1e0:')) return true;
  const v4 = ipv4(host);
  return !!v4 && v4[0] === 100 && v4[1]! >= 64 && v4[1]! <= 127;
}
