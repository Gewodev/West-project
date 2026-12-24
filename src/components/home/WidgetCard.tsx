import type { CSSProperties, ReactNode } from 'react';
import { Card } from '../ui/kit';
import type { IconButtonProps } from '../ui/kit/Button';

export interface WidgetCardProps {
  /** Accessible name of the region. Shown as the title unless `plain`. */
  title: string;
  /** Short fact next to the title, such as "3 hoy". */
  aside?: ReactNode;
  /** Round button in the cut corner. */
  action?: IconButtonProps;
  /** Makes the whole card a button. Controls inside need the class `wh-above`. */
  onOpen?: () => void;
  openLabel?: string;
  /** Fills the card with a colour (the live class, the pinned event). Text turns readable on it. */
  fill?: string;
  /** No header: the content uses the whole card. */
  plain?: boolean;
  /** No inner padding, for artwork. */
  flush?: boolean;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

export function WidgetCard({ title, aside, action, onOpen, openLabel, fill, plain, flush, className = '', style, children }: WidgetCardProps) {
  return (
    <Card
      action={action}
      aria-label={title}
      className={`wh-card ${className}`}
      data-fill={fill ? '' : undefined}
      data-flush={flush ? '' : undefined}
      data-open={onOpen ? '' : undefined}
      style={fill ? { ...style, '--fill': fill } as CSSProperties : style}
    >
      {onOpen && <button type="button" className="unstyled-btn wh-open" aria-label={openLabel ?? `Abrir ${title.toLowerCase()}`} onClick={onOpen} />}
      {!plain && (
        <header className="wh-head">
          <h3>{title}</h3>
          {aside != null && <span className="wh-aside">{aside}</span>}
        </header>
      )}
      <div className="wh-body">{children}</div>
    </Card>
  );
}

/** What a widget shows when it has no data: one line and, if it helps, one button. */
export function WidgetEmpty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="wh-empty">
      <p>{children}</p>
      {action}
    </div>
  );
}
