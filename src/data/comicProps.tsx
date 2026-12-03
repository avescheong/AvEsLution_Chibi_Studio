import type { ReactNode } from 'react';
import type { PropStickerBadge, SfxType } from '../types/studio';

export type ComicPropCategory = 'royalty' | 'action' | 'reactions' | 'clues';

export interface ComicVectorProp {
  id: string;
  label: string;
  emojiFallback: string;
  category: ComicPropCategory;
  tags: string[];
  defaultAnim: 'none' | 'float' | 'pulse' | 'spin' | 'shake';
  defaultSfx?: SfxType;
  accentHex: string;
  renderSvg: () => ReactNode;
}

export const COMIC_PROP_CATEGORIES: Array<{ id: 'all' | ComicPropCategory; label: string }> = [
  { id: 'all', label: 'All (20)' },
  { id: 'royalty', label: 'Royalty' },
  { id: 'action', label: 'Action' },
  { id: 'reactions', label: 'Reactions' },
  { id: 'clues', label: 'Clues' },
];

export const PROP_BADGE_FINISHES: Array<{
  id: PropStickerBadge;
  label: string;
  desc: string;
}> = [
  { id: 'diecut', label: 'Die-Cut', desc: 'White vinyl sticker border' },
  { id: 'comic', label: 'Badge', desc: 'Halftone comic medallion' },
  { id: 'glow', label: 'Rim Glow', desc: 'Warm studio backlight' },
  { id: 'clean', label: 'Clean', desc: 'Floating ink artwork' },
];

/**
 * 20 bespoke, hand-inked cel-shaded Comic Prop Stickers engineered to match
 * the AvEsLuTion Chibi art style (crisp #0F172A outlines, saturated speculars,
 * infinitely sharp at 1080p).
 */
export const COMIC_VECTOR_PROPS: ComicVectorProp[] = [
  /* --------------------------- ROYALTY & HISTORY --------------------------- */
  {
    id: 'imperial_crown',
    label: 'Imperial Crown',
    emojiFallback: '👑',
    category: 'royalty',
    tags: ['king', 'queen', 'pharaoh', 'royal', 'gold', 'cleopatra', 'emperor'],
    defaultAnim: 'float',
    defaultSfx: 'chime',
    accentHex: '#F59E0B',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M9 46 L6 20 L21 31 L32 14 L43 31 L58 20 L55 46 Z"
          fill="#FBBF24"
          stroke="#0F172A"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path d="M11 46 H53 V53 H11 Z" rx="3" fill="#D97706" stroke="#0F172A" strokeWidth="3.2" strokeLinejoin="round" />
        <circle cx="32" cy="12" r="4" fill="#FDE047" stroke="#0F172A" strokeWidth="2.4" />
        <circle cx="6" cy="18" r="3.4" fill="#FDE047" stroke="#0F172A" strokeWidth="2.4" />
        <circle cx="58" cy="18" r="3.4" fill="#FDE047" stroke="#0F172A" strokeWidth="2.4" />
        <polygon points="32,30 37,37 32,43 27,37" fill="#E11D48" stroke="#0F172A" strokeWidth="2" />
        <circle cx="20" cy="39" r="3" fill="#0EA5E9" stroke="#0F172A" strokeWidth="1.8" />
        <circle cx="44" cy="39" r="3" fill="#10B981" stroke="#0F172A" strokeWidth="1.8" />
        <path d="M16 49 H48" stroke="#FEF08A" strokeWidth="2" strokeLinecap="round" opacity="0.8" />
      </svg>
    ),
  },
  {
    id: 'golden_scroll',
    label: 'Royal Decree',
    emojiFallback: '📜',
    category: 'royalty',
    tags: ['scroll', 'decree', 'law', 'history', 'paper', 'treaty'],
    defaultAnim: 'float',
    defaultSfx: 'whoosh',
    accentHex: '#D97706',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M16 14 H50 C54 14 54 22 50 22 H48 V48 C48 53 44 55 39 55 H14 C10 55 10 47 14 47 H16 Z"
          fill="#FEF3C7"
          stroke="#0F172A"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <rect x="10" y="10" width="44" height="8" rx="4" fill="#F59E0B" stroke="#0F172A" strokeWidth="2.8" />
        <rect x="10" y="47" width="38" height="8" rx="4" fill="#D97706" stroke="#0F172A" strokeWidth="2.8" />
        <line x1="22" y1="27" x2="42" y2="27" stroke="#78350F" strokeWidth="2.6" strokeLinecap="round" />
        <line x1="22" y1="34" x2="40" y2="34" stroke="#78350F" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="38" cy="42" r="5" fill="#DC2626" stroke="#0F172A" strokeWidth="2.2" />
      </svg>
    ),
  },
  {
    id: 'gold_coins',
    label: 'Treasure Stack',
    emojiFallback: '💰',
    category: 'royalty',
    tags: ['gold', 'money', 'wealth', 'coins', 'riches', 'tax'],
    defaultAnim: 'pulse',
    defaultSfx: 'chime',
    accentHex: '#EAB308',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <ellipse cx="26" cy="48" rx="16" ry="7" fill="#D97706" stroke="#0F172A" strokeWidth="3" />
        <ellipse cx="26" cy="40" rx="16" ry="7" fill="#F59E0B" stroke="#0F172A" strokeWidth="3" />
        <ellipse cx="26" cy="32" rx="16" ry="7" fill="#FACC15" stroke="#0F172A" strokeWidth="3" />
        <ellipse cx="42" cy="42" rx="13" ry="6" fill="#D97706" stroke="#0F172A" strokeWidth="2.8" />
        <ellipse cx="42" cy="35" rx="13" ry="6" fill="#FDE047" stroke="#0F172A" strokeWidth="2.8" />
        <path d="M46 13 L48 19 L54 21 L48 23 L46 29 L44 23 L38 21 L44 19 Z" fill="#FEF08A" stroke="#0F172A" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'laurel_wreath',
    label: 'Victory Wreath',
    emojiFallback: '🏆',
    category: 'royalty',
    tags: ['rome', 'greek', 'victory', 'emperor', 'laurel', 'champion'],
    defaultAnim: 'float',
    defaultSfx: 'sparkle_ting',
    accentHex: '#10B981',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path d="M24 52 C11 45 9 25 22 14" fill="none" stroke="#16A34A" strokeWidth="5" strokeLinecap="round" />
        <path d="M40 52 C53 45 55 25 42 14" fill="none" stroke="#16A34A" strokeWidth="5" strokeLinecap="round" />
        {[16, 26, 36, 45].map((y, idx) => (
          <g key={y}>
            <ellipse cx={16 - (idx === 1 || idx === 2 ? 3 : 0)} cy={y} rx="6" ry="3.4" transform={`rotate(-32 16 ${y})`} fill="#4ADE80" stroke="#0F172A" strokeWidth="2.2" />
            <ellipse cx={48 + (idx === 1 || idx === 2 ? 3 : 0)} cy={y} rx="6" ry="3.4" transform={`rotate(32 48 ${y})`} fill="#4ADE80" stroke="#0F172A" strokeWidth="2.2" />
          </g>
        ))}
        <polygon points="32,10 35,17 42,18 37,23 38,30 32,26 26,30 27,23 22,18 29,17" fill="#FACC15" stroke="#0F172A" strokeWidth="2.4" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'hourglass',
    label: 'Sands of Time',
    emojiFallback: '⏳',
    category: 'royalty',
    tags: ['time', 'history', 'countdown', 'ancient', 'deadline'],
    defaultAnim: 'float',
    defaultSfx: 'chime',
    accentHex: '#F59E0B',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <rect x="14" y="8" width="36" height="7" rx="3" fill="#B45309" stroke="#0F172A" strokeWidth="3" />
        <rect x="14" y="49" width="36" height="7" rx="3" fill="#B45309" stroke="#0F172A" strokeWidth="3" />
        <path d="M19 15 C19 27 29 29 29 32 C29 35 19 37 19 49 H45 C45 37 35 35 35 32 C35 29 45 27 45 15 Z" fill="#E0F2FE" stroke="#0F172A" strokeWidth="3" strokeLinejoin="round" />
        <path d="M23 19 H41 C39 25 34 28 32 29 C30 28 25 25 23 19 Z" fill="#FBBF24" />
        <path d="M23 47 H41 C39 42 35 39 32 39 C29 39 25 42 23 47 Z" fill="#F59E0B" />
        <line x1="32" y1="30" x2="32" y2="41" stroke="#F59E0B" strokeWidth="2.4" strokeDasharray="2 2" />
      </svg>
    ),
  },

  /* --------------------------- ACTION & COMBAT --------------------------- */
  {
    id: 'gladius_sword',
    label: 'Hero Blade',
    emojiFallback: '⚔️',
    category: 'action',
    tags: ['sword', 'battle', 'fight', 'weapon', 'war', 'samurai', 'gladiator'],
    defaultAnim: 'shake',
    defaultSfx: 'sword_slash',
    accentHex: '#38BDF8',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M52 10 L46 28 L25 47 L17 39 L36 18 Z"
          fill="#E2E8F0"
          stroke="#0F172A"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <line x1="48" y1="15" x2="23" y2="40" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M13 33 L31 51 L26 55 L8 37 Z" fill="#F59E0B" stroke="#0F172A" strokeWidth="3" strokeLinejoin="round" />
        <path d="M17 47 L10 54" stroke="#78350F" strokeWidth="6" strokeLinecap="round" />
        <circle cx="9" cy="55" r="4.5" fill="#FBBF24" stroke="#0F172A" strokeWidth="2.6" />
      </svg>
    ),
  },
  {
    id: 'iron_shield',
    label: 'Battle Shield',
    emojiFallback: '🛡️',
    category: 'action',
    tags: ['shield', 'defense', 'armor', 'knight', 'legion', 'guard'],
    defaultAnim: 'pulse',
    defaultSfx: 'clang',
    accentHex: '#DC2626',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M32 7 L53 14 V31 C53 45 43 54 32 58 C21 54 11 45 11 31 V14 Z"
          fill="#DC2626"
          stroke="#0F172A"
          strokeWidth="3.4"
          strokeLinejoin="round"
        />
        <path
          d="M32 13 L47 18 V31 C47 41 40 48 32 52 C24 48 17 41 17 31 V18 Z"
          fill="none"
          stroke="#FBBF24"
          strokeWidth="3"
        />
        <polygon points="32,20 35,28 43,29 37,34 39,42 32,38 25,42 27,34 21,29 29,28" fill="#FDE047" stroke="#0F172A" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'comic_flame',
    label: 'Blaze Fire',
    emojiFallback: '🔥',
    category: 'action',
    tags: ['fire', 'flame', 'burn', 'hot', 'epic', 'rage'],
    defaultAnim: 'pulse',
    defaultSfx: 'boom',
    accentHex: '#F97316',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M33 7 C39 18 49 22 50 36 C51 48 42 56 32 56 C20 56 13 47 14 36 C15 27 21 22 22 15 C25 19 26 23 26 23 C26 16 29 11 33 7 Z"
          fill="#F97316"
          stroke="#0F172A"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path
          d="M33 25 C38 32 42 36 41 44 C40 50 36 53 32 53 C26 53 23 48 23 42 C24 36 29 33 33 25 Z"
          fill="#FDE047"
          stroke="#0F172A"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    id: 'lightning_bolt',
    label: 'Zeus Bolt',
    emojiFallback: '⚡',
    category: 'action',
    tags: ['lightning', 'thunder', 'zeus', 'electric', 'power', 'fast'],
    defaultAnim: 'shake',
    defaultSfx: 'boom',
    accentHex: '#FACC15',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <polygon
          points="38,6 15,35 30,35 24,58 49,27 34,27"
          fill="#FDE047"
          stroke="#0F172A"
          strokeWidth="3.4"
          strokeLinejoin="round"
        />
        <polyline points="35,14 23,31 32,31" fill="none" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
      </svg>
    ),
  },
  {
    id: 'explosion_boom',
    label: 'Impact Burst',
    emojiFallback: '💥',
    category: 'action',
    tags: ['boom', 'explosion', 'crash', 'impact', 'hit'],
    defaultAnim: 'pulse',
    defaultSfx: 'vine_boom',
    accentHex: '#EF4444',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <polygon
          points="32,5 38,18 53,11 47,25 60,32 47,39 53,53 38,46 32,59 26,46 11,53 17,39 4,32 17,25 11,11 26,18"
          fill="#EF4444"
          stroke="#0F172A"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <polygon
          points="32,16 36,24 45,21 41,29 49,32 41,35 45,43 36,40 32,48 28,40 19,43 23,35 15,32 23,29 19,21 28,24"
          fill="#FDE047"
          stroke="#0F172A"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },

  /* --------------------------- REACTIONS & COMEDY --------------------------- */
  {
    id: 'comic_alert',
    label: 'Shock Alert!',
    emojiFallback: '❗',
    category: 'reactions',
    tags: ['shock', 'surprise', 'alert', 'exclamation', 'gasp', 'spotted'],
    defaultAnim: 'shake',
    defaultSfx: 'gasp',
    accentHex: '#E11D48',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M23 9 H41 L37 39 H27 Z"
          fill="#E11D48"
          stroke="#0F172A"
          strokeWidth="3.4"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="51" r="6.5" fill="#E11D48" stroke="#0F172A" strokeWidth="3.4" />
        <line x1="28" y1="15" x2="29.5" y2="33" stroke="#FDA4AF" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'comic_question',
    label: 'Huh?! Mark',
    emojiFallback: '❓',
    category: 'reactions',
    tags: ['question', 'confused', 'what', 'mystery', 'huh'],
    defaultAnim: 'float',
    defaultSfx: 'boing',
    accentHex: '#6366F1',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M20 22 C20 12 44 10 44 23 C44 31 35 32 35 39 H27 C27 29 36 28 36 22 C36 18 28 18 28 23 Z"
          fill="#6366F1"
          stroke="#0F172A"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <circle cx="31" cy="50" r="6" fill="#6366F1" stroke="#0F172A" strokeWidth="3.2" />
      </svg>
    ),
  },
  {
    id: 'sweat_drop',
    label: 'Nervous Sweat',
    emojiFallback: '💧',
    category: 'reactions',
    tags: ['sweat', 'nervous', 'awkward', 'anime', 'oops', 'panic'],
    defaultAnim: 'float',
    defaultSfx: 'pop',
    accentHex: '#38BDF8',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M32 8 C32 8 50 29 50 41 C50 51 42 57 32 57 C22 57 14 51 14 41 C14 29 32 8 32 8 Z"
          fill="#38BDF8"
          stroke="#0F172A"
          strokeWidth="3.4"
          strokeLinejoin="round"
        />
        <path d="M24 38 C24 44 27 48 31 49" fill="none" stroke="#E0F2FE" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="25" cy="31" r="2.5" fill="#FFFFFF" />
      </svg>
    ),
  },
  {
    id: 'anger_vein',
    label: 'Anime Rage',
    emojiFallback: '💢',
    category: 'reactions',
    tags: ['angry', 'mad', 'vein', 'anime', 'annoyed', 'furious'],
    defaultAnim: 'shake',
    defaultSfx: 'record_scratch',
    accentHex: '#EF4444',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path d="M12 24 C22 24 24 22 24 12" fill="none" stroke="#0F172A" strokeWidth="9" strokeLinecap="round" />
        <path d="M52 24 C42 24 40 22 40 12" fill="none" stroke="#0F172A" strokeWidth="9" strokeLinecap="round" />
        <path d="M12 40 C22 40 24 42 24 52" fill="none" stroke="#0F172A" strokeWidth="9" strokeLinecap="round" />
        <path d="M52 40 C42 40 40 42 40 52" fill="none" stroke="#0F172A" strokeWidth="9" strokeLinecap="round" />
        <path d="M12 24 C22 24 24 22 24 12" fill="none" stroke="#EF4444" strokeWidth="4.6" strokeLinecap="round" />
        <path d="M52 24 C42 24 40 22 40 12" fill="none" stroke="#EF4444" strokeWidth="4.6" strokeLinecap="round" />
        <path d="M12 40 C22 40 24 42 24 52" fill="none" stroke="#EF4444" strokeWidth="4.6" strokeLinecap="round" />
        <path d="M52 40 C42 40 40 42 40 52" fill="none" stroke="#EF4444" strokeWidth="4.6" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'sparkle_star',
    label: 'Hero Sparkle',
    emojiFallback: '✨',
    category: 'reactions',
    tags: ['sparkle', 'shine', 'magic', 'pretty', 'genius', 'idea'],
    defaultAnim: 'pulse',
    defaultSfx: 'sparkle_ting',
    accentHex: '#FACC15',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M32 6 L37 25 L56 30 L37 35 L32 54 L27 35 L8 30 L27 25 Z"
          fill="#FDE047"
          stroke="#0F172A"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <path d="M50 9 L52 15 L58 17 L52 19 L50 25 L48 19 L42 17 L48 15 Z" fill="#FFFFFF" stroke="#0F172A" strokeWidth="2.2" strokeLinejoin="round" />
        <circle cx="15" cy="48" r="3.5" fill="#FBBF24" stroke="#0F172A" strokeWidth="2" />
      </svg>
    ),
  },
  {
    id: 'heart_burst',
    label: 'Heart Pop',
    emojiFallback: '❤️',
    category: 'reactions',
    tags: ['love', 'heart', 'romance', 'cute', 'crush', 'charm'],
    defaultAnim: 'pulse',
    defaultSfx: 'pop',
    accentHex: '#F43F5E',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M32 54 C32 54 10 40 10 23 C10 14 17 9 24 11 C28 12 31 15 32 18 C33 15 36 12 40 11 C47 9 54 14 54 23 C54 40 32 54 32 54 Z"
          fill="#F43F5E"
          stroke="#0F172A"
          strokeWidth="3.4"
          strokeLinejoin="round"
        />
        <path d="M18 22 C18 18 21 16 24 17" fill="none" stroke="#FFE4E6" strokeWidth="3.2" strokeLinecap="round" />
      </svg>
    ),
  },

  /* --------------------------- STORY & CLUES --------------------------- */
  {
    id: 'idea_bulb',
    label: 'Eureka Bulb',
    emojiFallback: '💡',
    category: 'clues',
    tags: ['idea', 'genius', 'plan', 'smart', 'inventor', 'strategy'],
    defaultAnim: 'pulse',
    defaultSfx: 'chime',
    accentHex: '#FACC15',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M22 40 C15 34 15 16 32 14 C49 16 49 34 42 40 L40 46 H24 Z"
          fill="#FDE047"
          stroke="#0F172A"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
        <rect x="24" y="46" width="16" height="5" rx="2" fill="#94A3B8" stroke="#0F172A" strokeWidth="2.6" />
        <rect x="26" y="51" width="12" height="5" rx="2.5" fill="#64748B" stroke="#0F172A" strokeWidth="2.6" />
        <line x1="32" y1="5" x2="32" y2="9" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
        <line x1="12" y1="14" x2="16" y2="17" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
        <line x1="52" y1="14" x2="48" y2="17" stroke="#F59E0B" strokeWidth="3" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'spyglass',
    label: 'Spyglass Clue',
    emojiFallback: '🔍',
    category: 'clues',
    tags: ['search', 'clue', 'secret', 'mystery', 'investigate', 'zoom'],
    defaultAnim: 'float',
    defaultSfx: 'whoosh',
    accentHex: '#0EA5E9',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <line x1="41" y1="41" x2="55" y2="55" stroke="#0F172A" strokeWidth="10" strokeLinecap="round" />
        <line x1="41" y1="41" x2="55" y2="55" stroke="#B45309" strokeWidth="5.5" strokeLinecap="round" />
        <circle cx="28" cy="28" r="18" fill="#BAE6FD" stroke="#0F172A" strokeWidth="3.6" />
        <circle cx="28" cy="28" r="12" fill="#E0F2FE" />
        <path d="M20 22 C22 18 27 17 31 19" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'wax_letter',
    label: 'Secret Letter',
    emojiFallback: '✉️',
    category: 'clues',
    tags: ['letter', 'message', 'betrayal', 'secret', 'plot', 'mail'],
    defaultAnim: 'float',
    defaultSfx: 'whoosh',
    accentHex: '#DC2626',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <rect x="8" y="16" width="48" height="34" rx="4" fill="#FEF3C7" stroke="#0F172A" strokeWidth="3.2" />
        <polyline points="10,18 32,35 54,18" fill="none" stroke="#0F172A" strokeWidth="3" strokeLinejoin="round" />
        <circle cx="32" cy="35" r="7" fill="#DC2626" stroke="#0F172A" strokeWidth="2.6" />
        <circle cx="32" cy="35" r="3" fill="#FCA5A5" />
      </svg>
    ),
  },
  {
    id: 'skull_stamp',
    label: 'Danger Skull',
    emojiFallback: '💀',
    category: 'clues',
    tags: ['danger', 'dead', 'poison', 'trap', 'doom', 'betrayal'],
    defaultAnim: 'shake',
    defaultSfx: 'dramatic_dun',
    accentHex: '#94A3B8',
    renderSvg: () => (
      <svg viewBox="0 0 64 64" className="w-full h-full">
        <path
          d="M15 31 C15 17 22 10 32 10 C42 10 49 17 49 31 C49 39 45 43 42 45 V53 H22 V45 C19 43 15 39 15 31 Z"
          fill="#F8FAFC"
          stroke="#0F172A"
          strokeWidth="3.4"
          strokeLinejoin="round"
        />
        <circle cx="24" cy="30" r="5" fill="#0F172A" />
        <circle cx="40" cy="30" r="5" fill="#0F172A" />
        <polygon points="32,36 29,42 35,42" fill="#0F172A" />
        <line x1="27" y1="47" x2="27" y2="53" stroke="#0F172A" strokeWidth="2.5" />
        <line x1="32" y1="47" x2="32" y2="53" stroke="#0F172A" strokeWidth="2.5" />
        <line x1="37" y1="47" x2="37" y2="53" stroke="#0F172A" strokeWidth="2.5" />
      </svg>
    ),
  },
];

export function getComicPropById(propId?: string): ComicVectorProp | undefined {
  if (!propId) return undefined;
  return COMIC_VECTOR_PROPS.find((p) => p.id === propId);
}

/**
 * 1-Click Scene Prop Combos — drop cohesive comic storytelling bundles
 * (matched props + SFX) directly onto the active character or stage.
 */
export interface ScenePropCombo {
  id: string;
  label: string;
  subtitle: string;
  previewPropIds: [string, string];
  sfx: SfxType;
  items: Array<{
    propId: string;
    dx: number;
    dy: number;
    size: number;
    rotation: number;
    badge: PropStickerBadge;
    animation: 'none' | 'float' | 'pulse' | 'spin' | 'shake';
  }>;
}

export const SCENE_PROP_COMBOS: ScenePropCombo[] = [
  {
    id: 'royal_reveal',
    label: 'Royal Reveal',
    subtitle: 'Crown + Sparkle + Chime',
    previewPropIds: ['imperial_crown', 'sparkle_star'],
    sfx: 'chime',
    items: [
      { propId: 'imperial_crown', dx: 0, dy: -60, size: 118, rotation: -6, badge: 'diecut', animation: 'float' },
      { propId: 'sparkle_star', dx: 125, dy: -15, size: 88, rotation: 12, badge: 'glow', animation: 'pulse' },
    ],
  },
  {
    id: 'drama_shock',
    label: 'Drama Shock',
    subtitle: 'Alert! + Sweat + Gasp',
    previewPropIds: ['comic_alert', 'sweat_drop'],
    sfx: 'gasp',
    items: [
      { propId: 'comic_alert', dx: 115, dy: -45, size: 112, rotation: 10, badge: 'diecut', animation: 'shake' },
      { propId: 'sweat_drop', dx: -105, dy: -20, size: 84, rotation: -12, badge: 'diecut', animation: 'float' },
    ],
  },
  {
    id: 'battle_clash',
    label: 'Battle Clash',
    subtitle: 'Blade + Shield + Clang',
    previewPropIds: ['gladius_sword', 'iron_shield'],
    sfx: 'clang',
    items: [
      { propId: 'gladius_sword', dx: -120, dy: -20, size: 120, rotation: -14, badge: 'diecut', animation: 'shake' },
      { propId: 'iron_shield', dx: 125, dy: -15, size: 116, rotation: 8, badge: 'diecut', animation: 'pulse' },
    ],
  },
  {
    id: 'secret_plot',
    label: 'Secret Plot',
    subtitle: 'Letter + Spyglass',
    previewPropIds: ['wax_letter', 'spyglass'],
    sfx: 'whoosh',
    items: [
      { propId: 'wax_letter', dx: -110, dy: -30, size: 110, rotation: -8, badge: 'comic', animation: 'float' },
      { propId: 'spyglass', dx: 115, dy: -20, size: 108, rotation: 10, badge: 'diecut', animation: 'float' },
    ],
  },
];

/**
 * Shared Sticker Visual Wrapper used on BOTH the Live Stage Canvas and Inspector
 * so die-cut borders, comic medallions, rim glow, and uploaded custom stickers
 * render identically everywhere.
 */
export function ComicStickerGraphic({
  propId,
  customSrc,
  icon,
  badge = 'clean',
  sizePx,
  compact = false,
}: {
  propId?: string;
  customSrc?: string;
  icon: string;
  badge?: PropStickerBadge;
  sizePx?: number;
  compact?: boolean;
}) {
  const vectorProp = getComicPropById(propId);

  const badgeFilter =
    badge === 'diecut'
      ? 'drop-shadow(0 0 2px #ffffff) drop-shadow(0 0 2px #ffffff) drop-shadow(2px 0 0 #ffffff) drop-shadow(-2px 0 0 #ffffff) drop-shadow(0 2px 0 #ffffff) drop-shadow(0 -2px 0 #ffffff) drop-shadow(0 6px 10px rgba(15,23,42,0.52))'
      : badge === 'glow'
        ? 'drop-shadow(0 0 12px rgba(251,191,36,0.92)) drop-shadow(0 5px 10px rgba(15,23,42,0.55))'
        : 'drop-shadow(0 5px 9px rgba(15,23,42,0.5))';

  const innerContent = customSrc ? (
    <img
      src={customSrc}
      alt={icon || 'Custom sticker'}
      draggable={false}
      className="w-full h-full object-contain select-none"
    />
  ) : vectorProp ? (
    vectorProp.renderSvg()
  ) : (
    <span
      className="leading-none select-none flex items-center justify-center w-full h-full"
      style={sizePx ? { fontSize: `${Math.round(sizePx * 0.78)}px` } : { fontSize: compact ? '22px' : '1em' }}
    >
      {icon}
    </span>
  );

  if (badge === 'comic') {
    return (
      <div
        className="w-full h-full rounded-full border-[2.5px] border-slate-950 bg-gradient-to-b from-amber-200 via-amber-300 to-amber-400 shadow-[3px_4px_0_#0f172a] flex items-center justify-center p-[14%]"
      >
        {innerContent}
      </div>
    );
  }

  return (
    <div
      className="w-full h-full flex items-center justify-center"
      style={{ filter: badgeFilter }}
    >
      {innerContent}
    </div>
  );
}
