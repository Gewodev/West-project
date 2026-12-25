import { useMemo } from 'react';
import { fmtClock, useAppSlice } from '../../../store/AppContext';
import { DAY_LABELS_FULL, type ScheduleBlock } from '../../../lib/scheduleProfiles';
import { endMinutes, hoursToShow, toClock, toMinutes } from '../../../lib/timeGrid';
import TimeGrid, { type GridItem, type GridSpan } from './TimeGrid';

/** One schedule as a typical week. Without callbacks it is read-only and trims empty days and hours. */
export default function ScheduleWeek({ label, blocks, selectedId, onOpen, onCreate, onChange }: {
  label: string;
  blocks: readonly ScheduleBlock[];
  selectedId?: string | null;
  onOpen?: (id: string, anchor: DOMRect) => void;
  onCreate?: (span: GridSpan, anchor: DOMRect) => void;
  onChange?: (id: string, span: GridSpan) => void;
}) {
  const { courses, settings } = useAppSlice(['courses', 'settings']);
  const editable = !!onCreate;
  const today = (new Date().getDay() + 6) % 7;

  const { columns, items, hours } = useMemo(() => {
    const last = Math.max(4, ...blocks.map(block => block.day));
    const columns = DAY_LABELS_FULL.slice(0, editable ? 7 : last + 1).map((name, day) => ({
      key: name, label: name.slice(0, 3), title: name.toLowerCase(), today: day === today,
    }));
    const colors = new Map(courses.map(course => [course.id, course.color]));
    const items: GridItem[] = blocks.map(block => {
      const start = toMinutes(block.startTime);
      return {
        id: block.id, column: block.day, start, end: endMinutes(block.endTime, start), title: block.title,
        detail: [block.room, block.teacher].filter(Boolean).join(' · ') || undefined,
        color: colors.get(block.courseId || '') || block.color, kind: 'class', movable: !!onChange, resizable: !!onChange,
      };
    });
    const [from, to] = hoursToShow(items, [7, 20], editable ? 10 : 6);
    return { columns, items, hours: (editable && items.length ? [Math.max(0, from - 1), Math.min(24, to + 1)] : [from, to]) as [number, number] };
  }, [blocks, courses, editable, onChange, today]);

  return (
    <TimeGrid label={label} columns={columns} items={items} fromHour={hours[0]} toHour={hours[1]} hourHeight={editable ? 44 : 38} fill
      formatTime={minutes => fmtClock(toClock(minutes === 1440 ? 0 : minutes), settings?.timeFormat)} showNow
      selectedId={selectedId} onOpen={onOpen} onCreate={onCreate} onChange={onChange} />
  );
}
