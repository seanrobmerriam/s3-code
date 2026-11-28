export function isLocalRequest(request: Request) {
  const url = new URL(request.url)
  return ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    && request.headers.get('origin') === url.origin
    && !['cross-site', 'same-site'].includes(request.headers.get('sec-fetch-site') ?? '')
}
