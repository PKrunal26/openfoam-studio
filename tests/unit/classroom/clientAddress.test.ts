import { describe, it, expect } from 'vitest'
import { clientAddressFrom } from '../../../classroom/server/auth'

// Behind Cloudflare (tunnel) or Caddy, the proxy appends the address it saw to
// X-Forwarded-For (Caddy replaces untrusted values). Anything to the left of
// that entry came from the client and can be forged, so only the rightmost
// entry may be used for rate limiting.
describe('clientAddressFrom', () => {
  it('ignores a client-forged X-Forwarded-For prefix and uses the proxy-added entry', () => {
    expect(clientAddressFrom('6.6.6.6, 203.0.113.9', '127.0.0.1', true)).toBe('203.0.113.9')
  })

  it('uses the only entry when the client sent none', () => {
    expect(clientAddressFrom('203.0.113.9', '127.0.0.1', true)).toBe('203.0.113.9')
  })

  it('handles header arrays and stray spaces', () => {
    expect(clientAddressFrom(['6.6.6.6', ' 2001:db8::1 '], '127.0.0.1', true)).toBe('2001:db8::1')
  })

  it('falls back to the socket address when the header is missing or empty', () => {
    expect(clientAddressFrom(undefined, '198.51.100.4', true)).toBe('198.51.100.4')
    expect(clientAddressFrom(' , ', '198.51.100.4', true)).toBe('198.51.100.4')
    expect(clientAddressFrom(undefined, undefined, true)).toBe('unknown')
  })

  it('never reads the header when the proxy is not trusted', () => {
    expect(clientAddressFrom('203.0.113.9', '198.51.100.4', false)).toBe('198.51.100.4')
  })
})
