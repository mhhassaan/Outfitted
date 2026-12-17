'use client';

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', display: 'grid', placeItems: 'center', minHeight: '100dvh' }}>
        <div style={{ textAlign: 'center' }}>
          <h1 style={{ fontSize: 18 }}>The application hit an error</h1>
          <p style={{ color: '#666', fontSize: 14 }}>Reload the page to try again.</p>
          <button onClick={reset} style={{ marginTop: 12, padding: '6px 12px' }}>
            Retry
          </button>
        </div>
      </body>
    </html>
  );
}
