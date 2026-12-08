import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, Loader2, Lock, Mail, MailCheck, RotateCw, Send, ShieldCheck } from 'lucide-react';
import AuthLayout, { AuthField } from './AuthLayout';
import PasswordChecklist, { passwordProblem } from '../../components/ui/PasswordChecklist';
import { useAuth } from '../../lib/auth';
import { friendlyMessage } from '../../lib/errors';

const RESEND_COOLDOWN = 60; // Supabase allows one email about every 60 seconds
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const HEADINGS = {
  email: { title: 'Forgot your password?', subtitle: 'Enter your work email and we’ll send you a code.' },
  code: { title: 'Enter your code', subtitle: 'Use the code from the email to continue.' },
  password: { title: 'Choose a new password', subtitle: 'You’ll use it the next time you sign in.' },
};

/**
 * Forgotten password by emailed code (no link): email → code → new password.
 * `onDone(email)` runs once the password is changed, `onBack(email)` on cancel.
 */
export default function ForgotPassword({ initialEmail = '', onDone, onBack }) {
  const { forgotPassword, verifyResetCode, resetPassword } = useAuth();
  const [step, setStep] = useState('email'); // 'email' | 'code' | 'password'
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [ticket, setTicket] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(''); // '' | 'send' | 'submit'
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState('');
  const form = useRef(null);

  useEffect(() => { form.current?.querySelector('input')?.focus(); }, [step]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown(c => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const run = async (kind, action, fallback) => {
    if (busy) return;
    setBusy(kind);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(friendlyMessage(err, fallback));
      if (kind === 'send' && err.status === 429) setCooldown(RESEND_COOLDOWN);
      if (err.code === 'reset_expired') { setStep('email'); setCode(''); setTicket(''); }
    } finally {
      setBusy('');
    }
  };

  const sendCode = () => run('send', async () => {
    await forgotPassword(email.trim());
    setCode('');
    setCooldown(RESEND_COOLDOWN);
    setStep('code');
  }, 'We couldn’t send the code. Please try again shortly.');

  const submit = (e) => {
    e.preventDefault();
    if (step === 'email') {
      if (!EMAIL_RE.test(email.trim())) { setError('Enter a valid work email address.'); return; }
      if (cooldown === 0) sendCode();
    } else if (step === 'code') {
      if (code.length < 6) { setError('Enter the code from the email.'); return; }
      run('submit', async () => {
        const result = await verifyResetCode(email.trim(), code);
        setTicket(result.ticket);
        setStep('password');
      }, 'That code didn’t work. Please try again.');
    } else {
      const problem = passwordProblem(password) || (password !== confirm ? 'The two passwords don’t match.' : '');
      if (problem) { setError(problem); return; }
      run('submit', async () => {
        await resetPassword(ticket, password);
        onDone(email.trim());
      }, 'Your password wasn’t changed. Please try again.');
    }
  };

  const edit = (set) => (e) => { set(e.target.value); setError(''); };
  const spinner = <Loader2 size={16} className="animate-spin" aria-hidden="true" />;

  return (
    <AuthLayout eyebrow="Password reset" {...HEADINGS[step]}>
      <form ref={form} onSubmit={submit} noValidate className="auth-form space-y-4 animate-fade-in">
        {step === 'email' && (
          <AuthField id="reset-email" label="Work email" icon={Mail} type="email" autoComplete="email" value={email} onChange={edit(setEmail)} placeholder="name@company.com" />
        )}

        {step === 'code' && (
          <>
            <div className="flex items-start gap-3 rounded-xl bg-primary-50 border border-primary-200 p-3.5">
              <MailCheck size={18} className="text-brand mt-0.5 shrink-0" aria-hidden="true" />
              <p className="text-[13px] text-gray-700 leading-snug min-w-0 break-words">
                If an account exists for <strong className="text-gray-900">{email.trim()}</strong>, a code is on its way. Check your spam folder too.
              </p>
            </div>
            <AuthField
              id="reset-code" label="Code from the email" icon={KeyRound} inputMode="numeric" autoComplete="one-time-code" maxLength={10}
              value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, '')); setError(''); }}
              placeholder="Enter the code"
            />
          </>
        )}

        {step === 'password' && (
          <>
            <AuthField
              id="reset-password" label="New password" icon={Lock} type={show ? 'text' : 'password'} autoComplete="new-password" maxLength={72}
              value={password} onChange={edit(setPassword)}
              trailing={(
                <button type="button" onClick={() => setShow(s => !s)} className="btn-icon w-8 h-8" aria-label={show ? 'Hide passwords' : 'Show passwords'} aria-pressed={show}>
                  {show ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              )}
            />
            <AuthField id="reset-confirm" label="Confirm new password" icon={Lock} type={show ? 'text' : 'password'} autoComplete="new-password" maxLength={72} value={confirm} onChange={edit(setConfirm)} />
            <PasswordChecklist password={password} />
          </>
        )}

        {error && <p role="alert" className="form-error !mt-3">{error}</p>}

        <button type="submit" disabled={!!busy || (step === 'email' && cooldown > 0)} className="btn-primary w-full !py-3 !text-sm !rounded-xl">
          {step === 'email' && (busy ? <>{spinner} Sending…</> : <><Send size={16} aria-hidden="true" /> {cooldown > 0 ? `Send code in ${cooldown}s` : 'Send code'}</>)}
          {step === 'code' && (busy === 'submit' ? <>{spinner} Checking…</> : <><ShieldCheck size={16} aria-hidden="true" /> Continue</>)}
          {step === 'password' && (busy ? <>{spinner} Saving…</> : <><ShieldCheck size={16} aria-hidden="true" /> Change password</>)}
        </button>

        <div className="flex items-center justify-between gap-3 text-[12.5px]">
          <button type="button" onClick={() => onBack(email.trim())} className="inline-flex items-center gap-1 font-semibold text-gray-500 hover:text-gray-800 transition-colors">
            <ArrowLeft size={14} aria-hidden="true" /> Back to sign in
          </button>
          {step === 'code' && (
            <button type="button" onClick={sendCode} disabled={cooldown > 0 || !!busy} className="inline-flex items-center gap-1 font-semibold text-brand hover:text-brand-strong disabled:text-gray-400 transition-colors">
              <RotateCw size={13} className={busy === 'send' ? 'animate-spin' : ''} aria-hidden="true" />
              {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
            </button>
          )}
        </div>
      </form>
    </AuthLayout>
  );
}
