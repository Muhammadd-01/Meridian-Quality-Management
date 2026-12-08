import React from 'react';
import { Check, X } from 'lucide-react';

const RULES = [
  { label: 'At least 8 characters', test: (p) => p.length >= 8 },
  { label: 'Upper and lower case letters', test: (p) => /[a-z]/.test(p) && /[A-Z]/.test(p) },
  { label: 'A number', test: (p) => /\d/.test(p) },
  { label: 'A symbol (e.g. ! @ # %)', test: (p) => /[^A-Za-z0-9]/.test(p) },
];

/** Same rule as the server: 8+ characters and three of lower, upper, digit, symbol. Empty string when fine. */
export function passwordProblem(p) {
  if (p.length < 8) return 'The new password must be at least 8 characters.';
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(re => re.test(p)).length;
  return classes < 3 ? 'Use at least three of: lower case, upper case, a number, a symbol.' : '';
}

/** Live tick list under a new-password field. */
export default function PasswordChecklist({ password }) {
  return (
    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
      {RULES.map(r => {
        const ok = r.test(password);
        return (
          <li key={r.label} className={`flex items-center gap-1.5 text-2xs ${ok ? 'text-success-700' : 'text-gray-400'}`}>
            {ok ? <Check size={12} aria-hidden="true" /> : <X size={12} aria-hidden="true" />} {r.label}
          </li>
        );
      })}
    </ul>
  );
}
