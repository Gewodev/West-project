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
        const ns = Math.min(0.84, Math.max(0.32, s * (0.86 + offsetIdx * 0.08)));
        const nl = Math.min(0.52, Math.max(0.24, l * 0.68 + 0.16));
        pickedHsl.push([nh, ns, nl]);
    }
    const symbioteColors = pickedHsl.map(([sh, ss, sl], idx) => {
        const tunedS = Math.min(0.92, Math.max(0.38, ss * 1.18));
        const tunedL = idx === 0
            ? Math.min(0.46, Math.max(0.24, sl * 0.66 + 0.16))
            : Math.min(0.56, Math.max(0.28, sl * 0.74 + 0.18));
        return hex(hslToRgb(sh, tunedS, tunedL));
    });

    // Perceptual monochromatic scale: luminous cover-derived wash + rich mid-tone + high-contrast lyrics ink
    const monoSat = s < 0.08 ? 0.08 : Math.min(0.68, Math.max(0.28, s * 0.88));
    const surfaceRgb = dark
        ? hslToRgb(h, Math.min(0.58, monoSat), Math.min(0.22, Math.max(0.12, l * 0.28 + 0.08)))
        : hslToRgb(h, Math.min(0.22, monoSat * 0.5), 0.94);
    const secondaryRgb = dark
        ? hslToRgb(h, Math.min(0.64, monoSat * 1.08), Math.min(0.34, Math.max(0.20, l * 0.38 + 0.14)))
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

function computeActiveCrop(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    forceLetterboxCrop: boolean
): { sy: number; sh: number } {
    const maxScan = Math.floor(height * 0.26);
    const minCrop = forceLetterboxCrop ? Math.floor(height * 0.15) : 0;
    let top = 0;
    for (let y = 0; y < maxScan; y++) {
        let lumaSum = 0;
        const rowOff = y * width * 4;
        for (let x = 0; x < width; x++) {
            const idx = rowOff + x * 4;
            lumaSum += 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        }
        if (lumaSum / width < 20) top = y + 1;
        else break;
    }
    let bottom = 0;
    for (let y = height - 1; y >= height - maxScan; y--) {
        let lumaSum = 0;
        const rowOff = y * width * 4;
        for (let x = 0; x < width; x++) {
            const idx = rowOff + x * 4;
            lumaSum += 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        }
        if (lumaSum / width < 20) bottom = height - y;
        else break;
    }
    const sy = Math.max(minCrop, top);
    const bottomPad = Math.max(minCrop, bottom);
    const sh = Math.max(Math.floor(height * 0.36), height - sy - bottomPad);
    return { sy, sh };
}

function isVibrantPalette(colors: string[]): boolean {
    let vivid = 0;
    for (const c of colors) {
        const m = c.match(/^#([0-9a-f]{6})$/i);
        if (!m) continue;
        const n = parseInt(m[1], 16);
        const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
        if (Math.max(r, g, b) - Math.min(r, g, b) >= 24 && Math.max(r, g, b) >= 42) vivid++;
    }
    return vivid >= 2;
}

const videoSceneThemeCache = new Map<string, VideoSceneTheme>();

export interface VideoSceneTheme {
    palettes: string[][];
    letterboxScale: number;
    surfaceColor: string;
    secondaryColor: string;
    accentColor: string;
    lyricActiveColor: string;
    lyricSecondaryColor: string;
}

export function measureLetterboxFraction(data: Uint8ClampedArray, width: number, height: number): number {
    const maxScan = Math.floor(height * 0.32);
    let topRows = 0;
    for (let y = 0; y < maxScan; y++) {
        let lumaSum = 0;
        let spreadSum = 0;
        const rowOff = y * width * 4;
        for (let x = 0; x < width; x++) {
            const idx = rowOff + x * 4;
            const r = data[idx], g = data[idx + 1], b = data[idx + 2];
            lumaSum += 0.299 * r + 0.587 * g + 0.114 * b;
            spreadSum += Math.max(r, g, b) - Math.min(r, g, b);
        }
        if (lumaSum / width < 18 && spreadSum / width < 22) topRows = y + 1;
        else break;
    }
    let bottomRows = 0;
    for (let y = height - 1; y >= height - maxScan; y--) {
        let lumaSum = 0;
        let spreadSum = 0;
        const rowOff = y * width * 4;
        for (let x = 0; x < width; x++) {
            const idx = rowOff + x * 4;
            const r = data[idx], g = data[idx + 1], b = data[idx + 2];
            lumaSum += 0.299 * r + 0.587 * g + 0.114 * b;
            spreadSum += Math.max(r, g, b) - Math.min(r, g, b);
        }
        if (lumaSum / width < 18 && spreadSum / width < 22) bottomRows = height - y;
        else break;
    }
    const top = topRows / height;
    const bottom = bottomRows / height;
    // Real letterboxing is approximately symmetric. A dark sky or floor alone
    // should not cause the player to zoom in and crop the artist.
    if (Math.min(top, bottom) < 0.03 || Math.abs(top - bottom) > 0.095) return 0;
    return Math.min(0.28, Math.max(top, bottom));
}

/** Extracts true letterbox scale and video-coherent palettes from YouTube keyframes. */
function measure43Bar16x9(data: Uint8ClampedArray, w: number, h: number): number {
    if (w <= 0 || h <= 0) return 0;
    const isDarkRow = (y: number): boolean => {
        let sum = 0;
        let maxLum = 0;
        for (let x = 0; x < w; x++) {
            const idx = (y * w + x) * 4;
            const lum = 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
            sum += lum;
            if (lum > maxLum) maxLum = lum;
        }
        return sum / w < 18 && maxLum < 38;
    };
    let top = 0;
    const maxScan = Math.floor(h * 0.36);
    while (top < maxScan && isDarkRow(top)) top++;
    let bottom = 0;
    while (bottom < maxScan && isDarkRow(h - 1 - bottom)) bottom++;
    const bar43 = Math.min(top, bottom) / h;
    if (bar43 <= 0.135) return 0;
    const active16x9 = (1 - 2 * bar43) / 0.75;
    return Math.max(0, (1 - active16x9) / 2);
}

export async function extractVideoSceneTheme(videoId: string, signal?: AbortSignal): Promise<VideoSceneTheme | null> {
    if (!/^[\w-]{11}$/.test(videoId)) return null;
    const hit = videoSceneThemeCache.get(videoId);
    if (hit) return hit;

    const frames = ['mqdefault.jpg', '1.jpg', '2.jpg', '3.jpg'] as const;
    type SceneSample = {
        palette: ReturnType<typeof paletteFromPixels>;
        vibrant: boolean;
        barFrac: number;
    };

    const loadScene = (name: string): Promise<SceneSample | null> => new Promise(resolve => {
        if (signal?.aborted) { resolve(null); return; }
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.referrerPolicy = 'no-referrer';
        img.decoding = 'async';
        let settled = false;
        const finish = (val: SceneSample | null) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timer);
            resolve(val);
        };
        const onAbort = () => { img.src = ''; finish(null); };
        signal?.addEventListener('abort', onAbort, { once: true });
        const timer = window.setTimeout(() => finish(null), 5000);
        img.onload = () => {
            signal?.removeEventListener('abort', onAbort);
            try {
                if (!img.naturalWidth || !img.naturalHeight) { finish(null); return; }
                const isNative16x9 = name === 'mqdefault.jpg';
                const sw = 64;
                const sh = isNative16x9 ? 36 : 48;
                const scan = document.createElement('canvas');
                scan.width = sw;
                scan.height = sh;
                const sctx = scan.getContext('2d', { willReadFrequently: true });
                if (!sctx) { finish(null); return; }
                sctx.drawImage(img, 0, 0, sw, sh);
                const full = sctx.getImageData(0, 0, sw, sh).data;
                const barFrac = isNative16x9 ? measureLetterboxFraction(full, sw, sh) : measure43Bar16x9(full, sw, sh);
                const crop = computeActiveCrop(full, sw, sh, !isNative16x9);

                const cropCanvas = document.createElement('canvas');
                cropCanvas.width = 64;
                cropCanvas.height = 64;
                const cctx = cropCanvas.getContext('2d', { willReadFrequently: true });
                if (!cctx) { finish(null); return; }
                const srcY = Math.round((crop.sy / sh) * img.naturalHeight);
                const srcH = Math.max(1, Math.round((crop.sh / sh) * img.naturalHeight));
                cctx.drawImage(img, 0, srcY, img.naturalWidth, srcH, 0, 0, 64, 64);
                const croppedPixels = cctx.getImageData(0, 0, 64, 64).data;
                const pal = paletteFromPixels(croppedPixels, true);
                finish({
                    palette: pal,
                    vibrant: isVibrantPalette(pal.symbioteColors),
                    barFrac,
                });
            } catch {
                finish(null);
            }
        };
        img.onerror = () => {
            signal?.removeEventListener('abort', onAbort);
            finish(null);
        };
        img.src = `https://i.ytimg.com/vi/${videoId}/${name}`;
    });

    const settled = await Promise.all(frames.map(loadScene));
    if (signal?.aborted) return null;
    const valid = settled.filter((s): s is SceneSample => Boolean(s));
    if (!valid.length) return null;

    const videoKeyframeBars = valid.slice(1).map((s) => s.barFrac);
    const minKeyframeBar = videoKeyframeBars.length > 0 ? Math.min(...videoKeyframeBars) : 0;
    const maxMqBar = valid[0]?.barFrac ?? 0;
    const effectiveBarFrac = minKeyframeBar >= 0.04 ? minKeyframeBar : maxMqBar;
    const letterboxScale = effectiveBarFrac >= 0.04
        ? Math.min(1.68, Math.max(1.2, (1 / Math.max(0.46, 1 - 2 * effectiveBarFrac)) * 1.04))
        : 1.06;

    const vibrantSamples = valid.filter(s => s.vibrant);
    const ordered = vibrantSamples.length ? vibrantSamples : valid;
    const palettes = ordered
        .map(s => s.palette.symbioteColors)
        .filter(cols => Array.isArray(cols) && cols.length >= 3);
    const primary = ordered[0].palette;
    const theme: VideoSceneTheme = {
        palettes: palettes.length ? palettes : [primary.symbioteColors],
        letterboxScale,
        surfaceColor: primary.surfaceColor,
        secondaryColor: primary.secondaryColor,
        accentColor: primary.accentColor,
        lyricActiveColor: primary.lyricActiveColor,
        lyricSecondaryColor: primary.lyricSecondaryColor,
    };

    if (videoSceneThemeCache.size >= 40) {
        const oldest = videoSceneThemeCache.keys().next().value;
        if (oldest) videoSceneThemeCache.delete(oldest);
    }
    videoSceneThemeCache.set(videoId, theme);
    return theme;
}

/** Extracts letterbox-cropped vibrant palettes from a YouTube video's keyframes without CORS canvas taint. */
export async function extractVideoScenePalettes(videoId: string, signal?: AbortSignal): Promise<string[][]> {
    const theme = await extractVideoSceneTheme(videoId, signal);
    return theme?.palettes || [];
}
