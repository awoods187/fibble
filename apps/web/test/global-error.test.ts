import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import GlobalError from '@/app/global-error';

// The other message pages are tested in a browser (e2e/pages.spec.ts). This one only shows when
// the root layout fails, which a real build can't be made to do.
describe('global error page', () => {
  it('is a whole document of its own, with a title and a way to try again', () => {
    const html = renderToStaticMarkup(
      createElement(GlobalError, { error: new Error('secret-host refused') }),
    );
    expect(html).toMatch(/^<html lang="en">/);
    expect(html).toContain('<title>Something went wrong · Fibble</title>');
    expect(html).toMatch(/<button[^>]*>Try again<\/button>/);
    expect(html).not.toContain('secret-host');
  });
});
