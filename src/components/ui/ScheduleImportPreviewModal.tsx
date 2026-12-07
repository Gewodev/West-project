import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, CalendarPlus, Check, Sparkles, X } from 'lucide-react';
import {
  DAY_LABELS_FULL,
  type ParsedScheduleImportResult,
} from '../../lib/scheduleProfiles';

type ParsedSuccess = Extract<ParsedScheduleImportResult, { ok: true }>;

export default function ScheduleImportPreviewModal({
  parsed,
  fallbackName,
  onCancel,
  onConfirm,
}: {
  parsed: ParsedSuccess;
  fallbackName?: string;
  onCancel: () => void;
  onConfirm: (createMissingCourses: boolean) => void;
}) {
  const [createCourses, setCreateCourses] = useState(true);
  const missingCourses = parsed.detectedCourses.filter(c => !c.matchedCourseId);
  const matchedCourses = parsed.detectedCourses.filter(c => Boolean(c.matchedCourseId));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9900,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'rgba(6, 8, 12, 0.56)',
        backdropFilter: 'blur(6px)',
      }}
      onClick={onCancel}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Vista previa del horario detectado"
        className="bento-card"
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(520px, calc(100vw - 32px))',
          maxHeight: 'min(86vh, calc(100dvh - 36px))',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: 0,
          borderRadius: 14,
          border: '1px solid var(--line-strong)',
          background: 'var(--canvas)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.44)',
        }}
      >
        <header
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                background: 'color-mix(in srgb, var(--accent) 14%, var(--surface-1))',
                color: 'var(--accent)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Sparkles size={15} />
            </span>
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 650, color: 'var(--ink)' }}>
                Horario detectado
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {parsed.name || fallbackName || 'Horario semanal'} · {parsed.blocks.length} bloques encontrados
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar vista previa"
            onClick={onCancel}
            style={{
              width: 28,
              height: 28,
              borderRadius: 7,
              border: '1px solid var(--line)',
              background: 'transparent',
              color: 'var(--ink-3)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={14} />
          </button>
        </header>

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 20px', display: 'grid', gap: 14 }}>
          {parsed.detectedCourses.length > 0 && (
            <div style={{ display: 'grid', gap: 8, padding: '12px 14px', borderRadius: 10, border: '1px solid var(--line)', background: 'var(--surface-1)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 620, color: 'var(--ink-2)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <BookOpen size={13} /> Cursos reconocidos ({parsed.detectedCourses.length})
                </span>
                {matchedCourses.length > 0 && (
                  <span style={{ color: '#10B981', fontWeight: 600 }}>
                    {matchedCourses.length} vinculado{matchedCourses.length === 1 ? '' : 's'}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {parsed.detectedCourses.map(course => (
                  <span
                    key={course.name}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '4px 9px',
                      borderRadius: 999,
                      border: `1px solid ${course.matchedCourseId ? 'rgba(16,185,129,0.34)' : 'var(--line)'}`,
                      background: course.matchedCourseId ? 'rgba(16,185,129,0.1)' : 'var(--canvas)',
                      fontSize: 11.5,
                      color: 'var(--ink)',
                    }}
                  >
                    <i style={{ width: 8, height: 8, borderRadius: '50%', background: course.color, display: 'inline-block' }} />
                    <span>{course.name}</span>
                    {!course.matchedCourseId && (
                      <small style={{ color: 'var(--ink-3)', fontSize: 10 }}>Nuevo</small>
                    )}
                  </span>
                ))}
              </div>
              {missingCourses.length > 0 && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, fontSize: 12, color: 'var(--ink)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={createCourses}
                    onChange={e => setCreateCourses(e.target.checked)}
                    style={{ width: 15, height: 15, accentColor: 'var(--accent)', margin: 0 }}
                  />
                  <span>
                    Crear {missingCourses.length} {missingCourses.length === 1 ? 'curso nuevo' : 'cursos nuevos'} en Cursos y vincularlos
                  </span>
                </label>
              )}
            </div>
          )}

          <div style={{ display: 'grid', gap: 6 }}>
            <div style={{ fontSize: 11.5, fontWeight: 620, color: 'var(--ink-2)' }}>
              Bloques detectados ({parsed.blocks.length})
            </div>
            <div style={{ display: 'grid', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
              {parsed.blocks.slice(0, 14).map((b, i) => (
                <div
                  key={`${b.day}-${b.startTime}-${i}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '8px 11px',
                    borderRadius: 8,
                    border: '1px solid var(--line-soft)',
                    borderLeft: `3px solid ${b.color}`,
                    background: 'var(--surface-1)',
                    fontSize: 12,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {b.title}
                    </div>
                    {(b.room || b.teacher) && (
                      <div style={{ fontSize: 11, color: 'var(--ink-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {[b.room, b.teacher].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0, fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--ink-2)' }}>
                    <div>{DAY_LABELS_FULL[b.day]}</div>
                    <div>{b.startTime}–{b.endTime}</div>
                  </div>
                </div>
              ))}
              {parsed.blocks.length > 14 && (
                <p style={{ margin: 0, fontSize: 11.5, color: 'var(--ink-3)' }}>
                  … y {parsed.blocks.length - 14} bloques más listos para importar.
                </p>
              )}
            </div>
          </div>
        </div>

        <footer
          style={{
            padding: '13px 20px',
            borderTop: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 8,
          }}
        >
          <button type="button" className="btn-secondary" onClick={onCancel} style={{ height: 34, padding: '0 14px', fontSize: 12.5 }}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={() => onConfirm(createCourses)}
            style={{ height: 34, padding: '0 16px', fontSize: 12.5, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Check size={14} /> Aplicar horario
          </button>
        </footer>
      </section>
    </div>,
    document.body
  );
}
