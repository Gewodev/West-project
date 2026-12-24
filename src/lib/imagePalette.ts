const hex = (rgb: number[]) => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

type Lab = [number, number, number];

const toLinear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toSrgb = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055);

/** OKLab: equal steps look equally different, so colours can be compared and lightened without changing hue. */
function rgbToLab(r: number, g: number, b: number): Lab {
    const lr = toLinear(r), lg = toLinear(g), lb = toLinear(b);
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
}

function labToLinear([L, a, b]: Lab): number[] {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
}

/** The same hue at another lightness, with only as much colour as the screen can show. */
function tone([, a, b]: Lab, lightness: number, chroma: number): string {
    const own = Math.hypot(a, b);
    let scale = own > 0.001 ? chroma / own : 0;
    let linear = labToLinear([lightness, a * scale, b * scale]);
    for (let step = 0; step < 14 && linear.some(v => v < -0.002 || v > 1.002); step++) {
        scale *= 0.88;
        linear = labToLinear([lightness, a * scale, b * scale]);
    }
    return hex(linear.map(toSrgb));
}

type CoverColor = { lab: Lab; share: number; chroma: number };

const apart = (x: Lab, y: Lab) => Math.hypot((x[0] - y[0]) * 0.8, x[1] - y[1], x[2] - y[2]);

/** The colours that are really in the picture, with how much of it each one fills. */
function coverColors(pixels: Uint8ClampedArray): CoverColor[] {
    const points: Lab[] = [];
    for (let i = 0; i < Math.min(pixels.length, 64 * 64 * 4); i += 4) {
        if (pixels[i + 3] >= 128) points.push(rgbToLab(pixels[i], pixels[i + 1], pixels[i + 2]));
    }
    if (!points.length) return [];
    // Farthest-first start: a small vivid detail gets its own group instead of tinting a big one.
    const centers: Lab[] = [points[points.length >> 1]];
    const nearest = points.map(point => apart(point, centers[0]));
    while (centers.length < 10) {
        let far = 0;
        for (let i = 1; i < points.length; i++) if (nearest[i] > nearest[far]) far = i;
        if (nearest[far] < 0.05) break;
        centers.push(points[far]);
        for (let i = 0; i < points.length; i++) nearest[i] = Math.min(nearest[i], apart(points[i], points[far]));
    }
    let groups: Array<{ sum: Lab; count: number }> = [];
    for (let round = 0; round < 7; round++) {
        groups = centers.map(() => ({ sum: [0, 0, 0], count: 0 }));
        for (const point of points) {
            let best = 0;
            for (let c = 1; c < centers.length; c++) if (apart(point, centers[c]) < apart(point, centers[best])) best = c;
            const group = groups[best];
            group.sum[0] += point[0]; group.sum[1] += point[1]; group.sum[2] += point[2]; group.count++;
        }
        groups.forEach((group, c) => { if (group.count) centers[c] = group.sum.map(v => v / group.count) as Lab; });
    }
    const colors: CoverColor[] = [];
    groups
        .map((group, c) => ({ lab: centers[c], share: group.count / points.length, chroma: Math.hypot(centers[c][1], centers[c][2]) }))
        .filter(color => color.share >= 0.012)
        .sort((x, y) => y.share - x.share)
        .forEach(color => {
            const twin = colors.find(other => apart(other.lab, color.lab) < 0.055);
            if (twin) twin.share += color.share;
            else colors.push(color);
        });
    return colors;
}

/**
 * A palette made only of colours that are in the picture. Hues are never
 * invented: a grey cover gives greys, and when there are few colours the
 * remaining places are lighter or darker versions of them.
 */
export function paletteFromPixels(pixels: Uint8ClampedArray, dark = true) {
    const colors = coverColors(pixels);
    if (!colors.length) colors.push({ lab: rgbToLab(76, 98, 114), share: 1, chroma: 0.03 });
    // What someone would call "the colour of this cover": large areas count, vivid ones count more.
    const weight = (color: CoverColor) => Math.sqrt(color.share) * (0.12 + Math.min(color.chroma, 0.22) * 6) * (color.lab[0] < 0.14 || color.lab[0] > 0.97 ? 0.35 : 1);
    const ranked = [...colors].sort((x, y) => weight(y) - weight(x));
    const main = ranked[0];
    const chroma = main.chroma;

    const symbioteColors: string[] = [];
    const keep = (color: CoverColor, lift = 0) => symbioteColors.push(
        dark ? tone(color.lab, Math.min(0.68, Math.max(0.3, color.lab[0] * 0.86)) + lift, Math.min(0.2, color.chroma)) : tone(color.lab, color.lab[0], color.chroma)
    );
    for (const color of ranked.slice(0, 5)) keep(color);
    for (let i = 0; symbioteColors.length < 5; i++) keep(ranked[i % ranked.length], i < ranked.length ? -0.09 : 0.09);

    return {
        accentColor: dark ? tone(main.lab, 0.8, Math.min(chroma, 0.13)) : tone(main.lab, 0.46, Math.min(chroma, 0.15)),
        secondaryColor: dark ? tone(main.lab, 0.36, Math.min(chroma, 0.09)) : tone(main.lab, 0.9, Math.min(chroma, 0.04)),
        surfaceColor: dark ? tone(main.lab, 0.24, Math.min(chroma, 0.055)) : tone(main.lab, 0.96, Math.min(chroma, 0.015)),
        lyricActiveColor: dark ? tone(main.lab, 0.985, Math.min(chroma, 0.008)) : tone(main.lab, 0.26, Math.min(chroma, 0.04)),
        lyricSecondaryColor: dark ? tone(main.lab, 0.84, Math.min(chroma, 0.03)) : tone(main.lab, 0.48, Math.min(chroma, 0.04)),
        symbioteColors,
        useThreeColors: true,
    };
}

const luminance = (r: number, g: number, b: number) => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);

/**
 * How dark the veil over a picture must be for white text to read well on its
 * brightest areas (contrast 4.5 or more), and no darker than that.
 */
export function readableVeil(pixels: Uint8ClampedArray, veil: [number, number, number] = [8, 9, 12]): number {
    const bright: Array<{ r: number; g: number; b: number; light: number }> = [];
    for (let i = 0; i < pixels.length; i += 4) bright.push({ r: pixels[i], g: pixels[i + 1], b: pixels[i + 2], light: luminance(pixels[i], pixels[i + 1], pixels[i + 2]) });
    if (!bright.length) return 0.5;
    bright.sort((x, y) => x.light - y.light);
    const { r, g, b } = bright[Math.floor(bright.length * 0.95)];
    for (let alpha = 0.18; alpha < 0.8; alpha += 0.02) {
        const mix = (value: number, dark: number) => value * (1 - alpha) + dark * alpha;
        if (1.05 / (luminance(mix(r, veil[0]), mix(g, veil[1]), mix(b, veil[2])) + 0.05) >= 6) return Number(alpha.toFixed(2));
    }
    return 0.8;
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
    return paletteFromPixels(pixels, dark);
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
