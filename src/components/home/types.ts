import type { ComponentType } from 'react';
import type { BentoWidgetId } from '../../lib/homeWidgets';

/**
 * A home widget. It gets only its size in grid units and reads its own data, so a change in one
 * widget's data never renders the others. The cell around it is a CSS size container called
 * `widget`: lay out with `@container widget (...)`, and use `w`/`h` only to decide what to show.
 */
export interface WidgetProps {
  w: number;
  h: number;
}
export type WidgetFamily = Partial<Record<BentoWidgetId, ComponentType<WidgetProps>>>;
