import React from 'react';
import ExcalidrawBoard from './ExcalidrawBoard';

export type LienzoMode = 'mapas' | 'excalidraw' | 'pizarra';

export default function Lienzo(_props: {
  initialMode?: LienzoMode;
  onModeChange?: (mode: LienzoMode) => void;
}) {
  return (
    <div style={{ width: '100%', height: '100%', minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      <ExcalidrawBoard />
    </div>
  );
}
