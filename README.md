# Dating App (working title)

Dating and social discovery for Kerala, in English and Malayalam. Built from the two planning PDFs. Where they disagree, the *Business & Technical Plan* wins.

## Run it

Needs Docker Desktop and Node 22.13 or newer. First time only:

```
npm install
npm run infra
npm run build:shared
npm run db:migrate
npm run seed
```

Create `apps/api/.env` from `.env.example` if it is missing. Then, in two terminals:

```
npm run api      # http://localhost:4000/api/v1/health
npm run web      # http://localhost:8081  (or: npm run mobile, then scan the QR code with Expo Go)
```

The admin dashboard needs an account, which also takes an authenticator app on your phone. Make the first one, an owner, from the command line:

```
npm run admin:create -- you@example.com "Your Name" OWNER
npm run admin    # http://127.0.0.1:3100 (the API must be running)
```

It prints a password and an authenticator key once. Sign in with the email, the password and the 6-digit code from the app. After that, owners add and manage everyone else on the Team page (it shows each new password and key once, with an `otpauth://` link).

- `OWNER`: everything, plus the Team page. Owners can't change their own account, and there is always at least one owner.
- `ADMIN`: users, subscriptions, payments, calls, revenue, payouts, KYC, TDS, settings, the audit log, and giving or ending plans.
- `MODERATOR`: reports, photos and selfies; can ban but not lift bans; sees no money or phone numbers.

Running the command again for the same email resets that person's password and authenticator (use it if every owner is locked out).

The Overview page shows the queues, income today/this month/last 30 days with a daily chart, paid members by plan, today's paid calls and payouts waiting. Users can be searched by name or 4+ digits of the phone number; a person's page shows their plan, Sparks, earnings and payments, and lets an administrator give a plan for some days or end it (audited with a reason; nothing is charged or refunded).

Owners change prices on Settings (administrators see them read-only). The catalog's `priceInr` values are the defaults; only changed prices are stored (`prices` table), and setting one back to its default removes its row. The server reads them on every order, and orders keep the amount they were made at. The app loads `GET /payments/prices` and sends the price it showed with each order (`expectedInr`); if an owner changed it meanwhile, the order is refused with `PRICE_CHANGED` and the app shows the new price, so nobody pays a price they didn't see. Each change is audited (`PRICES_CHANGED`, with every old and new price and the reason). The editor warns, without blocking, when a longer plan costs more a month, a higher plan costs less, or a bigger pack costs more each.

For a phone, use the same Wi-Fi and allow Node through Windows Firewall.

Sign in with `90000 00001` (Meera, Standard plan, likes waiting), `90000 00002` (Arjun, Free plan) or `90000 00004` (Rahul, takes calls, KYC done). No SMS is sent in development; the code fills itself in. Any other number starts a new account.

Checks: `npm test` and `npm run typecheck`. Tests use their own database.

## Layout

| Path | What |
|---|---|
| `apps/api` | NestJS modular monolith, Prisma, PostGIS, Redis, Socket.IO |
| `apps/mobile` | Expo / React Native app; also runs in a browser for development |
| `apps/admin` | Next.js admin dashboard: overview, users, subscriptions, payments, calls, revenue, payouts, KYC, TDS, moderation queues, team, settings, audit log |
| `packages/shared` | Districts, prompts, plans, limits, validation and API types used by both |
| `infrastructure` | Local Postgres (5433) and Redis (6380) |

## Rules the code depends on

- **Eligibility lives in one query**, `DiscoveryService.eligible`. Discovery, likes and incoming likes all use it, so a blocked or ineligible person cannot appear through a side door.
- **Pair actions take a lock** (`lockPair`). Without it, two simultaneous likes would each miss the other and never match.
- **An open room means the match stands.** Block, unmatch and account deletion close the room; every chat call checks it.
- **Location is a district centre**, never GPS, and distance is never sent to clients.
- **An under-18 birth date closes the account**, and that number cannot register again.
- **Photos start as `PENDING`** and only their owner sees them. A person with no approved photo is not eligible, so they do not appear anywhere. `toPublic` is the only way a profile reaches someone else.
- **Selfies are deleted at the decision**, approved or not. Only the result is kept.
- **Contact details are blocked in public text** (`hasContactInfo`), not in chat between matches.
- **Purchases are granted only in `PaymentsService.fulfil`**, which moves the order from CREATED to PAID once, so the app's report, the phone checkout page and Razorpay's webhook can all arrive without granting twice. Prices come from `SKUS` on the server, never from the app, and the webhook checks the paid amount against the order.
- **Paid calls are charged a minute at a time** (`CallsService.chargeMinute`): the first minute when the call is answered, then one a minute, under the caller's lock. While connected, the apps say so every `LIMITS.callAliveSeconds` (`POST /calls/:id/alive`); a paid call neither app has reported for about 75 seconds is ended instead of charged. Timers live in memory, but `calls.paid_until` and `alive_at` do not: `CallsService.sweep` picks up overdue calls and unanswered rings after a restart, without charging for the time the server was down. Each minute's rupee value is the average cost of the caller's Sparks (`users.spark_paise`), split by `REVENUE_SPLIT` into the answerer's earnings, platform charge, running costs and profit, all stored on the call. A payout request takes the whole balance at once; rejecting it gives it back. RazorpayX payouts (`PayoutsService`) move REQUESTED to SENDING once and use our payout id as the idempotency key, so retries never pay twice; RazorpayX's answer, its webhooks and a reconcile pass every 5 minutes only move a payout forward, and a failure or reversal gives the amount back once.
- **Taking calls and withdrawing need approved KYC** (`users.kyc_at`). After the selfie check, the person sends their personal PAN (4th letter P), name, date of birth (must equal the profile's) and a card photo (`KycService`). An administrator, not a moderator, compares them on the KYC page; each view of the queue is audited because it shows full PANs. The PAN is stored AES-256-GCM encrypted with a key from `KYC_SECRET` (required in production, never rotate it without re-encrypting), with only the last 4 characters in the clear and an HMAC (`pan_hash`) that stops one PAN being pending or approved on two accounts. The card photo is deleted on decision. Deleting an account deletes its KYC, except the approved PAN of someone who was paid or has a payout on its way, kept for tax records (if that payout is then rejected or fails, the PAN goes too). Aadhaar is never collected.
- **PANs are checked with Cashfree Secure ID** (`src/kyc/cashfree.ts`) when `CASHFREE_VERIFY_CLIENT_ID`/`SECRET` are set: on submit, only the PAN and name are sent. A PAN Income Tax records do not hold as valid (or deleted/deactivated) is rejected at once (`PAN_INVALID`, `admin_id` null) so the person can fix a typo; everything else waits for a reviewer, who sees the registered name, name match and Aadhaar link. If Cashfree cannot answer, the review goes ahead and an administrator can check again. Aadhaar status `R` (not linked) makes the PAN inoperative: TDS then uses `TDS_NO_PAN_RATE_BPS` (5%) with no threshold, until the person links it and taps check again (`POST /me/kyc/check`). Cashfree requires the server's IP to be whitelisted; `CASHFREE_VERIFY_PUBLIC_KEY_PATH` adds the 2FA signature if Public Key auth is on.
- **TDS is deducted when someone withdraws** (`src/tds/tds.ts`, under the same lock as the balance). `payouts.amount_paise` is what left their earnings, `tds_paise` is kept back, and the rest is sent (RazorpayX gets the net amount). Nothing is deducted until a person's withdrawals in the financial year (April to March, IST; `tds_year`) pass `TDS_THRESHOLD_INR`; then `TDS_RATE_BPS` applies to the whole year and this withdrawal takes whatever earlier ones did not. Rejected and failed payouts drop out, so their TDS never counts. Defaults follow section 194-O (393(1) Table Sl. 8(v) of the 2025 Act): 0.1% over ₹5 lakh. The admin TDS page lists each quarter with full PANs (audited), monthly deposit dates (7th of next month, March by 30 April) and a CSV for the TDS return.
- **Chats and calls can't be screenshotted or recorded** (`apps/mobile/src/lib/secure.ts`, expo-screen-capture). Android blocks both with FLAG_SECURE; a Modal copies that flag only when it opens, so the call screen turns it on before it shows. iPhone blacks out recordings but can only report screenshots, so the others in the chat or call are told (`POST /rooms/:id/screenshot`, `POST /calls/:id/screenshot`, socket `screenshot`). Browsers can stop nothing, so a production web build has no chat or calls (`webLocked`); development keeps them for testing.
- **Video calls show only a face** (`apps/mobile/modules/call-guard`, a local Expo module in Kotlin with MediaPipe). It runs as a react-native-webrtc video effect on the camera track, four checks a second, and swaps in black frames before anything is shown or sent when: no face, the face is under 25% of the picture height (the body is in view), more than one face (a second person or a mirror), or a phone is held up (COCO "cell phone"). It starts blocked and stays blocked if the models fail to load. The reason goes to the other side as a `call:signal` `{ guard }`, so their screen says the video is paused. Blocked for `LIMITS.videoBlockedSeconds` (30) while connected, the call becomes voice (`POST /calls/:id/voice`: `calls.video` false, `video_off_at` set, later minutes charged at the voice rate). The web app does the same with MediaPipe's web build on a canvas (loaded from jsDelivr at call time, development only). Without the module (iPhone for now, Expo Go, older builds) calls are voice only. No detector catches a mirror that shows no face, or a camera that isn't a phone.
- **The Calling area never shows photos** (`RoomsService.talkPerson`): people there, their chats and paid calls show an illustrated avatar (`users.avatar_id`, stored and served like photos). It is drawn from the main approved photo by OpenAI's image edit API (`AvatarService`, `OPENAI_IMAGE_MODEL`, default `gpt-image-2.6-sunburst`) only after the person agrees (`avatar_consent_at`), at most `LIMITS.avatarsPerDay` a day. Without `OPENAI_API_KEY`, development draws a placeholder from the user id alone and production refuses. Taking calls needs an avatar; deleting it withdraws consent, deletes the file and switches calls off. Account deletion removes it.
- **A bouquet plays its proposal sketch once on each side** (`apps/mobile/src/ui/Bouquet.tsx`, react-native-svg): the sender sees it right after sending, drawn as the sender's gender (a man or a woman kneeling with flowers; anyone else without gendered hair), then goes on to the match or the next profile. The person it's for sees it live (socket `bouquet:new`) or the next time the app opens (`GET /likes/bouquets`: unseen ones from people they could still see, `likes.bouquet_seen_at`), then lands on Likes; `POST /likes/bouquets/seen` marks them all. Reduce motion shows the finished drawing. The like sheet closes before the sketch opens, and on the web the sketch's modal mounts only while it plays, because react-native-web stacks modals in mount order.
- **More about you** (`DETAILS` in `packages/shared/src/catalog.ts`): 14 single-choice details (marital status, hometown, food, pets, star sign and others) saved together in `profiles.details` as `{ key: option id }`. Sending some changes only those and null clears one (`PATCH /me/profile` `details`); reading drops keys or options the catalog no longer has. Shown on profiles as chips, so every option must make sense without its heading. Not used by Discover filters. Adding a detail is one catalog entry.
- **Preview your profile** (Profile tab and Edit profile; `GET /me/preview`): the server's own `toPublic`, the same as Discover, so it can't drift from what others see. It also says why parts are out of sight: photos not approved yet (`hiddenPhotos`) and why nobody can find you (`hidden`: incomplete, no approved photo, Discover turned off).
- **Profile → Profiles you liked / passed** (`GET /likes/sent`, `GET /passes`, newest first, 100 at most) list only people who are still shown to you (active, approved photo, no block either way). A passed profile can be put back into Discover (`DELETE /passes/:userId`) or liked from there.
- **Fonts** (`apps/mobile/src/lib/theme.tsx`): Plus Jakarta Sans for text, Fraunces for names, page titles and prompt answers. Neither has Malayalam letters, so `Txt` and inputs draw each font's Malayalam partner when the app is in Malayalam (`fontFor`: Anek Malayalam for text, Noto Serif Malayalam for the serif parts). Use `Txt` and `font.*`, never a raw font name. The dashboard loads the same files with next/font.
- **Every moderator action writes to `audit_logs`** in the same transaction, including opening a report, because that shows private messages.

## Not built yet

- TDS: deducted and reported (see above), but the section is not confirmed (194-O vs 194J; ask a CA), the base is what the person earned rather than the full call value, deposits, returns and Form 16A are done outside the app, and an inoperative PAN is only detected when Cashfree is set up. No way to revoke an approved KYC except banning.
- MSG91 SMS. The API refuses to start in production with the development OTP sender.
- Automatic photo screening and face matching (for example AWS Rekognition). People review everything for now, so new users wait until someone is on shift. There is no re-check when a verified person adds photos beyond the normal photo review.
- Finding abuse nobody reports, and a way to appeal inside the app.
- iPhone face check for video calls (the iOS side of `modules/call-guard`); until then iPhones make and answer video calls as voice.
- S3 photo storage (files are on local disk), push notifications. Refunds are not handled: refund in the Razorpay dashboard, then end the plan from the person's page (or change `users.sparks` in the database).
- Friendship, feature flags, changing pack sizes or plan features from the dashboard (those are in `packages/shared/src/catalog.ts`), website.
- When a reported person deletes their account, their photos go too; the report keeps only text and photo ids. Decide on a retention period with a lawyer.
