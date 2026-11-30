"use client";

/**
 * Last-resort error boundary for failures in the root layout itself.
 * It replaces the root layout when it renders, so it must define its own
 * <html>/<body> and cannot rely on the app's global stylesheet — inline
 * styles only.
 */
export default function GlobalErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          fontFamily: "system-ui, sans-serif",
          display: "flex",
          minHeight: "100vh",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "1rem",
          margin: 0,
          padding: "1.5rem",
          textAlign: "center",
        }}
      >
        <h1 style={{ fontSize: "1.5rem", fontWeight: 600 }}>First Cup Console is unavailable</h1>
        <p style={{ maxWidth: "28rem", fontSize: "0.875rem", opacity: 0.7 }}>
          A critical error occurred. Please try again in a moment.
        </p>
        <button
          type="button"
          onClick={reset}
          style={{
            borderRadius: "0.375rem",
            border: "1px solid #888",
            padding: "0.5rem 1rem",
            fontSize: "0.875rem",
            cursor: "pointer",
            background: "transparent",
            color: "inherit",
          }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
