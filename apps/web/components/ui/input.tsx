import { forwardRef } from 'react';
import { cn } from '@/lib/utils';
import { isSubmitEnter } from '@/lib/enter-submit';

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn('h-9 min-w-0 w-full rounded-md border border-line bg-elevated px-3 text-sm text-ink placeholder:text-ink-3 focus-visible:border-accent disabled:opacity-60', className)}
    {...props}
  />
));
Input.displayName = 'Input';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /**
   * What Enter does (see `isSubmitEnter`: Enter and ⌘/Ctrl+Enter submit, Shift+Enter is a new line, never mid-IME).
   * Default: submit the surrounding form; a textarea outside a form with no handler just takes no new line on Enter.
   */
  onSubmitEnter?: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
}

/** Every multi-line text box in the app: Enter submits, Shift+Enter is a new line. */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(({ className, onSubmitEnter, onKeyDown, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn('min-w-0 w-full rounded-md border border-line bg-elevated px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus-visible:border-accent disabled:opacity-60 leading-relaxed', className)}
    onKeyDown={(e) => {
      onKeyDown?.(e);
      if (e.defaultPrevented || !isSubmitEnter(e.nativeEvent)) return;
      e.preventDefault();
      if (onSubmitEnter) onSubmitEnter(e);
      else e.currentTarget.form?.requestSubmit();
    }}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-[13px] font-medium text-ink-2', className)} {...props} />;
}

export function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn('h-9 min-w-0 max-w-full rounded-md border border-line bg-elevated px-2.5 text-sm text-ink focus-visible:border-accent', className)} {...props}>
      {children}
    </select>
  );
}
