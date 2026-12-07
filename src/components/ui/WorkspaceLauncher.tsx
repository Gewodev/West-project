import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import {
  Search,
  ArrowUpRight,
  FileText,
  CheckSquare,
  Layers,
  Plus,
  X,
  CalendarDays,
  Blocks,
  SunMoon,
  SlidersHorizontal,
  CornerDownLeft,
  Terminal,
  Music,
} from 'lucide-react';
import { useAppSlice } from '../../store/AppContext';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { parseCapture } from '../../lib/quickCapture';
import { usePluginsStore } from '../../lib/pluginsStore';
import { useCharvisEnabled } from '../../lib/charvisAvailability';
import { peekPlanner } from '../../lib/plannerStore';
import type { WorkspaceView } from '../../lib/desktopWorkspace';

const CORE_VIEWS: [WorkspaceView, string, string][] = [
  ['inicio', 'Inicio', 'Resumen del día'],
  ['notas', 'Notas', 'Apuntes y carpetas'],
  ['estudio', 'Estudio', 'Pomodoro y cronómetro'],
  ['tareas', 'Tareas', 'Pendientes y entregas'],
  ['cursos', 'Cursos', 'Asignaturas y archivos'],
  ['planificacion', 'Planificador', 'Calendario y hábitos'],
  ['musica', 'Música', 'Biblioteca y descargas'],
  ['plugins', 'Plugins', 'Explorar y agregados'],
  ['ajustes', 'Ajustes', 'Preferencias del estudio'],
];

const SLASH_COMMANDS = [
  { cmd: '/nota ', label: '/nota', hint: 'Crear un apunte nuevo', example: '/nota Resumen cálculo curso:"Cálculo"' },
  { cmd: '/tarea ', label: '/tarea', hint: 'Añadir entrega o pendiente', example: '/tarea Repasar tema 3 fecha:mañana prioridad:alta' },
  { cmd: '/diario', label: '/diario', hint: 'Abrir o crear entrada de hoy', example: '/diario' },
  { cmd: '/tema ', label: '/tema', hint: 'Cambiar tema (oscuro, claro, sistema)', example: '/tema oscuro' },
  { cmd: '/plugins', label: '/plugins', hint: 'Ir al gestor de plugins', example: '/plugins' },
  { cmd: '/ajustes', label: '/ajustes', hint: 'Abrir configuración', example: '/ajustes' },
  { cmd: '/ia', label: '/ia', hint: 'Abrir Charvis IA', example: '/ia' },
];

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase();

const stripHtml = (html: string) =>
  html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();

const matchesTokens = (tokens: string[], haystack: string): boolean => {
  if (!tokens.length) return true;
  const normalized = fold(haystack);
  return tokens.every(tok => normalized.includes(tok));
};

const bodySnippet = (plain: string, tokens: string[]): string => {
  if (!plain) return '';
  const folded = fold(plain);
  for (const tok of tokens) {
    const idx = folded.indexOf(tok);
    if (idx >= 0) {
      const start = Math.max(0, idx - 22);
      const end = Math.min(plain.length, idx + tok.length + 46);
      return (start > 0 ? '…' : '') + plain.slice(start, end).trim() + (end < plain.length ? '…' : '');
    }
  }
  return plain.slice(0, 64) + (plain.length > 64 ? '…' : '');
};

interface PaletteEntry {
  uid: string;
  section: string;
  title: string;
  sub?: string;
  badge?: string;
  colorDot?: string;
  icon: 'nav' | 'note' | 'task' | 'course' | 'plugin' | 'cmd' | 'theme' | 'event' | 'music' | 'settings';
  tabFill?: string;
  run: () => void;
}

export default function WorkspaceLauncher({
  onClose,
  onNavigate,
  onOpenNote,
  onOpenTask,
}: {
  onClose: () => void;
  onNavigate: (view: WorkspaceView, courseId?: string) => void;
  onOpenNote: (id: string) => void;
  onOpenTask: (id: string) => void;
}) {
  const a = useAppSlice([
    'notes',
    'tasks',
    'courses',
    'plannedSessions',
    'tracks',
    'playTrack',
    'addNote',
    'addTask',
    'updateSettings',
    'settings',
  ]);
  const plugins = usePluginsStore();
  const charvisEnabled = useCharvisEnabled();
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onClose);

  const trimmed = query.trim();
  const qFold = fold(trimmed);
  const tokens = useMemo(() => qFold.split(/\s+/).filter(Boolean), [qFold]);

  let capture: ReturnType<typeof parseCapture> | null = null;
  let parseError = '';
  try {
    capture = parseCapture(query);
  } catch (e) {
    parseError = (e as Error).message;
  }

  const create = (override?: 'note' | 'task' | 'journal') => {
    if (busy) return;
    try {
      const item = override
        ? parseCapture(override === 'journal' ? '/diario' : '/' + (override === 'task' ? 'tarea ' : 'nota ') + query)
        : parseCapture(query);
      const kind = item.kind;
      if (kind === 'search' || (!item.title && kind !== 'journal')) return;
      const course = item.courseName ? a.courses.find(c => fold(c.name) === fold(item.courseName!)) : null;
      if (item.courseName && !course) throw Error('No se encontró ese curso. Usa su nombre exacto.');
      setBusy(true);
      window.dispatchEvent(new Event('apheka:flush-editors'));
      if (kind === 'task') {
        flushSync(() =>
          a.addTask({
            title: item.title,
            course: course?.name || 'Sin curso',
            courseColor: course?.color || '#8998a4',
            priority: item.priority,
            urgent: false,
            important: false,
            ...(item.dueDate ? { dueDate: item.dueDate } : {}),
          })
        );
        onNavigate('tareas');
      } else {
        const now = new Date();
        const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
        const existing = kind === 'journal' ? a.notes.find(n => !n.deletedAt && (n as any).journalDate === day) : null;
        let id = existing?.id || '';
        if (!id) {
          flushSync(() => {
            id = a.addNote({
              title:
                item.title ||
                (kind === 'journal'
                  ? 'Diario · ' + now.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })
                  : 'Nueva nota'),
              content:
                kind === 'journal'
                  ? '<h2>Mi intención para hoy</h2><p><br></p><h2>Ideas y aprendizaje</h2><p><br></p><h2>Al cerrar el día</h2><p><br></p>'
                  : '',
              course: course?.name || '',
              courseColor: course?.color || '#8998a4',
              isPinned: false,
              tags: [],
              noteType: kind === 'idea' ? 'idea' : kind === 'reference' ? 'reference' : kind === 'journal' ? 'journal' : 'note',
              ...(kind === 'journal' ? { journalDate: day } : {}),
            });
          });
        }
        onOpenNote(id);
      }
      onClose();
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
    }
  };

  // Detect special non-capture slash commands (/tema, /plugins, /ajustes, /ia)
  const themeMatch = trimmed.match(/^\/tema(?:\s+(oscuro|claro|sistema|dark|light|system))?$/i);
  const directNavSlash = trimmed.match(/^\/(plugins|ajustes|ia)$/i);

  const entries = useMemo<PaletteEntry[]>(() => {
    const list: PaletteEntry[] = [];

    // 1. Slash-command mode
    if (trimmed.startsWith('/')) {
      if (capture && capture.kind !== 'search' && !parseError) {
        const readyLabel =
          capture.kind === 'task'
            ? 'Crear tarea'
            : capture.kind === 'journal'
              ? 'Abrir diario'
              : 'Crear nota';
        list.push({
          uid: 'capture-exec',
          section: 'Comando',
          title: capture.title || (capture.kind === 'journal' ? 'Abrir diario de hoy' : 'Escribe el título después del comando…'),
          sub: [
            readyLabel,
            capture.dueDate,
            capture.courseName,
            capture.priority !== 'none' ? `prioridad ${capture.priority}` : undefined,
          ]
            .filter(Boolean)
            .join(' · '),
          badge: 'Enter',
          icon: capture.kind === 'task' ? 'task' : capture.kind === 'journal' ? 'cmd' : 'note',
          run: () => {
            if (capture!.title || capture!.kind === 'journal') create();
          },
        });
      }

      if (themeMatch) {
        const arg = themeMatch[1]?.toLowerCase();
        const options: Array<{ key: 'oscuro' | 'claro' | 'sistema'; label: string }> = [
          { key: 'oscuro', label: 'Tema Oscuro' },
          { key: 'claro', label: 'Tema Claro' },
          { key: 'sistema', label: 'Seguir Sistema' },
        ];
        options
          .filter(o => !arg || o.key.startsWith(arg) || (arg === 'dark' && o.key === 'oscuro') || (arg === 'light' && o.key === 'claro') || (arg === 'system' && o.key === 'sistema'))
          .forEach(o => {
            list.push({
              uid: `theme-${o.key}`,
              section: 'Apariencia',
              title: o.label,
              sub: `Aplicar ${o.label.toLowerCase()}`,
              badge: a.settings.theme === o.key ? 'Activo' : 'Aplicar',
              icon: 'theme',
              run: () => {
                a.updateSettings({ theme: o.key });
                onClose();
              },
            });
          });
      }

      if (directNavSlash) {
        const target = directNavSlash[1].toLowerCase();
        if (target === 'plugins') {
          list.push({ uid: 'slash-plugins', section: 'Navegar', title: 'Plugins', sub: 'Abrir catálogo y bloques activos', icon: 'plugin', run: () => { onNavigate('plugins'); onClose(); } });
        } else if (target === 'ajustes') {
          list.push({ uid: 'slash-ajustes', section: 'Navegar', title: 'Ajustes', sub: 'Abrir preferencias del estudio', icon: 'settings', run: () => { onNavigate('ajustes'); onClose(); } });
        } else if (target === 'ia' && charvisEnabled) {
          list.push({ uid: 'slash-ia', section: 'Navegar', title: 'Charvis IA', sub: 'Abrir asistente de estudio', icon: 'nav', run: () => { onNavigate('ia'); onClose(); } });
        }
      }

      // Suggest matching slash commands
      SLASH_COMMANDS.filter(c => c.label.startsWith(trimmed.split(/\s+/)[0].toLowerCase()) || trimmed === '/').forEach(c => {
        if (c.cmd === '/ia' && !charvisEnabled) return;
        list.push({
          uid: `cmd-${c.label}`,
          section: 'Comandos disponibles',
          title: c.label,
          sub: c.hint,
          badge: c.cmd.endsWith(' ') ? 'Tab' : 'Enter',
          tabFill: c.cmd,
          icon: 'cmd',
          run: () => {
            if (c.cmd === '/diario') {
              create('journal');
            } else if (c.cmd === '/plugins') {
              onNavigate('plugins');
              onClose();
            } else if (c.cmd === '/ajustes') {
              onNavigate('ajustes');
              onClose();
            } else if (c.cmd === '/ia') {
              onNavigate('ia');
              onClose();
            } else {
              setQuery(c.cmd);
              inputRef.current?.focus();
            }
          },
        });
      });

      return list;
    }

    // 2. Empty query: quick actions + courses + primary views + recent notes
    if (!trimmed) {
      list.push(
        { uid: 'qa-nota', section: 'Comandos rápidos', title: 'Nueva nota', sub: '/nota <título>', badge: 'Tab', tabFill: '/nota ', icon: 'note', run: () => { setQuery('/nota '); inputRef.current?.focus(); } },
        { uid: 'qa-tarea', section: 'Comandos rápidos', title: 'Nueva tarea', sub: '/tarea <título> fecha:mañana', badge: 'Tab', tabFill: '/tarea ', icon: 'task', run: () => { setQuery('/tarea '); inputRef.current?.focus(); } },
        { uid: 'qa-diario', section: 'Comandos rápidos', title: 'Diario de hoy', sub: '/diario', badge: 'Enter', icon: 'cmd', run: () => create('journal') },
        { uid: 'qa-tema', section: 'Comandos rápidos', title: `Cambiar a modo ${a.settings.theme === 'claro' ? 'oscuro' : 'claro'}`, sub: '/tema', icon: 'theme', run: () => { a.updateSettings({ theme: a.settings.theme === 'claro' ? 'oscuro' : 'claro' }); onClose(); } },
      );

      a.courses.slice(0, 6).forEach(c => {
        list.push({
          uid: `course-${c.id}`,
          section: 'Cursos',
          title: c.name,
          sub: 'Abrir curso',
          colorDot: c.color || '#5468d4',
          icon: 'course',
          run: () => {
            onNavigate('curso_detalle', c.id);
            onClose();
          },
        });
      });

      CORE_VIEWS.forEach(([view, label, sub]) => {
        list.push({
          uid: `view-${view}`,
          section: 'Navegar',
          title: label,
          sub,
          icon: view === 'plugins' ? 'plugin' : view === 'ajustes' ? 'settings' : 'nav',
          run: () => {
            onNavigate(view);
            onClose();
          },
        });
      });

      return list;
    }

    // 3. Multi-token comprehensive search across everything in West
    CORE_VIEWS.forEach(([view, label, sub]) => {
      if (matchesTokens(tokens, `${label} ${sub} ${view}`)) {
        list.push({
          uid: `view-${view}`,
          section: 'Ir a',
          title: label,
          sub,
          icon: view === 'plugins' ? 'plugin' : view === 'ajustes' ? 'settings' : 'nav',
          run: () => {
            onNavigate(view);
            onClose();
          },
        });
      }
    });

    if (charvisEnabled && matchesTokens(tokens, 'charvis ia asistente chat')) {
      list.push({
        uid: 'view-ia',
        section: 'Ir a',
        title: 'Charvis IA',
        sub: 'Asistente académico',
        icon: 'nav',
        run: () => {
          onNavigate('ia');
          onClose();
        },
      });
    }

    // Notes: search title, subtitle, course, tags, AND full body content!
    const noteMatches = a.notes
      .filter(n => !n.deletedAt)
      .map(n => {
        const plain = stripHtml(n.content || '');
        const headText = `${n.title || ''} ${(n as any).subtitle || ''} ${n.course || ''} ${(n.tags || []).join(' ')}`;
        const inHead = matchesTokens(tokens, headText);
        const inAll = inHead || matchesTokens(tokens, `${headText} ${plain}`);
        return { n, plain, inHead, inAll };
      })
      .filter(x => x.inAll)
      .sort((x, y) => Number(y.inHead) - Number(x.inHead))
      .slice(0, 12);

    noteMatches.forEach(({ n, plain, inHead }) => {
      const snippet = !inHead && plain ? bodySnippet(plain, tokens) : '';
      list.push({
        uid: `note-${n.id}`,
        section: 'Notas',
        title: n.title || 'Sin título',
        sub: [n.course || 'Nota personal', snippet].filter(Boolean).join(' · '),
        badge: !inHead && snippet ? 'Contenido' : undefined,
        colorDot: n.courseColor || undefined,
        icon: 'note',
        run: () => {
          onOpenNote(n.id);
          onClose();
        },
      });
    });

    // Tasks: search ALL tasks (pending + completed), subtasks, course, description/notes
    a.tasks
      .filter(t => {
        const subText = (t.subtasks || []).map(s => s.title).join(' ');
        const hay = `${t.title} ${t.course || ''} ${t.notes || ''} ${subText}`;
        return matchesTokens(tokens, hay);
      })
      .sort((x, y) => Number(x.status === 'completado') - Number(y.status === 'completado'))
      .slice(0, 10)
      .forEach(t => {
        list.push({
          uid: `task-${t.id}`,
          section: 'Tareas',
          title: t.title,
          sub: [t.course || 'Pendiente', t.dueDate ? t.dueDate.slice(0, 10) : ''].filter(Boolean).join(' · '),
          badge: t.status === 'completado' ? 'Completada' : undefined,
          colorDot: t.courseColor || undefined,
          icon: 'task',
          run: () => {
            onOpenTask(t.id);
            onClose();
          },
        });
      });

    // Courses
    a.courses
      .filter(c => matchesTokens(tokens, `${c.name} ${(c as any).code || ''} ${(c as any).professor || ''}`))
      .slice(0, 8)
      .forEach(c => {
        list.push({
          uid: `course-${c.id}`,
          section: 'Cursos',
          title: c.name,
          sub: 'Curso',
          colorDot: c.color || '#5468d4',
          icon: 'course',
          run: () => {
            onNavigate('curso_detalle', c.id);
            onClose();
          },
        });
      });

    // Planner Events & Study Sessions
    try {
      const plannerEvents = peekPlanner()?.events || [];
      plannerEvents
        .filter(ev => matchesTokens(tokens, `${ev.title} ${ev.date || ''} ${(ev as any).notes || ''}`))
        .slice(0, 6)
        .forEach(ev => {
          list.push({
            uid: `ev-${ev.id}`,
            section: 'Planificador',
            title: ev.title,
            sub: `${ev.date}${ev.startTime ? ` · ${ev.startTime}` : ''}`,
            colorDot: ev.color,
            icon: 'event',
            run: () => {
              onNavigate('planificacion');
              onClose();
            },
          });
        });
    } catch { /* ignore */ }

    (a.plannedSessions || [])
      .filter(s => matchesTokens(tokens, `${s.title} ${s.date || ''}`))
      .slice(0, 5)
      .forEach(s => {
        list.push({
          uid: `sess-${s.id}`,
          section: 'Planificador',
          title: s.title,
          sub: `Sesión · ${s.date}${s.startTime ? ` ${s.startTime}` : ''}`,
          badge: s.completed ? 'Hecha' : 'Sesión',
          icon: 'event',
          run: () => {
            onNavigate('estudio');
            onClose();
          },
        });
      });

    // Music Tracks
    a.tracks
      .filter(tr => matchesTokens(tokens, `${tr.title} ${tr.artist || ''} ${(tr as any).album || ''}`))
      .slice(0, 8)
      .forEach(tr => {
        list.push({
          uid: `track-${tr.id}`,
          section: 'Música',
          title: tr.title,
          sub: tr.artist || 'Pista local',
          badge: 'Reproducir',
          icon: 'music',
          run: () => {
            a.playTrack?.(tr.id);
            onNavigate('musica');
            onClose();
          },
        });
      });

    // Plugins (WestBoard, WestRecorder, Notas, etc.)
    plugins.catalog
      .filter(p => !p.isCore && !p.comingSoon && matchesTokens(tokens, `${p.title} ${p.subtitle} ${p.description} ${p.categoryLabel}`))
      .slice(0, 6)
      .forEach(p => {
        const installed = plugins.isInstalled(p.id);
        list.push({
          uid: `plugin-${p.id}`,
          section: 'Plugins',
          title: p.title,
          sub: p.subtitle,
          badge: installed ? 'Abrir' : 'Agregar',
          icon: 'plugin',
          run: () => {
            if (!installed) plugins.installPlugin(p.id);
            if (p.viewId === 'pizarra') {
              onNavigate('pizarra');
            } else if (p.viewId === 'notas') {
              onNavigate('notas');
            } else {
              const subId = p.viewId.replace(/^(plugins|marketplace):/, '');
              sessionStorage.setItem('west_active_tool_plugin', subId);
              plugins.setActiveSubTool(subId);
              onNavigate('plugins');
              window.dispatchEvent(new CustomEvent('west:open-plugin-tool', { detail: { id: subId } }));
            }
            onClose();
          },
        });
      });

    // Settings quick topics
    const SETTINGS_TOPICS = [
      { id: 'apariencia', label: 'Apariencia y temas', hint: 'Tema oscuro, claro, colores y tipografía' },
      { id: 'estudio', label: 'Estudio y Pomodoro', hint: 'Duración de bloques, descansos y gráficas' },
      { id: 'navegacion', label: 'Barra lateral y orden', hint: 'Ordenar módulos, plugins y accesos' },
      { id: 'sistema', label: 'Sistema y actualizaciones', hint: 'Buscar actualizaciones y dictado local' },
    ];
    SETTINGS_TOPICS.filter(st => matchesTokens(tokens, `ajustes configuracion ${st.label} ${st.hint}`)).forEach(st => {
      list.push({
        uid: `set-${st.id}`,
        section: 'Ajustes',
        title: st.label,
        sub: st.hint,
        icon: 'settings',
        run: () => {
          onNavigate('ajustes');
          onClose();
        },
      });
    });

    return list;
  }, [trimmed, tokens, capture, parseError, themeMatch, directNavSlash, a.courses, a.notes, a.tasks, a.plannedSessions, a.tracks, a.settings.theme, plugins, charvisEnabled]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${activeIdx}"]`);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIdx]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (entries.length > 0) setActiveIdx(i => (i + 1) % entries.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (entries.length > 0) setActiveIdx(i => (i - 1 + entries.length) % entries.length);
    } else if (e.key === 'Tab' && entries[activeIdx]?.tabFill) {
      e.preventDefault();
      setQuery(entries[activeIdx].tabFill!);
    }
  };

  const renderIcon = (entry: PaletteEntry) => {
    if (entry.colorDot) {
      return <span className="launcher-course-dot" style={{ background: entry.colorDot }} aria-hidden="true" />;
    }
    switch (entry.icon) {
      case 'note':
        return <FileText size={15} strokeWidth={1.65} />;
      case 'task':
        return <CheckSquare size={15} strokeWidth={1.65} />;
      case 'course':
        return <Layers size={15} strokeWidth={1.65} />;
      case 'plugin':
        return <Blocks size={15} strokeWidth={1.65} />;
      case 'theme':
        return <SunMoon size={15} strokeWidth={1.65} />;
      case 'cmd':
        return <Terminal size={15} strokeWidth={1.65} />;
      case 'event':
        return <CalendarDays size={15} strokeWidth={1.65} />;
      case 'music':
        return <Music size={15} strokeWidth={1.65} />;
      case 'settings':
        return <SlidersHorizontal size={15} strokeWidth={1.65} />;
      default:
        return <ArrowUpRight size={15} strokeWidth={1.65} />;
    }
  };

  let lastSection = '';

  return createPortal(
    <div
      className="workspace-launcher-backdrop"
      onPointerDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={ref} className="workspace-launcher" role="dialog" aria-modal="true" aria-label="Paleta de comandos">
        <form
          onSubmit={e => {
            e.preventDefault();
            if (capture && capture.kind !== 'search' && (capture.title || capture.kind === 'journal')) {
              create();
              return;
            }
            const picked = entries[activeIdx] || entries[0];
            if (picked) picked.run();
          }}
        >
          <Search size={17} strokeWidth={1.7} />
          <input
            ref={inputRef}
            aria-label="Buscar o ejecutar comando"
            autoFocus
            value={query}
            maxLength={600}
            placeholder="Buscar notas, contenido, tareas, música, eventos o /comando…"
            onKeyDown={handleKeyDown}
            onChange={e => {
              setQuery(e.target.value);
              setError('');
            }}
          />
          {query && (
            <button
              type="button"
              aria-label="Limpiar búsqueda"
              onClick={() => {
                setQuery('');
                setError('');
                inputRef.current?.focus();
              }}
            >
              <X size={15} />
            </button>
          )}
        </form>

        <div ref={listRef} className="workspace-launcher-results">
          {(error || parseError) && (
            <p role="alert" className="field-error">
              {error || parseError}
            </p>
          )}

          {entries.length > 0 ? (
            entries.map((entry, idx) => {
              const showSection = entry.section !== lastSection;
              lastSection = entry.section;
              const isSelected = idx === activeIdx;
              return (
                <React.Fragment key={entry.uid}>
                  {showSection && <h3>{entry.section}</h3>}
                  <button
                    type="button"
                    data-idx={idx}
                    className={`launcher-row ${isSelected ? 'active' : ''}`}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => entry.run()}
                  >
                    <span className="launcher-row-icon">{renderIcon(entry)}</span>
                    <span className="launcher-row-main">
                      <strong>{entry.title}</strong>
                      {entry.sub && <small>{entry.sub}</small>}
                    </span>
                    {entry.badge ? (
                      <kbd className="launcher-row-badge">{entry.badge}</kbd>
                    ) : (
                      <CornerDownLeft size={13} className="launcher-row-enter" />
                    )}
                  </button>
                </React.Fragment>
              );
            })
          ) : (
            <div className="launcher-empty">
              <p>Sin resultados para «{trimmed}».</p>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn-secondary" onClick={() => create('note')}>
                  <Plus size={13} /> Crear nota
                </button>
                <button type="button" className="btn-secondary" onClick={() => create('task')}>
                  <Plus size={13} /> Crear tarea
                </button>
              </div>
            </div>
          )}
        </div>

        <footer>
          <div className="launcher-footer-hints">
            <span>
              <kbd>↑↓</kbd> navegar
            </span>
            <span>
              <kbd>Tab</kbd> completar
            </span>
            <span>
              <kbd>Enter</kbd> ejecutar
            </span>
            <span>
              <kbd>/</kbd> comandos
            </span>
          </div>
          <kbd>Esc</kbd>
        </footer>
      </div>
    </div>,
    document.body
  );
}
