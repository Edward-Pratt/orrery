// A page left open across a dashboard deploy: `install-web.sh` replaced the build, so its lazy chunks are gone (Caddy
// answers index.html for them). `reloadOnStaleBuild`, the router's navigation error handler, loads a lazy page whose
// chunk failed as a whole page instead (`RELOAD`); `reloadIfStale` does the same for a lazy import a page makes
// itself (the graphs' echarts), reloading the page it is on. Neither reloads on the first navigation.

import { inject, InjectionToken } from '@angular/core';
import { Router, type NavigationError } from '@angular/router';

/** Opens a URL as a whole new page; a test passes a fake. */
export const RELOAD = new InjectionToken<(url: string) => void>('reload', { factory: () => (url) => location.assign(url) });

/** Chrome's, Firefox's and Safari's words for an `import()` that failed. */
const IMPORT_FAILED = /dynamically imported module|importing a module script failed/i;

const stale = (err: unknown) => err instanceof TypeError && IMPORT_FAILED.test(err.message);

/**
 * Every link to a lazy page whose chunk is gone silently does nothing: loads the link's URL as a whole page instead,
 * which gets the new build. Not on the first navigation: that page is the new build already, so a reload would only
 * fail the same way again.
 */
export function reloadOnStaleBuild(e: NavigationError): void {
  if (e.id > 1 && stale(e.error)) inject(RELOAD)(e.url);
}

/**
 * Wraps a lazy `import()` a page makes after it loaded (call it in an injection context): when it fails as a stale
 * build's does, and the app has navigated since it loaded (else this page is the new build already), the current URL
 * is loaded as a whole page. The error is rethrown either way.
 */
export function reloadIfStale<T>(load: () => Promise<T>): () => Promise<T> {
  const reload = inject(RELOAD);
  const router = inject(Router);
  return () =>
    load().catch((err: unknown) => {
      if (stale(err) && (router.lastSuccessfulNavigation()?.id ?? 0) > 1) reload(router.url);
      throw err;
    });
}
