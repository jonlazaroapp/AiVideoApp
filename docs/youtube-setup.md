# Connect your YouTube channel to Reel Studio

One-time setup, about 10 minutes. After that you upload from **step 7 (Upload)** or **Exports → Upload to YouTube**.

Reel Studio uses Google's official YouTube Data API. Your connection is stored only on this Mac, in `app/.secrets/youtube.json`, and is only ever sent to Google.

## 1. Create a Google Cloud project

1. Go to **console.cloud.google.com** and sign in with the Google account that owns the Midnight Prompt Diaries channel.
2. At the top, open the project picker → **New project**. Name it, for example "Reel Studio", and create it. Make sure it's selected afterwards.

## 2. Turn on the YouTube API

1. Open **APIs & Services → Library**.
2. Search for **YouTube Data API v3**, open it and click **Enable**.

## 3. Set up the consent screen

1. Open **APIs & Services → OAuth consent screen** (it may be called **Google Auth Platform → Branding**). Click **Get started**.
2. App name: "Reel Studio". Support email and contact email: your own.
3. Audience: **External**.
4. Under **Audience → Test users**, click **Add users** and add your own Google account (the channel owner).

## 4. Make the client ID

1. Open **APIs & Services → Credentials** (or **Google Auth Platform → Clients**) → **Create credentials → OAuth client ID**.
2. Application type: **Desktop app**. Name: "Reel Studio".
3. Click **Create**. Copy the **Client ID** and the **Client secret**.

You don't need to add a redirect address: desktop-app clients allow Reel Studio's `http://127.0.0.1:4317/api/yt/callback` automatically.

## 5. Connect in Reel Studio

1. Open Reel Studio, go to **step 7 (Upload)**, paste the Client ID and Client secret under **YouTube Short** and click **Save**.
2. Click **Connect YouTube**. It opens in your web browser.
3. Pick the Google account (and channel, if you have more than one).
4. Google shows **"Google hasn't verified this app"**. That's expected for your own private app: click **Continue**.
5. Tick **all** the permissions (especially **Manage your YouTube videos**) and click **Continue**.
6. When the page says **YouTube connected**, go back to Reel Studio.

## Two things to know

**Weekly reconnect while in "Testing".** While your consent screen is in **Testing** mode, Google ends the connection after 7 days, and the upload says *"the connection expired"*. Click **Connect YouTube** again. To stop this, go to **Audience** and click **Publish app** (to "In production"). You don't need to submit it for verification to use it yourself; you'll just keep seeing the "hasn't verified" screen when connecting.

**Videos might stay private.** Google can lock videos uploaded through new, unaudited API projects to **Private**. If that happens, Reel Studio tells you after the upload. Open the video in **YouTube Studio** and change it to Public there. To remove the lock for good, Google asks you to fill in its YouTube API audit form (search "YouTube API Services audit and quota extension form").

## Limits

- Google allows 100 uploads per day per project by default, more than enough.
- Shorts must be vertical and up to 3 minutes. Reel Studio's videos are 1080×1920 and about 60 seconds, so they count as Shorts. Keep `#shorts` in the title.
- Uploads are marked **not made for kids**.

## Disconnect

Click **Disconnect** in Reel Studio. That also cancels the connection on Google's side. You can check at **myaccount.google.com → Security → Your connections to third-party apps**.
