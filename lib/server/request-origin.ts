export function isSameOriginRequest(request: Request) {
  try {
    const destination = new URL(request.url);
    // Next can use localhost internally while the browser connects to the deployment host.
    const host = request.headers.get("host");
    if (host) destination.host = host;
    return request.headers.get("origin") === destination.origin;
  } catch {
    return false;
  }
}
