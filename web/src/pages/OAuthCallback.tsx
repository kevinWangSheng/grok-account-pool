import { useEffect, useState } from 'react';
import { runDomainMutation, stateForError } from '../api';
import { StateBlock } from '../components';
import { storeWorkflow } from '../App';
import type { Navigate } from '../App';

export function OAuthCallbackPage({ navigate }: { navigate: Navigate }) {
  const [phase, setPhase] = useState<'working' | 'done' | 'failed'>('working');
  const [message, setMessage] = useState('Completing authorization…');

  useEffect(() => {
    // code/state are use-and-discard: strip them from the URL immediately and
    // never persist them anywhere.
    const params = new URLSearchParams(location.search);
    const state = params.get('state');
    const code = params.get('code');
    const error = params.get('error');
    history.replaceState({}, '', '/oauth/callback');
    void runDomainMutation('completeAuthorization', { body: { state, code, error }, ifMatch: 'revision-0' })
      .then(outcome => {
        const result = outcome.data as { deduplicated?: boolean };
        storeWorkflow(null);
        setPhase('done');
        setMessage(result?.deduplicated ? 'This account was already in the pool — it is refreshed and ready.' : 'The account is signed in and joins the pool rotation.');
      })
      .catch(cause => {
        setPhase('failed');
        setMessage(stateForError(cause).message);
      });
  }, []);

  return (
    <div style={{ maxWidth: 560, margin: '48px auto', padding: '0 20px' }} data-surface="oauth-callback" data-surface-state={phase === 'working' ? 'loading' : phase === 'done' ? 'ready' : 'error'}>
      <div className="panel">
        {phase === 'working' ? (
          <div className="state" role="status"><div className="glyph" aria-hidden="true">⏳</div><h2>Completing sign-in…</h2><p>{message}</p></div>
        ) : phase === 'done' ? (
          <div className="state">
            <div className="glyph" aria-hidden="true">⚡</div>
            <h2>Authorization completed</h2>
            <p>{message} You can close this tab.</p>
            <div className="actions">
              <a className="btn btn-primary" href="/accounts" onClick={event => { event.preventDefault(); navigate('/accounts'); }}>Back to accounts</a>
            </div>
          </div>
        ) : (
          <StateBlock kind="error" tone="bad" glyph="⛔" title="Authorization couldn't complete"
            body={message}
            actions={[{ label: 'Start over', primary: true, onClick: () => navigate('/accounts') }]}
            provenance="completeAuthorization" />
        )}
      </div>
    </div>
  );
}
