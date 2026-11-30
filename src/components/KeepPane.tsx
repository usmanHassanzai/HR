import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BROWSER_PANE_PREFIX, readSessionJson, writeSessionJson } from '../utils/persistedUiState';

/**
 * Keep a page mounted after the first visit, and store its fields and scroll
 * position in this browser tab so a refresh or the Back button restores the work.
 */
type FieldDraft = { k: 'v' | 'c'; v: string; c?: boolean };
type PaneDraft = { seen: true; scrollY: number; fields: Record<string, FieldDraft> };

type Tracked = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function draftKey(paneId: string): string {
  return `${BROWSER_PANE_PREFIX}${paneId}`;
}

function isTracked(el: Element): el is Tracked {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
}

function skipField(el: Tracked): boolean {
  if (!(el instanceof HTMLInputElement)) return false;
  return el.type === 'password' || el.type === 'file' || el.type === 'hidden';
}

function fieldKey(el: Tracked, index: number): string {
  const type = el instanceof HTMLSelectElement ? 'select' : el instanceof HTMLTextAreaElement ? 'textarea' : el.type || 'text';
  if (el.id) return `id:${el.id}`;
  const name = 'name' in el ? el.name : '';
  if (name && (type === 'radio' || type === 'checkbox')) return `name:${name}:${el.value}`;
  if (name) return `name:${name}`;
  const label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
  if (label) return `label:${label}:${index}`;
  return `idx:${index}:${type}`;
}

function collect(root: HTMLElement): Record<string, FieldDraft> {
  const fields: Record<string, FieldDraft> = {};
  root.querySelectorAll('input, textarea, select').forEach((node, index) => {
    if (!isTracked(node) || skipField(node)) return;
    const key = fieldKey(node, index);
    if (node instanceof HTMLInputElement && (node.type === 'checkbox' || node.type === 'radio')) {
      fields[key] = { k: 'c', v: node.value, c: node.checked };
      return;
    }
    fields[key] = { k: 'v', v: node.value };
  });
  return fields;
}

function applyField(el: Tracked, saved: FieldDraft): void {
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
    const next = Boolean(saved.c);
    if (el.checked !== next) el.click();
    return;
  }
  if (el.value === saved.v) return;
  const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
  desc?.set?.call(el, saved.v);
  const tracked = el as Tracked & { _valueTracker?: { setValue: (value: string) => void } };
  tracked._valueTracker?.setValue(saved.v === '' ? '\u0000' : '');
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function applyDraft(root: HTMLElement, draft: PaneDraft): void {
  if (!Object.keys(draft.fields).length) return;
  root.dataset.restoring = '1';
  try {
    root.querySelectorAll('input, textarea, select').forEach((node, index) => {
      if (!isTracked(node) || skipField(node)) return;
      const saved = draft.fields[fieldKey(node, index)];
      if (saved) applyField(node, saved);
    });
  } finally {
    delete root.dataset.restoring;
  }
}

function paneIsOnScreen(root: HTMLElement): boolean {
  return root.getClientRects().length > 0;
}

let scrollModeSet = false;

export default function KeepPane({ show, children }: { show: boolean; children: ReactNode }) {
  const paneId = useId();
  const storeKey = draftKey(paneId);
  const [seen, setSeen] = useState(() => show || readSessionJson<PaneDraft>(storeKey)?.seen === true);
  const rootRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<PaneDraft>({ seen: true, scrollY: 0, fields: {} });
  const scrollYRef = useRef(0);
  const rememberScroll = useRef(false);
  const saveTimer = useRef<number | null>(null);

  if (show && !seen) setSeen(true);

  useEffect(() => {
    if (!seen) return;
    const existing = readSessionJson<PaneDraft>(storeKey);
    if (existing?.seen) {
      draftRef.current = existing;
      scrollYRef.current = existing.scrollY || 0;
    } else {
      draftRef.current = { seen: true, scrollY: 0, fields: {} };
      writeSessionJson(storeKey, draftRef.current);
    }
  }, [seen, storeKey]);

  useEffect(() => {
    const root = rootRef.current;
    if (!seen || !root) return;

    if (!scrollModeSet) {
      scrollModeSet = true;
      try {
        window.history.scrollRestoration = 'manual';
      } catch {
        /* ignore */
      }
    }

    const persist = () => {
      const current = draftRef.current;
      if (root.dataset.userEdited === '1') current.fields = collect(root);
      if (rememberScroll.current) current.scrollY = scrollYRef.current;
      draftRef.current = current;
      writeSessionJson(storeKey, current);
    };

    const schedule = () => {
      if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(persist, 160);
    };

    const onEdit = (event: Event) => {
      if (root.dataset.restoring === '1') return;
      const target = event.target;
      if (target instanceof HTMLInputElement && (target.type === 'password' || target.type === 'file')) return;
      root.dataset.userEdited = '1';
      schedule();
    };

    const onScroll = () => {
      if (!show || !paneIsOnScreen(root)) return;
      rememberScroll.current = true;
      scrollYRef.current = window.scrollY;
      schedule();
    };

    root.addEventListener('input', onEdit, true);
    root.addEventListener('change', onEdit, true);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', persist);

    const restore = () => {
      if (root.dataset.userEdited === '1') return;
      applyDraft(root, draftRef.current);
      if (!show || !paneIsOnScreen(root)) return;
      const y = draftRef.current.scrollY || 0;
      if (!y || Math.abs(window.scrollY - y) < 2) return;
      window.scrollTo(0, y);
    };

    const first = window.requestAnimationFrame(restore);
    const later = window.setTimeout(restore, 450);
    let mutations = 0;
    const observer = new MutationObserver(() => {
      mutations += 1;
      if (mutations > 24 || root.dataset.userEdited === '1') {
        observer.disconnect();
        return;
      }
      restore();
    });
    observer.observe(root, { childList: true, subtree: true });
    const stopWatch = window.setTimeout(() => observer.disconnect(), 4000);

    return () => {
      if (saveTimer.current != null) window.clearTimeout(saveTimer.current);
      window.cancelAnimationFrame(first);
      window.clearTimeout(later);
      window.clearTimeout(stopWatch);
      observer.disconnect();
      root.removeEventListener('input', onEdit, true);
      root.removeEventListener('change', onEdit, true);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', persist);
      persist();
    };
  }, [seen, show, storeKey]);

  if (!seen) return null;

  return (
    <div ref={rootRef} hidden={!show} className="keep-pane" data-keep-pane={paneId}>
      {children}
    </div>
  );
}
