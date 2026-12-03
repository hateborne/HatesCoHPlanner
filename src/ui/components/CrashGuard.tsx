import { Component, type ReactNode } from 'react';
import { APP_COMMIT, versionLabel } from '../../version.ts';

/** The props of CrashGuard. */
interface CrashGuardProps {
  children: ReactNode; // the app it guards
}

/**
 * Last line of defence: if rendering throws (a build the checks didn't catch, a data mismatch),
 * show what happened and offer to clear the remembered build instead of leaving a blank page --
 * otherwise the same saved build would blank the app again on every reload.
 */
export class CrashGuard extends Component<CrashGuardProps, { error: Error | null }> {
  state = { error: null as Error | null };

  // React calls this when a child throws while rendering: keeps the error so render shows the fallback
  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  // logs the error to the console (the details stay out of the page's message)
  componentDidCatch(error: Error) {
    console.error('planner crashed:', error);
  }

  private reset = () => {
    for (const get of [() => sessionStorage, () => localStorage]) {
      try {
        get().removeItem('hcp.current');
      } catch {
        /* storage unavailable */
      }
    }
    // this page without its share code, as a full URL: a path alone that starts with "//" (Pages
    // also serves //HatesCoHPlanner/) would be read as another host
    const here = new URL(location.href);
    here.hash = '';
    location.replace(here.href);
  };

  /**
   * Draws the children, or the crash page once one of them has thrown.
   *
   * @return The children; or a page with the error message, Reload, Clear remembered build and the
   *   release's version.
   */
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: '#000814',
          color: '#cfe8ff',
          fontFamily: "'Montreal', Verdana, sans-serif",
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
        }}
      >
        <div style={{ maxWidth: 640, textAlign: 'center' }}>
          <h1 style={{ color: '#ffd200', fontSize: 26 }}>Something went wrong</h1>
          <p style={{ fontSize: 16, lineHeight: 1.4 }}>
            The planner hit an error showing this build ({this.state.error.message}). Reloading may help; if it keeps
            happening, clear the remembered build and start fresh. Builds saved in the build menu are kept.
          </p>
          <p style={{ display: 'flex', gap: 12, justifyContent: 'center' }}>
            <button className="info-button" style={{ position: 'static' }} onClick={() => location.reload()}>
              Reload
            </button>
            <button className="info-button" style={{ position: 'static' }} onClick={this.reset}>
              Clear remembered build
            </button>
          </p>
          {/* so a screenshot of this page says which release crashed */}
          <p style={{ fontSize: 13, opacity: 0.6 }}>
            Hate&apos;s CoH Planner {versionLabel()}
            {APP_COMMIT ? ` (${APP_COMMIT})` : ''}
          </p>
        </div>
      </div>
    );
  }
}
