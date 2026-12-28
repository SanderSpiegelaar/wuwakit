import { ImageResponse } from "next/og";

export const alt = "WuWaKit • Unofficial Wuthering Waves Echo optimizer";
export const size = { width: 1200, height: 630 };

export default function Image() {
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        width: "100%",
        height: "100%",
        background: "#100f13",
        color: "#fff7e9",
        padding: 72,
        fontSize: 42,
      }}
    >
      WuWaKit
      <div style={{ fontSize: 90, color: "#ffac8f", marginTop: 48 }}>
        Make every Echo count.
      </div>
      <div style={{ marginTop: 48 }}>Wuthering Waves Echo optimizer</div>
      <div style={{ fontSize: 32, marginTop: 16 }}>Unofficial fan project</div>
    </div>,
    size
  );
}
