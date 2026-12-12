import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { VendorIcon, logoFor } from './vendor-icon';

const DIR = join(__dirname, '../../public/ai-vendors');
const VENDORS = ['openai', 'deepseek', 'google', 'anthropic', 'x-ai', 'meta-llama', 'mistralai', 'qwen', 'moonshotai', 'z-ai', 'microsoft', 'nvidia', 'amazon', 'openrouter', 'perplexity', 'cohere'];

describe('vendor logos', () => {
  it('has a file in public/ai-vendors for every mapped vendor and model family', () => {
    const files = new Set(readdirSync(DIR));
    for (const v of VENDORS) expect(files.has(logoFor(v)!.file), v).toBe(true);
    for (const m of ['google/gemini-3-flash', 'google/gemma-4-27b', 'anthropic/claude-haiku-5.5', 'x-ai/grok-5', 'moonshotai/kimi-k3']) {
      expect(existsSync(join(DIR, logoFor(m.split('/')[0]!, m)!.file)), m).toBe(true);
    }
  });

  it('prefers the product logo for a model row and the maker logo for the heading', () => {
    expect(logoFor('google')!.file).toBe('google-color.svg');
    expect(logoFor('google', 'google/gemini-3-flash')!.file).toBe('gemini-color.svg');
    expect(logoFor('google', 'google/gemma-4-27b')!.file).toBe('gemma-color.svg');
    expect(logoFor('anthropic', 'claude-sonnet-5-5')!.file).toBe('claude-color.svg'); // Anthropic's own key: bare ids
    expect(logoFor('x-ai', 'x-ai/grok-5')).toEqual({ file: 'grok.svg', mono: true });
    expect(logoFor('openai', 'openai/gpt-5.5')).toEqual({ file: 'openai.svg', mono: true });
    expect(logoFor('somebody-new', 'somebody-new/model')).toBeUndefined();
  });

  it('draws mono logos as a mask in the text colour and falls back to a lettered badge', () => {
    const { container, rerender } = render(<VendorIcon vendor="openai" />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.tagName).toBe('SPAN');
    expect(el.className).toContain('bg-ink');
    expect(el.dataset.logo).toBe('openai.svg');
    rerender(<VendorIcon vendor="deepseek" />);
    expect(container.querySelector('img')!.getAttribute('src')).toBe('/ai-vendors/deepseek-color.svg');
    rerender(<VendorIcon vendor="somebody-new" label="Somebody" />);
    expect(container.textContent).toBe('S');
  });
});
