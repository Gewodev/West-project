import { useEffect } from 'react';
import WestLogo from './ui/WestLogo';

export default function OAuthCallback() {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const destination = new URL('/', window.location.href);
      window.location.replace(destination);
    }, 650);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <main
      role="status"
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        background: 'var(--bg-base, #09090c)',
        color: 'var(--text-primary, #f4f4f6)',
        fontFamily: 'var(--font-primary, system-ui, sans-serif)',
      }}
    >
      <div
        style={{
          maxWidth: 420,
          width: '100%',
          padding: '28px 26px',
          borderRadius: 18,
          background: 'var(--bg-surface, #111116)',
          border: '1px solid var(--border-subtle, rgba(255,255,255,0.09))',
          boxShadow: '0 24px 60px rgba(0,0,0,0.4)',
          display: 'grid',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <WestLogo size={28} />
          <strong style={{ fontSize: 13, letterSpacing: '0.1em', textTransform: 'uppercase' }}>West</strong>
        </div>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 650, letterSpacing: '-0.02em' }}>
          Conexión completada
        </h1>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary, #a1a1ad)', lineHeight: 1.55 }}>
          Volviendo automáticamente a tu espacio de estudio…
        </p>
      </div>
    </main>
  );
}
