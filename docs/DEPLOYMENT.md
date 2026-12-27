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

## 2b. Redis and the JWT key of the server (version 0.3.0)

The server works without these two, as one copy. With them the live server uses the same Redis code as the two copies in
`docker-compose.yml`.

1. In the Render dashboard choose **New**, then **Key Value**. Name it `ownstream-redis`, choose the same region as
   `ownstream-server`, the instance type **Free**, and the maxmemory policy **noeviction**. Create it.
2. Open it and copy the **Internal Key Value URL** (it starts with `redis://`). Only services of the same account and
   region can use it, so it never leaves Render.
3. In `ownstream-server`, **Environment**, add:

   | Key | Value |
   |---|---|
   | `REDIS_URL` | the internal URL from step 2 |
   | `JWT_SECRET` | a long random value, at least 32 characters (Render can make one with **Generate**) |

4. Save. After the restart, `https://ownstream-server.onrender.com/api/health` says `"redis":"up"`.

`render.yaml` describes the same: a blueprint creates the Key Value and fills in `REDIS_URL` by itself.

## 3. Allow the website in Supabase

In Supabase open **Authentication**, **URL Configuration**:

- **Site URL**: the address of the website
- **Redirect URLs**: add `https://YOUR-WEBSITE/**`, and for development `http://localhost:5173/**` and `http://localhost:4173/**`

The links in the emails for a new account and a forgotten password only work for addresses in this list.

### Only real Google addresses

A new account needs a Google address and the code that is sent to it. Deploy the website first, then do these steps in this
order. Accounts that exist already are not affected.

1. **Email sending.** The built in sender of Supabase only writes to members of the Supabase team, two emails an hour. Use a
   Gmail account of the project instead: turn on 2-Step Verification in it and make an app password (Google Account, **App
   passwords**). In Supabase open **Authentication**, **Emails**, **SMTP Settings**, turn on custom SMTP and fill in:

   | Field | Value |
   |---|---|
   | Sender email, Username | the Gmail address |
   | Sender name | `Ownstream` |
   | Host | `smtp.gmail.com` |
   | Port | `465` |
   | Password | the app password. It belongs only here, never in this repository or in a chat |

2. **The email.** In **Authentication**, **Emails**, **Templates**, **Confirm sign up**, set the subject to
   `Your Ownstream code` and the text to:

   ```html
   <h2>Your Ownstream code</h2>
   <p>Enter this code on the website to finish your account:</p>
   <p style="font-size:28px;letter-spacing:4px"><strong>{{ .Token }}</strong></p>
   <p>If you did not create an account, ignore this email.</p>
   ```

3. **The rule for addresses.** Run the part `only_google_addresses` of `db/supabase_schema.sql` in the SQL editor. Then open
   **Authentication**, **Hooks**, add **Before User Created**, choose Postgres and the function `only_google_addresses`.
4. **The code.** In **Authentication**, **Sign In / Providers**, **Email**, turn on **Confirm email**, and set the code to 6 digits
   and 600 seconds.
5. Try it: an address that is not from Google is refused, and a Gmail address gets a code.

## 3b. Make an admin

1. The person signs up on the website, with a password of their own.
2. On a PC with a filled in `apps/server/.env`, run `node apps/server/scripts/make-admin.mjs person@example.com`.
   The same command with `--remove` at the end takes the role away.
3. The person signs out and in again. The menu now has **Admin**.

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

1. `https://ownstream-server.onrender.com/api/health` answers `{"status":"ok","db":"up",...}`, with `"redis":"up"` after
   step 2b (or `null` without it). The first call can take a minute,
   because free services sleep.
2. Open the website, create an account with a Google address, and enter the code from the email.
3. Start Ownstream Host on the PC, type its code on the Devices page, and ask a question in AI chat.

## Two copies behind a load balancer, on this PC

```powershell
docker compose up -d --build redis server1 server2 lb
```

This starts Postgres, Redis, two copies of the server and nginx in front of them on http://localhost:3000 (set
`$env:LB_PORT=3080` first when port 3000 is taken). Each answer names the copy in the header `X-Served-By`. The API docs
are at http://localhost:3000/api/docs. `docs/API_ENDPOINTS.md` is made again from them with
`node apps/server/scripts/api-endpoints.mjs http://localhost:3000/api/docs-json`.

## If something does not work

| What you see | What to check |
|---|---|
| "The Ownstream server could not be reached" on every page | `PUBLIC_WEB_URL` on the server must be exactly the address in the browser |
| `/api/health` says `"redis":"down"` | The Key Value is in another region, or `REDIS_URL` is the external URL. The server keeps working as one copy meanwhile |
| Login fails for every account | Free Supabase projects are paused after a week without use. Open the project in the Supabase dashboard and press **Restore project** |
| The link in an email opens the wrong address | Step 3, Site URL and Redirect URLs |
| A new setting has no effect | Render restarts a service after **Save**; reload the page afterwards |
