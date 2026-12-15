import { isComposing } from '@/lib/shortcuts/manager';

/**
 * The one rule for every multi-line text box in the app: Enter submits, Shift+Enter is a new line
 * (⌘/Ctrl+Enter submits too). An Enter that confirms an IME composition (한글 조합) never submits:
 * `isComposing`, or keyCode 229 where Safari reports the composition end that way. Alt+Enter is left alone.
 */
export function isSubmitEnter(e: Pick<KeyboardEvent, 'key' | 'shiftKey' | 'altKey' | 'isComposing' | 'keyCode'>): boolean {
  return e.key === 'Enter' && !e.shiftKey && !e.altKey && !isComposing(e as KeyboardEvent);
}

/** Placeholder suffix that tells the rule, e.g. "… (Enter 제출 · Shift+Enter 줄바꿈)". */
export const ENTER_HINT = 'Enter 제출 · Shift+Enter 줄바꿈';
