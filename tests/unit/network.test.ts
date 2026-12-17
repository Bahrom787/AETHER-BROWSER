import { describe, expect, it } from 'vitest';
import { isTailscaleHost, networkOfHost, networkOfUrl } from '@shared/network';
import { isLocalBaseUrl } from '@shared/ai';
import { validateBaseUrl } from '../../src/main/ai/providers';

describe('where an AI server lives', () => {
  it('treats only loopback as this computer', () => {
    for (const host of ['localhost', '127.0.0.1', '127.8.9.1', '[::1]', '::ffff:127.0.0.1', 'app.localhost']) expect(networkOfHost(host)).toBe('this-device');
    expect(isLocalBaseUrl('http://homepc.local:1234/v1')).toBe(false);
    expect(isLocalBaseUrl('http://192.168.1.20:1234/v1')).toBe(false);
  });
  it('recognises LAN, VPN and mesh addresses as a private network', () => {
    for (const host of ['10.0.0.5', '172.16.0.1', '172.31.255.1', '192.168.1.20', '100.101.102.103', '[fd7a:115c:a1e0::1]', '[fe80::1]', 'homepc.local', 'home-pc.tail1234.ts.net', 'nas.lan', 'pc.home.arpa', 'homepc']) {
      expect(networkOfHost(host), host).toBe('private-network');
    }
  });
  it('treats everything else, including look-alikes, as the internet', () => {
    for (const host of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '192.169.1.1', 'api.openai.com', 'local.example.com', 'ts.net.evil.com', 'localhost.evil.example', '[2001:db8::1]', '1.2.3.256']) {
      expect(networkOfHost(host), host).toBe('internet');
    }
    expect(networkOfUrl('not a url')).toBe('internet');
  });
  it('spots Tailscale addresses', () => {
    expect(isTailscaleHost('home-pc.tail1234.ts.net')).toBe(true);
    expect(isTailscaleHost('100.64.0.1')).toBe(true);
    expect(isTailscaleHost('192.168.1.2')).toBe(false);
  });
});

describe('server addresses', () => {
  it('allow http on this computer and private networks only', () => {
    expect(validateBaseUrl('http://100.101.102.103:1234/v1')).toBe('http://100.101.102.103:1234/v1');
    expect(validateBaseUrl('https://home-pc.tail1234.ts.net/v1/')).toBe('https://home-pc.tail1234.ts.net/v1');
    expect(() => validateBaseUrl('http://my-home.example.com:1234/v1')).toThrow(/https/);
  });
  it('refuse tokens in the address and other schemes', () => {
    expect(() => validateBaseUrl('http://user:secret@127.0.0.1:1234/v1')).toThrow(/token field/);
    expect(() => validateBaseUrl('ftp://127.0.0.1/v1')).toThrow();
    expect(() => validateBaseUrl('127.0.0.1:1234')).toThrow();
  });
});
