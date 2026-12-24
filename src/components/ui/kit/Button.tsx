import { forwardRef, type ButtonHTMLAttributes, type CSSProperties } from 'react';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'plain' | 'primary' | 'tinted' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  /** Colour of the primary and tinted variants. Defaults to the accent. */
  tone?: string;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'plain', size = 'md', tone, className = '', style, type = 'button', ...props }, ref,
) {
  return <button ref={ref} type={type} className={`unstyled-btn w-btn ${className}`} data-variant={variant} data-size={size}
    style={tone ? { '--tone': tone, ...style } as CSSProperties : style} {...props} />;
});

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Says what the button does. Used as accessible name and tooltip. */
  label: string;
  variant?: 'plain' | 'primary' | 'ink' | 'ghost';
  size?: number;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, variant = 'plain', size, className = '', style, type = 'button', ...props }, ref,
) {
  return <button ref={ref} type={type} aria-label={label} title={label} className={`unstyled-btn w-icon-btn ${className}`}
    data-variant={variant} style={size ? { '--size': `${size}px`, ...style } as CSSProperties : style} {...props} />;
});
