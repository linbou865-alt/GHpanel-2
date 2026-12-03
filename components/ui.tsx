'use client';

import React, { forwardRef, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/* ───────────── Button ───────────── */

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'glass';
  size?: 'sm' | 'md' | 'lg' | 'icon';
}

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-brand/70 focus-visible:ring-offset-1 focus-visible:ring-offset-bg-primary';

const buttonVariants: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary: 'bg-btn-primary-bg text-btn-primary-text border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] hover:brightness-110',
  secondary: 'bg-fill text-text-primary border border-border-alpha-14 hover:bg-fill-hover hover:border-border-alpha-33',
  outline: 'bg-transparent text-text-primary border border-border-alpha-33 hover:bg-fill',
  ghost: 'bg-transparent text-text-secondary border border-transparent hover:text-text-primary hover:bg-fill-hover',
  danger: 'bg-accent-primary/90 text-white border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] hover:bg-accent-primary',
  glass: 'glass-pill border border-transparent',
};

const buttonSizes: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'h-7 px-2.5 text-[12px]',
  md: 'h-8 px-3 text-[13px]',
  lg: 'h-10 px-4 text-[13.5px]',
  icon: 'h-7 w-7 text-[13px]',
};

export function buttonClass(variant: ButtonProps['variant'] = 'primary', size: ButtonProps['size'] = 'md', extra = ''): string {
  return cn(
    'inline-flex items-center justify-center gap-1.5 rounded-control font-medium whitespace-nowrap select-none',
    'transition-[background-color,border-color,filter,color] duration-100 active:brightness-95',
    'disabled:pointer-events-none disabled:opacity-50 [&>svg]:shrink-0',
    focusRing,
    buttonVariants[variant],
    buttonSizes[size],
    extra
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', className, type = 'button', ...rest },
  ref
) {
  return <button ref={ref} type={type} className={buttonClass(variant, size, className)} {...rest} />;
});

/* ───────────── ToggleSwitch ───────────── */

export function ToggleSwitch({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={cn(
        'group relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full border-0 p-0 select-none outline-none',
        'transition-colors duration-200 ease-out',
        'focus-visible:ring-2 focus-visible:ring-text-primary/25 focus-visible:ring-offset-2 focus-visible:ring-offset-bg-primary',
        checked ? 'bg-accent-brand' : 'bg-black/15 dark:bg-white/12',
        disabled ? 'cursor-not-allowed opacity-40' : checked ? 'hover:opacity-90' : 'hover:bg-black/15 dark:hover:bg-white/15'
      )}
    >
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-0 my-auto h-[18px] w-[18px] rounded-full',
          'transition-[left,width,background-color,box-shadow] duration-300 ease-[cubic-bezier(0.34,1.3,0.64,1)]',
          !disabled && 'group-active:w-[22px]',
          checked
            ? cn(
                'left-[18px] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.25)]',
                !disabled && 'group-active:left-[14px]'
              )
            : 'left-[2px] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.12)] dark:bg-white/50 dark:shadow-none'
        )}
      />
    </button>
  );
}

/* ───────────── SegmentedControl (pill geser, tanpa framer-motion) ───────────── */

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
  stretch = false,
}: {
  options: readonly { value: T; label: React.ReactNode; icon?: React.ReactNode }[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
  className?: string;
  stretch?: boolean;
}) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pill, setPill] = useState<{ left: number; width: number } | null>(null);

  useEffect(() => {
    const measure = () => {
      const el = refs.current[value];
      if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [value, options.length]);

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn(
        'relative inline-flex h-[34px] items-center rounded-item bg-fill p-[3px]',
        stretch ? 'w-full' : 'w-fit',
        className
      )}
    >
      {pill && (
        <span
          aria-hidden
          className="absolute top-[3px] bottom-[3px] rounded-control bg-fill-hover transition-[left,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ left: pill.left, width: pill.width }}
        />
      )}
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              refs.current[opt.value] = el;
            }}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'relative z-10 inline-flex h-full items-center justify-center gap-1.5 whitespace-nowrap rounded-control px-3 text-[13px] font-medium leading-none transition-colors duration-150',
              stretch && 'flex-1',
              active ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary'
            )}
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/* ───────────── TextInput ───────────── */

export interface TextInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  icon?: React.ReactNode;
  rightSlot?: React.ReactNode;
  size?: 'md' | 'sm';
  hasError?: boolean;
  wrapperClassName?: string;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { icon, rightSlot, size = 'md', hasError = false, className, wrapperClassName, disabled, ...props },
  ref
) {
  return (
    <div
      className={cn(
        'group flex items-center gap-2 rounded-control border transition-[background-color,border-color,box-shadow] duration-150',
        size === 'md' ? 'h-9 px-3 text-[13px]' : 'h-8 px-2.5 text-[13px]',
        hasError ? 'bg-accent-primary/10 border-accent-primary/50' : 'bg-fill-subtle border-border-alpha-14 hover:border-border-alpha-33 focus-within:border-accent-brand/70 focus-within:ring-2 focus-within:ring-accent-brand/20',
        disabled && 'pointer-events-none opacity-50',
        wrapperClassName
      )}
    >
      {icon && <span className="shrink-0 text-text-secondary [&>svg]:block">{icon}</span>}
      <input
        ref={ref}
        disabled={disabled}
        className={cn(
          'w-full min-w-0 border-0 bg-transparent p-0 text-text-primary outline-none placeholder:text-text-tertiary disabled:cursor-not-allowed',
          className
        )}
        {...props}
      />
      {rightSlot && <div className="flex shrink-0 items-center">{rightSlot}</div>}
    </div>
  );
});

/* ───────────── Panel ───────────── */

export const panelCard = 'rounded-item bg-bg-elevated/60 border border-border-alpha-14';

export function Panel({
  variant = 'fill',
  className,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & { variant?: 'glass' | 'fill' | 'card' }) {
  return (
    <div
      className={cn(
        variant === 'glass' && 'glass rounded-item',
        variant === 'fill' && 'rounded-item bg-fill',
        variant === 'card' && panelCard,
        className
      )}
      {...rest}
    />
  );
}

/* ───────────── Badge ───────────── */

export type BadgeTone = 'neutral' | 'success' | 'danger' | 'warning' | 'brand';

const badgeTones: Record<BadgeTone, string> = {
  neutral: 'bg-fill text-text-secondary',
  success: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
  danger: 'bg-accent-primary/12 text-accent-primary',
  warning: 'bg-amber-500/14 text-amber-600 dark:text-amber-400',
  brand: 'bg-accent-brand/12 text-accent-brand-text',
};

export function Badge({
  tone = 'neutral',
  dot = false,
  pulse = false,
  className,
  children,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  pulse?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[6px] border border-border-alpha-14 px-1.5 py-[3px] text-[11px] font-medium leading-none',
        badgeTones[tone],
        className
      )}
    >
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full bg-current', pulse && 'pulse-dot')} />}
      {children}
    </span>
  );
}

/* ───────────── Dialog (kaca, animasi masuk CSS) ───────────── */

export function Dialog({
  open,
  onOpenChange,
  children,
  maxWidth = 420,
  className,
  zIndex = 200,
  labelledBy,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
  maxWidth?: number;
  className?: string;
  zIndex?: number;
  labelledBy?: string;
}) {
  const [mounted, setMounted] = useState(false);
  const autoId = useId();

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onOpenChange]);

  if (!mounted || !open) return null;

  return createPortal(
    <div className="fixed inset-0 flex items-center justify-center p-4" style={{ zIndex }}>
      <div
        className="backdrop-in absolute inset-0 bg-black/55"
        onClick={() => onOpenChange(false)}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy ?? autoId}
        className={cn(
          'dialog-in glass relative flex max-h-[85vh] w-full flex-col overflow-hidden rounded-panel border border-border-alpha-33 text-text-primary shadow-pop',
          className
        )}
        style={{ maxWidth }}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}

/* ───────────── Field label + section ───────────── */

export function FieldLabel({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="block text-[12px] font-medium text-text-secondary">
      {children}
    </label>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <div className="px-3 pb-1.5 text-[11px] font-medium tracking-normal text-text-tertiary">{children}</div>;
}
