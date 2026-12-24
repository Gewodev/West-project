import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { IconButton, type IconButtonProps } from './Button';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  /** Round button that sits in the cut corner. Without it the card has four equal corners. */
  action?: IconButtonProps;
  children: ReactNode;
}

export const Card = forwardRef<HTMLElement, CardProps>(function Card({ action, className = '', children, ...props }, ref) {
  return (
    <section ref={ref} className={`w-card ${className}`} data-cut={action ? '' : undefined} {...props}>
      <span className="w-card-surface" aria-hidden="true" />
      {children}
      {action && <IconButton {...action} className={`w-card-action ${action.className ?? ''}`} />}
    </section>
  );
});
