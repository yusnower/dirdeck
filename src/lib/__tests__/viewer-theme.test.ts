import { describe, expect, it } from 'vitest';
import { APP_VIEWER_SCOPE, CODE_VIEWER_SCOPE, codeViewerScope } from '@/lib/viewer-theme';

describe('codeViewerScope', () => {
  it('picks the code scope for the text surfaces', () => {
    expect(codeViewerScope()).toBe(CODE_VIEWER_SCOPE);
  });
});

describe('viewer scopes', () => {
  it('keeps the rendered previews on the application scope', () => {
    expect(APP_VIEWER_SCOPE).toBe('app');
  });
});
