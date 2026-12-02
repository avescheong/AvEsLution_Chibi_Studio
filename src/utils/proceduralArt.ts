import type { ChromaKeyColor } from '../types/studio';

interface ChibiPalette {
  skin: string;
  hair: string;
  tunic: string;
  accent: string;
  prop: string;
  expression: 'hero' | 'rage' | 'shocked' | 'baby' | 'regal' | 'nervous' | 'beast';
  variant: 'human' | 'lion' | 'hydra' | 'cerberus';
}

const PRESET_PALETTES: Record<string, ChibiPalette> = {
  hercules: {
    skin: '#E6B18A',
    hair: '#5B3A24',
    tunic: '#B45309',
    accent: '#F59E0B',
    prop: '#78350F',
    expression: 'hero',
    variant: 'human',
  },
  hercules_rage: {
    skin: '#E6B18A',
    hair: '#4A2C19',
    tunic: '#9A3412',
    accent: '#FBBF24',
    prop: '#713F12',
    expression: 'rage',
    variant: 'human',
  },
  hercules_shocked: {
    skin: '#E6B18A',
    hair: '#5B3A24',
    tunic: '#B45309',
    accent: '#F59E0B',
    prop: '#78350F',
    expression: 'shocked',
    variant: 'human',
  },
  baby_hercules: {
    skin: '#F3C5A2',
    hair: '#6B4226',
    tunic: '#F8FAFC',
    accent: '#10B981',
    prop: '#059669',
    expression: 'baby',
    variant: 'human',
  },
  hera: {
    skin: '#F5D0B5',
    hair: '#1E1B4B',
    tunic: '#6D28D9',
    accent: '#F59E0B',
    prop: '#FBBF24',
    expression: 'regal',
    variant: 'human',
  },
  eurystheus: {
    skin: '#F0C8AE',
    hair: '#475569',
    tunic: '#B91C1C',
    accent: '#FDE68A',
    prop: '#FEF3C7',
    expression: 'nervous',
    variant: 'human',
  },
  nemean_lion: {
    skin: '#F59E0B',
    hair: '#B45309',
    tunic: '#FBBF24',
    accent: '#FEF08A',
    prop: '#D97706',
    expression: 'beast',
    variant: 'lion',
  },
  hydra: {
    skin: '#10B981',
    hair: '#047857',
    tunic: '#0D9488',
    accent: '#FACC15',
    prop: '#065F46',
    expression: 'beast',
    variant: 'hydra',
  },
  cerberus: {
    skin: '#334155',
    hair: '#1E293B',
    tunic: '#0F172A',
    accent: '#F97316',
    prop: '#B45309',
    expression: 'beast',
    variant: 'cerberus',
  },
};

function getPaletteForId(id: string): ChibiPalette {
  if (PRESET_PALETTES[id]) return PRESET_PALETTES[id];
  const lower = id.toLowerCase();
  const baseKey = lower.replace(/_(rage|shocked|sage)$/, '');
  const base = PRESET_PALETTES[baseKey];
  if (base) {
    return {
      ...base,
      expression: lower.endsWith('_rage')
        ? 'rage'
        : lower.endsWith('_shocked')
          ? 'shocked'
          : base.expression,
    };
  }
  // Deterministic color from id hash
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  const tunicPalette = ['#B45309', '#1D4ED8', '#7C3AED', '#BE123C', '#0F766E'];
  return {
    skin: '#ECC09E',
    hair: '#3F2A1D',
    tunic: tunicPalette[hash % tunicPalette.length],
    accent: '#F59E0B',
    prop: '#64748B',
    expression: lower.endsWith('_rage')
      ? 'rage'
      : lower.endsWith('_shocked')
        ? 'shocked'
        : 'hero',
    variant: 'human',
  };
}

/**
 * Generates an inline DataURL PNG sprite using HTML5 Canvas.
 * Supports either transparent RGBA output (for LiveChibiPreview) or solid Chroma Green/Magenta
 * raw input (for Step 3 Cast QA interactive chroma keyer).
 */
export function renderProceduralChibiDataUrl(
  id: string,
  label: string,
  options?: { chromaBg?: ChromaKeyColor | 'transparent'; size?: number },
): string {
  if (typeof document === 'undefined') return '';
  const size = options?.size ?? 320;
  const chromaBg = options?.chromaBg ?? 'transparent';
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  if (chromaBg === 'green') {
    ctx.fillStyle = '#00FF00';
    ctx.fillRect(0, 0, size, size);
  } else if (chromaBg === 'magenta') {
    ctx.fillStyle = '#FF00FF';
    ctx.fillRect(0, 0, size, size);
  }

  const pal = getPaletteForId(id);
  const cx = size / 2;
  const s = size / 320;

  ctx.save();
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const ink = '#18181B';

  if (pal.variant === 'hydra' || pal.variant === 'cerberus') {
    // 3-headed chibi creature silhouette
    const headOffsets = [
      { dx: -64, dy: 112, r: 36 },
      { dx: 0, dy: 86, r: 42 },
      { dx: 64, dy: 112, r: 36 },
    ];
    // Body
    ctx.fillStyle = pal.tunic;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.ellipse(cx, 224, 72, 58, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Necks & heads
    for (const h of headOffsets) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(cx + h.dx * 0.35, 195);
      ctx.quadraticCurveTo(cx + h.dx * 0.85, 155, cx + h.dx, h.dy);
      ctx.stroke();

      ctx.strokeStyle = pal.skin;
      ctx.lineWidth = 12;
      ctx.stroke();

      // Collar for Cerberus
      if (pal.variant === 'cerberus') {
        ctx.strokeStyle = pal.prop;
        ctx.lineWidth = 9;
        ctx.beginPath();
        ctx.moveTo(cx + h.dx * 0.72 - 12, h.dy + 28);
        ctx.lineTo(cx + h.dx * 0.72 + 12, h.dy + 28);
        ctx.stroke();
      }

      // Head
      ctx.fillStyle = pal.skin;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(cx + h.dx, h.dy, h.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Glowing eyes
      ctx.fillStyle = pal.accent;
      ctx.beginPath();
      ctx.arc(cx + h.dx - 11, h.dy - 4, 6, 0, Math.PI * 2);
      ctx.arc(cx + h.dx + 11, h.dy - 4, 6, 0, Math.PI * 2);
      ctx.fill();

      // Fangs
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(cx + h.dx - 12, h.dy + 13);
      ctx.lineTo(cx + h.dx - 6, h.dy + 23);
      ctx.lineTo(cx + h.dx, h.dy + 13);
      ctx.lineTo(cx + h.dx + 6, h.dy + 23);
      ctx.lineTo(cx + h.dx + 12, h.dy + 13);
      ctx.closePath();
      ctx.fill();
    }
  } else if (pal.variant === 'lion') {
    // Chibi Golden Nemean Lion
    ctx.fillStyle = pal.hair;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 7;
    // Mane petals
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * 58, 128 + Math.sin(ang) * 58, 28, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    // Body
    ctx.fillStyle = pal.tunic;
    ctx.beginPath();
    ctx.roundRect(cx - 56, 178, 112, 92, 34);
    ctx.fill();
    ctx.stroke();
    // Face
    ctx.fillStyle = pal.skin;
    ctx.beginPath();
    ctx.arc(cx, 128, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Eyes & roar
    ctx.fillStyle = '#18181B';
    ctx.beginPath();
    ctx.arc(cx - 19, 118, 7, 0, Math.PI * 2);
    ctx.arc(cx + 19, 118, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#991B1B';
    ctx.beginPath();
    ctx.ellipse(cx, 147, 18, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Classic 2D Chibi Human Hero / Goddess / King
    // Cape / Aura behind body
    ctx.fillStyle = pal.accent;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(cx - 54, 178);
    ctx.quadraticCurveTo(cx - 78, 245, cx - 58, 280);
    ctx.lineTo(cx + 58, 280);
    ctx.quadraticCurveTo(cx + 78, 245, cx + 54, 178);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Torso / Tunic
    ctx.fillStyle = pal.tunic;
    ctx.beginPath();
    ctx.roundRect(cx - 44, 178, 88, 92, 26);
    ctx.fill();
    ctx.stroke();

    // Belt
    ctx.fillStyle = pal.accent;
    ctx.fillRect(cx - 44, 224, 88, 13);
    ctx.strokeRect(cx - 44, 224, 88, 13);

    // Feet
    ctx.fillStyle = '#573B26';
    ctx.beginPath();
    ctx.ellipse(cx - 22, 278, 18, 11, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 22, 278, 18, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Prop (Club / Scepter / Serpents / Scroll)
    if (pal.expression === 'baby') {
      // Two bright emerald snakes in tiny fists
      ctx.strokeStyle = ink;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(cx - 64, 212);
      ctx.bezierCurveTo(cx - 98, 180, cx - 72, 155, cx - 94, 138);
      ctx.moveTo(cx + 64, 212);
      ctx.bezierCurveTo(cx + 98, 180, cx + 72, 155, cx + 94, 138);
      ctx.stroke();
      ctx.strokeStyle = '#10B981';
      ctx.lineWidth = 7;
      ctx.stroke();
    } else if (pal.expression === 'regal') {
      ctx.strokeStyle = ink;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(cx + 66, 94);
      ctx.lineTo(cx + 66, 272);
      ctx.stroke();
      ctx.strokeStyle = pal.prop;
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.fillStyle = pal.accent;
      ctx.beginPath();
      ctx.arc(cx + 66, 86, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 5;
      ctx.stroke();
    } else {
      // Wooden club / scroll
      ctx.save();
      ctx.translate(cx + 58, 210);
      ctx.rotate(-0.45);
      ctx.fillStyle = pal.prop;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.roundRect(-12, -88, 24, 112, 11);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Chibi oversized head
    ctx.fillStyle = pal.skin;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, 118, 66, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Hair / Crown / Hood
    ctx.fillStyle = pal.hair;
    ctx.beginPath();
    ctx.arc(cx, 102, 66, Math.PI * 1.05, Math.PI * 1.95);
    ctx.quadraticCurveTo(cx + 30, 78, cx, 88);
    ctx.quadraticCurveTo(cx - 30, 78, cx - 64, 92);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (pal.expression === 'regal' || pal.expression === 'nervous') {
      // Golden diadem / crown
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.moveTo(cx - 34, 62);
      ctx.lineTo(cx - 22, 34);
      ctx.lineTo(cx, 50);
      ctx.lineTo(cx + 22, 34);
      ctx.lineTo(cx + 34, 62);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Facial expressions (preserving white shocked eyes for Step 3 Eye-Zone QA!)
    if (pal.expression === 'shocked') {
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(cx - 24, 118, 16, 19, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 24, 118, 16, 19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.arc(cx - 24, 118, 4.5, 0, Math.PI * 2);
      ctx.arc(cx + 24, 118, 4.5, 0, Math.PI * 2);
      ctx.fill();
      // Shocked O mouth
      ctx.fillStyle = '#991B1B';
      ctx.beginPath();
      ctx.ellipse(cx, 152, 13, 15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (pal.expression === 'rage') {
      ctx.fillStyle = '#F59E0B';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx - 23, 120, 11, 0, Math.PI * 2);
      ctx.arc(cx + 23, 120, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Fierce brows
      ctx.beginPath();
      ctx.moveTo(cx - 38, 102);
      ctx.lineTo(cx - 10, 112);
      ctx.moveTo(cx + 38, 102);
      ctx.lineTo(cx + 10, 112);
      ctx.stroke();
      // Battle cry mouth
      ctx.fillStyle = '#991B1B';
      ctx.beginPath();
      ctx.roundRect(cx - 20, 142, 40, 20, 8);
      ctx.fill();
      ctx.stroke();
    } else {
      // Friendly expressive anime eyes
      ctx.fillStyle = ink;
      ctx.beginPath();
      ctx.ellipse(cx - 23, 120, 9, 12, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 23, 120, 9, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      // Eye catchlights
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(cx - 26, 115, 3.5, 0, Math.PI * 2);
      ctx.arc(cx + 20, 115, 3.5, 0, Math.PI * 2);
      ctx.fill();
      // Cheeks
      ctx.fillStyle = 'rgba(244, 63, 94, 0.28)';
      ctx.beginPath();
      ctx.ellipse(cx - 38, 134, 9, 5, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 38, 134, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      // Smile / Grimace
      ctx.strokeStyle = ink;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      if (pal.expression === 'nervous') {
        ctx.moveTo(cx - 14, 150);
        ctx.quadraticCurveTo(cx - 5, 144, cx, 150);
        ctx.quadraticCurveTo(cx + 5, 156, cx + 14, 150);
      } else {
        ctx.arc(cx, 142, 13, 0.15 * Math.PI, 0.85 * Math.PI);
      }
      ctx.stroke();
    }
  }

  ctx.restore();
  void label;
  return canvas.toDataURL('image/png');
}

/**
 * Generates an atmospheric 16:9 documentary set backdrop DataURL for LiveChibiPreview & ZIP export.
 */
export function renderProceduralSetDataUrl(
  id: string,
  lighting: 'day' | 'night',
  width = 960,
  height = 540,
): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const themes: Record<string, { skyTop: string; skyBot: string; mid: string; floor: string; accent: string }> = {
    olympus_peaks: {
      skyTop: '#0EA5E9',
      skyBot: '#FEF3C7',
      mid: '#E2E8F0',
      floor: '#CBD5E1',
      accent: '#F59E0B',
    },
    thebes_nursery: {
      skyTop: '#38BDF8',
      skyBot: '#FDE68A',
      mid: '#F1F5F9',
      floor: '#D6D3D1',
      accent: '#D97706',
    },
    mycenae_throne: {
      skyTop: '#451A03',
      skyBot: '#9A3412',
      mid: '#57534E',
      floor: '#44403C',
      accent: '#DC2626',
    },
    nemean_cavern: {
      skyTop: '#7C2D12',
      skyBot: '#F59E0B',
      mid: '#78350F',
      floor: '#451A03',
      accent: '#FBBF24',
    },
    lernaean_swamp: {
      skyTop: '#0F172A',
      skyBot: '#312E81',
      mid: '#1E293B',
      floor: '#0F172A',
      accent: '#10B981',
    },
  };

  const theme =
    themes[id] ??
    (lighting === 'night'
      ? {
          skyTop: '#0F172A',
          skyBot: '#1E1B4B',
          mid: '#1E293B',
          floor: '#0F172A',
          accent: '#6366F1',
        }
      : {
          skyTop: '#0284C7',
          skyBot: '#FEF3C7',
          mid: '#94A3B8',
          floor: '#64748B',
          accent: '#F59E0B',
        });

  // Sky gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height * 0.75);
  skyGrad.addColorStop(0, theme.skyTop);
  skyGrad.addColorStop(1, theme.skyBot);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Sun / Moon glow
  const glow = ctx.createRadialGradient(
    width * 0.5,
    height * 0.28,
    18,
    width * 0.5,
    height * 0.28,
    width * 0.34,
  );
  glow.addColorStop(0, lighting === 'night' ? 'rgba(167, 139, 250, 0.42)' : 'rgba(254, 240, 138, 0.65)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Distant mountain / temple silhouettes
  ctx.fillStyle = theme.mid;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.moveTo(0, height * 0.72);
  ctx.lineTo(width * 0.18, height * 0.44);
  ctx.lineTo(width * 0.38, height * 0.62);
  ctx.lineTo(width * 0.62, height * 0.36);
  ctx.lineTo(width * 0.84, height * 0.58);
  ctx.lineTo(width, height * 0.42);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;

  // Classical columns flanking the stage
  ctx.fillStyle = theme.mid;
  const colPositions = [width * 0.08, width * 0.2, width * 0.8, width * 0.92];
  for (const x of colPositions) {
    ctx.fillRect(x - 18, height * 0.12, 36, height * 0.68);
    ctx.fillStyle = theme.accent;
    ctx.fillRect(x - 24, height * 0.11, 48, 12);
    ctx.fillRect(x - 24, height * 0.78, 48, 12);
    ctx.fillStyle = theme.mid;
  }

  // Stage floor
  const floorGrad = ctx.createLinearGradient(0, height * 0.74, 0, height);
  floorGrad.addColorStop(0, theme.floor);
  floorGrad.addColorStop(1, '#0F172A');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, height * 0.75, width, height * 0.25);

  // Subtle floor grid horizon lines
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1.5;
  for (let i = 1; i <= 5; i++) {
    const y = height * 0.75 + i * 26;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  return canvas.toDataURL('image/png');
}
