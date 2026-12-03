import { useEffect } from 'react';

export default function OAuthCallback() {
  useEffect(() => {
    const destination = new URL('/', window.location.href);
    window.location.replace(destination);
  }, []);
  return <p role="status">Volviendo a West…</p>;
}
