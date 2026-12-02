# F$M Post Scheduler

Responsive scheduling workspace for drafts, daily and weekly recurring posts, private media, and manually recorded publishing results. The calendar uses Asia/Kolkata time.

## Run locally

Use Node.js 22.12+ or Node.js 24 and run `npm ci`, `npm test`, and `npm run dev`. Run `npm run build` for a production bundle. With no Supabase configuration, the site opens a sample workspace that persists on the current browser. It keeps uploaded files in IndexedDB.

## Enable cloud workspaces

1. Use a separate Supabase project, or an approved test project. Apply the SQL file in `supabase/migrations`. Add the `fsm` schema to the Data API’s exposed schemas. Keep Row Level Security active on both tables and keep the `fsm-media` bucket private.
2. Add the intended users through the Supabase Auth dashboard and set their email/password credentials there. The scheduler does not request anyone’s social platform passwords.
3. In Vercel, import the GitHub repository as a Vite project. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` before deploying. Use only the public publishable key in the browser build.
4. Verify sign-in and account isolation using two dedicated test accounts. Test draft creation, scheduled occurrences, private storage, and sign-out. Vercel’s CSP permits hosted Supabase project URLs. Add specific origins if you configure a Supabase custom domain.

## Publishing workflow

Plan one or more channels from the composer. Each repeat is stored as its own occurrence. At the scheduled time, copy the caption and open the attached media. Publish from the platform and record the result in the queue. Live automatic publishing and platform analytics require separate OAuth and publishing integrations.
