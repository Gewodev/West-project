import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { ArrowDown, Pencil } from 'lucide-react';
import {
  alignSegmentWords, formatClock, groupIntoBlocks, indexAtTime, type TranscriptBlock, type TranscriptSegment,
} from '../../lib/audioRecorderEngine';
import { Button, IconButton } from '../ui/kit';
import type { ClipPlayer } from './useClipPlayer';

export type TranscriptMode = 'timestamps' | 'flow';

interface BlockProps {
  block: TranscriptBlock;
  sentences: TranscriptSegment[];
  /** Sentence that is playing, counted inside the block, or -1. */
  active: number;
  editing: boolean;
  editable: boolean;
  onEdit: (first: number | null) => void;
  onSave: (block: TranscriptBlock, text: string) => void;
}

function BlockEditor({ text, onSave, onCancel }: { text: string; onSave: (text: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(text);
  return (
    <div className="rec-edit">
      <textarea className="unstyled-input" autoFocus value={draft} aria-label="Corregir el texto" onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Escape') onCancel();
          else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) onSave(draft);
          else return;
          event.preventDefault();
        }} />
      <div>
        <Button size="sm" variant="primary" disabled={!draft.trim()} onClick={() => onSave(draft)}>Guardar</Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancelar</Button>
      </div>
    </div>
  );
}

const Block = memo(function Block({ block, sentences, active, editing, editable, onEdit, onSave }: BlockProps) {
  return (
    <div className="rec-block" data-first={block.first}>
      <button type="button" className="unstyled-btn rec-plain rec-time" data-sec={block.startSec}>{formatClock(block.startSec)}</button>
      {editing ? (
        <BlockEditor text={sentences.map(sentence => sentence.text).join(' ')} onCancel={() => onEdit(null)} onSave={text => onSave(block, text)} />
      ) : (
        <p>
          {sentences.map((sentence, index) => (
            <span key={index} data-sentence={block.first + index} data-active={index === active || undefined}>
              {/* Only the sentence that plays has its words apart: a three hour class has thousands. */}
              {index === active
                ? alignSegmentWords(sentence).map((word, i) => <span key={i}>{word.text} </span>)
                : `${sentence.text} `}
            </span>
          ))}
        </p>
      )}
      {editable && !editing && (
        <IconButton label="Corregir este párrafo" variant="ghost" size={28} className="rec-block-edit" onClick={() => onEdit(block.first)}>
          <Pencil size={13} />
        </IconButton>
      )}
    </div>
  );
}, (before, after) => before.active === after.active && before.editing === after.editing && before.editable === after.editable
  && before.onSave === after.onSave && before.block.first === after.block.first && before.sentences.length === after.sentences.length
  && before.sentences.every((sentence, index) => sentence === after.sentences[index]));

/** Accents and capitals do not matter when searching, and every letter keeps its place. */
const fold = (text: string) => Array.from(text, letter => letter.normalize('NFD')[0].toLowerCase().slice(0, letter.length).padEnd(letter.length, ' ')).join('');

function findMatches(root: HTMLElement, query: string): Range[] {
  const needle = fold(query.trim());
  if (!needle) return [];
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement?.closest('[data-sentence]')) continue;
    const text = fold(node.nodeValue ?? '');
    for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
      const range = new Range();
      range.setStart(node, at);
      range.setEnd(node, at + needle.length);
      ranges.push(range);
    }
  }
  return ranges;
}

function paint(name: string, ranges: Range[]) {
  if (!('highlights' in CSS)) return;
  if (ranges.length > 0) CSS.highlights.set(name, new Highlight(...ranges));
  else CSS.highlights.delete(name);
}

/** Word under the pointer, counted from the start of its sentence. */
function wordAt(event: MouseEvent, sentence: Element): number {
  const caret = document.caretRangeFromPoint?.(event.clientX, event.clientY);
  if (!caret || !sentence.contains(caret.startContainer)) return 0;
  const before = new Range();
  before.setStart(sentence, 0);
  before.setEnd(caret.startContainer, caret.startOffset);
  return Math.max(0, (before.toString().match(/\s+/g)?.length ?? 0));
}

export function Transcript({ segments, mode, player, growing, query = '', match = 0, onMatches, onSave }: {
  segments: readonly TranscriptSegment[];
  mode: TranscriptMode;
  player?: ClipPlayer;
  /** New text keeps arriving: stay at the end while the reader is there. */
  growing?: boolean;
  query?: string;
  match?: number;
  onMatches?: (count: number) => void;
  onSave?: (block: TranscriptBlock, text: string) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(-1);
  const [editing, setEditing] = useState<number | null>(null);
  const [following, setFollowing] = useState(true);
  const blocks = useMemo(() => groupIntoBlocks(segments), [segments]);

  // Follows the voice. Only a change of sentence draws again; the word is marked on the page.
  useEffect(() => {
    if (!player) return;
    let word: Element | null = null;
    const follow = (sec: number) => {
      const index = sec > 0 ? indexAtTime(segments, sec + 0.05) : -1;
      setActive(index);
      const sentence = scroller.current?.querySelector('[data-active]');
      if (!sentence || Number(sentence.getAttribute('data-sentence')) !== index) return;
      const next = sentence.children[indexAtTime(alignSegmentWords(segments[index]), sec + 0.05)] ?? null;
      if (next === word) return;
      word?.removeAttribute('data-now');
      next?.setAttribute('data-now', '');
      word = next;
    };
    follow(player.time());
    return player.subscribe(follow);
  }, [player, segments]);

  useEffect(() => {
    if (active < 0 || !following || !player?.playing) return;
    scroller.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [active, following, player?.playing]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (growing && following && element) element.scrollTop = element.scrollHeight;
  }, [segments, growing, following]);

  const matches = useRef<Range[]>([]);
  useEffect(() => {
    matches.current = scroller.current && query.trim() ? findMatches(scroller.current, query) : [];
    paint('west-search', matches.current);
    onMatches?.(matches.current.length);
    return () => paint('west-search', []);
  }, [query, segments, active, editing, onMatches]);
  useEffect(() => {
    const total = matches.current.length;
    const current = total > 0 ? matches.current[((match % total) + total) % total] : undefined;
    paint('west-search-now', current ? [current] : []);
    current?.startContainer.parentElement?.scrollIntoView({ block: 'center' });
    return () => paint('west-search-now', []);
  }, [match, query]);

  const onClick = (event: MouseEvent) => {
    if (!player || !window.getSelection()?.isCollapsed) return;
    const target = event.target as Element;
    const time = target.closest<HTMLElement>('[data-sec]');
    if (time) return player.seek(Number(time.dataset.sec), true);
    const sentence = target.closest<HTMLElement>('[data-sentence]');
    if (!sentence) return;
    const words = alignSegmentWords(segments[Number(sentence.dataset.sentence)]);
    const word = words[Math.min(words.length - 1, wordAt(event, sentence))];
    if (word) {
      setFollowing(true);
      player.seek(word.startSec, true);
    }
  };
  const save = useCallback((block: TranscriptBlock, text: string) => {
    setEditing(null);
    onSave?.(block, text);
  }, [onSave]);

  const canFollow = growing || player?.playing;
  return (
    <div className="rec-text-frame">
      <div ref={scroller} className="rec-text" data-transcript-mode={mode} data-seekable={player ? '' : undefined} onClick={onClick}
        onWheel={event => { if (canFollow && event.deltaY < 0) setFollowing(false); }}
        onScroll={event => {
          const element = event.currentTarget;
          if (growing && element.scrollHeight - element.scrollTop - element.clientHeight < 40) setFollowing(true);
        }}>
        {blocks.map(block => (
          <Block key={block.first} block={block} sentences={segments.slice(block.first, block.first + block.count)}
            active={active >= block.first && active < block.first + block.count ? active - block.first : -1}
            editing={editing === block.first} editable={Boolean(onSave)} onEdit={setEditing} onSave={save} />
        ))}
      </div>
      {canFollow && !following && (
        <Button size="sm" className="rec-follow" onClick={() => {
          setFollowing(true);
          scroller.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }}><ArrowDown size={13} />{growing ? 'Ir al final' : 'Seguir la voz'}</Button>
      )}
    </div>
  );
}
