import { memo, useId, type Ref } from 'react';
import { GRID_ROW_HEIGHT } from '../../lib/homeCatalog';

export interface GridMetrics {
  cols: number;
  /** Column width without the gap, in px. */
  column: number;
  gap: number;
  /** Position of the first cell inside the page, in px. */
  left: number;
  top: number;
}

function Pattern({ metrics, cells }: { metrics: GridMetrics; cells?: boolean }) {
  const id = useId();
  const { cols, column, gap, left, top } = metrics;
  const width = column + gap;
  const height = GRID_ROW_HEIGHT + gap;
  const cx = gap / 2, cy = gap / 2, arm = 3.5;
  return (
    <svg width="100%" height="100%">
      <defs>
        <pattern id={id} x={left - gap} y={top - gap} width={width} height={height} patternUnits="userSpaceOnUse">
          {cells && <rect x={gap} y={gap} width={column} height={GRID_ROW_HEIGHT} rx={14} />}
          <path d={`M${cx - arm} ${cy}h${arm * 2}M${cx} ${cy - arm}v${arm * 2}`} />
        </pattern>
      </defs>
      <rect x={left - gap} y={top - gap} width={cols * width + gap} height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

/**
 * The grid behind the widgets: a cross at every corner where four cells meet.
 *
 * The light is a second copy seen through a round window. The window and its content move with opposite
 * transforms, so the pattern stays still while the light travels, and nothing is painted again.
 */
export const HomeLattice = memo(function HomeLattice({ metrics, light, inner }: { metrics: GridMetrics; light: Ref<HTMLDivElement>; inner: Ref<HTMLDivElement> }) {
  if (!metrics.column) return null;
  return (
    <div className="wh-lattice" aria-hidden="true">
      <Pattern metrics={metrics} />
      <div ref={light} className="wh-light"><div ref={inner} className="wh-light-inner"><Pattern metrics={metrics} cells /></div></div>
    </div>
  );
});
