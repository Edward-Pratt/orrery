import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withNavigationErrorHandler } from '@angular/router';
import { RELOAD, reloadIfStale, reloadOnStaleBuild } from './reload';

@Component({ template: 'ok' })
class Ok {}

/** A router whose `/gone` page fails to load with `error`, as a deleted chunk does. */
function setup(error: Error) {
  const reload = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      provideRouter(
        [
          { path: '', component: Ok },
          { path: 'gone', loadComponent: () => Promise.reject(error) },
        ],
        withNavigationErrorHandler(reloadOnStaleBuild),
      ),
      { provide: RELOAD, useValue: reload },
    ],
  });
  return { router: TestBed.inject(Router), reload };
}

const STALE = new TypeError('Failed to fetch dynamically imported module: https://dash.orrery.run/chunk-ABC.js');

describe('reloadOnStaleBuild', () => {
  it('loads the link as a whole page when its chunk is gone', async () => {
    const { router, reload } = setup(STALE);
    await router.navigateByUrl('/');
    await router.navigateByUrl('/gone?x=1').catch(() => {});
    expect(reload).toHaveBeenCalledWith('/gone?x=1');
  });

  it('does the same for a lazy route of child routes', async () => {
    const reload = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: '', component: Ok },
            { path: 'gone', loadChildren: () => Promise.reject(STALE) },
          ],
          withNavigationErrorHandler(reloadOnStaleBuild),
        ),
        { provide: RELOAD, useValue: reload },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    await router.navigateByUrl('/gone/x').catch(() => {});
    expect(reload).toHaveBeenCalledWith('/gone/x');
  });

  it('knows Firefox and Safari words too', async () => {
    for (const message of ['error loading dynamically imported module', 'Importing a module script failed.']) {
      TestBed.resetTestingModule();
      const { router, reload } = setup(new TypeError(message));
      await router.navigateByUrl('/');
      await router.navigateByUrl('/gone').catch(() => {});
      expect(reload).toHaveBeenCalledWith('/gone');
    }
  });

  it('leaves other errors to the router', async () => {
    const { router, reload } = setup(new Error('a bug'));
    await router.navigateByUrl('/');
    await router.navigateByUrl('/gone').catch(() => {});
    expect(reload).not.toHaveBeenCalled();
  });

  it('never reloads on the first navigation: that page is the new build already', async () => {
    const { router, reload } = setup(STALE);
    await router.navigateByUrl('/gone').catch(() => {});
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('reloadIfStale', () => {
  /** A router that has made `navigations` navigations, and a wrapped import failing with `error`. */
  async function loaded(navigations: number, error: Error) {
    const { router, reload } = setup(error);
    for (let i = 0; i < navigations; i++) await router.navigateByUrl(i % 2 ? '/?page=2' : '/');
    const load = TestBed.runInInjectionContext(() => reloadIfStale(() => Promise.reject(error)));
    return { load, reload };
  }

  it('reloads the page it is on when the chunk is gone, and still fails', async () => {
    const { load, reload } = await loaded(2, STALE);
    await expect(load()).rejects.toBe(STALE);
    expect(reload).toHaveBeenCalledWith('/?page=2');
  });

  it('never on the first page: that page is the new build already', async () => {
    const { load, reload } = await loaded(1, STALE);
    await expect(load()).rejects.toBe(STALE);
    expect(reload).not.toHaveBeenCalled();
  });

  it('leaves other errors alone', async () => {
    const bug = new Error('a bug');
    const { load, reload } = await loaded(2, bug);
    await expect(load()).rejects.toBe(bug);
    expect(reload).not.toHaveBeenCalled();
  });

  it('passes a load that works straight through', async () => {
    setup(STALE);
    const load = TestBed.runInInjectionContext(() => reloadIfStale(() => Promise.resolve(42)));
    expect(await load()).toBe(42);
  });
});
