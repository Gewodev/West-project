import type { ReactNode } from 'react';

export function HomeHeader({ editing, children }: { editing: boolean; children: ReactNode }) {
  if (!editing) {
    return (
      <header className="wh-top wh-top-minimal">
        <div className="wh-top-actions">{children}</div>
      </header>
    );
  }
  return (
    <header className="wh-top" data-editing="">
      <div className="wh-top-text">
        <h1>Personaliza Inicio</h1>
        <p>Arrastra para mover y tira de la esquina para cambiar el tamaño.</p>
      </div>
      <div className="wh-top-actions">{children}</div>
    </header>
  );
}
