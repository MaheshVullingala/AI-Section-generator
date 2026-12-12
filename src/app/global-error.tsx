"use client";

/**
 * Last-resort screen when the root layout itself fails. It replaces the whole document,
 * so it can't use the app's stylesheet or theme: styles are inline.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "system-ui, sans-serif", background: "#f8fafc", color: "#0f172a" }}>
        <title>Imagio · Something went wrong</title>
        <main style={{ textAlign: "center", padding: 24, maxWidth: 480 }}>
          <h1 style={{ fontSize: 24, margin: "0 0 8px" }}>Imagio couldn&apos;t load</h1>
          <p style={{ fontSize: 14, color: "#475569", margin: "0 0 20px" }}>Your saved work is safe. Try again in a moment.</p>
          <button onClick={() => retry()} style={{ font: "inherit", fontSize: 14, fontWeight: 600, padding: "8px 14px", borderRadius: 8, border: 0, background: "#0f172a", color: "#fff", cursor: "pointer" }}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
