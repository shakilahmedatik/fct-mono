import { ImageResponse } from "next/og";

export const size = {
  width: 1200,
  height: 630,
};

export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        height: "100%",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#09090b",
        color: "#fafafa",
        padding: "64px 72px",
        fontFamily: "sans-serif",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "14px",
        }}
      >
        <div
          style={{
            display: "flex",
            padding: "8px 18px",
            borderRadius: "9999px",
            backgroundColor: "rgba(16, 185, 129, 0.14)",
            border: "1px solid rgba(16, 185, 129, 0.45)",
            color: "#6ee7b7",
            fontSize: "20px",
            fontWeight: 700,
          }}
        >
          Daily Tech &amp; Audio Briefings
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontSize: "68px",
            fontWeight: 800,
            lineHeight: 1.08,
            letterSpacing: "-1.5px",
          }}
        >
          <span>Valuable Tech News</span>
          <span style={{ color: "#10b981" }}>Before Your First Sip.</span>
        </div>
        <div
          style={{
            display: "flex",
            fontSize: "28px",
            color: "#a1a1aa",
            lineHeight: 1.4,
            maxWidth: "960px",
          }}
        >
          Curated engineering, AI, and cybersecurity intelligence distilled into a crisp morning
          read and 3-minute audio brief.
        </div>
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          borderTop: "1px solid #27272a",
          paddingTop: "24px",
          fontSize: "22px",
          color: "#a1a1aa",
        }}
      >
        <div style={{ display: "flex", gap: "8px", color: "#fafafa", fontWeight: 700 }}>
          <span>First Cup</span>
          <span style={{ color: "#10b981" }}>Tech</span>
        </div>
        <div style={{ display: "flex" }}>firstcup.tech</div>
      </div>
    </div>,
    size,
  );
}
