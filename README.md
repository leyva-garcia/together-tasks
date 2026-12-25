# Together Tasks

A mobile-friendly shared to-do list for families, friends and small groups. The app uses plain HTML, CSS and JavaScript. Supabase provides Google sign-in, private lists and real-time updates. Local mode stores lists in the current browser.

## Run locally

From the directory containing this README, run the following command with Python 3.

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory dist
```

- [Shared lists](http://localhost:8000/) connects to the configured Supabase project. Changes affect real lists.
- [Local mode](http://localhost:8000/?local) works without an account. Local tasks stay in that browser and are never uploaded automatically.

No build or package installation is required to run the app. Serve only `dist/`. The database script, tests and this guide belong outside the public directory.

## Using the app

Enter a task, optionally assign it, then press **Add** or Enter. Click or tap a task once to choose or change who does it. Double-click or double-tap it to complete or reopen it, or use its circle. Expand **Done** to see completed tasks. Use **×** to remove a task and **Undo** to reverse the action.

Choose English or Español at the top to change the app and dictation language. The browser remembers the choice.

On HTTPS or localhost, tap **Dictate**. Review the transcription before submitting. Speech recognition depends on browser support and microphone permission. The browser may process audio remotely.

For a shared list, sign in with Google and select **Manage**, enter a name and tap **Create list**. The next step offers **Share invitation**, which is also in **Manage** later. Tap it to send a link with any app on your phone. Browsers without a share menu copy the link instead. The other person opens it, signs in with Google and confirms. They can also paste the code into **Join someone else's list**.

**Keep codes private.** Anyone signed in with a valid code can join, edit tasks and share the code. Codes work until the list owner changes them. Removed tasks remain in the database for synchronization and Undo and can still be read by members through the API.

The person who created a list is its owner. In **Manage**, the owner can see each member's name and email, remove members and generate a new code. The old code and links that contain it stop working immediately. Removing someone also changes the code, because they have already seen the old one. Remaining members can see and share the new code.

The owner can also tap **Delete this list**. This permanently deletes the list and its tasks for every member. Local lists can be deleted the same way. Undo cannot restore them.

## Install on a phone

Open the deployed site over HTTPS.

- **Android:** tap **Install app** at the bottom of the page, or use Chrome's menu.
- **iPhone or iPad:** in Safari, tap **Share → Add to Home Screen**.

The installed app opens offline. Local lists can be edited offline. Shared lists need a connection.

On iPhone and iPad, the installed app keeps its data separate from Safari. Sign in once inside it to see shared lists. To move local lists, tap **Switch to private lists**, then **Manage → Copy my lists** in Safari. Paste them in the same place in the installed app. If **Dictate** does not work there, use the microphone on the iPhone keyboard.

## Deploy the existing project

**Before deploying list owner controls**, run [database/002_list_owners.sql](database/002_list_owners.sql) once in the [Supabase SQL Editor](https://supabase.com/dashboard/project/vxxmpdmdmqczfcjugvgr/sql/new). It keeps existing lists, members and tasks. The final query shows lists whose creator could not be identified. Set `created_by` for those manually to one of their members.

**Before deploying click-to-assign**, run [database/003_assign_tasks.sql](database/003_assign_tasks.sql) once in the same editor. It lets list members change who a task is assigned to.

**Before deploying list deletion**, run [database/004_delete_lists.sql](database/004_delete_lists.sql) once. It lets owners delete their own lists.

The TogetherTasks database, membership policies, Realtime publication and Google provider are already configured. **Skip the database installation for this project.** Both accounts use the same database on localhost and the deployed site.

### 1. Vercel

For personal, non-commercial use, select [Vercel Hobby](https://vercel.com/pricing). Keep Supabase on Free and Google Cloud billing disabled. A free Vercel subdomain is sufficient.

| Setting | Value |
| --- | --- |
| Root Directory | Folder containing this README and dist, usually `./` |
| Framework Preset | Other |
| Build Command | Override and leave empty |
| Install Command | Leave empty |
| Output Directory | `dist` |
| Environment Variables | None required |

Include `dist/` in the repository. It contains the application source. The optional smoke test runs locally and needs no deployment step. See [Vercel build settings](https://vercel.com/docs/builds/configure-a-build).

After deploying, replace `YOUR-SITE.vercel.app` below with the stable production hostname. Use the homepage at `/` for sign-in because the app returns to the path where login started.

### 2. Supabase

Open [Authentication → URL Configuration](https://supabase.com/dashboard/project/vxxmpdmdmqczfcjugvgr/auth/url-configuration).

- Replace the default Site URL with `https://YOUR-SITE.vercel.app/`.
- Add `https://YOUR-SITE.vercel.app/` to Redirect URLs and keep `http://localhost:8000/`.
- Save changes. Use exact URLs for production. See [Supabase redirect settings](https://supabase.com/docs/guides/auth/redirect-urls).

### 3. Google Cloud

Open [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients?project=together-tasks-518815) and select **Together Tasks Web**.

- Under Authorized JavaScript origins, add `https://YOUR-SITE.vercel.app` and keep `http://localhost:8000`. Omit trailing slashes.
- Keep the authorized redirect URI set to `https://vxxmpdmdmqczfcjugvgr.supabase.co/auth/v1/callback`.
- Save and test sign-in from the deployed homepage.

## Set up a separate Supabase project

Only follow these steps for a new, empty database.

1. Create a Free project in the [Supabase dashboard](https://supabase.com/dashboard). Run [database/schema.sql](database/schema.sql) once in SQL Editor. It creates the groups, group_members and tasks tables, row-level security policies, membership functions and Realtime publication entry.
2. Verify that `public.tasks` is included in [supabase_realtime](https://supabase.com/docs/guides/realtime/postgres-changes).
3. In [dist/config.js](dist/config.js), set `supabaseUrl` and `supabaseKey` to the new project URL and [publishable key](https://supabase.com/docs/guides/api/api-keys). Leave both blank for local-only use. This file is public. Never commit a database password, service-role key, secret key or Google client secret.
4. Configure the site and redirect URLs above for the new project. For local-only development with Google login, use `http://localhost:8000/` as the Site URL until deployment.
5. Copy the new project's Google provider callback from Supabase Authentication. Configure the Google consent screen, create a Web application OAuth client, add the app origins and register the new callback. Add test users if required by the consent screen.
6. Save the client ID and secret in the new Supabase Google provider settings and enable it. Follow the [Supabase Google sign-in guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

## Verify a release

Run `node smoke.cjs` from the repository root with Playwright available to Node and Microsoft Edge installed. This optional test uses local mode and simulated speech.

Local testing with two Google accounts in Chrome and Edge verified private list visibility, invalid and valid invitations, two-way updates, deletion, restoration and stale Undo dismissal. Repeat these checks after deployment.

1. Sign in from the production homepage. Confirm Google returns to that same site.
2. Create a list. In a separate browser or device with a different account, confirm the list is hidden and an invalid code fails. Join with the correct code.
   Then share an invitation link and join from a signed-out phone.
3. Add and assign a task. Complete it in one browser, then reopen it in the other. Confirm both update without a reload and the first browser clears its stale Undo notice.
4. Remove and restore the task. If updates require a reload, check the Realtime publication and connection.
5. Test dictation in both languages on a phone over HTTPS. Verify typing still works if microphone permission is denied.
6. As the list owner, generate a new code and confirm the old one fails. Remove the second account and confirm it loses the list and cannot rejoin with the old code. Confirm a non-owner does not see the member list.
7. Install the app on Android and iPhone. Sign in, then reopen it in airplane mode.
8. Check that the deployed site does not serve the README, setup guide or database script.
