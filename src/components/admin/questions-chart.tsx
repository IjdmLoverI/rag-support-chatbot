"use client";

import { useEffect, useRef, useState } from "react";
import { formatDay } from "@/lib/format";

export interface DayBar {
  day: string;
  answered: number;
  unanswered: number;
}

const H = 240;
const PAD = { top: 12, right: 8, bottom: 28, left: 32 };
const GAP = 2;
const RADIUS = 4;

/** Bar with only the data end (top) rounded; the baseline end stays square. */
function topRounded(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

/** Axis top chosen so the 0 / half / top ticks are whole numbers without much empty space. */
function niceMax(value: number): number {
  if (value <= 10) return Math.max(4, Math.ceil(value / 2) * 2);
  return Math.ceil(value / 4) * 4;
}

function useWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, Math.round(entry.contentRect.width)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/**
 * Questions per day, stacked: answered from the help centre (bottom) and unanswered (top).
 * Hover shows the day's numbers; the table below carries the same data for keyboard and
 * screen-reader users.
 */
export function QuestionsChart({ data }: { data: DayBar[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const { ref, width: W } = useWidth(720);
  const max = niceMax(Math.max(1, ...data.map((d) => d.answered + d.unanswered)));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const band = innerW / Math.max(1, data.length);
  const barW = Math.min(28, band * 0.6);
  const y = (v: number) => (v / max) * innerH;
  const ticks = [0, max / 2, max];
  const active = hover === null ? null : data[hover];
  const totalQuestions = data.reduce((s, d) => s + d.answered + d.unanswered, 0);
  const totalUnanswered = data.reduce((s, d) => s + d.unanswered, 0);

  return (
    <figure className="m-0">
      <div className="mb-3 flex flex-wrap items-center gap-4 text-sm" aria-hidden="true">
        <span className="inline-flex items-center gap-2">
          <span className="size-3 rounded-sm" style={{ background: "var(--chart-1)" }} /> Answered
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="size-3 rounded-sm" style={{ background: "var(--chart-2)" }} /> Not in the docs
        </span>
        <span className="ml-auto min-h-5 text-muted tabular-nums">
          {active
            ? `${formatDay(active.day)}: ${active.answered + active.unanswered} questions, ${active.unanswered} unanswered`
            : "Hover a bar for the day's numbers"}
        </span>
      </div>
      <div ref={ref}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          className="block max-w-full"
          role="img"
          aria-label={`Questions per day over ${data.length} days: ${totalQuestions} in total, ${totalUnanswered} not answered from the docs. Full numbers in the table below.`}
          onMouseLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={PAD.left}
                x2={W - PAD.right}
                y1={PAD.top + innerH - y(t)}
                y2={PAD.top + innerH - y(t)}
                stroke="var(--line)"
                strokeWidth={1}
              />
              <text
                x={PAD.left - 8}
                y={PAD.top + innerH - y(t) + 4}
                textAnchor="end"
                fontSize={11}
                fill="var(--muted)"
              >
                {t}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = PAD.left + i * band + (band - barW) / 2;
            const base = PAD.top + innerH;
            const hA = y(d.answered);
            const hU = y(d.unanswered);
            const dim = hover !== null && hover !== i;
            return (
              <g key={d.day} opacity={dim ? 0.45 : 1}>
                {d.answered > 0 && (
                  <path
                    d={d.unanswered > 0 ? `M${x},${base} h${barW} v${-hA} h${-barW} Z` : topRounded(x, base - hA, barW, hA, RADIUS)}
                    fill="var(--chart-1)"
                  />
                )}
                {d.unanswered > 0 && (
                  <path
                    d={topRounded(x, base - hA - hU - (d.answered > 0 ? GAP : 0), barW, hU, RADIUS)}
                    fill="var(--chart-2)"
                  />
                )}
                {(band >= 44 || i % 2 === 0) && (
                  <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
                    {formatDay(d.day)}
                  </text>
                )}
                <rect
                  x={PAD.left + i * band}
                  y={PAD.top}
                  width={band}
                  height={innerH}
                  fill="transparent"
                  onMouseEnter={() => setHover(i)}
                />
              </g>
            );
          })}
        </svg>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-semibold text-accent-text">Show as a table</summary>
        <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label="Questions per day table">
          <table className="w-full text-left tabular-nums">
            <caption className="sr-only">Questions per day</caption>
            <thead>
              <tr className="border-b border-line text-muted">
                <th scope="col" className="py-1 pr-4 font-semibold">Day</th>
                <th scope="col" className="py-1 pr-4 font-semibold">Answered</th>
                <th scope="col" className="py-1 font-semibold">Not in the docs</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.day} className="border-b border-line">
                  <th scope="row" className="py-1 pr-4 font-normal">{formatDay(d.day)}</th>
                  <td className="py-1 pr-4">{d.answered}</td>
                  <td className="py-1">{d.unanswered}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
