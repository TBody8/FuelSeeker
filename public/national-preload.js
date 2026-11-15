// Empezar la lectura antes de descargar y ejecutar React.
window.__nationalFeedStartedAt = Date.now()
window.__nationalFeedPromise = fetch('/api/national-averages', {
  signal: AbortSignal.timeout(10000),
}).then((response) => response.ok ? response.json() : null).catch(() => null)
