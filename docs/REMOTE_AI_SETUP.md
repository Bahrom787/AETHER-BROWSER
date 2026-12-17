# Using your home computer's model from another place

This guide is for running the model in LM Studio on a home computer and using it from Aether on
another device, for example a work laptop. Aether only connects to the address you give it; it
does not install, configure or open anything on either computer.

**Never expose LM Studio's port (1234) to the internet:** no router port forwarding, no public
tunnels, no `tailscale funnel`. LM Studio's server is meant for trusted networks.

## Before you start: your organization's rules

A work laptop is usually managed by your company. Installing a VPN client such as Tailscale,
or sending work documents and page text to a personal computer, may not be allowed. Ask your
IT team first. If it is not allowed, do not work around it (no personal VPNs, no tunnels through
the company proxy, no turning off the firewall or antivirus).

Aether helps you stay in control: before it sends page text to a server that is not on this
computer, it asks you, and it names the server and says whether it is on your private network
or on the internet. It never switches to a paid cloud service by itself.

## Recommended: Tailscale Serve (HTTPS inside your private network)

[Tailscale](https://tailscale.com) builds an encrypted private network (a "tailnet") between
your own devices. With **Tailscale Serve**, LM Studio keeps listening only on the home
computer itself, and Tailscale offers it over HTTPS to devices in your tailnet only.

On the home computer:

1. Install Tailscale and sign in.
2. In LM Studio, start the server as in [LM_STUDIO_SETUP.md](LM_STUDIO_SETUP.md). Leave
   "serve on local network" off: LM Studio only needs to listen on `127.0.0.1`.
3. In the Tailscale admin console, turn on MagicDNS and HTTPS certificates (Tailscale offers
   this the first time you use Serve).
4. Run `tailscale serve --bg 1234`. Tailscale prints an address like
   `https://home-pc.tail1234.ts.net`. `tailscale serve status` shows it again, and
   `tailscale serve reset` turns it off.

On the laptop:

1. Install Tailscale (if your organization allows it) and sign in to the same tailnet.
2. In Aether, add an LM Studio provider with the address
   `https://home-pc.tail1234.ts.net/v1` (your machine and tailnet names).
3. Choose **Check connection**. The status shows "Private network (Tailscale)" and the
   time the server took to answer. Pick the model from the list the server returns.

Restrict who can reach the home computer with Tailscale's access rules (ACLs), for example only
your own laptop, and require device approval for new devices.

## Alternative: LM Studio on the private network

If you cannot use Tailscale Serve, you can let LM Studio listen on the network ("serve on local
network" in its server settings) and connect to the home computer's Tailscale IP, for example
`http://100.101.102.103:1234/v1`. Tailscale still encrypts the traffic, but LM Studio is then
also reachable from every device on your home network. If your LM Studio version supports an
API token, turn it on and add the token to the provider in Aether. Limiting port 1234 to the
Tailscale interface with the home computer's firewall is a good extra step; that is a change to
your system, so make it yourself only if you are comfortable with it.

Plain `http://` to a LAN address without a VPN is not encrypted, and Aether marks it so.
`http://` to an address on the internet is refused.

## How Aether treats remote servers

| Server address | Aether shows | http allowed | Asks before sending page text |
| --- | --- | --- | --- |
| `127.0.0.1`, `localhost`, `::1` | This computer | yes | no |
| Tailscale (`*.ts.net`, `100.64.0.0/10`), LAN (`10.x`, `172.16–31.x`, `192.168.x`), `.local`, `.lan` | Private network | yes | yes |
| Anything else | Internet | no, https only | yes |

API tokens are stored encrypted with the system keychain and are sent only in the request
headers to the server they belong to. Certificate checks are never turned off.

## Troubleshooting

- **"The address … could not be found"**: Tailscale is not connected on the laptop, or MagicDNS
  is off. Check `tailscale status`.
- **"LM Studio is not answering"**: the home computer is asleep, LM Studio's server is stopped,
  or `tailscale serve` is not running there.
- **The first answer takes long**: the model may be loading. The first-token limit is 300 s
  by default and can be changed per provider.
