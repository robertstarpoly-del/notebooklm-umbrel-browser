import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import RFB from '@novnc/novnc';
import {
  AlertCircle,
  BookOpen,
  ChevronRight,
  Keyboard,
  LockKeyhole,
  Monitor,
  MoreHorizontal,
  MousePointer2,
  RotateCw,
  X,
} from 'lucide-react';

type RemoteTab = { id: string; title: string; url: string; active: boolean; primary: boolean };
type SessionStatus = 'starting' | 'connected' | 'offline';
type Session = { status: SessionStatus; tabs: RemoteTab[]; csrfToken: string; message?: string };
type RfbClient = InstanceType<typeof RFB>;

const basePath = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;
const endpoint = (path: string) => new URL(`${basePath}${path}`, window.location.origin).toString();
const socketEndpoint = (token: string) => {
  const url = new URL(`${basePath}_notebooklm/websockify`, window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('token', token);
  return url.toString();
};

function App() {
  const screenRef = useRef<HTMLDivElement>(null);
  const rfbRef = useRef<RfbClient | null>(null);
  const requestLock = useRef(false);
  const composingText = useRef(false);
  const [session, setSession] = useState<Session | null>(null);
  const [fetchError, setFetchError] = useState(false);
  const [rfbStatus, setRfbStatus] = useState<'idle' | 'connecting' | 'connected' | 'error'>('idle');
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [screenTouch, setScreenTouch] = useState(true);
  const [retryKey, setRetryKey] = useState(0);
  const [busyTab, setBusyTab] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);

  const refreshSession = useCallback(async (quiet = false) => {
    if (requestLock.current) return;
    requestLock.current = true;
    try {
      const response = await fetch(endpoint('_notebooklm/api/session'), {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error(`Session request failed (${response.status})`);
      const data = (await response.json()) as Session;
      if (
        !['starting', 'connected', 'offline'].includes(data.status) ||
        !Array.isArray(data.tabs) ||
        typeof data.csrfToken !== 'string'
      ) {
        throw new Error('Unexpected session response');
      }
      setSession(data);
      setFetchError(false);
    } catch {
      setFetchError(true);
      setSession(null);
      if (!quiet) setRfbStatus('error');
    } finally {
      requestLock.current = false;
    }
  }, []);

  useEffect(() => {
    void refreshSession();
    const poll = window.setInterval(() => void refreshSession(true), 5000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshSession(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refreshSession, retryKey]);

  useEffect(() => {
    if (!session || session.status !== 'connected' || !screenRef.current) {
      rfbRef.current?.disconnect();
      rfbRef.current = null;
      setRfbStatus(session?.status === 'starting' ? 'connecting' : 'idle');
      return;
    }
    let client: RfbClient;
    try {
      setRfbStatus('connecting');
      client = new RFB(screenRef.current, socketEndpoint(session.csrfToken));
      rfbRef.current = client;
      client.scaleViewport = true;
      client.resizeSession = false;
      client.clipViewport = false;
      client.showDotCursor = true;
      const onConnect = () => setRfbStatus('connected');
      const onDisconnect = () => {
        setRfbStatus('error');
        rfbRef.current = null;
      };
      const onSecurityFailure = () => setRfbStatus('error');
      client.addEventListener('connect', onConnect);
      client.addEventListener('disconnect', onDisconnect);
      client.addEventListener('securityfailure', onSecurityFailure);
      return () => {
        client.removeEventListener('connect', onConnect);
        client.removeEventListener('disconnect', onDisconnect);
        client.removeEventListener('securityfailure', onSecurityFailure);
        if (rfbRef.current === client) rfbRef.current = null;
        try { client.disconnect(); } catch { /* connection already dropped */ }
      };
    } catch {
      setRfbStatus('error');
      return;
    }
  }, [session?.status, session?.csrfToken, retryKey]);

  const runTabAction = async (tab: RemoteTab, action: 'activate' | 'close') => {
    if (busyTab) return;
    setBusyTab(tab.id);
    setActionError('');
    try {
      const response = await fetch(endpoint(`_notebooklm/api/tabs/${encodeURIComponent(tab.id)}`) + (action === 'activate' ? '/activate' : ''), {
        method: action === 'activate' ? 'POST' : 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-Session-Token': session?.csrfToken ?? '' },
      });
      if (!response.ok) throw new Error(`Could not ${action === 'activate' ? 'switch to' : 'close'} this tab.`);
      await refreshSession(true);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Tab action failed. Try again.');
    } finally {
      setBusyTab(null);
    }
  };

  const reconnect = async () => {
    rfbRef.current?.disconnect();
    rfbRef.current = null;
    setRfbStatus('connecting');
    await refreshSession();
    setRetryKey((key) => key + 1);
  };

  const sendKey = (keysym: number) => {
    const client = rfbRef.current;
    if (!client || rfbStatus !== 'connected') return;
    client.sendKey(keysym, null, true);
    client.sendKey(keysym, null, false);
  };

  const sendText = (value: string) => {
    const client = rfbRef.current;
    if (!client || rfbStatus !== 'connected') return;
    for (const character of value) {
      const codePoint = character.codePointAt(0);
      if (codePoint === undefined || codePoint < 0x20) continue;
      const keysym = codePoint <= 0xff ? codePoint : 0x01000000 | codePoint;
      client.sendKey(keysym, null, true);
      client.sendKey(keysym, null, false);
    }
  };

  const handleSoftKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      sendKey(0xff0d);
      event.currentTarget.value = '';
      return;
    }
    if (event.key === 'Backspace') {
      event.preventDefault();
      sendKey(0xff08);
      return;
    }
  };

  const connected = rfbStatus === 'connected';
  const status = fetchError ? 'offline' : (session?.status ?? 'starting');
  const previewOffline = status === 'offline' && session?.message?.includes('runs in the Umbrel container');
  const statusText = fetchError
    ? 'Umbrel unavailable'
    : previewOffline
      ? 'Umbrel-only runtime'
    : status === 'connected'
      ? connected ? 'Remote screen live' : 'Opening remote screen'
      : status === 'starting' ? 'Starting on Umbrel' : 'Device offline';

  const renderKeyboardPanel = (prefix: 'desktop' | 'mobile') => keyboardOpen && connected ? (
    <div className="keyboard-panel">
      <div className="keyboard-head"><span className="keyboard-title">Quick keys</span><ChevronRight size={14} /></div>
      <div className="key-grid">
        <button className="key-button" data-testid={`button-${prefix}-key-escape`} type="button" onClick={() => sendKey(0xff1b)}>Esc</button>
        <button className="key-button" data-testid={`button-${prefix}-key-tab`} type="button" onClick={() => sendKey(0xff09)}>Tab</button>
        <button className="key-button" data-testid={`button-${prefix}-key-enter`} type="button" onClick={() => sendKey(0xff0d)}>Enter</button>
        <button className="key-button" data-testid={`button-${prefix}-key-backspace`} type="button" onClick={() => sendKey(0xff08)}>⌫</button>
        <button className="key-button" data-testid={`button-${prefix}-key-left`} type="button" onClick={() => sendKey(0xff51)}>←</button>
        <button className="key-button" data-testid={`button-${prefix}-key-up`} type="button" onClick={() => sendKey(0xff52)}>↑</button>
        <button className="key-button" data-testid={`button-${prefix}-key-right`} type="button" onClick={() => sendKey(0xff53)}>→</button>
        <button className="key-button" data-testid={`button-${prefix}-key-down`} type="button" onClick={() => sendKey(0xff54)}>↓</button>
        <button className="key-button" data-testid={`button-${prefix}-key-space`} type="button" onClick={() => sendKey(0x20)}>Space</button>
      </div>
      <input
        className="soft-input"
        data-testid={`input-${prefix}-remote-text`}
        aria-label="Type text to send to remote browser"
        placeholder="Tap here to type…"
        onKeyDown={handleSoftKey}
        onChange={(event) => {
          const value = event.currentTarget.value;
          if (value && !composingText.current) {
            sendText(value);
            event.currentTarget.value = '';
          }
        }}
        onCompositionStart={() => { composingText.current = true; }}
        onCompositionEnd={(event) => {
          composingText.current = false;
          const value = event.currentTarget.value;
          if (value) {
            sendText(value);
            event.currentTarget.value = '';
          }
        }}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="send"
      />
    </div>
  ) : null;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><BookOpen size={17} strokeWidth={2.1} /></div>
          <div>NotebookLM <small>UMBREL · REMOTE</small></div>
        </div>
        <div className="device-pill">
          <span className={`status-dot ${connected ? 'connected' : fetchError || status === 'offline' ? 'offline' : ''}`} />
          <span>{statusText}</span>
        </div>
      </header>

      <section className="workspace">
        <div className="browser-column">
          <div className="tab-strip" role="group" aria-label="Remote browser tabs">
            {session?.tabs.length ? session.tabs.map((tab) => (
              <div className={`tab-item ${tab.active ? 'active' : ''}`} key={tab.id}>
                <button
                  type="button"
                  aria-pressed={tab.active}
                  className="tab"
                  disabled={Boolean(busyTab)}
                  title={tab.url}
                  onClick={() => !tab.active && void runTabAction(tab, 'activate')}
                >
                  <span className="tab-label">{tab.title || tab.url}</span>
                </button>
                {!tab.primary && (
                  <button
                    aria-label={`Close ${tab.title || 'tab'}`}
                    type="button"
                    className="tab-close"
                    disabled={Boolean(busyTab)}
                    onClick={() => void runTabAction(tab, 'close')}
                  >
                    {busyTab === tab.id ? <RotateCw size={13} className="spin" /> : <X size={13} />}
                  </button>
                )}
              </div>
            )) : session && !fetchError ? (
              <div className="empty-tabs">No remote tabs are open</div>
            ) : (
              <div className="empty-tabs">Connecting to remote browser</div>
            )}
          </div>

          <div className={`screen-frame ${connected ? 'connected' : ''}`}>
            <div
              className="remote-screen"
              ref={screenRef}
              aria-label="Remote Chromium screen"
              style={{ touchAction: screenTouch ? 'none' : 'auto' }}
              onPointerDown={() => {
                const canvas = screenRef.current?.querySelector('canvas');
                canvas?.focus();
              }}
            />
            {!connected && !fetchError && status !== 'offline' && (
              <div className="screen-skeleton" aria-hidden="true">
                <div className="skeleton-line" /><div className="skeleton-line" />
                <div className="skeleton-line" /><div className="skeleton-line" />
                <div className="skeleton-line" />
              </div>
            )}
            {!connected && (fetchError || status === 'offline' || rfbStatus === 'error') && (
              <div className="state-card" role="status">
                <div className="state-icon"><AlertCircle size={21} /></div>
                <h1>{fetchError ? 'Can’t reach your Umbrel' : previewOffline ? 'Browser runs on Umbrel' : 'Remote browser disconnected'}</h1>
                <p>
                  {fetchError
                    ? 'Check that your Umbrel is online and the NotebookLM remote session is available.'
                    : session?.message ?? 'The screen connection ended. Your browser profile stays on Umbrel; reconnect to continue.'}
                </p>
                {!previewOffline && (
                  <button className="primary-button" type="button" onClick={() => void reconnect()}>
                    <RotateCw size={15} /> Reconnect
                  </button>
                )}
              </div>
            )}
            {!connected && !fetchError && status !== 'offline' && rfbStatus !== 'error' && (
              <div className="state-card">
                <div className="state-icon"><Monitor size={21} /></div>
                <h1>{status === 'starting' ? 'Waking up your browser' : 'Connecting to Chromium'}</h1>
                <p>{session?.message || 'The remote screen will appear here as soon as the session is ready.'}</p>
                <button className="primary-button" type="button" onClick={() => void reconnect()}>
                  <RotateCw size={14} /> {status === 'starting' ? 'Refresh status' : 'Try again'}
                </button>
              </div>
            )}
          </div>
          <div className="bottomline">
            <span className="connection-label"><span className={`status-dot ${connected ? 'connected' : fetchError || status === 'offline' ? 'offline' : ''}`} />{connected ? 'Live remote session' : statusText}</span>
            <span>SIGN-IN STAYS ON UMBREL</span>
          </div>
        </div>

        <aside className="side-panel" aria-label="Remote session controls">
          <div className="side-head">
            <div>
              <p className="panel-kicker">Remote controls</p>
              <h1 className="page-title">Your browser</h1>
            </div>
            <p className="page-subtitle">NotebookLM, right where you left it.</p>
          </div>
          <div className="divider" />
          <div className="control-row">
            <div>
              <div className="control-label">Touch input</div>
              <div className="control-hint">Tap and drag on the screen</div>
            </div>
            <button type="button" className={`icon-button ${screenTouch ? 'on' : ''}`} aria-label="Toggle touch input" aria-pressed={screenTouch} disabled={!connected} onClick={() => setScreenTouch((enabled) => !enabled)}>
              <MousePointer2 size={17} />
            </button>
          </div>
          <div className="control-row">
            <div>
              <div className="control-label">On-screen keyboard</div>
              <div className="control-hint">Send keys to remote browser</div>
            </div>
            <button data-testid="button-desktop-keyboard" type="button" className={`icon-button ${keyboardOpen ? 'on' : ''}`} aria-label="Toggle on-screen keyboard" aria-pressed={keyboardOpen} disabled={!connected} onClick={() => setKeyboardOpen((open) => !open)}>
              <Keyboard size={17} />
            </button>
          </div>
          {renderKeyboardPanel('desktop')}
          <div className="divider" />
          <button data-testid="button-desktop-reconnect" type="button" className="control-row" style={{ border: 0, background: 'transparent', padding: 0, textAlign: 'left', cursor: previewOffline ? 'not-allowed' : 'pointer' }} disabled={Boolean(previewOffline)} onClick={() => void reconnect()}>
            <div>
              <div className="control-label">Reconnect session</div>
              <div className="control-hint">Refresh the remote connection</div>
            </div>
            <span className="icon-button"><RotateCw size={16} /></span>
          </button>
          <div className="security-note"><LockKeyhole size={14} /><span>Your profile and sign-in remain on your Umbrel. This device stores no credentials.</span></div>
        </aside>
      </section>

      <div className="mobile-controls">
        {mobileControlsOpen && (
          <section className="mobile-controls-panel" aria-label="Browser controls">
            <div className="mobile-panel-heading">
              <span className={`status-dot ${connected ? 'connected' : fetchError || status === 'offline' ? 'offline' : ''}`} />
              <span className="mobile-status-text">{connected ? 'NotebookLM is live' : statusText}</span>
              <button
                data-testid="button-close-mobile-controls"
                className="mobile-close-button"
                type="button"
                aria-label="Close browser controls"
                onClick={() => setMobileControlsOpen(false)}
              >
                <X size={17} />
              </button>
            </div>
            <div className="mobile-tabs" role="group" aria-label="Remote browser tabs">
              {session?.tabs.length ? session.tabs.map((tab) => (
                <div className={`mobile-tab ${tab.active ? 'active' : ''}`} key={tab.id}>
                  <button
                    data-testid={`button-mobile-tab-${tab.id}`}
                    type="button"
                    aria-pressed={tab.active}
                    disabled={Boolean(busyTab)}
                    onClick={() => {
                      if (!tab.active) void runTabAction(tab, 'activate');
                      setMobileControlsOpen(false);
                    }}
                  >
                    <span>{tab.title || tab.url}</span>
                  </button>
                  {!tab.primary && (
                    <button
                      data-testid={`button-mobile-close-tab-${tab.id}`}
                      className="mobile-tab-close"
                      type="button"
                      aria-label={`Close ${tab.title || 'tab'}`}
                      disabled={Boolean(busyTab)}
                      onClick={() => void runTabAction(tab, 'close')}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              )) : (
                <span className="mobile-empty-tabs">{session?.message || 'Waiting for NotebookLM…'}</span>
              )}
            </div>
            <div className="mobile-control-actions">
              <button
                data-testid="button-mobile-touch"
                className={`mobile-action ${screenTouch ? 'active' : ''}`}
                type="button"
                aria-label="Toggle touch input"
                aria-pressed={screenTouch}
                disabled={!connected}
                onClick={() => setScreenTouch((enabled) => !enabled)}
              >
                <MousePointer2 size={18} />
                <span>Touch</span>
              </button>
              <button
                data-testid="button-mobile-keyboard"
                className={`mobile-action ${keyboardOpen ? 'active' : ''}`}
                type="button"
                aria-label="Toggle on-screen keyboard"
                aria-pressed={keyboardOpen}
                disabled={!connected}
                onClick={() => setKeyboardOpen((open) => !open)}
              >
                <Keyboard size={18} />
                <span>Keyboard</span>
              </button>
              <button
                data-testid="button-mobile-reconnect"
                className="mobile-action"
                type="button"
                aria-label="Reconnect remote browser"
                disabled={Boolean(previewOffline)}
                onClick={() => void reconnect()}
              >
                <RotateCw size={18} />
                <span>Reconnect</span>
              </button>
            </div>
            {renderKeyboardPanel('mobile')}
            {actionError && <div className="mobile-action-error" role="alert">{actionError}</div>}
            <div className="mobile-security-note"><LockKeyhole size={13} /><span>Your sign-in stays on Umbrel.</span></div>
          </section>
        )}
        <button
          data-testid="button-mobile-controls"
          className={`mobile-controls-trigger ${mobileControlsOpen ? 'open' : ''}`}
          type="button"
          aria-label={mobileControlsOpen ? 'Close browser controls' : 'Open browser controls'}
          aria-expanded={mobileControlsOpen}
          onClick={() => setMobileControlsOpen((open) => !open)}
        >
          {mobileControlsOpen ? <X size={19} /> : <MoreHorizontal size={21} />}
        </button>
      </div>

      {actionError && <div className="toast-error" role="alert">{actionError}</div>}
    </main>
  );
}

export default App;
