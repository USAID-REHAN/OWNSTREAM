# Deployment guide

The server and the website run as two Docker services on Render. Both are built from this repository, so a push to `main`
deploys them. Nothing on the home PC has to be reachable from the internet.

## 1. Website service on Render

1. Open the Render dashboard, choose **New**, then **Web Service**, and select the `OWNSTREAM` repository.
2. Fill in:

   | Field | Value |
   |---|---|
   | Name | `ownstream-web` |
   | Branch | `main` |
   | Language | Docker |
   | Dockerfile path | `./apps/web/Dockerfile` |
   | Docker build context | `.` |
   | Instance type | Free |
   | Health check path | `/env.js` |

3. Add the environment variables. All three are public values; never add the service role key here.

   | Key | Value |
   |---|---|
   | `VITE_API_URL` | `https://ownstream-server.onrender.com` |
   | `VITE_SUPABASE_URL` | the project URL from Supabase, Project Settings, API |
   | `VITE_SUPABASE_ANON_KEY` | the anon (public) key from the same page |

4. Press **Deploy** and wait until the status is **Live**. Copy the address, for example `https://ownstream-web.onrender.com`.

## 2. Allow the website on the server

In the service `ownstream-server`, open **Environment** and set `PUBLIC_WEB_URL` to the address of the website, without a
slash at the end. Save; the server restarts by itself. Without this step the browser blocks every call (CORS).

## 3. Allow the website in Supabase

In Supabase open **Authentication**, **URL Configuration**:

- **Site URL**: the address of the website
- **Redirect URLs**: add `https://YOUR-WEBSITE/**`, and for development `http://localhost:5173/**` and `http://localhost:4173/**`

The links in the emails for a new account and a forgotten password only work for addresses in this list.

## 4. Host app installer

The workflow `.github/workflows/release_host.yml` builds the installer on a Windows machine of GitHub and publishes it as a
release. It starts when a tag is pushed:

```bash
git tag host-v0.1.0
git push origin host-v0.1.0
```

The download button on the website opens the latest release. The installer is not signed, because a certificate costs money,
so Windows shows "Windows protected your PC". Choose **More info**, then **Run anyway**.

## 5. Check the deployment

1. `https://ownstream-server.onrender.com/api/health` answers `{"status":"ok","db":"up"}`. The first call can take a minute,
   because free services sleep.
2. Open the website, create an account, and confirm the email.
3. Start Ownstream Host on the PC, type its code on the Devices page, and ask a question in AI chat.

## If something does not work

| What you see | What to check |
|---|---|
| "The Ownstream server could not be reached" on every page | `PUBLIC_WEB_URL` on the server must be exactly the address in the browser |
| Login fails for every account | Free Supabase projects are paused after a week without use. Open the project in the Supabase dashboard and press **Restore project** |
| The link in an email opens the wrong address | Step 3, Site URL and Redirect URLs |
| A new setting has no effect | Render restarts a service after **Save**; reload the page afterwards |
