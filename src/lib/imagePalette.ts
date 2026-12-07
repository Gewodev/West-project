const hex = (rgb: number[]) => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = 0;
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
    else if (max === gn) h = ((bn - rn) / d + 2) / 6;
    else h = ((rn - gn) / d + 4) / 6;
    return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
    if (s <= 0.0001) {
        const v = Math.round(l * 255);
        return [v, v, v];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const hue2rgb = (t: number) => {
        let tn = t;
        if (tn < 0) tn += 1;
        if (tn > 1) tn -= 1;
        if (tn < 1 / 6) return p + (q - p) * 6 * tn;
        if (tn < 1 / 2) return q;
        if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6;
        return p;
    };
    return [
        Math.round(hue2rgb(h + 1 / 3) * 255),
        Math.round(hue2rgb(h) * 255),
        Math.round(hue2rgb(h - 1 / 3) * 255),
    ];
}

/** A bounded, one-shot monochromatic adaptive palette. No image sampling runs during playback or scrolling. */
export function paletteFromPixels(pixels: Uint8ClampedArray, dark = true) {
    const bins = new Map<number, { count: number; score: number; sum: number[] }>();
    let fallbackSum = [0, 0, 0];
    let fallbackCount = 0;
    for (let i = 0; i < Math.min(pixels.length, 64 * 64 * 4); i += 4) {
        if (pixels[i + 3] < 128) continue;
        const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
        fallbackSum[0] += r; fallbackSum[1] += g; fallbackSum[2] += b; fallbackCount++;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        if (max < 22 || min > 238) continue;
        const chroma = max - min;
        if (chroma < 14) continue;
        const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
        const bin = bins.get(key) || { count: 0, score: 0, sum: [0, 0, 0] };
        const satBoost = 1 + (chroma / 255) * 1.4;
        bin.count++;
        bin.score += satBoost;
        bin.sum[0] += r; bin.sum[1] += g; bin.sum[2] += b;
        bins.set(key, bin);
    }
    const sortedBins = [...bins.values()].sort((a, b) => b.score - a.score);
    const dominant = sortedBins[0];
    const baseRgb = dominant
        ? dominant.sum.map(v => v / dominant.count)
        : (fallbackCount > 0 ? fallbackSum.map(v => v / fallbackCount) : [76, 98, 114]);

    const [h, s, l] = rgbToHsl(baseRgb[0], baseRgb[1], baseRgb[2]);

    // Extract up to 5 hue-diverse symbiote colors from the cover artwork so each fluid mass
    // carries a genuinely distinct hue sampled from the cover (calibrated for a deep, very opaque aura).
    const pickedHsl: [number, number, number][] = [];
    const hueDist = (a: number, b: number) => {
        const d = Math.abs(a - b);
        return Math.min(d, 1 - d);
    };
    for (const bin of sortedBins) {
        if (pickedHsl.length >= 5) break;
        const avgR = bin.sum[0] / bin.count;
        const avgG = bin.sum[1] / bin.count;
        const avgB = bin.sum[2] / bin.count;
        const [bh, bs, bl] = rgbToHsl(avgR, avgG, avgB);
        if (bs < 0.09) continue;
        const minGap = pickedHsl.length < 3 ? 0.085 : 0.055;
        if (pickedHsl.every(([ph]) => hueDist(ph, bh) >= minGap)) {
            pickedHsl.push([bh, bs, bl]);
        }
    }
    // Fill any remaining slots with harmonious tonal variations of the cover's actual palette
    const fallbackOffsets = [0, 0.09, -0.11, 0.22, -0.24];
    let offsetIdx = 0;
    while (pickedHsl.length < 5) {
        const shift = fallbackOffsets[offsetIdx++ % fallbackOffsets.length];
        const nh = (h + shift + 1) % 1;
        const ns = Math.min(0.74, Math.max(0.22, s * (0.78 + offsetIdx * 0.08)));
        const nl = Math.min(0.46, Math.max(0.18, l * 0.62 + 0.12));
        pickedHsl.push([nh, ns, nl]);
    }
    const symbioteColors = pickedHsl.map(([sh, ss, sl], idx) => {
        const tunedS = Math.min(0.76, Math.max(0.26, ss * 0.96));
        const tunedL = idx === 0
            ? Math.min(0.36, Math.max(0.18, sl * 0.56 + 0.11))
            : Math.min(0.42, Math.max(0.20, sl * 0.62 + 0.12));
        return hex(hslToRgb(sh, tunedS, tunedL));
    });

    // Perceptual monochromatic scale: deep rich cover wash + harmonious mid-tone + luminous readable lyrics tint
    const monoSat = s < 0.08 ? 0.06 : Math.min(0.58, Math.max(0.24, s * 0.78));
    const surfaceRgb = dark
        ? hslToRgb(h, Math.min(0.48, monoSat * 0.92), Math.min(0.18, Math.max(0.10, l * 0.24 + 0.06)))
        : hslToRgb(h, Math.min(0.22, monoSat * 0.5), 0.94);
    const secondaryRgb = dark
        ? hslToRgb(h, Math.min(0.54, monoSat), Math.min(0.29, Math.max(0.17, l * 0.34 + 0.11)))
        : hslToRgb(h, Math.min(0.32, monoSat * 0.65), 0.86);
    const accentRgb = dark
        ? hslToRgb(h, Math.min(0.68, monoSat * 1.15), 0.76)
        : hslToRgb(h, Math.min(0.62, monoSat), 0.34);
    const lyricActiveRgb = dark
        ? hslToRgb(h, Math.min(0.28, monoSat * 0.45), 0.97)
        : hslToRgb(h, Math.min(0.30, monoSat * 0.45), 0.14);
    const lyricSecondaryRgb = dark
        ? hslToRgb(h, Math.min(0.26, monoSat * 0.48), 0.78)
        : hslToRgb(h, Math.min(0.24, monoSat * 0.4), 0.38);

    return {
        accentColor: hex(accentRgb),
        secondaryColor: hex(secondaryRgb),
        surfaceColor: hex(surfaceRgb),
        lyricActiveColor: hex(lyricActiveRgb),
        lyricSecondaryColor: hex(lyricSecondaryRgb),
        symbioteColors,
        useThreeColors: true,
    };
}

export async function paletteFromImage(src: string, dark = true) {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.decoding = 'async';
    let timer: ReturnType<typeof setTimeout>;
    await new Promise<void>((resolve, reject) => {
        timer = setTimeout(() => { image.src = ''; reject(Error('La imagen tardó demasiado.')); }, 8000);
        image.onload = () => { clearTimeout(timer); resolve(); };
        image.onerror = () => { clearTimeout(timer); reject(Error('No se pudo leer el color de esta imagen.')); };
        image.src = src;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw Error('La lectura de color no está disponible.');
    context.drawImage(image, 0, 0, 64, 64);
    const pixels = context.getImageData(0, 0, 64, 64).data;
    const palette = paletteFromPixels(pixels, dark);
    let sumX = 0, sumY = 0, weight = 0;
    for (let i = 0; i < pixels.length; i += 16) {
        const spread = Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) - Math.min(pixels[i], pixels[i + 1], pixels[i + 2]);
        sumX += ((i / 4) % 64) * spread;
        sumY += Math.floor(i / 256) * spread;
        weight += spread;
    }
    const backdrop = document.createElement('canvas');
    backdrop.width = 128;
    backdrop.height = 128;
    const paint = backdrop.getContext('2d');
    if (paint) {
        paint.filter = 'blur(14px)';
        paint.drawImage(image, -20, -20, 168, 168);
    }
    return {
        ...palette,
        backdrop: paint ? backdrop.toDataURL('image/webp', 0.72) : undefined,
        position: (weight ? Math.round(sumX / weight / 64 * 100) : 50) + '% ' + (weight ? Math.round(sumY / weight / 64 * 100) : 50) + '%',
    };
}
