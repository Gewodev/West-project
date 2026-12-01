import { useEffect, useRef, type CSSProperties } from 'react';

export default function SymbioteAuraBackground({ coverUrl, colors, surfaceColor, isPlaying, visible }: {
  coverUrl?: string;
  colors?: string[];
  surfaceColor?: string;
  isPlaying: boolean;
  visible: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const { width, height } = canvas;
    context.clearRect(0, 0, width, height);
    if (!coverUrl) return;

    const image = new Image();
    image.decoding = 'async';
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight) return;
      const overscan = 26;
      const scale = Math.max((width + overscan * 2) / image.naturalWidth, (height + overscan * 2) / image.naturalHeight);
      const imageWidth = image.naturalWidth * scale;
      const imageHeight = image.naturalHeight * scale;
      context.filter = 'blur(12px)';
      context.drawImage(image, (width - imageWidth) / 2, (height - imageHeight) / 2, imageWidth, imageHeight);
    };
    image.src = coverUrl;
    return () => { image.onload = null; };
  }, [coverUrl]);

  return <div
    className="symbiote-aura-stage"
    data-moving={visible && isPlaying}
    aria-hidden="true"
    style={{
      '--aura-primary': colors?.[0] || '#262d42',
      '--aura-secondary': colors?.[1] || '#263638',
      '--aura-surface': surfaceColor || '#101116',
    } as CSSProperties}
  >
    <canvas ref={canvasRef} width={128} height={80} className="symbiote-aura-canvas"/>
    <div className="symbiote-aura-veil"/>
  </div>;
}
