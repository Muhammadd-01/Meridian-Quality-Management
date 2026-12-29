# Meridian CRM

The CRM and team workspace for Meridian Quality Management. It covers leads, deals, accounts and contacts,
quotations and purchase orders, tasks and timesheets, attendance, leave requests, reminders, daily
reports, calendar and chat.

| Part | Technology | Folder |
|------|------------|--------|
| Web app | React 18, Vite 6, Tailwind 3 | [`src/`](src/) |
| API | ASP.NET Core 10 | [`backend/`](backend/) |
| Database and sign-in | Supabase (Postgres with Row Level Security, Supabase Auth) | [`supabase/`](supabase/) |
| WhatsApp linking (optional) | Node service using Baileys | [`whatsapp-service/`](whatsapp-service/) |

```
React app ──/api──▶ Meridian.Api ──(user's own token)──▶ Supabase ──▶ Postgres (RLS)
```

The API checks each signed-in user's role and forwards their token to Supabase. Postgres Row Level
Security determines which rows they can read and change.

## Getting started

You need **Node.js 20+** and the **.NET 10 SDK**.

```bash
npm ci
npm run dev        # starts the API (:5080), the WhatsApp service (:5090) and the web app (:5173)
```

Open the local URL Vite prints, usually http://localhost:5173. The web app reaches the API through
Vite's `/api` proxy. To check that the API can reach Supabase, open http://localhost:5080/health.

Other scripts:

| Command | What it does |
|---------|--------------|
| `npm run dev:web` | Web app only |
| `npm run dev:api` | API only |
| `npm run dev:whatsapp` | WhatsApp service only |
| `npm run build` | Generate the production frontend in `dist/` |
| `dotnet test backend/Meridian.slnx` | Run the API tests |

Copy [`.env.example`](.env.example) to `.env` to configure the frontend site URL or API address. The API
reads its defaults from [`backend/Meridian.Api/appsettings.json`](backend/Meridian.Api/appsettings.json).
For a different Supabase project, set `Supabase__Url` and `Supabase__AnonKey` in the API process
environment before starting it. Store secrets such as `Supabase:ServiceRoleKey` and
`DataProtection:Secret` in .NET user secrets or the deployment environment.

## Database setup

Apply the SQL scripts from the Supabase dashboard's SQL Editor. For a fresh project, follow this order.

1. [`schema.sql`](supabase/schema.sql): accounts, contacts, leads, deals
2. [`roles.sql`](supabase/roles.sql): profiles and roles (put your email on the `>>>` line to become Admin)
3. [`profiles-update.sql`](supabase/profiles-update.sql), [`users-update.sql`](supabase/users-update.sql), [`email-update.sql`](supabase/email-update.sql), [`company-email.sql`](supabase/company-email.sql)
4. [`record-ownership.sql`](supabase/record-ownership.sql): each user sees only what they created (put your email on the `>>>` line)
5. [`tasks-followups.sql`](supabase/tasks-followups.sql)
6. [`more-private-tables.sql`](supabase/more-private-tables.sql), [`team-pages.sql`](supabase/team-pages.sql), [`reminders.sql`](supabase/reminders.sql), [`work-schedules.sql`](supabase/work-schedules.sql), [`leaves-reports-calendar-chat.sql`](supabase/leaves-reports-calendar-chat.sql)
7. [`share-with-assignee.sql`](supabase/share-with-assignee.sql) after the tables exist. Reapply it after updating any of the covered table scripts.

For an existing project with an older version of `team-pages.sql`, apply
[`attendance-team-view.sql`](supabase/attendance-team-view.sql) to enable team-wide attendance views
for Admins, CEOs, and Managers. [`test-roles.sql`](supabase/test-roles.sql) checks role rules inside a
transaction that rolls back.

[`backend/README.md`](backend/README.md) covers the rest of the setup: the sign-in code email template,
SMTP, email and WhatsApp linking, and every configuration key and endpoint.

## How the code is organised

- **Pages** are in `src/features/<area>/` and registered in [`src/app/router.jsx`](src/app/router.jsx).
  In focused CRM mode, `VISIBLE_PAGES` in [`src/app/features.js`](src/app/features.js) controls which
  application pages users can open.
- **Collections** in [`src/data/entities.js`](src/data/entities.js) define fields, search, duplicate
  rules, and the `remote` API resource. Pages read and write them through
  [`useCollection`](src/hooks/useCollection.js). Remote changes appear immediately and are saved in
  the background. A rejected save triggers a reload and an error message.
- **API resources** share one controller base,
  [`CrmControllerBase.cs`](backend/Meridian.Api/Features/Crm/CrmControllerBase.cs), which provides list,
  get, create, replace, delete and batch. Leads, deals, accounts, contacts, tasks and follow-ups have
  typed records. Every other collection is a `StoredRecord` whose fields all live in an `extra` jsonb
  column. Those are declared in
  [`StoredRecordControllers.cs`](backend/Meridian.Api/Features/Records/StoredRecordControllers.cs).

### Adding a new stored collection

1. Write a SQL script that creates the table (`id`, `extra jsonb`, `created_by`, `created_at`,
   `updated_at`) with the owner trigger and RLS policies. Copy one of the existing feature scripts.
2. Add a controller to `StoredRecordControllers.cs` (`Table`, `IdPrefix`, `[Route("api/…")]`).
3. Add an entry with `remote: '<route>'` to `src/data/entities.js` and use it with `useCollection`.

## Roles

| Role | Can do |
|------|--------|
| Admin, CEO | Work with permitted records, delete eligible records, and manage users and roles |
| Manager | Work with permitted records, delete eligible records, and view users |
| Employee | View, create, and edit permitted records |

These rules are defined in three places that must stay in step:
[`supabase/roles.sql`](supabase/roles.sql) (and the later RLS scripts),
[`AppRoles.cs`](backend/Meridian.Api/Features/Users/AppRoles.cs) and
[`src/lib/permissions.js`](src/lib/permissions.js).

Core CRM records are owner-scoped. Tasks, follow-ups, daily tasks, reminders, work schedules, and chat
can be shared by user ID. The database resolves names when a record is assigned or shared and keeps
existing access when a user's name changes. Admins, CEOs, and Managers can view team attendance, leave
requests, and daily reports.

## Deployment

[`vercel.json`](vercel.json) builds the web app with `npm run build` and deploys the API from
[`backend/Meridian.Api/Dockerfile`](backend/Meridian.Api/Dockerfile). Vite generates `dist/` from
`src/`, `index.html`, and `public/` during deployment. Check a deployment at
`https://<site>/api/health`.

On Vercel, set `DataProtection__Secret` (32+ random characters). Without it, saved email app passwords
become unreadable whenever the API restarts. WhatsApp linking needs an always-on server with a disk, so
on Vercel the WhatsApp button falls back to "Open WhatsApp".
