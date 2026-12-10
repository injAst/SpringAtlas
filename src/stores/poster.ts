import type { MeasurementDto, SpringDto } from "./api";
import { checkPdk } from "./pdk";
import { getSanitaryTone } from "./springs.svelte";

const PARAM_LABELS: Record<string, string> = {
  temp_c: "Температура воды",
  ph: "Кислотность (pH)",
  ec_us: "Электропроводность",
  debit_lps: "Дебит",
  nitrate_mgl: "Нитраты",
  hardness: "Жёсткость",
  tds_mgl: "Минерализация (TDS)",
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines) {
        lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, -1)}…`;
        return lines;
      }
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

export async function exportDesktopSpringPosterPng(
  spring: SpringDto,
  measurements: MeasurementDto[],
  coverUrl: string | null
): Promise<string> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D недоступен");

  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, W, H);

  const heroH = 520;
  const grad = ctx.createLinearGradient(0, 0, W, heroH);
  grad.addColorStop(0, "#0e7490");
  grad.addColorStop(1, "#0f766e");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, heroH);

  if (coverUrl) {
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      await new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error("image load failed"));
        img.src = coverUrl;
      });
      const ratio = Math.max(W / img.width, heroH / img.height);
      const dw = img.width * ratio;
      const dh = img.height * ratio;
      ctx.drawImage(img, (W - dw) / 2, (heroH - dh) / 2, dw, dh);
      const overlay = ctx.createLinearGradient(0, heroH - 180, 0, heroH);
      overlay.addColorStop(0, "rgba(15,23,42,0)");
      overlay.addColorStop(1, "rgba(15,23,42,0.68)");
      ctx.fillStyle = overlay;
      ctx.fillRect(0, heroH - 180, W, 180);
    } catch {
      // keep gradient fallback
    }
  }

  ctx.fillStyle = "rgba(15, 23, 42, 0.56)";
  drawRoundRect(ctx, W - 246, 36, 206, 48, 24);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 22px system-ui, -apple-system, sans-serif";
  ctx.fillText("SpringAtlas", W - 208, 68);

  if (spring.sanitary_state) {
    const tone = getSanitaryTone(spring.sanitary_state);
    const pillBg = tone === "danger" ? "#dc2626" : tone === "warn" ? "#d97706" : "#059669";
    ctx.font = "700 22px system-ui, -apple-system, sans-serif";
    const tw = ctx.measureText(spring.sanitary_state).width;
    ctx.fillStyle = pillBg;
    drawRoundRect(ctx, 48, heroH - 76, tw + 44, 46, 23);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(spring.sanitary_state, 70, heroH - 46);
  }

  let y = heroH + 62;
  ctx.fillStyle = "#0f172a";
  ctx.font = "800 48px system-ui, -apple-system, sans-serif";
  for (const line of wrapText(ctx, spring.name, W - 96, 2)) {
    ctx.fillText(line, 48, y);
    y += 58;
  }

  const loc = [spring.district, spring.nearest_settlement].filter(Boolean).join(" · ") || "Координаты родника";
  ctx.fillStyle = "#0e7490";
  ctx.font = "600 26px system-ui, -apple-system, sans-serif";
  ctx.fillText(loc, 48, y + 4);
  y += 46;

  ctx.fillStyle = "#e2e8f0";
  drawRoundRect(ctx, 48, y, W - 96, 72, 16);
  ctx.fill();
  ctx.fillStyle = "#334155";
  ctx.font = "700 24px ui-monospace, Consolas, monospace";
  ctx.fillText(`WGS-84: ${spring.lat.toFixed(6)}, ${spring.lon.toFixed(6)}`, 74, y + 45);
  if (spring.captage) {
    ctx.font = "600 22px system-ui, -apple-system, sans-serif";
    ctx.fillStyle = "#0f766e";
    const capTxt = `Обустройство: ${spring.captage}`;
    const cw = ctx.measureText(capTxt).width;
    ctx.fillText(capTxt, W - 74 - cw, y + 44);
  }
  y += 106;

  if (spring.description) {
    ctx.fillStyle = "#334155";
    ctx.font = "400 25px system-ui, -apple-system, sans-serif";
    for (const line of wrapText(ctx, spring.description, W - 96, 3)) {
      ctx.fillText(line, 48, y);
      y += 36;
    }
    y += 22;
  }

  const topMeas = measurements.slice(0, 4);
  if (topMeas.length > 0) {
    ctx.fillStyle = "#64748b";
    ctx.font = "700 20px system-ui, -apple-system, sans-serif";
    ctx.fillText("ГИДРОЛОГИЧЕСКИЕ ЗАМЕРЫ", 48, y);
    y += 22;
    const cardW = (W - 96 - 20) / 2;
    const cardH = 104;
    topMeas.forEach((m, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = 48 + col * (cardW + 20);
      const cy = y + row * (cardH + 16);
      const pdk = checkPdk(m.parameter, m.value);
      const bad = Boolean(pdk?.violated);
      ctx.fillStyle = bad ? "#fef2f2" : "#ffffff";
      drawRoundRect(ctx, cx, cy, cardW, cardH, 16);
      ctx.fill();
      ctx.strokeStyle = bad ? "#fca5a5" : "#cbd5e1";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = "#64748b";
      ctx.font = "600 20px system-ui, -apple-system, sans-serif";
      ctx.fillText(PARAM_LABELS[m.parameter] ?? m.parameter, cx + 22, cy + 36);

      ctx.fillStyle = bad ? "#dc2626" : "#0f172a";
      ctx.font = "800 32px system-ui, -apple-system, sans-serif";
      ctx.fillText(`${m.value} ${m.unit}${bad ? " (> ПДК)" : ""}`, cx + 22, cy + 78);
    });
  }

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(48, H - 84);
  ctx.lineTo(W - 48, H - 84);
  ctx.stroke();

  ctx.fillStyle = "#64748b";
  ctx.font = "500 21px system-ui, -apple-system, sans-serif";
  ctx.fillText("SpringAtlas · Каталог родников", 48, H - 40);
  const dateStr = new Date().toISOString().slice(0, 10);
  const dw = ctx.measureText(dateStr).width;
  ctx.fillText(dateStr, W - 48 - dw, H - 40);

  const blob = await new Promise<Blob>((res, rej) =>
    canvas.toBlob((b) => (b ? res(b) : rej(new Error("PNG error"))), "image/png")
  );
  const safeName = (spring.name || "spring").replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40);
  const fileName = `SpringAtlas-${safeName}.png`;

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return fileName;
}
