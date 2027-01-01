# Pagebrisk PDF cloud backend

Two features need a server: **Request signatures** (send a PDF to other people to sign) and
**Office to PDF** (Word, Excel, PowerPoint). Everything else in Pagebrisk PDF runs on the device.
Until the steps below are done, those two features stay hidden and the app works as before.

Both send the PDF to a server, so each also has its own switch, off by default. Setting up Supabase for
sign-in does not turn them on. Add these GitHub variables with the value `on`, then run both workflows in step 4:

| Variable | Turns on | What happens to the file |
| --- | --- | --- |
| `PDFSTUDIO_SIGN_REQUESTS` | Request signatures | Kept in the `envelopes` bucket until the sender deletes their account. Nothing deletes it sooner yet. |
| `PDFSTUDIO_OFFICE_TO_PDF` | Office to PDF | Passed to Gotenberg and back. Only its size and the time are recorded. |

All services run on free tiers for light use:

| Service | Used for | Free tier (Dec 2026) |
| --- | --- | --- |
| Supabase | Sign-in, database, file storage, the functions | 500 MB database, 1 GB files, 500k function calls a month. Pauses after a week with no use. |
| Resend | Emails to signers, and sign-in codes | 3,000 emails a month, 100 a day |
| Google Cloud Run | Gotenberg, which turns Office files into PDFs | 180,000 vCPU-seconds and 2 million requests a month. Needs a card on file. |

## Sign in only (what the free version uses)

People can sign in with Google, or with a code sent by email, on the website and in the phone app. This needs Supabase,
Google and Resend: no tables, functions or GitHub secrets. Supabase keeps the name, email address and sign-in times, and never a PDF.

1. In Google Cloud, create an OAuth client of type **Web application** with the redirect address
   `https://<ref>.supabase.co/auth/v1/callback`. Paste its id and secret into Supabase under
   **Authentication → Sign In / Providers → Google**. Nothing else may hold the secret.
2. On the same page keep **Allow new users to sign up** and, under **Email**, **Confirm email** on. Without the second,
   anyone could make an account for an address that is not theirs.
3. Codes reach people only through your own mail service: do steps 1, 2.4 and 2.5 below. Both apps hide the email choice while Email is off in Supabase.
4. **Authentication → URL Configuration**: Site URL is the published site. Add `<site>/signin.html` and `pagebrisk://**`
   as redirect URLs, plus `exp://**` only while testing in Expo Go.
5. **SQL Editor**: run `supabase/migrations/20270101000000_delete_account.sql`, which lets people delete their own account.
6. Keep **Authentication → Audit Logs → Write audit logs to the database** off, as the privacy policy promises.
7. Set the GitHub variables `PDFSTUDIO_SUPABASE_URL` and `PDFSTUDIO_SUPABASE_KEY` (the **publishable** key), then run
   **Publish Pagebrisk**. The privacy policy has to cover accounts first.

The rest of this page is for the two features above.

## What is here

- `supabase/migrations/` creates the tables (`envelopes`, `recipients`, `fields`, `events`, `conversions`)
  and a private `envelopes` storage bucket. Row level security is on with no policies, so the
  public key can read nothing; only the functions touch the data.
- `supabase/functions/envelope` lets a signed-in sender create, list, remind, cancel and download requests.
- `supabase/functions/signer` serves people who open a signing link. No account: the link holds a
  random token, and only its SHA-256 is stored. When the last person signs it draws every value onto
  the PDF, adds a certificate of completion page (signers, times, IP addresses, the original file's
  SHA-256) and emails the signed PDF to everyone.
- `supabase/functions/convert` passes an Office file to Gotenberg with its password and returns the PDF.
- `supabase/functions/account` deletes a signed-in person's account with their requests and stored files.
- Limits per user: 10 requests and 30 conversions a day (`ENVELOPES_PER_DAY`, `CONVERSIONS_PER_DAY`).

## Set it up (about 30 minutes, once)

You will collect a few values and paste them into GitHub. Keep a note open as you go.

### 1. Resend (email)

1. Sign up at resend.com.
2. **Domains → Add domain**, enter a domain you own (for example `mail.yourdomain.com`) and add the
   DNS records it shows at your domain registrar. Wait until it says Verified.
   Without a verified domain, Resend only delivers to your own address, which is enough to try it.
3. **API Keys → Create API key** with sending access. Note it as `RESEND_API_KEY`.
4. Decide the sender, for example `Pagebrisk PDF <sign@mail.yourdomain.com>`. Note it as `RESEND_FROM`.

### 2. Supabase (sign-in, database, functions)

1. Sign up at supabase.com and create a project on the Free plan. Save the database password as
   `SUPABASE_DB_PASSWORD`.
2. The project ref is the 20-letter id in the dashboard URL (`/project/<ref>`). Note it as `SUPABASE_PROJECT_REF`.
   The project URL is `https://<ref>.supabase.co`: note it as `PDFSTUDIO_SUPABASE_URL`.
3. **Project Settings → API Keys**: copy the **publishable** key (or the legacy **anon** key).
   Note it as `PDFSTUDIO_SUPABASE_KEY`. Never use the secret or service_role key here.
4. **Authentication → Emails → SMTP Settings**: turn on custom SMTP so sign-in codes reach anyone:
   host `smtp.resend.com`, port `465`, username `resend`, password your Resend API key,
   sender email the address from `RESEND_FROM`.
5. **Authentication → Emails → Templates → Magic link**: set the subject to
   `Your Pagebrisk PDF sign-in code` and paste the body of `supabase/templates/sign-in-code.html`.
   Do the same for the **Confirm sign up** template, which new people get.
   Both must contain `{{ .Token }}`, which is the 6-digit code people type into the app.
6. For **Continue with Google** and **Continue with Apple** in the phone app, and for saving to Google Drive,
   follow [Accounts](../expo-app/README.md#accounts-and-google-drive).
7. **Authentication → URL Configuration**: set Site URL to your published site, for example
   `https://simpleappslab.github.io/PdfStudioPro/`.
8. Create an access token at supabase.com/dashboard/account/tokens. Note it as `SUPABASE_ACCESS_TOKEN`.

### 3. Gotenberg on Google Cloud Run (Office to PDF)

Skip this step if you do not need Office to PDF; the rest still works.

1. Sign in at console.cloud.google.com, create a project and add a billing account
   (needed even for the free tier). Set a budget alert of $1 under **Billing → Budgets & alerts**.
2. Open **Cloud Shell** (the `>_` button at the top) and run:

   ```sh
   PASSWORD=$(openssl rand -hex 24); echo "GOTENBERG_PASSWORD=$PASSWORD"
   gcloud run deploy gotenberg --image=docker.io/gotenberg/gotenberg:8 --region=us-central1 \
     --memory=2Gi --cpu=1 --min-instances=0 --max-instances=2 --concurrency=4 --timeout=120 \
     --allow-unauthenticated \
     --set-env-vars="API_PORT_FROM_ENV=PORT,API_ENABLE_BASIC_AUTH=true,GOTENBERG_API_BASIC_AUTH_USERNAME=pdfstudio,GOTENBERG_API_BASIC_AUTH_PASSWORD=$PASSWORD,LIBREOFFICE_MAX_MEMORY=900MB,GOMEMLIMIT=1500MiB"
   ```

   Answer `y` if it asks to enable APIs. Note the printed password as `GOTENBERG_PASSWORD`, the
   **Service URL** as `GOTENBERG_URL`, and `pdfstudio` as `GOTENBERG_USERNAME`.
   With `min-instances=0` it costs nothing while idle; the first file after a quiet spell takes 10 to 20 seconds.

### 4. GitHub (paste the values, deploy)

In the repository: **Settings → Secrets and variables → Actions**.

Secrets (**New repository secret**): `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `RESEND_API_KEY`, `GOTENBERG_PASSWORD`.

Variables (**Variables** tab → **New repository variable**): `SUPABASE_PROJECT_REF`, `PDFSTUDIO_SUPABASE_URL`,
`PDFSTUDIO_SUPABASE_KEY`, `PDFSTUDIO_SITE_URL` (the published site address, same as step 2.6),
`RESEND_FROM`, `GOTENBERG_URL`, `GOTENBERG_USERNAME`.

Then:

1. **Actions → Deploy cloud backend → Run workflow.** It creates the tables, stores the function
   secrets and deploys the functions. Run it again after any change under `backend/`.
2. **Actions → Publish Pagebrisk → Run workflow** to rebuild the site with the cloud settings.
   With their switches on, **Request signatures**, **Office to PDF** and **Waiting on others** now appear on Home.
   Run **Build Pagebrisk mobile apps** too for the Android and iOS builds.

To check: open the site, choose **Request signatures** on a PDF, sign in,
add yourself as the signer and send. The email links to `sign.html` on your site.

## Develop locally

Needs Docker and the Supabase CLI.

```sh
cd backend
cp supabase/functions/.env.example supabase/functions/.env   # leave RESEND_API_KEY empty to print emails to the log
supabase start
supabase functions serve --env-file supabase/functions/.env
```

Sign-in codes appear in Mailpit at http://127.0.0.1:54324. Put the local API URL and publishable key
in `ui/cloud.config.json` (`{"supabaseUrl": "...", "supabaseKey": "..."}`, not committed) and rebuild the site.
The pure logic is tested by `npm test` at the repository root.
