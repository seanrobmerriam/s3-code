export function isLocalRequest(request: Request) {
  const url = new URL(request.url)
  return ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    && request.headers.get('origin') === url.origin
    && !['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site') ?? '')
}

export function isLocalServerFunctionRequest(request: Request) {
  if (request.headers.get('x-tsr-serverfn') !== 'true') return false
  if (isLocalRequest(request)) return true

  const { hostname } = new URL(request.url)
  return request.method === 'GET'
    && ['127.0.0.1', 'localhost', '[::1]'].includes(hostname)
    && !request.headers.has('origin')
    && request.headers.get('sec-fetch-site') === 'same-origin'
}
