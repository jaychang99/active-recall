import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Textarea } from './input';

describe('Textarea: Enter submits, Shift+Enter is a new line', () => {
  it('calls onSubmitEnter on Enter and ⌘/Ctrl+Enter, never on Shift+Enter or mid-IME', () => {
    const onSubmitEnter = vi.fn();
    render(<Textarea aria-label="t" onSubmitEnter={onSubmitEnter} />);
    const box = screen.getByLabelText('t');
    expect(fireEvent.keyDown(box, { key: 'Enter' })).toBe(false); // default (new line) prevented
    fireEvent.keyDown(box, { key: 'Enter', metaKey: true });
    fireEvent.keyDown(box, { key: 'Enter', ctrlKey: true });
    expect(onSubmitEnter).toHaveBeenCalledTimes(3);
    expect(fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })).toBe(true); // browser inserts the new line
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 });
    expect(onSubmitEnter).toHaveBeenCalledTimes(3);
  });

  it('submits the surrounding form by default', () => {
    const onSubmit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(<form onSubmit={onSubmit}><Textarea aria-label="t" /></form>);
    fireEvent.keyDown(screen.getByLabelText('t'), { key: 'Enter' });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("leaves Enter alone when the caller's onKeyDown handled it", () => {
    const onSubmitEnter = vi.fn();
    render(<Textarea aria-label="t" onKeyDown={(e) => e.preventDefault()} onSubmitEnter={onSubmitEnter} />);
    fireEvent.keyDown(screen.getByLabelText('t'), { key: 'Enter' });
    expect(onSubmitEnter).not.toHaveBeenCalled();
  });
});
