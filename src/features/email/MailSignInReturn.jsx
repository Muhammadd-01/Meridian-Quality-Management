import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, AlertTriangle } from 'lucide-react';
import { returnFromSignIn } from '../../lib/mailSignIn';

/**
 * Where Google and Microsoft send their window back to (/email/google,
 * /email/microsoft). It hands the answer to the CRM tab that opened it and closes;
 * it saves nothing itself.
 */
export default function MailSignInReturn() {
  const [result, setResult] = useState('waiting');

  useEffect(() => {
    let live = true;
    returnFromSignIn().then((received) => {
      if (!live) return;
      setResult(received ? 'done' : 'lost');
      if (received) window.close();
    });
    return () => { live = false; };
  }, []);

  const [Icon, text] = {
    waiting: [Loader2, 'Finishing…'],
    done: [CheckCircle2, 'Done. You can close this window and go back to the CRM.'],
    lost: [AlertTriangle, 'The CRM tab that started this isn’t open any more. Close this window, then connect again in Settings → Email.'],
  }[result];

  return (
    <main className="min-h-screen grid place-items-center p-6">
      <p role="status" className="max-w-sm text-center text-sm text-gray-700">
        <Icon size={28} className={`mx-auto mb-3 text-teal-700 ${result === 'waiting' ? 'animate-spin' : ''}`} aria-hidden="true" />
        {text}
      </p>
    </main>
  );
}
