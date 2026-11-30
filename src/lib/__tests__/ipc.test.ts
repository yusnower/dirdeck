import { describe, expect, it } from 'vitest';
import { errorMessage, normalizeError } from '@/lib/ipc';

describe('normalizeError', () => {
  it('passes plain strings through', () => {
    expect(normalizeError('boom')).toEqual({ code: 'error', message: 'boom', detail: undefined });
  });

  it('reads the structured shape emitted by the Rust error type', () => {
    expect(
      normalizeError({ code: 'not_found', message: 'missing', detail: 'no such path' }),
    ).toEqual({
      code: 'not_found',
      message: 'missing',
      detail: 'no such path',
    });
  });

  it('falls back to Error.message', () => {
    const normalized = normalizeError(new Error('plain failure'));
    expect(normalized.message).toBe('plain failure');
    expect(normalized.code).toBe('error');
  });

  it('never throws on unknown shapes', () => {
    expect(normalizeError(undefined).message).toBe('undefined');
    expect(normalizeError(null).message).toBe('null');
    expect(normalizeError({ weird: 1 }).message).toBe('{"weird":1}');
  });
});

describe('errorMessage', () => {
  it('joins message and detail', () => {
    expect(errorMessage({ code: 'x', message: 'headline', detail: 'stack' })).toBe(
      'headline\nstack',
    );
  });

  it('omits the separator when there is no detail', () => {
    expect(errorMessage({ code: 'x', message: 'headline' })).toBe('headline');
  });

  it('does not append a Git-specific hint to a preview error', () => {
    expect(errorMessage({ code: 'invalid_argument', message: 'That file is not a PDF' })).toBe(
      'That file is not a PDF',
    );
  });
});
