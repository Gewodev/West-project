import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  GitFork, Plus, Trash2, ZoomIn, ZoomOut, Maximize2, Download, Upload,
  Sparkles, Undo2, Redo2, CheckSquare, Code, FileText, ChevronRight,
  ChevronDown, Search, Copy, FolderTree, LayoutGrid, Compass, ArrowRight,
  ArrowDown, Clock, Eye, Sliders, Share2, CornerDownRight, Check, X
} from 'lucide-react';
import { useAppSlice } from '../../store/AppContext';
import toast from 'react-hot-toast';

export type MindmapLayoutKind = 'balanced' | 'treeRight' | 'treeDown' | 'radial' | 'timeline';
export type BranchStyleKind = 'bezier' | 'orthogonal' | 'straight';
export type NodeShapeKind = 'rounded' | 'pill' | 'underline' | 'card';
export type NodeContentKind = 'topic' | 'task' | 'code' | 'formula' | 'note';

export interface MindmapNode {
  id: string;
  parentId: string | null;
  text: string;
  subtitle?: string;
  note?: string;
  x: number;
  y: number;
  color: string;
  shape: NodeShapeKind;
  kind: NodeContentKind;
  checked?: boolean;
  collapsed?: boolean;
  emoji?: string;
}

export interface MindmapDoc {
  id: string;
  title: string;
  updatedAt: string;
  layout: MindmapLayoutKind;
  branchStyle: BranchStyleKind;
  nodes: MindmapNode[];
}

const BRANCH_COLORS = [
  '#e06b50', // coral
  '#d99b26', // amber
  '#4aa366', // sage
  '#3898a8', // teal
  '#4f7bd9', // cobalt
  '#8465d4', // iris
  '#c75b9b', // rose
  '#7c858e', // slate
];

const STORAGE_KEY = 'west_angu_mindmaps_v1';

function createTemplateDocs(): MindmapDoc[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'mm-default-1',
      title: 'Arquitectura de Estudio & Síntesis',
      updatedAt: now,
      layout: 'balanced',
      branchStyle: 'bezier',
      nodes: [
        { id: 'root', parentId: null, text: 'Arquitectura de Estudio', subtitle: 'Mapa Central', x: 0, y: 0, color: '#4f7bd9', shape: 'rounded', kind: 'topic', emoji: '00' },
        { id: 'n1', parentId: 'root', text: 'Conceptos Clave', subtitle: 'Definiciones y axiomas', x: 215, y: -115, color: '#8465d4', shape: 'rounded', kind: 'topic', emoji: '01', collapsed: true },
        { id: 'n1-1', parentId: 'n1', text: 'Teorema Fundamental', x: 430, y: -155, color: '#8465d4', shape: 'pill', kind: 'formula', subtitle: '∫ f(x) dx = F(b) - F(a)' },
        { id: 'n1-2', parentId: 'n1', text: 'Repasar demostración', x: 430, y: -80, color: '#8465d4', shape: 'rounded', kind: 'task', checked: true },
        { id: 'n2', parentId: 'root', text: 'Práctica & Laboratorio', subtitle: 'Ejercicios aplicados', x: 215, y: 85, color: '#4aa366', shape: 'rounded', kind: 'topic', emoji: '02', collapsed: true },
        { id: 'n2-1', parentId: 'n2', text: 'Implementación Algorítmica', subtitle: 'O(n log n)', x: 430, y: 55, color: '#4aa366', shape: 'card', kind: 'code' },
        { id: 'n2-2', parentId: 'n2', text: 'Resolver guía semanal', x: 430, y: 125, color: '#4aa366', shape: 'rounded', kind: 'task', checked: false },
        { id: 'n3', parentId: 'root', text: 'Bibliografía & Fuentes', subtitle: 'Lecturas principales', x: -215, y: -85, color: '#d99b26', shape: 'rounded', kind: 'topic', emoji: '03', collapsed: true },
        { id: 'n3-1', parentId: 'n3', text: 'Capítulo 4: Sistemas Dinámicos', x: -430, y: -85, color: '#d99b26', shape: 'underline', kind: 'note' },
        { id: 'n4', parentId: 'root', text: 'Plan de Examen', subtitle: 'Hitos de repaso', x: -215, y: 95, color: '#e06b50', shape: 'rounded', kind: 'topic', emoji: '04', collapsed: true },
        { id: 'n4-1', parentId: 'n4', text: 'Simulacro cronometrado (90m)', x: -430, y: 95, color: '#e06b50', shape: 'rounded', kind: 'task', checked: false },
      ],
    },
    {
      id: 'mm-default-2',
      title: 'Flujo de Investigación Científica',
      updatedAt: now,
      layout: 'treeRight',
      branchStyle: 'orthogonal',
      nodes: [
        { id: 'root', parentId: null, text: 'Método Científico', subtitle: 'Estructura lógica', x: -240, y: 0, color: '#3898a8', shape: 'rounded', kind: 'topic', emoji: 'I' },
        { id: 'm1', parentId: 'root', text: '1. Planteamiento e Hipótesis', x: 40, y: -110, color: '#4f7bd9', shape: 'rounded', kind: 'topic' },
        { id: 'm2', parentId: 'root', text: '2. Diseño Experimental', x: 40, y: 0, color: '#4aa366', shape: 'rounded', kind: 'topic' },
        { id: 'm3', parentId: 'root', text: '3. Análisis de Resultados', x: 40, y: 110, color: '#c75b9b', shape: 'rounded', kind: 'topic' },
      ],
    },
  ];
}

function loadDocs(): MindmapDoc[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createTemplateDocs();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : createTemplateDocs();
  } catch {
    return createTemplateDocs();
  }
}

export function applyAutoLayout(nodes: MindmapNode[], layout: MindmapLayoutKind): MindmapNode[] {
  const root = nodes.find(n => n.parentId === null) || nodes[0];
  if (!root) return nodes;

  const byParent = new Map<string, MindmapNode[]>();
  nodes.forEach(n => {
    if (n.parentId) {
      const list = byParent.get(n.parentId) || [];
      list.push(n);
      byParent.set(n.parentId, list);
    }
  });

  const positions = new Map<string, { x: number; y: number }>();
  positions.set(root.id, { x: 0, y: 0 });

  const subtreeSize = (id: string): number => {
    const node = nodes.find(n => n.id === id);
    if (!node || node.collapsed) return 1;
    const children = byParent.get(id) || [];
    if (children.length === 0) return 1;
    return children.reduce((acc, c) => acc + subtreeSize(c.id), 0);
  };

  const layoutDirection = (parentId: string, baseX: number, topY: number, bottomY: number, dirX: 1 | -1, depth: number) => {
    const parent = nodes.find(n => n.id === parentId);
    if (!parent || parent.collapsed) return;
    const children = byParent.get(parentId) || [];
    if (!children.length) return;
    const totalLeaves = children.reduce((acc, c) => acc + subtreeSize(c.id), 0);
    let cursorY = topY;
    const span = bottomY - topY;

    children.forEach(child => {
      const weight = subtreeSize(child.id);
      const slice = (span * weight) / Math.max(1, totalLeaves);
      const midY = cursorY + slice / 2;
      const childX = baseX + dirX * (depth === 1 ? 260 : 235);
      positions.set(child.id, { x: Math.round(childX), y: Math.round(midY) });
      layoutDirection(child.id, childX, cursorY, cursorY + slice, dirX, depth + 1);
      cursorY += slice;
    });
  };

  if (layout === 'balanced') {
    const topChildren = byParent.get(root.id) || [];
    const rightChildren = topChildren.filter((_, i) => i % 2 === 0);
    const leftChildren = topChildren.filter((_, i) => i % 2 === 1);

    const placeSide = (sideChildren: MindmapNode[], dir: 1 | -1) => {
      const total = sideChildren.reduce((acc, c) => acc + subtreeSize(c.id), 0);
      const totalHeight = Math.max(180, total * 92);
      let cursorY = -totalHeight / 2;
      sideChildren.forEach(child => {
        const w = subtreeSize(child.id);
        const slice = (totalHeight * w) / Math.max(1, total);
        const midY = cursorY + slice / 2;
        const cx = dir * 260;
        positions.set(child.id, { x: cx, y: Math.round(midY) });
        layoutDirection(child.id, cx, cursorY, cursorY + slice, dir, 2);
        cursorY += slice;
      });
    };

    placeSide(rightChildren, 1);
    placeSide(leftChildren, -1);
  } else if (layout === 'treeRight') {
    const total = subtreeSize(root.id);
    const totalHeight = Math.max(200, total * 88);
    layoutDirection(root.id, 0, -totalHeight / 2, totalHeight / 2, 1, 1);
  } else if (layout === 'treeDown') {
    const layoutVertical = (parentId: string, baseY: number, leftX: number, rightX: number, depth: number) => {
      const parent = nodes.find(n => n.id === parentId);
      if (!parent || parent.collapsed) return;
      const children = byParent.get(parentId) || [];
      if (!children.length) return;
      const total = children.reduce((acc, c) => acc + subtreeSize(c.id), 0);
      let cursorX = leftX;
      const span = rightX - leftX;
      children.forEach(child => {
        const w = subtreeSize(child.id);
        const slice = (span * w) / Math.max(1, total);
        const midX = cursorX + slice / 2;
        const cy = baseY + 135;
        positions.set(child.id, { x: Math.round(midX), y: Math.round(cy) });
        layoutVertical(child.id, cy, cursorX, cursorX + slice, depth + 1);
        cursorX += slice;
      });
    };
    const total = subtreeSize(root.id);
    const totalWidth = Math.max(480, total * 220);
    layoutVertical(root.id, 0, -totalWidth / 2, totalWidth / 2, 1);
  } else if (layout === 'radial') {
    const placeRadial = (parentId: string, startAngle: number, endAngle: number, radius: number) => {
      const parent = nodes.find(n => n.id === parentId);
      if (!parent || parent.collapsed) return;
      const children = byParent.get(parentId) || [];
      if (!children.length) return;
      const total = children.reduce((acc, c) => acc + subtreeSize(c.id), 0);
      let angleCursor = startAngle;
      children.forEach(child => {
        const w = subtreeSize(child.id);
        const span = ((endAngle - startAngle) * w) / Math.max(1, total);
        const midAngle = angleCursor + span / 2;
        const cx = Math.cos(midAngle) * radius;
        const cy = Math.sin(midAngle) * radius;
        positions.set(child.id, { x: Math.round(cx), y: Math.round(cy) });
        placeRadial(child.id, angleCursor, angleCursor + span, radius + 210);
        angleCursor += span;
      });
    };
    placeRadial(root.id, 0, Math.PI * 2, 240);
  } else if (layout === 'timeline') {
    const topChildren = byParent.get(root.id) || [];
    topChildren.forEach((child, idx) => {
      const cx = (idx + 1) * 260;
      const dirY = idx % 2 === 0 ? -1 : 1;
      positions.set(child.id, { x: cx, y: 0 });
      const sub = byParent.get(child.id) || [];
      sub.forEach((s, sIdx) => {
        positions.set(s.id, { x: cx, y: dirY * (95 + sIdx * 76) });
      });
    });
  }

  return nodes.map(n => {
    const pos = positions.get(n.id);
    return pos ? { ...n, x: pos.x, y: pos.y } : n;
  });
}

export default function Mapas() {
  const { addNote } = useAppSlice(['addNote']);
  const [docs, setDocs] = useState<MindmapDoc[]>(loadDocs);
  const [activeDocId, setActiveDocId] = useState<string>(() => docs[0]?.id || 'mm-default-1');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('root');
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState<string>('');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(true);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Viewport Pan & Zoom
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState<number>(1);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const draggingNodeRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  // Undo / Redo stacks
  const [history, setHistory] = useState<MindmapNode[][]>([]);
  const [future, setFuture] = useState<MindmapNode[][]>([]);

  const activeDoc = useMemo(
    () => docs.find(d => d.id === activeDocId) || docs[0],
    [docs, activeDocId]
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(docs));
    } catch {
      /* ignore quota */
    }
  }, [docs]);

  const centerCanvas = useCallback(() => {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    setPan({ x: Math.round(rect.width / 2), y: Math.round(rect.height / 2) });
    setZoom(rect.width < 920 ? 0.84 : 1);
  }, []);

  useEffect(() => {
    centerCanvas();
  }, [activeDocId, centerCanvas]);

  const updateActiveDoc = useCallback(
    (updater: (doc: MindmapDoc) => MindmapDoc, recordHistory = true) => {
      setDocs(prev =>
        prev.map(d => {
          if (d.id !== activeDoc.id) return d;
          if (recordHistory) {
            setHistory(h => [...h.slice(-25), d.nodes]);
            setFuture([]);
          }
          const next = updater(d);
          return { ...next, updatedAt: new Date().toISOString() };
        })
      );
    },
    [activeDoc?.id]
  );

  const handleUndo = useCallback(() => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory(h => h.slice(0, -1));
    setFuture(f => [activeDoc.nodes, ...f]);
    updateActiveDoc(d => ({ ...d, nodes: previous }), false);
  }, [history, activeDoc?.nodes, updateActiveDoc]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const nextNodes = future[0];
    setFuture(f => f.slice(1));
    setHistory(h => [...h, activeDoc.nodes]);
    updateActiveDoc(d => ({ ...d, nodes: nextNodes }), false);
  }, [future, activeDoc?.nodes, updateActiveDoc]);

  // Visible nodes (respecting collapsed ancestors)
  const visibleNodeIds = useMemo(() => {
    if (!activeDoc) return new Set<string>();
    const map = new Map(activeDoc.nodes.map(n => [n.id, n]));
    const visible = new Set<string>();

    const isVisible = (node: MindmapNode): boolean => {
      let curr = node.parentId ? map.get(node.parentId) : null;
      while (curr) {
        if (curr.collapsed) return false;
        curr = curr.parentId ? map.get(curr.parentId) : null;
      }
      return true;
    };

    activeDoc.nodes.forEach(n => {
      if (isVisible(n)) visible.add(n.id);
    });
    return visible;
  }, [activeDoc]);

  const childrenCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    if (!activeDoc) return counts;
    activeDoc.nodes.forEach(n => {
      if (n.parentId) counts.set(n.parentId, (counts.get(n.parentId) || 0) + 1);
    });
    return counts;
  }, [activeDoc]);

  const selectedNode = useMemo(
    () => activeDoc?.nodes.find(n => n.id === selectedNodeId) || activeDoc?.nodes[0] || null,
    [activeDoc, selectedNodeId]
  );

  const addChildNode = useCallback(
    (parentId?: string) => {
      const targetParent =
        activeDoc.nodes.find(n => n.id === (parentId || selectedNodeId)) ||
        activeDoc.nodes.find(n => n.parentId === null) ||
        activeDoc.nodes[0];
      if (!targetParent) return;

      const siblings = activeDoc.nodes.filter(n => n.parentId === targetParent.id);
      const color =
        targetParent.parentId === null
          ? BRANCH_COLORS[siblings.length % BRANCH_COLORS.length]
          : targetParent.color;
      const offsetDir = targetParent.x < 0 ? -1 : 1;
      const newId = 'node-' + crypto.randomUUID().slice(0, 8);
      const newNode: MindmapNode = {
        id: newId,
        parentId: targetParent.id,
        text: 'Nuevo concepto',
        x: targetParent.x + offsetDir * 230,
        y: targetParent.y + (siblings.length - 1) * 75,
        color,
        shape: 'rounded',
        kind: 'topic',
      };

      updateActiveDoc(d => ({
        ...d,
        nodes: d.nodes
          .map(n => (n.id === targetParent.id ? { ...n, collapsed: false } : n))
          .concat(newNode),
      }));
      setSelectedNodeId(newId);
      setEditingNodeId(newId);
      setEditingText('Nuevo concepto');
    },
    [activeDoc, selectedNodeId, updateActiveDoc]
  );

  const addSiblingNode = useCallback(() => {
    if (!selectedNode) return;
    if (!selectedNode.parentId) {
      addChildNode(selectedNode.id);
      return;
    }
    addChildNode(selectedNode.parentId);
  }, [selectedNode, addChildNode]);

  const deleteSelectedNode = useCallback(() => {
    if (!selectedNode || selectedNode.parentId === null) {
      toast.error('El nodo central no se puede eliminar');
      return;
    }
    const toRemove = new Set<string>([selectedNode.id]);
    let added = true;
    while (added) {
      added = false;
      activeDoc.nodes.forEach(n => {
        if (n.parentId && toRemove.has(n.parentId) && !toRemove.has(n.id)) {
          toRemove.add(n.id);
          added = true;
        }
      });
    }
    const parentId = selectedNode.parentId;
    updateActiveDoc(d => ({
      ...d,
      nodes: d.nodes.filter(n => !toRemove.has(n.id)),
    }));
    setSelectedNodeId(parentId);
  }, [selectedNode, activeDoc, updateActiveDoc]);

  const handleAutoArrange = useCallback(
    (layoutKind?: MindmapLayoutKind) => {
      const targetLayout = layoutKind || activeDoc.layout;
      updateActiveDoc(d => ({
        ...d,
        layout: targetLayout,
        nodes: applyAutoLayout(d.nodes, targetLayout),
      }));
      toast.success('Diseño automático aplicado');
    },
    [activeDoc?.layout, updateActiveDoc]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const inInput = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');
      if (inInput) return;

      if (e.key === 'Tab') {
        e.preventDefault();
        addChildNode();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        addSiblingNode();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelectedNode();
      } else if (e.key === 'F2' && selectedNode) {
        e.preventDefault();
        setEditingNodeId(selectedNode.id);
        setEditingText(selectedNode.text);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [addChildNode, addSiblingNode, deleteSelectedNode, selectedNode, handleUndo, handleRedo]);

  const exportToNotes = () => {
    if (!activeDoc) return;
    const root = activeDoc.nodes.find(n => n.parentId === null) || activeDoc.nodes[0];
    const buildOutlineHtml = (parentId: string | null, depth = 0): string => {
      const children = activeDoc.nodes.filter(n => n.parentId === parentId);
      if (!children.length) return '';
      const items = children
        .map(c => {
          const prefix = c.kind === 'task' ? (c.checked ? '[x] ' : '[ ] ') : c.emoji ? `[${c.emoji}] ` : '';
          const sub = c.subtitle ? ` — <em>${c.subtitle}</em>` : '';
          const noteBlock = c.note ? `<p style="margin:4px 0 4px 14px;color:#888;font-size:0.92em;">${c.note}</p>` : '';
          return `<li><strong>${prefix}${c.text}</strong>${sub}${noteBlock}${buildOutlineHtml(c.id, depth + 1)}</li>`;
        })
        .join('');
      return `<ul>${items}</ul>`;
    };

    const html = `<h2>${root ? root.text : activeDoc.title}</h2><p><em>Mapa mental generado desde Mapas Studio (${activeDoc.nodes.length} nodos)</em></p>${buildOutlineHtml(root?.id || null)}`;
    addNote({
      title: `Mapa: ${activeDoc.title}`,
      subtitle: `${activeDoc.nodes.length} conceptos estructurados`,
      content: html,
      course: 'General',
      courseColor: '#8465d4',
      isPinned: false,
      tags: ['mapa-mental'],
    });
    toast.success('Mapa exportado como apunte estructurado en Notas');
  };

  const exportJson = () => {
    if (!activeDoc) return;
    const blob = new Blob([JSON.stringify(activeDoc, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDoc.title.toLowerCase().replace(/\s+/g, '-')}.mindmap.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Pointer handlers for canvas panning and node dragging
  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-mm-node]')) return;
    setIsPanning(true);
    panStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent) => {
    if (draggingNodeRef.current) {
      const drag = draggingNodeRef.current;
      const dx = (e.clientX - drag.startX) / zoom;
      const dy = (e.clientY - drag.startY) / zoom;
      updateActiveDoc(
        d => ({
          ...d,
          nodes: d.nodes.map(n =>
            n.id === drag.id ? { ...n, x: Math.round(drag.origX + dx), y: Math.round(drag.origY + dy) } : n
          ),
        }),
        false
      );
      return;
    }
    if (isPanning && panStartRef.current) {
      const dx = e.clientX - panStartRef.current.x;
      const dy = e.clientY - panStartRef.current.y;
      setPan({ x: panStartRef.current.panX + dx, y: panStartRef.current.panY + dy });
    }
  };

  const handleCanvasPointerUp = () => {
    setIsPanning(false);
    panStartRef.current = null;
    draggingNodeRef.current = null;
  };

  const renderBranchPath = (parent: MindmapNode, child: MindmapNode) => {
    const x1 = parent.x;
    const y1 = parent.y;
    const x2 = child.x;
    const y2 = child.y;

    if (activeDoc.branchStyle === 'straight') {
      return `M ${x1} ${y1} L ${x2} ${y2}`;
    }
    if (activeDoc.branchStyle === 'orthogonal') {
      const midX = x1 + (x2 - x1) * 0.5;
      return `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;
    }
    // Default ANGU organic bezier
    const dx = x2 - x1;
    const c1x = x1 + dx * 0.48;
    const c2x = x1 + dx * 0.52;
    return `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
  };

  return (
    <div style={{ display: 'flex', height: '100%', width: '100%', background: 'var(--canvas)', color: 'var(--ink)', overflow: 'hidden', position: 'relative' }}>
      {/* ─── Left Library & Outline Sidebar ─── */}
      {sidebarOpen && (
        <aside style={{ width: 256, flexShrink: 0, background: 'var(--frame)', borderRight: '1px solid var(--line)', display: 'flex', flexDirection: 'column', height: '100%' }}>
          <div style={{ padding: '14px 14px 10px', borderBottom: '1px solid var(--line-soft)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <GitFork size={16} style={{ color: 'var(--accent)' }} />
              <span style={{ fontSize: 13.5, fontWeight: 650, letterSpacing: '-0.01em' }}>Mapas Mentales</span>
            </div>
            <button
              className="btn-primary"
              style={{ height: 27, padding: '0 9px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4 }}
              onClick={() => {
                const id = 'mm-' + crypto.randomUUID().slice(0, 8);
                const newDoc: MindmapDoc = {
                  id,
                  title: `Mapa Mental ${docs.length + 1}`,
                  updatedAt: new Date().toISOString(),
                  layout: 'balanced',
                  branchStyle: 'bezier',
                  nodes: [
                    { id: 'root', parentId: null, text: 'Idea Central', subtitle: 'Doble clic para editar', x: 0, y: 0, color: '#4f7bd9', shape: 'rounded', kind: 'topic', emoji: '00' },
                  ],
                };
                setDocs(prev => [newDoc, ...prev]);
                setActiveDocId(id);
                setSelectedNodeId('root');
              }}
            >
              <Plus size={13} /> Nuevo
            </button>
          </div>

          {/* Search */}
          <div style={{ padding: '8px 12px' }}>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={13} style={{ position: 'absolute', left: 9, color: 'var(--ink-3)' }} />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Buscar mapa o nodo..."
                style={{ width: '100%', height: 29, paddingLeft: 28, paddingRight: 8, fontSize: 12 }}
              />
            </div>
          </div>

          {/* Saved Mindmaps list */}
          <div style={{ padding: '4px 10px 8px', borderBottom: '1px solid var(--line-soft)' }}>
            <div style={{ fontSize: 10, fontWeight: 650, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-3)', padding: '4px 6px' }}>
              Biblioteca ({docs.length})
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 170, overflowY: 'auto' }}>
              {docs
                .filter(d => !searchQuery.trim() || d.title.toLowerCase().includes(searchQuery.toLowerCase()))
                .map(doc => {
                  const active = doc.id === activeDoc?.id;
                  return (
                    <div
                      key={doc.id}
                      onClick={() => {
                        setActiveDocId(doc.id);
                        setSelectedNodeId(doc.nodes[0]?.id || null);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 8px',
                        borderRadius: 7,
                        cursor: 'pointer',
                        background: active ? 'var(--surface-3)' : 'transparent',
                        border: active ? '1px solid var(--line)' : '1px solid transparent',
                        fontSize: 12.5,
                        fontWeight: active ? 600 : 450,
                        color: active ? 'var(--ink)' : 'var(--ink-2)',
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{doc.title}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ fontSize: 10.5, color: 'var(--ink-3)' }}>{doc.nodes.length}</span>
                        {docs.length > 1 && (
                          <button
                            className="unstyled-btn"
                            title="Eliminar mapa"
                            onClick={e => {
                              e.stopPropagation();
                              const remaining = docs.filter(x => x.id !== doc.id);
                              setDocs(remaining);
                              if (activeDocId === doc.id && remaining[0]) setActiveDocId(remaining[0].id);
                            }}
                            style={{ border: 'none', background: 'transparent', color: 'var(--ink-3)', cursor: 'pointer', padding: 2, display: 'flex' }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Hierarchical Tree Outline of Current Map */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '8px 10px' }}>
            <div style={{ fontSize: 10, fontWeight: 650, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-3)', padding: '4px 6px 6px' }}>
              Esquema Jerárquico
            </div>
            {activeDoc?.nodes
              .filter(n => !searchQuery.trim() || n.text.toLowerCase().includes(searchQuery.toLowerCase()))
              .map(node => {
                const isSelected = node.id === selectedNodeId;
                // Compute depth
                let depth = 0;
                let curr = node;
                const map = new Map(activeDoc.nodes.map(x => [x.id, x]));
                while (curr.parentId && depth < 6) {
                  const p = map.get(curr.parentId);
                  if (!p) break;
                  depth++;
                  curr = p;
                }
                return (
                  <div
                    key={node.id}
                    onClick={() => {
                      setSelectedNodeId(node.id);
                      if (canvasRef.current) {
                        const rect = canvasRef.current.getBoundingClientRect();
                        setPan({
                          x: Math.round(rect.width / 2 - node.x * zoom),
                          y: Math.round(rect.height / 2 - node.y * zoom),
                        });
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '5px 8px',
                      paddingLeft: 8 + depth * 12,
                      borderRadius: 6,
                      cursor: 'pointer',
                      fontSize: 12,
                      background: isSelected ? 'var(--surface-2)' : 'transparent',
                      color: isSelected ? 'var(--ink)' : 'var(--ink-2)',
                      fontWeight: isSelected ? 560 : 440,
                    }}
                  >
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: node.color, flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {node.emoji ? `${node.emoji} ` : ''}
                      {node.text}
                    </span>
                  </div>
                );
              })}
          </div>
        </aside>
      )}

      {/* ─── Center Infinite Canvas ─── */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden', position: 'relative' }}>
        {/* Top Minimal Header Bar */}
        <header style={{ height: 40, padding: '0 8px', borderBottom: '1px solid var(--line)', background: 'var(--frame)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 5, zIndex: 10, flexShrink: 0, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flexShrink: 0 }}>
            <button
              className="btn-secondary"
              style={{ height: 28, minHeight: 28, padding: '0 8px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0, whiteSpace: 'nowrap' }}
              onClick={() => setSidebarOpen(v => !v)}
              title="Alternar panel de esquema"
            >
              <FolderTree size={12.5} />
              <span>Esquema</span>
            </button>
            {!sidebarOpen && (
              <input
                type="text"
                value={activeDoc?.title || ''}
                onChange={e => updateActiveDoc(d => ({ ...d, title: e.target.value }), false)}
                style={{
                  height: 28,
                  padding: '0 8px',
                  fontSize: 12.5,
                  fontWeight: 600,
                  background: 'transparent',
                  border: '1px solid transparent',
                  width: 170,
                  minWidth: 0,
                  textOverflow: 'ellipsis',
                }}
              />
            )}
          </div>

          {/* Layout Quick Switcher */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 1, background: 'var(--surface-1)', padding: 2, borderRadius: 8, border: '1px solid var(--line)', minWidth: 0, overflowX: 'auto', scrollbarWidth: 'none' }}>
            {(
              [
                { id: 'balanced', label: 'Equilibrado', icon: LayoutGrid },
                { id: 'treeRight', label: 'Árbol', icon: ArrowRight },
                { id: 'treeDown', label: 'Vertical', icon: ArrowDown },
                { id: 'radial', label: 'Radial', icon: Compass },
                { id: 'timeline', label: 'Cronología', icon: Clock },
              ] as const
            ).map(item => {
              const Icon = item.icon;
              const active = activeDoc?.layout === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleAutoArrange(item.id)}
                  title={item.label}
                  style={{
                    height: 24,
                    minHeight: 24,
                    padding: '0 5.5px',
                    fontSize: 10.5,
                    fontWeight: active ? 600 : 460,
                    background: active ? 'var(--canvas)' : 'transparent',
                    color: active ? 'var(--ink)' : 'var(--ink-2)',
                    border: active ? '1px solid var(--line)' : '1px solid transparent',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3.5,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  <Icon size={11.5} style={{ flexShrink: 0 }} />
                  <span className="hide-on-mobile">{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Right actions */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            <button className="btn-secondary" style={{ height: 28, minHeight: 28, padding: '0 7px', flexShrink: 0 }} onClick={handleUndo} disabled={!history.length} title="Deshacer (Ctrl+Z)">
              <Undo2 size={13} />
            </button>
            <button className="btn-secondary" style={{ height: 28, minHeight: 28, padding: '0 7px', flexShrink: 0 }} onClick={handleRedo} disabled={!future.length} title="Rehacer (Ctrl+Y)">
              <Redo2 size={13} />
            </button>
            <button
              className="btn-secondary"
              style={{ height: 28, minHeight: 28, padding: '0 8px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap', flexShrink: 0 }}
              onClick={exportToNotes}
              title="Convertir mapa mental en un apunte de Notas"
            >
              <FileText size={12.5} style={{ flexShrink: 0 }} /> A Notas
            </button>
            <button
              className="btn-secondary"
              style={{ height: 28, minHeight: 28, padding: '0 7px', flexShrink: 0 }}
              onClick={() => setInspectorOpen(v => !v)}
              title="Inspector de nodo"
            >
              <Sliders size={13} />
            </button>
          </div>
        </header>

        {/* Interactive Canvas Surface */}
        <div
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onWheel={e => {
            e.preventDefault();
            const factor = e.deltaY < 0 ? 1.09 : 0.92;
            setZoom(z => Math.min(2.4, Math.max(0.32, Number((z * factor).toFixed(2)))));
          }}
          style={{
            flex: 1,
            position: 'relative',
            overflow: 'hidden',
            cursor: isPanning ? 'grabbing' : 'grab',
            backgroundImage: 'radial-gradient(var(--line-strong) 1px, transparent 1px)',
            backgroundSize: `${22 * zoom}px ${22 * zoom}px`,
            backgroundPosition: `${pan.x}px ${pan.y}px`,
          }}
        >
          {/* Transformed World Layer */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: '0 0',
              width: 1,
              height: 1,
            }}
          >
            {/* SVG Connections Layer */}
            <svg
              style={{
                position: 'absolute',
                left: -4000,
                top: -4000,
                width: 8000,
                height: 8000,
                pointerEvents: 'none',
                overflow: 'visible',
              }}
              viewBox="-4000 -4000 8000 8000"
            >
              {activeDoc?.nodes.map(node => {
                if (!node.parentId || !visibleNodeIds.has(node.id)) return null;
                const parent = activeDoc.nodes.find(p => p.id === node.parentId);
                if (!parent || !visibleNodeIds.has(parent.id)) return null;
                return (
                  <path
                    key={`edge-${parent.id}-${node.id}`}
                    d={renderBranchPath(parent, node)}
                    fill="none"
                    stroke={node.color}
                    strokeWidth={parent.parentId === null ? 2.8 : 2}
                    strokeLinecap="round"
                    opacity={0.85}
                  />
                );
              })}
            </svg>

            {/* Nodes Layer */}
            {activeDoc?.nodes.map(node => {
              if (!visibleNodeIds.has(node.id)) return null;
              const isRoot = node.parentId === null;
              const isSelected = node.id === selectedNodeId;
              const isEditing = node.id === editingNodeId;
              const childCount = childrenCountMap.get(node.id) || 0;

              return (
                <div
                  key={node.id}
                  data-mm-node={node.id}
                  onPointerDown={e => {
                    e.stopPropagation();
                    setSelectedNodeId(node.id);
                    draggingNodeRef.current = {
                      id: node.id,
                      startX: e.clientX,
                      startY: e.clientY,
                      origX: node.x,
                      origY: node.y,
                    };
                  }}
                  onDoubleClick={e => {
                    e.stopPropagation();
                    setEditingNodeId(node.id);
                    setEditingText(node.text);
                  }}
                  style={{
                    position: 'absolute',
                    left: node.x,
                    top: node.y,
                    transform: 'translate(-50%, -50%)',
                    minWidth: isRoot ? 190 : 150,
                    maxWidth: 280,
                    padding: isRoot ? '11px 18px' : '8px 14px',
                    background: isRoot
                      ? `color-mix(in srgb, ${node.color} 15%, var(--canvas))`
                      : 'var(--canvas)',
                    border: isSelected
                      ? `2px solid ${node.color}`
                      : node.shape === 'underline'
                        ? 'none'
                        : `1.5px solid color-mix(in srgb, ${node.color} 45%, var(--line))`,
                    borderBottom:
                      node.shape === 'underline' ? `2.5px solid ${node.color}` : undefined,
                    borderRadius:
                      node.shape === 'pill'
                        ? 999
                        : node.shape === 'underline'
                          ? 2
                          : isRoot
                            ? 13
                            : 10,
                    boxShadow: isSelected
                      ? `0 0 0 3px color-mix(in srgb, ${node.color} 22%, transparent), var(--sh-md)`
                      : 'var(--sh-sm)',
                    cursor: 'pointer',
                    userSelect: 'none',
                    transition: 'box-shadow 120ms ease, border-color 120ms ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    {node.kind === 'task' && (
                      <button
                        className="unstyled-btn"
                        onClick={e => {
                          e.stopPropagation();
                          updateActiveDoc(d => ({
                            ...d,
                            nodes: d.nodes.map(n =>
                              n.id === node.id ? { ...n, checked: !n.checked } : n
                            ),
                          }));
                        }}
                        style={{
                          width: 16,
                          height: 16,
                          borderRadius: 4,
                          border: `1.5px solid ${node.color}`,
                          background: node.checked ? node.color : 'transparent',
                          color: '#fff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          flexShrink: 0,
                          padding: 0,
                        }}
                      >
                        {node.checked && <Check size={11} />}
                      </button>
                    )}
                    {node.emoji && <span style={{ fontSize: isRoot ? 17 : 14 }}>{node.emoji}</span>}
                    {isEditing ? (
                      <input
                        autoFocus
                        value={editingText}
                        onChange={e => setEditingText(e.target.value)}
                        onBlur={() => {
                          updateActiveDoc(d => ({
                            ...d,
                            nodes: d.nodes.map(n =>
                              n.id === node.id ? { ...n, text: editingText.trim() || 'Concepto' } : n
                            ),
                          }));
                          setEditingNodeId(null);
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.currentTarget.blur();
                          } else if (e.key === 'Escape') {
                            setEditingNodeId(null);
                          }
                        }}
                        style={{
                          width: '100%',
                          fontSize: isRoot ? 14.5 : 13,
                          fontWeight: isRoot ? 650 : 540,
                          padding: '2px 4px',
                        }}
                      />
                    ) : (
                      <span
                        style={{
                          fontSize: isRoot ? 14.5 : 13,
                          fontWeight: isRoot ? 650 : 540,
                          color: 'var(--ink)',
                          textDecoration: node.kind === 'task' && node.checked ? 'line-through' : 'none',
                          opacity: node.kind === 'task' && node.checked ? 0.65 : 1,
                          fontFamily: node.kind === 'code' || node.kind === 'formula' ? 'var(--font-mono)' : 'var(--font-primary)',
                        }}
                      >
                        {node.text}
                      </span>
                    )}
                  </div>

                  {node.subtitle && (
                    <div
                      style={{
                        fontSize: 11,
                        color: 'var(--ink-2)',
                        marginTop: 3,
                        fontFamily: node.kind === 'formula' || node.kind === 'code' ? 'var(--font-mono)' : undefined,
                      }}
                    >
                      {node.subtitle}
                    </div>
                  )}

                  {/* Collapse/Expand Children Badge */}
                  {childCount > 0 && !isRoot && (
                    <button
                      className="unstyled-btn"
                      onClick={e => {
                        e.stopPropagation();
                        updateActiveDoc(d => ({
                          ...d,
                          nodes: d.nodes.map(n =>
                            n.id === node.id ? { ...n, collapsed: !n.collapsed } : n
                          ),
                        }));
                      }}
                      title={node.collapsed ? 'Expandir subramas' : 'Colapsar subramas'}
                      style={{
                        position: 'absolute',
                        right: node.x >= 0 ? -22 : undefined,
                        left: node.x < 0 ? -22 : undefined,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        width: 18,
                        height: 18,
                        borderRadius: '50%',
                        background: node.collapsed ? node.color : 'var(--surface-1)',
                        color: node.collapsed ? '#fff' : 'var(--ink-2)',
                        border: `1px solid ${node.color}`,
                        fontSize: 10,
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      {node.collapsed ? childCount : '−'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* ─── Bottom Floating ANGU Mindmap Toolbar ─── */}
          <div
            style={{
              position: 'absolute',
              bottom: 18,
              left: '50%',
              transform: 'translateX(-50%)',
              background: 'var(--frame)',
              border: '1px solid var(--line-strong)',
              borderRadius: 11,
              padding: '5px 8px',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              boxShadow: 'var(--sh-lg)',
              zIndex: 20,
              whiteSpace: 'nowrap',
            }}
          >
            <button
              className="btn-primary"
              style={{ height: 30, padding: '0 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', flexShrink: 0 }}
              onClick={() => addChildNode()}
              title="Añadir nodo hijo (Tab)"
            >
              <Plus size={13.5} style={{ flexShrink: 0 }} /> Subnodo (Tab)
            </button>
            <button
              className="btn-secondary"
              style={{ height: 30, padding: '0 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', flexShrink: 0 }}
              onClick={addSiblingNode}
              title="Añadir nodo hermano (Enter)"
            >
              <CornerDownRight size={13} style={{ flexShrink: 0 }} /> Hermano (Enter)
            </button>
            <button
              className="btn-secondary"
              style={{ height: 30, padding: '0 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap', flexShrink: 0 }}
              onClick={() => handleAutoArrange()}
              title="Auto-organizar ramas"
            >
              <Sparkles size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} /> Auto-Layout
            </button>
            <div style={{ width: 1, height: 18, background: 'var(--line)', flexShrink: 0 }} />
            <button className="btn-secondary" style={{ height: 28, padding: '0 7px', flexShrink: 0 }} onClick={() => setZoom(z => Math.max(0.35, Number((z - 0.12).toFixed(2))))} title="Alejar">
              <ZoomOut size={13.5} />
            </button>
            <span style={{ fontSize: 11.5, fontFamily: 'var(--font-mono)', minWidth: 42, textAlign: 'center', color: 'var(--ink-2)', flexShrink: 0 }}>
              {Math.round(zoom * 100)}%
            </span>
            <button className="btn-secondary" style={{ height: 28, padding: '0 7px', flexShrink: 0 }} onClick={() => setZoom(z => Math.min(2.4, Number((z + 0.12).toFixed(2))))} title="Acercar">
              <ZoomIn size={13.5} />
            </button>
            <button className="btn-secondary" style={{ height: 28, padding: '0 7px', flexShrink: 0 }} onClick={centerCanvas} title="Centrar lienzo">
              <Maximize2 size={13.5} />
            </button>
          </div>
        </div>
      </div>

      {/* ─── Right Node Inspector ─── */}
      {inspectorOpen && selectedNode && (
        <aside style={{ width: 266, flexShrink: 0, background: 'var(--frame)', borderLeft: '1px solid var(--line)', padding: 14, display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12.5, fontWeight: 650 }}>Propiedades del Nodo</span>
            <button
              className="unstyled-btn"
              onClick={() => setInspectorOpen(false)}
              style={{ border: 'none', background: 'transparent', color: 'var(--ink-3)', cursor: 'pointer' }}
            >
              <X size={14} />
            </button>
          </div>

          {/* Title & Subtitle */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-2)' }}>Título del concepto</label>
            <input
              type="text"
              value={selectedNode.text}
              onChange={e =>
                updateActiveDoc(
                  d => ({
                    ...d,
                    nodes: d.nodes.map(n => (n.id === selectedNode.id ? { ...n, text: e.target.value } : n)),
                  }),
                  false
                )
              }
              style={{ height: 32, padding: '0 10px', fontSize: 12.5 }}
            />
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-2)' }}>Subtítulo / Fórmula / Detalle</label>
            <input
              type="text"
              value={selectedNode.subtitle || ''}
              placeholder="Ej: f(x) = x² o nota breve..."
              onChange={e =>
                updateActiveDoc(
                  d => ({
                    ...d,
                    nodes: d.nodes.map(n => (n.id === selectedNode.id ? { ...n, subtitle: e.target.value } : n)),
                  }),
                  false
                )
              }
              style={{ height: 30, padding: '0 10px', fontSize: 12 }}
            />
          </div>

          {/* Node Kind */}
          <div>
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-2)', display: 'block', marginBottom: 6 }}>
              Tipo de bloque
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 5 }}>
              {(
                [
                  { id: 'topic', label: 'Concepto' },
                  { id: 'task', label: 'Tarea' },
                  { id: 'formula', label: 'Fórmula' },
                  { id: 'code', label: 'Código' },
                ] as const
              ).map(k => (
                <button
                  key={k.id}
                  onClick={() =>
                    updateActiveDoc(d => ({
                      ...d,
                      nodes: d.nodes.map(n => (n.id === selectedNode.id ? { ...n, kind: k.id } : n)),
                    }))
                  }
                  style={{
                    height: 28,
                    fontSize: 11.5,
                    background: selectedNode.kind === k.id ? 'var(--tint)' : 'var(--surface-1)',
                    color: selectedNode.kind === k.id ? 'var(--tint-ink)' : 'var(--ink-2)',
                    border: selectedNode.kind === k.id ? '1px solid var(--accent)' : '1px solid var(--line)',
                    fontWeight: selectedNode.kind === k.id ? 600 : 450,
                    cursor: 'pointer',
                  }}
                >
                  {k.label}
                </button>
              ))}
            </div>
          </div>

          {/* Branch Color Swatches */}
          <div>
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-2)', display: 'block', marginBottom: 6 }}>
              Color de rama
            </label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {BRANCH_COLORS.map(c => (
                <button
                  key={c}
                  className="angu-swatch-circle"
                  onClick={() =>
                    updateActiveDoc(d => ({
                      ...d,
                      nodes: d.nodes.map(n => (n.id === selectedNode.id ? { ...n, color: c } : n)),
                    }))
                  }
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    background: c,
                    border: selectedNode.color === c ? '2px solid var(--ink)' : '2px solid transparent',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
          </div>

          {/* Node Shape & Branch Curve */}
          <div>
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-2)', display: 'block', marginBottom: 6 }}>
              Forma del nodo
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
              {(
                [
                  { id: 'rounded', label: 'Bloque' },
                  { id: 'pill', label: 'Píldora' },
                  { id: 'underline', label: 'Línea' },
                ] as const
              ).map(s => (
                <button
                  key={s.id}
                  onClick={() =>
                    updateActiveDoc(d => ({
                      ...d,
                      nodes: d.nodes.map(n => (n.id === selectedNode.id ? { ...n, shape: s.id } : n)),
                    }))
                  }
                  style={{
                    height: 27,
                    fontSize: 11,
                    background: selectedNode.shape === s.id ? 'var(--tint)' : 'var(--surface-1)',
                    color: selectedNode.shape === s.id ? 'var(--tint-ink)' : 'var(--ink-2)',
                    border: selectedNode.shape === s.id ? '1px solid var(--accent)' : '1px solid var(--line)',
                    cursor: 'pointer',
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-2)', display: 'block', marginBottom: 6 }}>
              Estilo de conectores
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 5 }}>
              {(
                [
                  { id: 'bezier', label: 'Orgánico' },
                  { id: 'orthogonal', label: 'Recto' },
                  { id: 'straight', label: 'Directo' },
                ] as const
              ).map(b => (
                <button
                  key={b.id}
                  onClick={() => updateActiveDoc(d => ({ ...d, branchStyle: b.id }))}
                  style={{
                    height: 27,
                    fontSize: 11,
                    background: activeDoc.branchStyle === b.id ? 'var(--tint)' : 'var(--surface-1)',
                    color: activeDoc.branchStyle === b.id ? 'var(--tint-ink)' : 'var(--ink-2)',
                    border: activeDoc.branchStyle === b.id ? '1px solid var(--accent)' : '1px solid var(--line)',
                    cursor: 'pointer',
                  }}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          {/* Typographic Index Badge Picker */}
          <div>
            <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--ink-2)', display: 'block', marginBottom: 6 }}>
              Índice tipográfico
            </label>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {['01', '02', '03', '04', 'A', 'B', 'C', 'I', 'II', 'III', ''].map(em => (
                <button
                  key={em || 'none'}
                  onClick={() =>
                    updateActiveDoc(d => ({
                      ...d,
                      nodes: d.nodes.map(n => (n.id === selectedNode.id ? { ...n, emoji: em || undefined } : n)),
                    }))
                  }
                  style={{
                    width: 28,
                    height: 28,
                    fontSize: 10.5,
                    fontFamily: 'var(--font-mono)',
                    fontWeight: 600,
                    background: (selectedNode.emoji || '') === em ? 'var(--tint)' : 'var(--surface-1)',
                    color: (selectedNode.emoji || '') === em ? 'var(--tint-ink)' : 'var(--ink-2)',
                    border: '1px solid var(--line)',
                    cursor: 'pointer',
                  }}
                >
                  {em || '—'}
                </button>
              ))}
            </div>
          </div>

          <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 10, borderTop: '1px solid var(--line-soft)' }}>
            <button
              className="btn-secondary"
              style={{ height: 30, fontSize: 11.5, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              onClick={exportJson}
            >
              <Download size={13} /> Exportar JSON
            </button>
            {selectedNode.parentId !== null && (
              <button
                onClick={deleteSelectedNode}
                style={{
                  height: 30,
                  fontSize: 11.5,
                  background: 'var(--error-dim)',
                  color: 'var(--error)',
                  border: '1px solid color-mix(in srgb, var(--error) 30%, transparent)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Trash2 size={13} /> Eliminar Nodo
              </button>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
