import { describe, expect, it } from 'vitest'
import { isLocalServerFunctionRequest } from '../local.server'

describe('local workspace server functions', () => {
  const url = 'http://127.0.0.1:3000/_serverFn/example'
  const rpc = { 'x-tsr-serverfn': 'true' }

  it('allows browser RPC reads without Origin and same-origin writes', () => {
    expect(isLocalServerFunctionRequest(new Request(url, {
      headers: { ...rpc, 'sec-fetch-site': 'same-origin' },
    }))).toBe(true)
    expect(isLocalServerFunctionRequest(new Request(url, {
      method: 'POST', headers: { ...rpc, origin: 'http://127.0.0.1:3000' },
    }))).toBe(true)
  })

  it('denies document requests, foreign origins, and writes without Origin', () => {
    expect(isLocalServerFunctionRequest(new Request(url, { headers: { 'sec-fetch-site': 'same-origin' } }))).toBe(false)
    expect(isLocalServerFunctionRequest(new Request(url, {
      headers: { ...rpc, origin: 'https://example.com', 'sec-fetch-site': 'same-origin' },
    }))).toBe(false)
    expect(isLocalServerFunctionRequest(new Request(url, {
      method: 'POST', headers: { ...rpc, 'sec-fetch-site': 'same-origin' },
    }))).toBe(false)
    expect(isLocalServerFunctionRequest(new Request('https://example.com/_serverFn/example', {
      headers: { ...rpc, 'sec-fetch-site': 'same-origin' },
    }))).toBe(false)
  })
})
