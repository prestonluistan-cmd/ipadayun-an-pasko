# Ipadayun An Pasko 7.0 — Donation Tracker

Phone-friendly donation page for the Rotaract Club of Greater Calbayog and the Rotaract Club of
Greater Northwest Samar State University. Plain HTML + CSS + JavaScript with Firebase, hosted on
Netlify. **No build step, no npm.** Double-click `index.html` to open it.

- **`index.html`** — public page: countdown to the ₱100,000 goal, scrolling Wall of Thanks (names only,
  each with a different message), donation QR, Christmas animations and the transparency report.
- **`admin.html`** — admin panel: summary, donations (cash + in-kind), scan a receipt to fill in the
  name and amount, expenses, and settings (target, QR, logos, event date).

## 1. Set up Firebase (one time, free Spark plan is enough)

Project: **rotaract-cec26** (the config is already in `config.js`).

1. Go to https://console.firebase.google.com → open **rotaract-cec26**.
2. **Build → Firestore Database → Create database** → location `asia-southeast1` (Singapore) → **production mode**.
3. Open the **Rules** tab, replace everything with the contents of `firestore.rules`, click **Publish**.
4. **Build → Authentication → Get started → Sign-in method → Email/Password → Enable → Save.**
5. **Authentication → Users → Add user**: `eduardsalvadorph@gmail.com` + a password you choose.
6. **Turn off public sign-up:** Authentication → Settings → User actions → uncheck **Enable create (sign-up)**.

To add another admin, add their email in **both** `config.js` (`ROTARACT_ADMIN_EMAILS`) and
`firestore.rules`, publish the rules, and create their user in Authentication.

## 2. Try it

Double-click `index.html`. For the admin panel, open `admin.html` (or tap **Organizer login** at the
bottom of the page) and log in.

First things to do in **Settings**: upload the GCash QR and both club logos, fill in the account
name/number, set the gift-giving date, then **Save settings**.

## 3. Deploy on Netlify

1. Go to https://app.netlify.com → **Add new site → Deploy manually**.
2. Drag the whole `Rotaract` folder in. You get a URL like `https://ipadayun-xyz.netlify.app`.
3. Optional: **Site configuration → Change site name**.
4. Firebase → **Authentication → Settings → Authorized domains → Add domain** → paste your Netlify
   domain (no `https://`).

Donors use the main link. You use `.../admin.html`.

## Features

- **Countdown:** flip-style tiles show how much has been raised toward the ₱100,000 goal, a progress
  bar, and a days/hours/minutes/seconds countdown to the gift-giving.
- **Donor receipt upload:** donors tap “Upload my receipt”, pick their screenshot and type their name.
  It waits on the admin **To verify** tab; nothing is public until an admin approves it. Approving
  records the donation and puts the name on the Wall of Thanks. Needs the latest `firestore.rules`.
- **Christmas music:** Jingle Bells (public domain) plays after the visitor’s first tap; the gold
  bell button turns it on/off.
- **Wall of Thanks:** names scroll up with no amounts. Each donor gets their own message
  (312 different ones before any repeat). Anonymous donors show as “A kind-hearted donor”.
  In Settings you can show names always or only after the goal is reached.
- **QR always in reach:** on a computer the QR stays beside the names while scrolling. On phones a
  floating “Scan QR to give” button opens it.
- **Animations:** falling snow, a flying sleigh, floating gifts and twinkling lights in red, green,
  gold and cranberry pink. Turned off automatically for people who set “reduce motion”.
- **Scan receipt:** upload or paste (Ctrl+V) a screenshot. The name, amount, reference no., date and
  method are filled in for you to check. Warns you if the reference no. is already recorded.
- **Donations:** add, edit and delete cash and in-kind (food, toys, clothes, others) donations.
  Search, filter and export to CSV.
- **Expenses:** add, edit and delete, with receipt photos. Shown publicly in the transparency report.
- **Summary:** goal progress, cash per day, by payment method, in-kind by category, expenses by
  category, balance and latest donations.
- **Responsive:** works from small phones (320px) to desktop. On phones the admin tabs move to a
  bottom bar, tables turn into cards and pop-ups open from the bottom.

## Privacy

| Data              | Anyone          | Admin        |
|-------------------|-----------------|--------------|
| `public/settings` | read            | read + write |
| `public/stats`    | read            | read + write |
| `expenses`        | read            | read + write |
| `donations`       | **no access**   | read + write |

Individual amounts and receipts stay in `donations`. The public page only gets the total and the
donor names, which the admin panel writes to `public/stats` after every change.

## Notes

- **Receipt scanning** runs Tesseract.js in the browser. The first scan downloads ~10 MB of language
  data, and later scans are faster. Always check the result before saving. A donor’s own GCash screenshot
  usually shows *your* name as the receiver. Put it in **Settings → Account name** so the scanner skips it.
- **Images** (receipts, QR, logos) are shrunk in the browser and saved inside Firestore, so you don’t
  need Cloud Storage (which needs the paid Blaze plan).
- **In-kind donations** appear on the Wall of Thanks but don’t count toward the ₱100,000 cash goal.
- If you change data directly in the Firebase console, press **Summary → Refresh public page**.

## Files

```
index.html        public page
admin.html        admin panel
style.css         all styles (mobile-first)
config.js         Firebase config + admin emails
js/shared.js      helpers, messages, animations, QR card
js/public.js      public page logic
js/admin.js       admin panel logic
js/ocr.js         receipt reader
logos/            Rotaract District 3860 + club logos (white, for dark backgrounds)
images/donation-qr.png  MariBank InstaPay QR (Jinky Labrague) shown on the donor page
firestore.rules   database security rules
netlify.toml      Netlify settings
```
