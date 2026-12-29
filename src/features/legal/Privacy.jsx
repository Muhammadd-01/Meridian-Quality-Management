import React from 'react';
import { useDocumentMeta } from '../../lib/seo';

const CONTACT = 'meridianqmp@gmail.com';
const UPDATED = '29 December 2026';

/**
 * Public privacy page (/privacy), linked from Google's "Connect with Google"
 * screen. It must describe what the CRM really does: change it together with
 * backend/Meridian.Api/Features/Email when that changes.
 */
export default function Privacy() {
  useDocumentMeta('/privacy');
  return (
    <main className="min-h-screen bg-surface-canvas px-5 py-10 sm:py-14">
      <article className="card max-w-3xl mx-auto p-6 sm:p-10 text-sm leading-relaxed text-gray-700">
        <img src="/brand/meridian-logo.png" alt="Meridian Quality Management Professionals" width="570" height="247" className="h-14 w-auto logo-light" />
        <img src="/brand/meridian-logo-on-dark.png" alt="" width="570" height="247" className="h-14 w-auto logo-dark" />
        <h1 className="font-display text-[28px] leading-tight font-extrabold tracking-tight text-gray-900 mt-6">Privacy policy</h1>
        <p className="text-xs text-gray-500 mt-1.5">Meridian CRM · Last updated {UPDATED}</p>
        <p className="mt-5">
          Meridian CRM is the internal workspace of Meridian Quality Management Professionals (“we”). Our team uses it to manage
          clients, sales and projects. This page explains what the CRM does with your information, including your Google account
          if you connect it.
        </p>

        <Section title="When you connect your Google account">
          <p>Connecting is optional. It lets you send email from the CRM using your own Gmail address. We ask Google for permission to:</p>
          <List items={[
            'see your email address, so the CRM knows which address you send from;',
            'send email on your behalf, only when you press Send in the CRM.',
          ]} />
          <p>The CRM can’t read, search, change or delete the emails in your Gmail account, and never sees your Google password.</p>
        </Section>

        <Section title="What we store">
          <List items={[
            'Your connected email address and the name shown to the people you write to.',
            'The permission key Google gives us for sending. It is encrypted before it is stored.',
            'A copy of each email you send from the CRM: recipients, subject, message and time. In the CRM, only you can see it on your Emails page.',
          ]} />
          <p>The same applies if you connect a Microsoft account. If you connect another provider with an app password, we store that password encrypted instead of a permission key.</p>
        </Section>

        <Section title="How we use Google data">
          <p>We use it only to send the emails you write and to show you which account is connected. We don’t sell it, use it for advertising, or use it to train AI models.</p>
          <p>
            Meridian CRM’s use and transfer to any other app of information received from Google APIs will adhere to
            the <Ext href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</Ext>, including the Limited Use requirements.
          </p>
        </Section>

        <Section title="Who else handles it">
          <p>We share information only with the services that run the CRM: Supabase (database and sign-in), Vercel (website hosting), and Google or Microsoft (delivering the emails you send). We may also disclose information if the law requires it.</p>
          <p>If you type a company email address in Settings, the CRM looks up the part after the @ through Google’s public DNS service, to find out who provides that email. Your full address isn’t sent.</p>
        </Section>

        <Section title="Other information in the CRM">
          <p>The CRM also holds your work account (name, sign-in email, job title, phone and photo) and the records our team enters, such as clients, contacts, deals, tasks and attendance. What each person can see depends on their role. Your browser stores what it needs to keep you signed in and remember your settings.</p>
        </Section>

        <Section title="Disconnecting and deleting">
          <List items={[
            'Go to Settings → Email → Disconnect. This deletes your connected address and permission key from the CRM, and asks Google to withdraw the permission.',
            <>You can also remove the CRM’s access at any time in your <Ext href="https://myaccount.google.com/connections">Google account</Ext>.</>,
            'Copies of emails you already sent stay in the CRM as business records. To ask for them, or other information about you, to be corrected or deleted, contact us.',
          ]} />
        </Section>

        <Section title="Contact">
          <p>Questions or requests: <a href={`mailto:${CONTACT}`} className="font-semibold text-brand hover:underline">{CONTACT}</a>. If we change this policy, we will update this page and the date above.</p>
        </Section>
      </article>
    </main>
  );
}

function Section({ title, children }) {
  return (
    <section className="mt-7 space-y-2.5">
      <h2 className="text-base font-bold text-gray-900">{title}</h2>
      {children}
    </section>
  );
}

function List({ items }) {
  return <ul className="list-disc ps-5 space-y-1.5">{items.map((item, i) => <li key={i}>{item}</li>)}</ul>;
}

function Ext({ href, children }) {
  return <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-brand hover:underline">{children}</a>;
}
