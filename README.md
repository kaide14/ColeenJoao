# Coleen & Joao — Wedding Invitation

A framework-free wedding invitation built with HTML, CSS, and vanilla JavaScript. Supabase provides private RSVP storage and admin authentication; a Supabase Edge Function sends notifications through Resend. The static site can be hosted on Vercel.

## What works without credentials

- Responsive invitation page with a full-screen envelope that opens when the seal is clicked, plus story, wedding details, entourage, gallery lightbox, and live countdown.
- RSVP form validation and attendance-dependent guest count.
- Private admin interface layout.

## Supabase setup

1. Create a Supabase project.
2. Run [`supabase/schema.sql`](./supabase/schema.sql) in the Supabase SQL Editor.
3. In [`js/supabase-config.js`](./js/supabase-config.js), set the project URL and **publishable/anon key**:

   ```js
   export const SUPABASE_URL = "https://YOUR_PROJECT_ID.supabase.co";
   export const SUPABASE_ANON_KEY = "YOUR_SUPABASE_PUBLISHABLE_OR_ANON_KEY";
   ```

   The anon/publishable key is intended for browser use. Never put a service-role key or Resend key in this file.

4. Create an admin user in **Supabase → Authentication → Users**. Set the user's `app_metadata` to include `"role": "wedding_admin"` using a trusted admin method. Keep public sign-ups disabled. Admin dashboard data is protected by RLS and this server-controlled claim. The dashboard uses Supabase JS from `esm.sh`; the browser needs network access to that CDN.
5. Deploy the RSVP function from the project root:

   ```powershell
   supabase login
   supabase link --project-ref YOUR_PROJECT_ID
   supabase functions deploy submit-rsvp
   ```

6. Configure secrets for the Edge Function. Replace the sender with an address on a domain verified in Resend:

   ```powershell
   supabase secrets set RESEND_API_KEY=re_YOUR_SECRET `
     RESEND_FROM_EMAIL="Coleen & Joao <wedding@YOUR_VERIFIED_DOMAIN>" `
     RSVP_NOTIFICATION_TO=kaidehorlador@gmail.com `
     ALLOWED_ORIGINS="http://localhost:4173,https://YOUR-VERCEL-DOMAIN"
   ```

   The supplied Gmail recipient is the temporary development notification destination. Change it when the couple chooses their permanent address.

7. `supabase/config.toml` disables JWT verification only for the public RSVP submission function. That function validates the request, checks the exact allowed `Origin`, uses a honeypot and idempotency key, and writes with the service-role key held only in Edge Function secrets. Direct anonymous access to RSVP rows is denied by RLS.

## Local preview

After setting the public Supabase URL/key, from the project root run:

```powershell
python -m http.server 4173
```

Open `http://localhost:4173`. The RSVP form stays disabled until the public Supabase settings are configured. Supabase and Resend must also be set up and the Edge Function deployed before real submissions and email notifications work.

## Vercel deployment

Import this folder as a Vercel project with the project root as the site root and no build command. The included `vercel.json` serves clean URLs, routes `/admin` to the admin page, and adds baseline security headers. After the first deployment, add the deployed URL to the `ALLOWED_ORIGINS` Supabase secret and redeploy the Edge Function if needed.

## Editable wedding details and temporary photos

- Edit date, ceremony/reception venues, times, addresses, map queries, and gallery assets in [`js/site-config.js`](./js/site-config.js).
- The wedding date is November 17, 2027. Venue and time values are clearly marked placeholders.
- The displayed story and entourage names are sample copy/placeholders, not claims about the couple.
- Photos are temporary remote royalty-free Unsplash assets. Replace their URLs and alt text with the couple's own approved photos before launch.
- Supabase and Resend credentials are not committed. Configure the Resend sender only after verifying a sending domain.

## RSVP and dashboard limitations

- One RSVP submission represents one invitation response. Guests are not invitation-verified because no invite list or unique invitation codes have been provided. The admin can set an expected invitation count; pending responses are an estimate based on submissions received (one submission counts as one response, even if it includes multiple attendees).
- Repeat network retries of the same form submission are idempotent. Separate submissions with a new submission ID are allowed; strict duplicate-person prevention needs an invitation roster or another reliable identifier.
- The RSVP form intentionally has no guest email field, so it does not send guest confirmation emails.
- If an RSVP is saved but Resend is unavailable, the guest sees a clear warning that the couple's email notification was not sent; the response remains in the admin dashboard.
