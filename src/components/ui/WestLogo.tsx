import React from 'react';
import logoDark from '../../assets/marca/west-logo-dark.png';
import logoLight from '../../assets/marca/west-logo-light.png';
import logoMonoWhite from '../../assets/marca/west-logo-mono-white.png';
import logoMonoDark from '../../assets/marca/west-logo-mono-dark.png';

interface WestLogoProps {
  size?: number;
  variant?: 'chromatic' | 'mono';
  badge?: boolean;
  className?: string;
  alt?: string;
}

export default function WestLogo({
  size = 20,
  variant = 'chromatic',
  badge = false,
  className = '',
  alt = 'West',
}: WestLogoProps) {
  const darkSrc = variant === 'mono' ? logoMonoWhite : logoDark;
  const lightSrc = variant === 'mono' ? logoMonoDark : logoLight;

  return (
    <span
      className={`west-logo-wrap ${badge ? 'has-badge' : ''} ${className}`.trim()}
      style={{ '--west-logo-size': `${size}px` } as React.CSSProperties}
      aria-label={alt}
    >
      <img
        src={darkSrc}
        alt={alt}
        className="west-logo-img is-dark"
        draggable={false}
      />
      <img
        src={lightSrc}
        alt={alt}
        className="west-logo-img is-light"
        draggable={false}
      />
    </span>
  );
}
