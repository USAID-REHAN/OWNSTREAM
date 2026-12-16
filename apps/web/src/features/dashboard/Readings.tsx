import { useEffect, useRef } from 'react';
import type { LiveHost } from '@/realtime/realtime-client';
import { points } from '@/room/room-state';

/** On a smaller screen the labels would lie on top of the text. */
const WIDE = 1100;
const LABEL_WIDTH = 140;
/** The height of each label, as a part of the height of the scene. */
const HEIGHTS = [0.62, 0.3, 0.46];

/** The load of the PC. With the 3D scene, every number is tied to its part inside the PC. */
export function Readings({ live }: { live: LiveHost }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = box.current!;
    const labels = [...element.querySelectorAll<HTMLElement>(':scope > div')];
    const lines = [...element.querySelectorAll('line')];
    const dots = [...element.querySelectorAll('circle')];
    const untie = () => {
      if (!('tied' in element.dataset)) return;
      delete element.dataset.tied;
      for (const label of labels) label.style.transform = '';
    };
    const tie = (places: [number, number][]) => {
      const width = document.documentElement.clientWidth;
      const height = window.innerHeight;
      if (width < WIDE) return untie();
      element.dataset.tied = '';
      const left = Math.min(width - LABEL_WIDTH, width * 0.88);
      places.forEach(([x, y], i) => {
        const top = HEIGHTS[i] * height;
        labels[i].style.transform = `translate(${left}px, ${top}px) translateY(-50%)`;
        for (const [name, value] of Object.entries({ x1: x, y1: y, x2: left - 12, y2: top })) lines[i].setAttribute(name, String(value));
        dots[i].setAttribute('cx', String(x));
        dots[i].setAttribute('cy', String(y));
      });
    };
    points.add(tie);
    return () => void points.delete(tie);
  }, []);

  const readings = [
    { label: 'Graphics card', value: live.gpu },
    { label: 'Processor', value: live.cpu },
    { label: 'Memory', value: live.ram },
  ];
  return (
    <div ref={box} className="tags order-last text-[0.92rem] leading-tight text-[#c0c7d5]">
      <svg aria-hidden="true">
        {readings.map(({ label }) => (
          <g key={label}>
            <line />
            <circle r="3.5" stroke="none" />
          </g>
        ))}
      </svg>
      {readings.map(({ label, value }) => {
        const percent = value === null ? null : Math.round(value);
        const text = percent === null ? 'No reading' : `${percent}%`;
        return (
          <div key={label} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent ?? 0} aria-valuetext={text}>
            <b>{percent === null ? '–' : text}</b>
            {label}
          </div>
        );
      })}
    </div>
  );
}
