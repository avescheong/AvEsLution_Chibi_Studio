import { useEffect, useRef } from 'react';
import type { SpeechBubbleColor, SpeechBubbleOverlay } from '../types/studio';
import { getBubblePalette } from '../utils/stageOverlays';
import { isImeComposingEvent } from '../utils/modernWeb';

interface ComicSpeechBubbleProps {
  text: string;
  style: SpeechBubbleOverlay['style'];
  tail: SpeechBubbleOverlay['tail'];
  color: SpeechBubbleColor;
  compact?: boolean;
  editing?: boolean;
  onCommitEdit?: (nextText: string) => void;
  onCancelEdit?: () => void;
}

/**
 * Hand-crafted SVG Comic Speech Bubble Engine.
 * Renders crisp comic-ink speech tails, scalloped thought clouds, multi-point
 * manga shout starbursts, whisper clouds, ornate wooden-dowel parchment scrolls,
 * and cinematic documentary narration plates — used identically on the Live Stage
 * Canvas and inside the Speech Bubble Studio WYSIWYG preview.
 */
export function ComicSpeechBubble({
  text,
  style,
  tail,
  color,
  compact = false,
  editing = false,
  onCommitEdit,
  onCancelEdit,
}: ComicSpeechBubbleProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const palette = getBubblePalette(color);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const renderContent = (textClass: string, inlineColor?: string) => {
    if (editing) {
      return (
        <input
          ref={inputRef}
          type="text"
          defaultValue={text}
          aria-label="Edit speech bubble text inline"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && !isImeComposingEvent(e)) {
              onCommitEdit?.(e.currentTarget.value.trim() || text);
            } else if (e.key === 'Escape') {
              onCancelEdit?.();
            }
          }}
          onBlur={(e) => onCommitEdit?.(e.currentTarget.value.trim() || text)}
          style={{ color: inlineColor || palette.text }}
          className={`w-full min-w-[110px] bg-transparent text-center outline-none border-b border-dashed border-current/60 ${textClass}`}
        />
      );
    }
    return (
      <span
        style={{ color: inlineColor || palette.text }}
        className={`block break-words ${textClass}`}
      >
        {text || 'Type dialogue...'}
      </span>
    );
  };

  /* ------------------------------------------------------------------------ */
  /* 1. SHOUT — Authentic 18-point Comic Starburst Polygon                     */
  /* ------------------------------------------------------------------------ */
  if (style === 'shout') {
    const starburstPoints =
      '50,1 58,13 74,3 77,16 95,10 92,25 110,27 100,42 114,54 100,66 108,82 91,82 92,98 75,89 65,102 50,91 35,102 25,89 8,98 9,82 -8,82 0,66 -14,54 0,42 -10,27 8,25 5,10 23,16 26,3 42,13';
    return (
      <div
        className={`relative inline-flex items-center justify-center select-none ${
          compact ? 'px-9 py-4.5 min-w-[175px]' : 'px-11 py-5.5 min-w-[190px]'
        }`}
      >
        <svg
          aria-hidden="true"
          viewBox="-18 -4 136 112"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
        >
          {/* Hard comic offset drop shadow */}
          <polygon
            points={starburstPoints}
            transform="translate(2.8, 3.4)"
            fill={palette.shadow}
            opacity={0.9}
          />
          <polygon
            points={starburstPoints}
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth="3.1"
            strokeLinejoin="miter"
          />
        </svg>
        <div className="relative z-10 max-w-[205px] text-center">
          {renderContent(
            `font-display font-black uppercase tracking-[0.04em] leading-[1.15] ${
              compact ? 'text-[11.5px]' : 'text-[12.5px]'
            }`,
          )}
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* 2. THOUGHT — Scalloped Puffy Comic Cloud + Trailing Droplets              */
  /* ------------------------------------------------------------------------ */
  if (style === 'thought') {
    const cloudPath =
      'M26,76 C12,76 5,64 11,53 C4,43 10,27 23,26 C27,13 44,9 54,18 C64,8 84,12 86,26 C99,28 103,44 95,54 C101,65 92,77 79,76 C72,85 57,86 50,79 C42,86 30,84 26,76 Z';
    const tailOnRight = tail === 'bottom-right' || tail === 'right';
    return (
      <div
        className={`relative inline-flex items-center justify-center select-none ${
          compact ? 'px-7 py-4 min-w-[156px]' : 'px-8 py-4.5 min-w-[164px]'
        }`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 4 108 86"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
        >
          <path d={cloudPath} transform="translate(2, 3)" fill={palette.shadow} opacity={0.35} />
          <path
            d={cloudPath}
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
        </svg>
        <div className="relative z-10 max-w-[190px] text-center">
          {renderContent(
            `italic font-semibold leading-snug ${compact ? 'text-[11.5px]' : 'text-[12px]'}`,
          )}
        </div>
        {tail !== 'none' && (
          <svg
            aria-hidden="true"
            viewBox="0 0 36 26"
            className={`absolute -bottom-5 w-8 h-6 overflow-visible pointer-events-none ${
              tailOnRight ? 'right-4 scale-x-[-1]' : 'left-4'
            }`}
          >
            <circle cx="24" cy="6" r="5" fill={palette.fill} stroke={palette.stroke} strokeWidth="2.2" />
            <circle cx="14" cy="14" r="3.4" fill={palette.fill} stroke={palette.stroke} strokeWidth="2" />
            <circle cx="6" cy="21" r="2.2" fill={palette.fill} stroke={palette.stroke} strokeWidth="1.7" />
          </svg>
        )}
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* 3. SCROLL — Historical Parchment Scroll with Rolled Wooden/Gold Dowels   */
  /* ------------------------------------------------------------------------ */
  if (style === 'scroll') {
    return (
      <div className="relative inline-flex items-stretch justify-center select-none py-1">
        {/* Left Rolled Wooden Dowel */}
        <span
          aria-hidden="true"
          className="relative z-20 -mr-1 -my-1 w-3.5 shrink-0 rounded-full bg-gradient-to-r from-amber-950 via-amber-600 to-amber-900 border-[1.5px] border-amber-950 shadow-md flex flex-col justify-between items-center py-0.5"
        >
          <span className="w-2 h-1 rounded-full bg-amber-300/70" />
          <span className="w-2 h-1 rounded-full bg-amber-300/70" />
        </span>
        {/* Parchment Body */}
        <div
          className={`relative z-10 min-w-[132px] max-w-[240px] border-y-2 border-amber-900/90 text-center shadow-[0_5px_14px_rgba(69,26,3,0.42)] ${
            compact ? 'px-4 py-1.5' : 'px-5 py-2'
          }`}
          style={{
            background:
              'linear-gradient(180deg, #FEF3C7 0%, #FDE68A 52%, #F5D08A 100%)',
          }}
        >
          <div className="border-y border-amber-800/35 py-0.5">
            {renderContent(
              `font-serif font-bold tracking-[0.015em] leading-snug ${
                compact ? 'text-[11.5px]' : 'text-[12.5px]'
              }`,
              '#451A03',
            )}
          </div>
        </div>
        {/* Right Rolled Wooden Dowel */}
        <span
          aria-hidden="true"
          className="relative z-20 -ml-1 -my-1 w-3.5 shrink-0 rounded-full bg-gradient-to-r from-amber-900 via-amber-600 to-amber-950 border-[1.5px] border-amber-950 shadow-md flex flex-col justify-between items-center py-0.5"
        >
          <span className="w-2 h-1 rounded-full bg-amber-300/70" />
          <span className="w-2 h-1 rounded-full bg-amber-300/70" />
        </span>
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* 4. NARRATION — Broadcast Documentary Title Plate / Lower-Third Chyron    */
  /* ------------------------------------------------------------------------ */
  if (style === 'narration') {
    return (
      <div className="relative inline-flex flex-col select-none min-w-[150px] max-w-[260px] rounded-lg overflow-hidden border border-amber-400/75 bg-slate-950/92 shadow-[0_8px_22px_rgba(2,6,23,0.65)] backdrop-blur-sm">
        <div className="h-[3px] w-full bg-gradient-to-r from-amber-500 via-amber-300 to-amber-500" />
        <div className={`${compact ? 'px-3.5 py-2' : 'px-4 py-2.5'} text-center`}>
          {renderContent(
            `font-display font-bold tracking-[0.03em] leading-snug ${
              compact ? 'text-[11.5px]' : 'text-[12.5px]'
            }`,
            '#FEF3C7',
          )}
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* 5. WHISPER — Soft Frosted Dashed Bubble                                  */
  /* ------------------------------------------------------------------------ */
  if (style === 'whisper') {
    return (
      <div
        style={{
          backgroundColor: palette.fill,
          borderColor: palette.stroke,
          boxShadow: '0 4px 14px rgba(15,23,42,0.22)',
        }}
        className={`relative inline-flex items-center justify-center select-none rounded-2xl border-[1.75px] border-dashed opacity-92 text-center ${
          compact ? 'px-3.5 py-1.5 min-w-[115px]' : 'px-4 py-2 min-w-[125px]'
        }`}
      >
        {renderContent(
          `italic font-medium tracking-wide leading-snug ${
            compact ? 'text-[10.5px]' : 'text-[11px]'
          }`,
        )}
        {tail !== 'none' && (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 18"
            className={`absolute w-5 h-4 overflow-visible pointer-events-none ${
              tail === 'bottom-right'
                ? '-bottom-3.5 right-4 scale-x-[-1]'
                : tail === 'left'
                  ? 'top-1/2 -translate-y-1/2 -left-4 rotate-90'
                  : tail === 'right'
                    ? 'top-1/2 -translate-y-1/2 -right-4 -rotate-90'
                    : '-bottom-3.5 left-4'
            }`}
          >
            <path
              d="M4,0 Q6,11 0,16 Q12,13 18,0 Z"
              fill={palette.fill}
              stroke={palette.stroke}
              strokeWidth="1.6"
              strokeDasharray="3 2"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* 6. SPEECH (Default) — Crisp Hand-Inked Comic Bubble w/ Curved SVG Tail   */
  /* ------------------------------------------------------------------------ */
  return (
    <div
      style={{
        backgroundColor: palette.fill,
        borderColor: palette.stroke,
        boxShadow: `3px 4px 0px ${palette.shadow}`,
      }}
      className={`relative inline-flex items-center justify-center select-none rounded-[20px] border-[2.5px] text-center ${
        compact ? 'px-4 py-2 min-w-[126px]' : 'px-4 py-2.5 min-w-[136px]'
      }`}
    >
      {/* Subtle glossy paper highlight along upper rim */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-[3px] inset-x-3 h-[3px] rounded-full bg-white/45"
      />
      <div className="relative z-10 max-w-[230px]">
        {renderContent(
          `font-display font-bold leading-snug ${compact ? 'text-[12px]' : 'text-[12.5px]'}`,
        )}
      </div>

      {/* Curved Organic Comic SVG Tail */}
      {tail !== 'none' && (
        <svg
          aria-hidden="true"
          viewBox="0 0 28 22"
          className={`absolute w-6 h-5 overflow-visible pointer-events-none ${
            tail === 'bottom-right'
              ? '-bottom-[17px] right-4 scale-x-[-1]'
              : tail === 'left'
                ? 'top-1/2 -translate-y-1/2 -left-[19px] rotate-[78deg]'
                : tail === 'right'
                  ? 'top-1/2 -translate-y-1/2 -right-[19px] -rotate-[78deg] scale-x-[-1]'
                  : '-bottom-[17px] left-4'
          }`}
        >
          {/* Hard shadow behind tail */}
          <path
            d="M5,0 C8,10 5,16 0,20 C12,17 19,10 23,0"
            transform="translate(2.5, 2.5)"
            fill={palette.shadow}
          />
          {/* Main tail fill & outer stroke */}
          <path
            d="M5,-1 C8,10 5,16 0,20 C12,17 19,10 23,-1 Z"
            fill={palette.fill}
          />
          <path
            d="M5,0 C8,10 5,16 0,20 C12,17 19,10 23,0"
            fill="none"
            stroke={palette.stroke}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </div>
  );
}

/**
 * Miniature SVG silhouette icon for the 6 Speech Bubble styles in the Inspector
 * so creators recognize each shape visually in a split second.
 */
export function BubbleShapeGlyph({
  style,
  active,
}: {
  style: SpeechBubbleOverlay['style'];
  active?: boolean;
}) {
  const stroke = active ? 'currentColor' : 'currentColor';
  if (style === 'shout') {
    return (
      <svg viewBox="0 0 36 26" className="w-7 h-5" aria-hidden="true">
        <polygon
          points="18,1 21,6 28,3 27,9 35,10 29,15 34,21 26,20 25,25 19,21 14,25 13,20 5,22 8,16 2,12 9,9 7,3 14,6"
          fill="currentColor"
          fillOpacity={active ? 0.2 : 0.1}
          stroke={stroke}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (style === 'thought') {
    return (
      <svg viewBox="0 0 36 26" className="w-7 h-5" aria-hidden="true">
        <path
          d="M10,18 C6,18 4,14 6,11 C5,7 9,4 13,5 C15,2 21,2 23,5 C28,5 31,9 29,13 C31,16 28,19 24,18 Z"
          fill="currentColor"
          fillOpacity={active ? 0.2 : 0.1}
          stroke={stroke}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="11" cy="22" r="1.7" fill="currentColor" />
        <circle cx="7.5" cy="24.5" r="1.1" fill="currentColor" />
      </svg>
    );
  }
  if (style === 'whisper') {
    return (
      <svg viewBox="0 0 36 26" className="w-7 h-5" aria-hidden="true">
        <rect
          x="4"
          y="4"
          width="28"
          height="15"
          rx="7"
          fill="currentColor"
          fillOpacity={active ? 0.16 : 0.08}
          stroke={stroke}
          strokeWidth="1.5"
          strokeDasharray="3 2"
        />
        <path d="M11,19 L8,24 L15,19" fill="none" stroke={stroke} strokeWidth="1.4" strokeDasharray="2 1.5" />
      </svg>
    );
  }
  if (style === 'scroll') {
    return (
      <svg viewBox="0 0 36 26" className="w-7 h-5" aria-hidden="true">
        <rect
          x="6"
          y="5"
          width="24"
          height="16"
          rx="1.5"
          fill="currentColor"
          fillOpacity={active ? 0.2 : 0.1}
          stroke={stroke}
          strokeWidth="1.6"
        />
        <rect x="3" y="3" width="3.5" height="20" rx="1.75" fill="currentColor" />
        <rect x="29.5" y="3" width="3.5" height="20" rx="1.75" fill="currentColor" />
        <line x1="11" y1="11" x2="25" y2="11" stroke={stroke} strokeWidth="1.3" opacity={0.7} />
        <line x1="13" y1="15" x2="23" y2="15" stroke={stroke} strokeWidth="1.3" opacity={0.7} />
      </svg>
    );
  }
  if (style === 'narration') {
    return (
      <svg viewBox="0 0 36 26" className="w-7 h-5" aria-hidden="true">
        <rect
          x="3"
          y="5"
          width="30"
          height="16"
          rx="3"
          fill="currentColor"
          fillOpacity={active ? 0.22 : 0.12}
          stroke={stroke}
          strokeWidth="1.6"
        />
        <line x1="4" y1="8.5" x2="32" y2="8.5" stroke={stroke} strokeWidth="1.8" />
        <line x1="9" y1="14" x2="27" y2="14" stroke={stroke} strokeWidth="1.5" opacity={0.8} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 36 26" className="w-7 h-5" aria-hidden="true">
      <path
        d="M10,4 H26 A6,6 0 0 1 32,10 V13 A6,6 0 0 1 26,19 H16 L9,24 L11,19 H10 A6,6 0 0 1 4,13 V10 A6,6 0 0 1 10,4 Z"
        fill="currentColor"
        fillOpacity={active ? 0.2 : 0.1}
        stroke={stroke}
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}
