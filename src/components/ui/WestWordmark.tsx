import React from 'react';
import isologoDark from '../../assets/marca/west-isologo-dark.png';
import isologoLight from '../../assets/marca/west-isologo-light.png';

interface WestWordmarkProps {
  height?: number;
  className?: string;
  alt?: string;
}

export default function WestWordmark({
  height = 22,
  className = '',
  alt = 'West',
}: WestWordmarkProps) {
  return (
    <span
      className={`west-isologo-wrap ${className}`.trim()}
      style={{ '--west-iso-h': `${height}px` } as React.CSSProperties}
      aria-label={alt}
    >
      <img
        src={isologoDark}
        alt={alt}
        className="west-isologo-img is-dark"
        draggable={false}
      />
      <img
        src={isologoLight}
        alt={alt}
        className="west-isologo-img is-light"
        draggable={false}
      />
    </span>
  );
}
