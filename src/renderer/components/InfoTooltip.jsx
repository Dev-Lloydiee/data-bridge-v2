import React from 'react';
import { HelpCircle } from 'lucide-react';

export default function InfoTooltip({ text, position = 'bottom', align = 'center' }) {
  const isTop = position === 'top';
  const isRight = align === 'right';
  return (
    <div className="relative inline-flex items-center ml-1.5 group select-none">
      <HelpCircle className="w-3.5 h-3.5 text-zinc-500 hover:text-zinc-300 cursor-help transition-colors" />
      <div className={`absolute hidden group-hover:block w-48 p-2 bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-300 rounded shadow-xl z-50 text-center normal-case font-normal leading-normal whitespace-normal pointer-events-none ${
        isTop ? 'bottom-full mb-2' : 'top-full mt-2'
      } ${
        isRight ? 'right-0' : 'left-1/2 -translate-x-1/2'
      }`}>
        <div className={`absolute border-4 border-transparent ${
          isTop ? 'top-full border-t-zinc-900' : 'bottom-full border-b-zinc-900'
        } ${
          isRight ? 'right-1.5' : 'left-1/2 -translate-x-1/2'
        }`}></div>
        {text}
      </div>
    </div>
  );
}
