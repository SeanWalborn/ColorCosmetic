import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { accountApi, ApiError, accountsConfigured, destination, type Profile } from '../api/accounts';

function AccountFields({ invitation = false }: { invitation?: boolean }) {
  return <>
    <label>First name<input name="firstName" autoComplete="given-name" required maxLength={100}/></label>
    <label>Last name<input name="lastName" autoComplete="family-name" required maxLength={100}/></label>
    {invitation && <label>Job title<input name="jobTitle" autoComplete="organization-title" maxLength={100}/></label>}
  </>;
}

export default function Account({ mode }: { mode: 'login' | 'signup' | 'reset-request' | 'reset' | 'invitation' }) {
  const { token } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState(false);
  const newPassword = mode === 'signup' || mode === 'reset' || (mode === 'invitation' && !existing);
  const headings = { login: 'Log In', signup: 'Create Company Account', 'reset-request': 'Request a Password Reset',
    reset: 'Set a New Password', invitation: 'Accept Company Invitation' };

  const [retry, setRetry] = useState(false);
  const [checking, setChecking] = useState(accountsConfigured && (mode === 'login' || mode === 'signup'));
  useEffect(() => {
    if (!checking) return;
    let active = true;
    accountApi<Profile>('/me').then(profile => {
      if (active) navigate(destination(profile), { replace: true });
    }).catch(reason => {
      if (!active) return;
      if (!(reason instanceof ApiError && reason.status === 401)) {
        setError(reason.message);
        setRetry(true);
      }
      setChecking(false);
    });
    return () => { active = false; };
  }, [checking, navigate]);

  if (checking) return <p role="status">Checking session…</p>;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setRetry(false);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (newPassword && fields.password !== fields.confirmation) throw new Error('The passwords must match.');
      if (mode === 'login') {
        await accountApi('/login', { method: 'POST', body: fields });
        const profile = await accountApi<Profile>('/me');
        navigate(destination(profile), { replace: true });
      } else if (mode === 'signup') {
        const result = await accountApi<{ companyId: string }>('/signup', { method: 'POST', body: fields });
        navigate(`/company/${result.companyId}`, { replace: true });
      } else if (mode === 'invitation') {
        const result = await accountApi<{ companyId: string }>('/invitations/accept', {
          method: 'POST', body: { token, profile: existing ? undefined : fields },
        });
        navigate(`/company/${result.companyId}`, { replace: true });
      } else if (mode === 'reset-request') {
        await accountApi('/reset-request', { method: 'POST', body: fields });
        setNotice('If the email is registered, a reset link will be sent.');
      } else {
        await accountApi('/reset', { method: 'POST', body: { ...fields, token } });
        navigate('/about/login', { replace: true });
      }
    } catch (reason) {
      setRetry((mode === 'login' || mode === 'signup') && reason instanceof ApiError && reason.status >= 500);
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="item-card account-panel">
    <h1>{headings[mode]}</h1>
    {!accountsConfigured ? <p>Company accounts are unavailable in this build.</p> : <form className="item-fields" onSubmit={submit}>
      {mode === 'signup' && <>
        <label>Company name<input name="companyName" autoComplete="organization" required maxLength={100}/></label>
        <label>Company email<input name="companyEmail" type="email" required maxLength={254}/></label>
      </>}
      {(mode === 'signup' || (mode === 'invitation' && !existing)) && <AccountFields invitation={mode === 'invitation'}/>}
      {['signup', 'login', 'reset-request'].includes(mode) &&
        <label>{mode === 'signup' ? 'Administrator email' : 'Email'}<input name="email" type="email" autoComplete="username" required maxLength={254}/></label>}
      {mode === 'invitation' && <label><input type="checkbox" checked={existing} onChange={event => setExisting(event.target.checked)}/> Use my signed-in account</label>}
      {(newPassword || mode === 'login') && <label>Password<input name="password" type="password" required minLength={newPassword ? 12 : 1}
        maxLength={128} autoComplete={newPassword ? 'new-password' : 'current-password'}/></label>}
      {newPassword && <label>Confirm password<input name="confirmation" type="password" required minLength={12} maxLength={128} autoComplete="new-password"/></label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {retry && <button type="button" className="secondary-button" onClick={() => {
        setError('');
        setRetry(false);
        setChecking(true);
      }}>Retry connection</button>}
      {notice && <p role="status">{notice}</p>}
      <button className="primary-button" disabled={busy}>{headings[mode]}</button>
    </form>}
    {accountsConfigured && mode === 'login' && <Link className="text-link" to="/account/reset-request">Forgot password?</Link>}
    <Link className="text-link" to="/demo">Explore Demo</Link>
  </section>;
}
