'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Check, Info, X } from 'lucide-react';
import { Button, Dialog, FieldLabel, TextInput } from '@/components/ui';

type ToastKind = 'success' | 'info' | 'error';

interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  text?: string;
}

type DialogState =
  | {
      type: 'confirm';
      title: string;
      text: string;
      confirmText: string;
      cancelText: string;
      destructive: boolean;
      resolve: (value: boolean) => void;
    }
  | {
      type: 'prompt';
      title: string;
      label: string;
      placeholder: string;
      initial: string;
      confirmText: string;
      resolve: (value: string | null) => void;
    };

interface Snapshot {
  toasts: ToastItem[];
  dialog: DialogState | null;
}

let state: Snapshot = { toasts: [], dialog: null };
let counter = 0;
const listeners = new Set<() => void>();
const EMPTY: Snapshot = { toasts: [], dialog: null };

function emit(next: Snapshot) {
  state = next;
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function push(kind: ToastKind, title: string, text?: string) {
  const id = ++counter;
  emit({ ...state, toasts: [...state.toasts.slice(-3), { id, kind, title, text }] });
  const ttl = kind === 'error' ? 4200 : 2600;
  setTimeout(() => {
    emit({ ...state, toasts: state.toasts.filter((t) => t.id !== id) });
  }, ttl);
}

export const showSuccessToast = (title: string, text?: string) => push('success', title, text);
export const showInfoToast = (title: string, text?: string) => push('info', title, text);
export const showErrorToast = (title: string, text?: string) => push('error', title, text);

export function confirmDialog(opts: {
  title: string;
  text: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    emit({
      ...state,
      dialog: {
        type: 'confirm',
        title: opts.title,
        text: opts.text,
        confirmText: opts.confirmText ?? 'Konfirmasi',
        cancelText: opts.cancelText ?? 'Batal',
        destructive: Boolean(opts.destructive),
        resolve,
      },
    });
  });
}

export function promptDialog(opts: {
  title: string;
  label: string;
  placeholder?: string;
  initial?: string;
  confirmText?: string;
}): Promise<string | null> {
  return new Promise((resolve) => {
    emit({
      ...state,
      dialog: {
        type: 'prompt',
        title: opts.title,
        label: opts.label,
        placeholder: opts.placeholder ?? '',
        initial: opts.initial ?? '',
        confirmText: opts.confirmText ?? 'Buat',
        resolve,
      },
    });
  });
}

function closeDialog() {
  emit({ ...state, dialog: null });
}

function PromptBody({
  dialog,
}: {
  dialog: Extract<DialogState, { type: 'prompt' }>;
}) {
  const [value, setValue] = useState(dialog.initial);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = value.trim();
    if (!v) return;
    dialog.resolve(v);
    closeDialog();
  }

  function cancel() {
    dialog.resolve(null);
    closeDialog();
  }

  return (
    <form onSubmit={submit} className="space-y-4 p-5">
      <h2 id="dialog-title" className="text-[15px] font-semibold tracking-tight">
        {dialog.title}
      </h2>
      <div className="space-y-1.5">
        <FieldLabel htmlFor="prompt-input">{dialog.label}</FieldLabel>
        <TextInput
          id="prompt-input"
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={dialog.placeholder}
          autoComplete="off"
          spellCheck={false}
          className="font-mono text-[13px]"
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={cancel}>
          Batal
        </Button>
        <Button type="submit" disabled={!value.trim()}>
          {dialog.confirmText}
        </Button>
      </div>
    </form>
  );
}

export function Toaster() {
  const snap = useSyncExternalStore(subscribe, () => state, () => EMPTY);
  const { toasts, dialog } = snap;

  const closeDialogWith = (value: boolean | null) => {
    if (!dialog) return;
    if (dialog.type === 'confirm') dialog.resolve(Boolean(value));
    else dialog.resolve(null);
    closeDialog();
  };

  return (
    <>
      <div
        className="pointer-events-none fixed inset-x-0 top-3 z-[300] flex flex-col items-center gap-2 px-3"
        aria-live="polite"
      >
        {toasts.map((t) => {
          const Icon = t.kind === 'success' ? Check : t.kind === 'error' ? X : Info;
          const color = t.kind === 'success' ? '#34A853' : t.kind === 'error' ? '#EA4335' : undefined;
          return (
            <div
              key={t.id}
              className="toast-in pointer-events-auto flex min-h-[38px] w-fit max-w-[min(520px,calc(100vw-24px))] items-start gap-2 rounded-item bg-bg-elevated px-3 py-2 shadow-[0_8px_30px_rgba(0,0,0,0.18)] ring-1 ring-border-alpha-14"
            >
              <span className="mt-[1px] flex shrink-0 text-text-tertiary" style={{ color }}>
                <Icon className="h-4 w-4" strokeWidth={2.5} />
              </span>
              <div className="min-w-0">
                <div className="break-words text-[13px] font-semibold leading-tight text-text-primary">{t.title}</div>
                {t.text && <div className="mt-0.5 break-words text-[12.5px] leading-snug text-text-tertiary">{t.text}</div>}
              </div>
            </div>
          );
        })}
      </div>

      <Dialog open={Boolean(dialog)} onOpenChange={() => closeDialogWith(null)} maxWidth={380} zIndex={310} labelledBy="dialog-title">
        {dialog &&
          (dialog.type === 'confirm' ? (
            <div className="space-y-4 p-5">
              <div className="space-y-1.5">
                <h2 id="dialog-title" className="text-[15px] font-semibold tracking-tight">
                  {dialog.title}
                </h2>
                <p className="text-[13px] leading-relaxed text-text-secondary">{dialog.text}</p>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => closeDialogWith(false)}>
                  {dialog.cancelText}
                </Button>
                <Button variant={dialog.destructive ? 'danger' : 'primary'} autoFocus onClick={() => closeDialogWith(true)}>
                  {dialog.confirmText}
                </Button>
              </div>
            </div>
          ) : (
            <PromptBody dialog={dialog} />
          ))}
      </Dialog>
    </>
  );
}
