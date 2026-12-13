import React, { useMemo, useState } from "react";

export type ChartKind = "bar" | "line" | "pie";

export interface ChartDataset {
  label: string;
  values: number[];
}

export interface ChartSpec {
  type: ChartKind;
  title?: string;
  labels: string[];
  datasets: ChartDataset[];
}

export interface TableData {
  title?: string;
  headers: string[];
  rows: string[][];
}

export interface KpiMetric {
  label: string;
  value: string | number;
  delta?: string;
}

const PALETTE = [
  "#6366f1", // indigo-500
  "#06b6d4", // cyan-500
  "#10b981", // emerald-500
  "#f59e0b", // amber-500
  "#f43f5e", // rose-500
  "#8b5cf6", // violet-500
  "#38bdf8", // sky-400
];

function downloadCsv(filename: string, headers: string[], rows: string[][]): void {
  const escape = (val: string) => {
    if (/[",\n]/.test(val)) return `"${val.replace(/"/g, '""')}"`;
    return val;
  };
  const csv = [
    headers.map(escape).join(","),
    ...rows.map((r) => r.map((c) => escape(c ?? "")).join(",")),
  ].join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function parseNumericValue(cell: string): number | null {
  const cleaned = cell.replace(/[$,%\s,]/g, "").trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function formatNumber(n: number): string {
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (Math.abs(n) >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  if (Number.isInteger(n)) return n.toLocaleString();
  return n.toFixed(2);
}

// ─── Parsers ──────────────────────────────────────────────────────────────────

export function parseChartSpec(raw: string): ChartSpec | null {
  try {
    const parsed = JSON.parse(raw.trim()) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return null;
    const labels = Array.isArray(parsed.labels)
      ? parsed.labels.map((l) => String(l))
      : [];
    const datasetsRaw = Array.isArray(parsed.datasets) ? parsed.datasets : [];
    const datasets: ChartDataset[] = datasetsRaw
      .filter((d): d is Record<string, unknown> => Boolean(d && typeof d === "object"))
      .map((d) => ({
        label: typeof d.label === "string" ? d.label : "Value",
        values: Array.isArray(d.values)
          ? d.values.map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0))
          : [],
      }))
      .filter((d) => d.values.length > 0);

    if (labels.length === 0 || datasets.length === 0) return null;
    const rawType = parsed.type;
    const type: ChartKind =
      rawType === "line" || rawType === "pie" ? rawType : "bar";
    return {
      type,
      title: typeof parsed.title === "string" ? parsed.title : undefined,
      labels,
      datasets,
    };
  } catch {
    return null;
  }
}

export function parseKpiCards(raw: string): KpiMetric[] | null {
  try {
    const parsed = JSON.parse(raw.trim()) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const items = parsed
      .filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === "object")
      )
      .map((item) => ({
        label: String(item.label ?? "").trim(),
        value:
          typeof item.value === "number" || typeof item.value === "string"
            ? item.value
            : String(item.value ?? ""),
        delta: typeof item.delta === "string" ? item.delta : undefined,
      }))
      .filter((m) => m.label.length > 0);
    return items.length > 0 ? items : null;
  } catch {
    return null;
  }
}

export function extractChartFromTable(table: TableData): ChartSpec | null {
  if (table.headers.length < 2 || table.rows.length < 2) return null;

  const numericColIndices: number[] = [];
  for (let col = 1; col < table.headers.length; col++) {
    const validCount = table.rows.filter(
      (r) => parseNumericValue(r[col] ?? "") !== null
    ).length;
    if (validCount >= Math.ceil(table.rows.length * 0.7)) {
      numericColIndices.push(col);
    }
  }

  if (numericColIndices.length === 0) return null;

  const labels = table.rows.map((r) => (r[0] ?? "").slice(0, 28) || "Item");
  const datasets: ChartDataset[] = numericColIndices.slice(0, 4).map((colIdx) => ({
    label: table.headers[colIdx] || `Col ${colIdx + 1}`,
    values: table.rows.map((r) => parseNumericValue(r[colIdx] ?? "") ?? 0),
  }));

  return {
    type: "bar",
    title: table.title,
    labels,
    datasets,
  };
}

export function parsePipeOrCsvRows(text: string): TableData | null {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("Sheet:"));

  if (lines.length < 2) return null;

  const pipeLines = lines.filter((l) => l.includes("|"));
  if (pipeLines.length >= 2) {
    const splitPipe = (line: string) =>
      line
        .replace(/^\|/, "")
        .replace(/\|$/, "")
        .split("|")
        .map((c) => c.trim());

    const headers = splitPipe(pipeLines[0]);
    if (headers.length < 2) return null;

    const bodyLines = pipeLines.slice(1).filter(
      (l) => !/^\|?[\s:-]+(\|[\s:-]+)+\|?$/.test(l)
    );
    const rows = bodyLines.map((l) => {
      const cells = splitPipe(l);
      return headers.map((_h, idx) => cells[idx] ?? "");
    });
    return rows.length > 0 ? { headers, rows } : null;
  }

  return null;
}

// ─── Interactive Chart Component ──────────────────────────────────────────────

export const InteractiveChart: React.FC<{
  spec: ChartSpec;
  showTableToggle?: boolean;
}> = ({ spec, showTableToggle = true }) => {
  const [view, setView] = useState<ChartKind | "table">(spec.type);
  const [hovered, setHovered] = useState<{
    label: string;
    series: string;
    value: number;
    pct?: number;
  } | null>(null);

  const safeLabels = spec.labels.slice(0, 20);
  const maxVal = useMemo(() => {
    let max = 0;
    for (const ds of spec.datasets) {
      for (let i = 0; i < safeLabels.length; i++) {
        const v = ds.values[i] ?? 0;
        if (v > max) max = v;
      }
    }
    return max > 0 ? max : 1;
  }, [spec.datasets, safeLabels]);

  const tableRows = useMemo(
    () =>
      safeLabels.map((lbl, idx) => [
        lbl,
        ...spec.datasets.map((ds) => String(ds.values[idx] ?? 0)),
      ]),
    [safeLabels, spec.datasets]
  );

  // Pie slices from first dataset
  const pieSeries = spec.datasets[0];
  const pieTotal = useMemo(
    () =>
      pieSeries
        ? pieSeries.values
            .slice(0, safeLabels.length)
            .reduce((acc, v) => acc + Math.max(0, v), 0)
        : 0,
    [pieSeries, safeLabels.length]
  );

  return (
    <div className="my-2 rounded-2xl bg-slate-950/85 border border-slate-800 p-3.5 sm:p-4 space-y-3">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-xs sm:text-sm font-semibold text-white truncate">
            {spec.title || "Data Visualization"}
          </h4>
          {hovered && (
            <p className="text-[11px] text-indigo-300 mt-0.5">
              {hovered.label} · {hovered.series}:{" "}
              <span className="font-mono font-semibold">
                {formatNumber(hovered.value)}
              </span>
              {hovered.pct !== undefined ? ` (${hovered.pct.toFixed(1)}%)` : ""}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-lg bg-slate-900 p-0.5 border border-slate-800">
            {(["bar", "line", "pie"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setView(kind)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium capitalize transition-colors ${
                  view === kind
                    ? "bg-indigo-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {kind}
              </button>
            ))}
            {showTableToggle && (
              <button
                type="button"
                onClick={() => setView("table")}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  view === "table"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                Table
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              downloadCsv(
                `${(spec.title || "chart-data").toLowerCase().replace(/\s+/g, "-")}.csv`,
                ["Category", ...spec.datasets.map((d) => d.label)],
                tableRows
              )
            }
            className="text-[11px] px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300"
          >
            CSV
          </button>
        </div>
      </div>

      {/* Body */}
      {view === "table" ? (
        <InteractiveTable
          data={{
            headers: ["Category", ...spec.datasets.map((d) => d.label)],
            rows: tableRows,
          }}
          allowChartToggle={false}
        />
      ) : view === "pie" && pieSeries ? (
        <div className="flex flex-col sm:flex-row items-center gap-5 py-2">
          <svg
            viewBox="0 0 200 200"
            className="w-44 h-44 flex-shrink-0"
            role="img"
            aria-label={spec.title || "Pie chart"}
          >
            {(() => {
              if (pieTotal <= 0) {
                return (
                  <circle
                    cx="100"
                    cy="100"
                    r="72"
                    fill="none"
                    stroke="#334155"
                    strokeWidth="28"
                  />
                );
              }
              let cumulativeAngle = -Math.PI / 2;
              return safeLabels.map((lbl, idx) => {
                const val = Math.max(0, pieSeries.values[idx] ?? 0);
                const frac = val / pieTotal;
                const angle = frac * Math.PI * 2;
                const rOuter = 82;
                const rInner = 46;
                const x1 = 100 + rOuter * Math.cos(cumulativeAngle);
                const y1 = 100 + rOuter * Math.sin(cumulativeAngle);
                const x2 = 100 + rOuter * Math.cos(cumulativeAngle + angle);
                const y2 = 100 + rOuter * Math.sin(cumulativeAngle + angle);
                const ix1 = 100 + rInner * Math.cos(cumulativeAngle + angle);
                const iy1 = 100 + rInner * Math.sin(cumulativeAngle + angle);
                const ix2 = 100 + rInner * Math.cos(cumulativeAngle);
                const iy2 = 100 + rInner * Math.sin(cumulativeAngle);
                const largeArc = angle > Math.PI ? 1 : 0;
                const color = PALETTE[idx % PALETTE.length];
                cumulativeAngle += angle;

                if (frac <= 0) return null;
                if (frac >= 0.999) {
                  return (
                    <circle
                      key={idx}
                      cx="100"
                      cy="100"
                      r="64"
                      fill="none"
                      stroke={color}
                      strokeWidth="36"
                      onMouseEnter={() =>
                        setHovered({
                          label: lbl,
                          series: pieSeries.label,
                          value: val,
                          pct: 100,
                        })
                      }
                    />
                  );
                }

                const d = [
                  `M ${x1} ${y1}`,
                  `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2} ${y2}`,
                  `L ${ix1} ${iy1}`,
                  `A ${rInner} ${rInner} 0 ${largeArc} 0 ${ix2} ${iy2}`,
                  "Z",
                ].join(" ");

                return (
                  <path
                    key={idx}
                    d={d}
                    fill={color}
                    className="transition-opacity hover:opacity-80 cursor-pointer"
                    onMouseEnter={() =>
                      setHovered({
                        label: lbl,
                        series: pieSeries.label,
                        value: val,
                        pct: frac * 100,
                      })
                    }
                    onMouseLeave={() => setHovered(null)}
                  />
                );
              });
            })()}
            <text
              x="100"
              y="97"
              textAnchor="middle"
              className="fill-slate-400 text-[10px]"
            >
              Total
            </text>
            <text
              x="100"
              y="113"
              textAnchor="middle"
              className="fill-white text-[14px] font-semibold"
            >
              {formatNumber(pieTotal)}
            </text>
          </svg>

          <div className="flex-1 w-full grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {safeLabels.map((lbl, idx) => {
              const val = Math.max(0, pieSeries.values[idx] ?? 0);
              const pct = pieTotal > 0 ? (val / pieTotal) * 100 : 0;
              return (
                <div
                  key={idx}
                  onMouseEnter={() =>
                    setHovered({
                      label: lbl,
                      series: pieSeries.label,
                      value: val,
                      pct,
                    })
                  }
                  onMouseLeave={() => setHovered(null)}
                  className="flex items-center justify-between gap-2 rounded-lg bg-slate-900/70 px-2.5 py-1.5 text-xs hover:bg-slate-800/80 transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 rounded-sm flex-shrink-0"
                      style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                    />
                    <span className="text-slate-300 truncate">{lbl}</span>
                  </div>
                  <span className="text-slate-400 font-mono text-[11px] flex-shrink-0">
                    {formatNumber(val)} ({pct.toFixed(0)}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="w-full overflow-x-auto">
          {(() => {
            const width = Math.max(460, safeLabels.length * 56);
            const height = 220;
            const padLeft = 46;
            const padRight = 16;
            const padTop = 16;
            const padBottom = 42;
            const plotW = width - padLeft - padRight;
            const plotH = height - padTop - padBottom;
            const slotW = plotW / Math.max(1, safeLabels.length);

            return (
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="w-full min-w-[420px] h-56"
                role="img"
                aria-label={spec.title || "Chart"}
              >
                {/* Horizontal gridlines */}
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const y = padTop + plotH * (1 - t);
                  return (
                    <g key={t}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={width - padRight}
                        y2={y}
                        stroke="#1e293b"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={padLeft - 6}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-slate-500 text-[9px] font-mono"
                      >
                        {formatNumber(maxVal * t)}
                      </text>
                    </g>
                  );
                })}

                {view === "bar" ? (
                  safeLabels.map((lbl, i) => {
                    const dsCount = spec.datasets.length;
                    const groupW = Math.min(44, slotW * 0.72);
                    const barW = Math.max(6, groupW / dsCount - 2);
                    const startX =
                      padLeft + i * slotW + (slotW - groupW) / 2;

                    return (
                      <g key={i}>
                        {spec.datasets.map((ds, dIdx) => {
                          const val = Math.max(0, ds.values[i] ?? 0);
                          const barH = (val / maxVal) * plotH;
                          const x = startX + dIdx * (barW + 2);
                          const y = padTop + plotH - barH;
                          return (
                            <rect
                              key={dIdx}
                              x={x}
                              y={y}
                              width={barW}
                              height={Math.max(2, barH)}
                              rx={3}
                              fill={PALETTE[dIdx % PALETTE.length]}
                              className="transition-opacity hover:opacity-80 cursor-pointer"
                              onMouseEnter={() =>
                                setHovered({
                                  label: lbl,
                                  series: ds.label,
                                  value: val,
                                })
                              }
                              onMouseLeave={() => setHovered(null)}
                            />
                          );
                        })}
                        <text
                          x={padLeft + i * slotW + slotW / 2}
                          y={height - 16}
                          textAnchor="middle"
                          className="fill-slate-400 text-[9px]"
                        >
                          {lbl.length > 10 ? `${lbl.slice(0, 9)}…` : lbl}
                        </text>
                      </g>
                    );
                  })
                ) : (
                  /* Line / Area Chart */
                  <g>
                    {spec.datasets.map((ds, dIdx) => {
                      const color = PALETTE[dIdx % PALETTE.length];
                      const pts = safeLabels.map((lbl, i) => {
                        const val = Math.max(0, ds.values[i] ?? 0);
                        const x = padLeft + i * slotW + slotW / 2;
                        const y = padTop + plotH - (val / maxVal) * plotH;
                        return { x, y, val, lbl };
                      });
                      const pathD = pts
                        .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`)
                        .join(" ");
                      const areaD =
                        pts.length > 0
                          ? `${pathD} L ${pts[pts.length - 1].x} ${
                              padTop + plotH
                            } L ${pts[0].x} ${padTop + plotH} Z`
                          : "";

                      return (
                        <g key={dIdx}>
                          {areaD && (
                            <path d={areaD} fill={color} fillOpacity={0.12} />
                          )}
                          <path
                            d={pathD}
                            fill="none"
                            stroke={color}
                            strokeWidth={2.2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          {pts.map((p, i) => (
                            <circle
                              key={i}
                              cx={p.x}
                              cy={p.y}
                              r={4}
                              fill={color}
                              stroke="#020617"
                              strokeWidth={1.5}
                              className="cursor-pointer"
                              onMouseEnter={() =>
                                setHovered({
                                  label: p.lbl,
                                  series: ds.label,
                                  value: p.val,
                                })
                              }
                              onMouseLeave={() => setHovered(null)}
                            />
                          ))}
                        </g>
                      );
                    })}
                    {safeLabels.map((lbl, i) => (
                      <text
                        key={i}
                        x={padLeft + i * slotW + slotW / 2}
                        y={height - 16}
                        textAnchor="middle"
                        className="fill-slate-400 text-[9px]"
                      >
                        {lbl.length > 10 ? `${lbl.slice(0, 9)}…` : lbl}
                      </text>
                    ))}
                  </g>
                )}
              </svg>
            );
          })()}

          {spec.datasets.length > 1 && (
            <div className="flex flex-wrap items-center gap-3 pt-1 px-1">
              {spec.datasets.map((ds, idx) => (
                <div key={idx} className="flex items-center gap-1.5 text-[11px] text-slate-300">
                  <span
                    className="h-2.5 w-2.5 rounded-sm"
                    style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                  />
                  <span>{ds.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ─── Interactive Table Component ──────────────────────────────────────────────

export const InteractiveTable: React.FC<{
  data: TableData;
  allowChartToggle?: boolean;
}> = ({ data, allowChartToggle = true }) => {
  const [filter, setFilter] = useState("");
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [chartMode, setChartMode] = useState<ChartKind | null>(null);

  const autoChart = useMemo(
    () => (allowChartToggle ? extractChartFromTable(data) : null),
    [data, allowChartToggle]
  );

  const filteredAndSortedRows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const filtered = q
      ? data.rows.filter((r) => r.some((c) => c.toLowerCase().includes(q)))
      : data.rows;

    if (sortCol === null) return filtered;

    return [...filtered].sort((a, b) => {
      const av = a[sortCol] ?? "";
      const bv = b[sortCol] ?? "";
      const an = parseNumericValue(av);
      const bn = parseNumericValue(bv);
      let cmp = 0;
      if (an !== null && bn !== null) {
        cmp = an - bn;
      } else {
        cmp = av.localeCompare(bv);
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [data.rows, filter, sortCol, sortAsc]);

  const handleSort = (idx: number) => {
    if (sortCol === idx) {
      setSortAsc((s) => !s);
    } else {
      setSortCol(idx);
      setSortAsc(true);
    }
  };

  if (chartMode && autoChart) {
    return (
      <div className="space-y-1.5">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setChartMode(null)}
            className="text-[11px] text-indigo-300 hover:text-white px-2 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30"
          >
            ← Back to Table
          </button>
        </div>
        <InteractiveChart
          spec={{ ...autoChart, type: chartMode }}
          showTableToggle={false}
        />
      </div>
    );
  }

  return (
    <div className="my-2 rounded-2xl bg-slate-950/85 border border-slate-800 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-slate-800 bg-slate-900/70">
        <div className="flex items-center gap-2 min-w-0">
          {data.rows.length > 3 && (
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter rows…"
              aria-label="Filter table rows"
              className="w-36 sm:w-48 rounded-lg bg-slate-950 border border-slate-800 px-2.5 py-1 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          )}
          <span className="text-[11px] text-slate-400">
            {filteredAndSortedRows.length} row
            {filteredAndSortedRows.length !== 1 ? "s" : ""}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {autoChart && (
            <div className="inline-flex rounded-lg bg-slate-950 p-0.5 border border-slate-800">
              {(["bar", "line", "pie"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setChartMode(k)}
                  className="px-2 py-0.5 rounded text-[11px] text-indigo-300 hover:bg-indigo-600 hover:text-white capitalize transition-colors"
                >
                  {k}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() =>
              downloadCsv("table-export.csv", data.headers, filteredAndSortedRows)
            }
            className="text-[11px] px-2 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300"
          >
            Export CSV
          </button>
        </div>
      </div>

      <div className="overflow-x-auto max-h-80 chat-scroll">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 bg-slate-900/95 backdrop-blur-sm border-b border-slate-800">
            <tr>
              {data.headers.map((header, idx) => (
                <th
                  key={idx}
                  onClick={() => handleSort(idx)}
                  className="px-3 py-2 font-semibold text-slate-200 cursor-pointer select-none hover:text-white whitespace-nowrap"
                >
                  <span className="inline-flex items-center gap-1">
                    {header}
                    <span className="text-[10px] text-slate-500">
                      {sortCol === idx ? (sortAsc ? "▲" : "▼") : "⇅"}
                    </span>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {filteredAndSortedRows.map((row, rIdx) => (
              <tr
                key={rIdx}
                className="hover:bg-slate-900/60 transition-colors"
              >
                {data.headers.map((_h, cIdx) => (
                  <td
                    key={cIdx}
                    className="px-3 py-2 text-slate-300 align-top"
                  >
                    {row[cIdx] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ─── KPI Summary Cards ────────────────────────────────────────────────────────

export const KpiCardsBlock: React.FC<{ metrics: KpiMetric[] }> = ({
  metrics,
}) => {
  return (
    <div className="my-2 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
      {metrics.map((m, idx) => {
        const isNegative = m.delta?.trim().startsWith("-");
        return (
          <div
            key={idx}
            className="rounded-xl bg-slate-950/85 border border-slate-800 px-3.5 py-3 space-y-1"
          >
            <p className="text-[11px] uppercase tracking-wider text-slate-400 truncate">
              {m.label}
            </p>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-lg font-semibold text-white tabular-nums">
                {m.value}
              </span>
              {m.delta && (
                <span
                  className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${
                    isNegative
                      ? "bg-rose-500/15 text-rose-300"
                      : "bg-emerald-500/15 text-emerald-300"
                  }`}
                >
                  {m.delta}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

// ─── Interactive JSON Viewer ──────────────────────────────────────────────────

export const InteractiveJsonBlock: React.FC<{ raw: string }> = ({ raw }) => {
  const [view, setView] = useState<"json" | "table">("json");
  const [copied, setCopied] = useState(false);

  const tableFromJson = useMemo<TableData | null>(() => {
    try {
      const parsed = JSON.parse(raw.trim()) as unknown;
      if (!Array.isArray(parsed) || parsed.length === 0) return null;
      const objects = parsed.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item && typeof item === "object" && !Array.isArray(item))
      );
      if (objects.length === 0) return null;
      const headerSet = new Set<string>();
      for (const obj of objects) {
        Object.keys(obj).forEach((k) => headerSet.add(k));
      }
      const headers = Array.from(headerSet).slice(0, 10);
      if (headers.length < 2) return null;
      const rows = objects.map((obj) =>
        headers.map((h) => {
          const val = obj[h];
          return typeof val === "object" && val !== null
            ? JSON.stringify(val)
            : String(val ?? "");
        })
      );
      return { headers, rows };
    } catch {
      return null;
    }
  }, [raw]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(raw);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="my-2 rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800 bg-slate-900/70">
        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
          JSON
        </span>
        <div className="flex items-center gap-1.5">
          {tableFromJson && (
            <button
              type="button"
              onClick={() => setView((v) => (v === "json" ? "table" : "json"))}
              className="text-[11px] px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30"
            >
              {view === "json" ? "Table / Chart" : "Raw JSON"}
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="text-[11px] text-slate-400 hover:text-white px-2 py-0.5 rounded bg-slate-800/80"
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>

      {view === "table" && tableFromJson ? (
        <div className="p-2">
          <InteractiveTable data={tableFromJson} />
        </div>
      ) : (
        <pre className="p-3 overflow-x-auto font-mono text-xs text-slate-200">
          <code>{raw}</code>
        </pre>
      )}
    </div>
  );
};
