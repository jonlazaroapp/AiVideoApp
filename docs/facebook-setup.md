# Connect your Facebook Page to Reel Studio

One-time setup, about 10 minutes. After that you post from **Exports → Post to Facebook Page**.

Reel Studio uses Meta's official Graph API. Your Page key is stored only on this Mac, in `app/.secrets/facebook.json`, and is only ever sent to Facebook.

## 1. Create a Meta developer app

1. Go to **developers.facebook.com** and log in with the Facebook account that manages the Midnight Prompt Diaries Page. If asked, register as a developer (free).
2. **My Apps → Create App.**
3. Name it, for example "Reel Studio".
4. Use case: pick **Manage everything on your Page**. If that isn't offered, pick **Other**, then the **Business** app type.
5. Finish creating the app. Leave it in **Development** mode. In that mode it can post to Pages you manage, and nobody else can use it.

## 2. Add the permissions

In the app dashboard, open the use case (or **App Review → Permissions and features**) and add:

- `pages_show_list`
- `pages_read_engagement`
- `pages_manage_posts`

## 3. Allow Reel Studio's sign-in address

Open **Facebook Login** (or **Facebook Login for Business**) **→ Settings**, then add this under **Valid OAuth Redirect URIs**:

```
http://localhost:4317/api/fb/callback
```

If your app shows **Facebook Login for Business → Configurations**, create a configuration with the three permissions above and copy its **Configuration ID**.

## 4. Put the app keys in `app/.env`

1. Go to **App settings → Basic** and copy the **App ID** and **App Secret**.
2. Copy `app/.env.example` to `app/.env` and fill it in:

```
FB_APP_ID=your app id
FB_APP_SECRET=your app secret
FB_LOGIN_CONFIG_ID=only if you made a configuration in step 3
```

3. Restart Reel Studio.

## 5. Connect

1. In Reel Studio, go to **Exports → Post to Facebook Page → Connect Facebook Page**.
2. Log in, choose the **Midnight Prompt Diaries** Page, and allow every permission.
3. You return to Reel Studio with the Page selected.

**If the Connect button gives an error** (some app setups block localhost sign-in), use the backup:

1. Open **developers.facebook.com/tools/explorer**.
2. Select your app, then click **Get User Access Token** and tick the three permissions.
3. Click **Generate Access Token** and copy the token.
4. In Reel Studio, open **Or paste an access token**, paste it, and click **Connect**.

Either way, Reel Studio swaps your login for a long-lived Page key, so you won't need to log in again. The Page key stops working if you change your Facebook password or remove the app.

## Posting

1. Pick a render and edit the caption. It starts from the episode title, the outro line and your hashtags.
2. Choose one:
   - **Post now:** goes live on the Page as a Reel.
   - **Save as draft:** appears in Meta Business Suite, where you post it yourself.
   - **Schedule:** posts at a time between 10 minutes and 29 days ahead.
3. Click **Upload**. Progress shows in the top bar and in **Job log**. Finished posts are listed with an **Open ↗** link and saved in `output/uploads.json`.

Facebook requires Reels to be 3–90 seconds long and vertical (9:16). Reel Studio renders are 1080×1920.
