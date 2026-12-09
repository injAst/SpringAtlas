<script lang="ts">
  import type { MeasurementDto } from "../stores/api";
  import { checkPdk, PDK_RULES } from "../stores/pdk";

  interface Props {
    measurements: MeasurementDto[];
    paramLabels: Record<string, string>;
  }

  let { measurements, paramLabels }: Props = $props();

  let availableParams = $derived(
    Array.from(new Set(measurements.map((m) => m.parameter)))
  );

  let selectedParam = $state("");

  $effect(() => {
    if (availableParams.length > 0 && !availableParams.includes(selectedParam)) {
      selectedParam = availableParams[0];
    }
  });

  let series = $derived(
    measurements
      .filter((m) => m.parameter === selectedParam)
      .slice()
      .sort((a, b) => a.measured_at.localeCompare(b.measured_at))
  );

  const W = 340;
  const H = 128;
  const PAD_L = 36;
  const PAD_R = 14;
  const PAD_T = 14;
  const PAD_B = 26;

  let chartData = $derived.by(() => {
    if (series.length === 0) return null;
    const rule = PDK_RULES[selectedParam] ?? null;
    const vals = series.map((s) => s.value);
    const scaleVals = [...vals];
    if (rule?.max !== undefined) scaleVals.push(rule.max);
    if (rule?.min !== undefined) scaleVals.push(rule.min);

    const minRaw = Math.min(...scaleVals);
    const maxRaw = Math.max(...scaleVals);
    const span = maxRaw - minRaw || Math.max(Math.abs(maxRaw) * 0.2, 1);
    const minY = minRaw - span * 0.15;
    const maxY = maxRaw + span * 0.15;

    const innerW = W - PAD_L - PAD_R;
    const innerH = H - PAD_T - PAD_B;
    const toY = (v: number) => PAD_T + (1 - (v - minY) / (maxY - minY)) * innerH;

    const points = series.map((m, i) => {
      const x =
        series.length === 1
          ? PAD_L + innerW / 2
          : PAD_L + (i / (series.length - 1)) * innerW;
      const y = toY(m.value);
      const violated = checkPdk(m.parameter, m.value)?.violated ?? false;
      return { x, y, m, violated };
    });

    const polyline = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    const areaPath =
      points.length >= 2
        ? `M ${points[0].x.toFixed(1)},${(H - PAD_B).toFixed(1)} ` +
          points.map((p) => `L ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") +
          ` L ${points[points.length - 1].x.toFixed(1)},${(H - PAD_B).toFixed(1)} Z`
        : "";

    const pdkMaxY = rule?.max !== undefined ? toY(rule.max) : null;
    const pdkMinY = rule?.min !== undefined ? toY(rule.min) : null;

    return {
      points,
      polyline,
      areaPath,
      minLabel: minRaw.toFixed(1),
      maxLabel: maxRaw.toFixed(1),
      unit: series[0].unit,
      pdkMaxY,
      pdkMinY,
      pdkMaxVal: rule?.max ?? null,
      pdkMinVal: rule?.min ?? null,
    };
  });
</script>

{#if availableParams.length > 0 && chartData}
  <div class="chart-card">
    <div class="chart-head">
      <div class="param-pills">
        {#each availableParams as code (code)}
          <button
            type="button"
            class:active={selectedParam === code}
            onclick={() => (selectedParam = code)}
          >
            {paramLabels[code] ?? code}
          </button>
        {/each}
      </div>
      <span class="unit-badge">{chartData.unit}</span>
    </div>

    <svg viewBox="0 0 {W} {H}" class="chart-svg" role="img" aria-label="График истории замеров">
      <!-- Горизонтальные направляющие -->
      <line x1={PAD_L} y1={PAD_T} x2={W - PAD_R} y2={PAD_T} class="grid-line" />
      <line x1={PAD_L} y1={H - PAD_B} x2={W - PAD_R} y2={H - PAD_B} class="grid-line" />

      <text x={PAD_L - 6} y={PAD_T + 4} text-anchor="end" class="axis-text">{chartData.maxLabel}</text>
      <text x={PAD_L - 6} y={H - PAD_B + 3} text-anchor="end" class="axis-text">{chartData.minLabel}</text>

      {#if chartData.areaPath}
        <path d={chartData.areaPath} class="area-fill" />
      {/if}

      {#if chartData.points.length >= 2}
        <polyline points={chartData.polyline} class="line-stroke" />
      {/if}

      {#if chartData.pdkMaxY !== null}
        <line
          x1={PAD_L}
          y1={chartData.pdkMaxY}
          x2={W - PAD_R}
          y2={chartData.pdkMaxY}
          class="pdk-line"
        />
        <text x={W - PAD_R} y={chartData.pdkMaxY - 3} text-anchor="end" class="pdk-text">
          ПДК {chartData.pdkMaxVal}
        </text>
      {/if}

      {#if chartData.pdkMinY !== null}
        <line
          x1={PAD_L}
          y1={chartData.pdkMinY}
          x2={W - PAD_R}
          y2={chartData.pdkMinY}
          class="pdk-line"
        />
        <text x={W - PAD_R} y={chartData.pdkMinY - 3} text-anchor="end" class="pdk-text">
          мин {chartData.pdkMinVal}
        </text>
      {/if}

      {#each chartData.points as pt (pt.m.id)}
        <circle cx={pt.x} cy={pt.y} r="4.4" class="dot" class:violated={pt.violated}>
          <title>{pt.m.measured_at}: {pt.m.value} {pt.m.unit}{pt.violated ? " (превышение ПДК!)" : ""}</title>
        </circle>
      {/each}

      <!-- Подписи первой и последней дат -->
      {#if chartData.points.length >= 1}
        <text
          x={chartData.points[0].x}
          y={H - 7}
          text-anchor={chartData.points.length === 1 ? "middle" : "start"}
          class="axis-text"
        >
          {chartData.points[0].m.measured_at}
        </text>
      {/if}
      {#if chartData.points.length >= 2}
        <text
          x={chartData.points[chartData.points.length - 1].x}
          y={H - 7}
          text-anchor="end"
          class="axis-text"
        >
          {chartData.points[chartData.points.length - 1].m.measured_at}
        </text>
      {/if}
    </svg>
  </div>
{/if}

<style>
  .chart-card {
    padding: 10px 10px 6px;
    border-radius: var(--radius-md);
    background: var(--surface-muted);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .chart-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .param-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .param-pills button {
    border: 1px solid var(--border-strong);
    background: var(--surface-solid);
    color: var(--text-secondary);
    font-size: 11px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: var(--radius-pill);
    cursor: pointer;
  }

  .param-pills button.active {
    background: var(--accent);
    border-color: var(--accent);
    color: #ffffff;
  }

  .unit-badge {
    font-size: 11px;
    font-weight: 700;
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .chart-svg {
    width: 100%;
    height: auto;
    display: block;
  }

  .grid-line {
    stroke: var(--border-strong);
    stroke-dasharray: 3 3;
    stroke-width: 1;
  }

  .axis-text {
    fill: var(--text-muted);
    font-size: 9.5px;
    font-family: var(--font-mono);
  }

  .area-fill {
    fill: var(--accent-soft);
  }

  .line-stroke {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .dot {
    fill: var(--accent-bright);
    stroke: var(--surface-solid);
    stroke-width: 2;
  }

  .dot.violated {
    fill: var(--status-danger);
  }

  .pdk-line {
    stroke: var(--status-danger);
    stroke-width: 1.4;
    stroke-dasharray: 4 3;
    opacity: 0.85;
  }

  .pdk-text {
    fill: var(--status-danger);
    font-size: 9px;
    font-weight: 700;
    font-family: var(--font-mono);
  }
</style>
