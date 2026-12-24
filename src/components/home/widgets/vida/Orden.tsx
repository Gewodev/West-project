import { lazy, memo, Suspense, useState } from 'react';
import { Mic } from 'lucide-react';
import type { WidgetProps } from '../../types';
import { WidgetCard } from '../../WidgetCard';

const VoiceActionAgentModal = lazy(() => import('../../../ui/VoiceActionAgentModal'));

export const Orden = memo(function Orden({ h }: WidgetProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <WidgetCard title="Orden rápida" className="wv-order" onOpen={() => setOpen(true)} openLabel="Dar una orden rápida">
        <p className="wv-field"><span>«Examen de Física el viernes a las 9»</span><i><Mic size={16} /></i></p>
        {h >= 3 && <p className="wh-note">Crea tareas, eventos o tarjetas, o empieza a estudiar.</p>}
      </WidgetCard>
      {open && <Suspense fallback={null}><VoiceActionAgentModal onClose={() => setOpen(false)} mode="quick_order" /></Suspense>}
    </>
  );
});
