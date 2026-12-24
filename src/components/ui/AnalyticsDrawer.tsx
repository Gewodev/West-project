import { memo, useCallback, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StatSession, StatTask } from '../../lib/studyAnalytics';
import { sameTaskPresentation } from '../../lib/viewSnapshots';
import { Dashboard } from '../analytics/Dashboard';

interface AnalyticsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  studySessions: StatSession[];
  tasks: StatTask[];
  settings?: unknown;
}

/** Opens the statistics over the whole Estudio view, inside it, so the sidebar and the title bar stay in place. */
const AnalyticsDrawer = memo(function AnalyticsDrawer({ isOpen, onClose, studySessions, tasks }: AnalyticsDrawerProps) {
  const [host, setHost] = useState<Element | null>(null);
  const place = useCallback((node: HTMLSpanElement | null) => { if (node) setHost(node.closest('[data-apheka-view]') ?? document.body); }, []);
  return (
    <>
      <span ref={place} hidden />
      {isOpen && host && createPortal(<Dashboard sessions={studySessions} tasks={tasks} onClose={onClose} />, host)}
    </>
  );
}, (previous, next) => {
  if (previous.isOpen !== next.isOpen) return false;
  if (!next.isOpen) return true;
  // The study time of the linked task grows every second. It is read again when this opens.
  return previous.onClose === next.onClose && previous.studySessions === next.studySessions && sameTaskPresentation(previous.tasks, next.tasks);
});

export default AnalyticsDrawer;
