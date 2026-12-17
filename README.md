# Sempin AI — Full-stack starter

A deployable starter with:
- Email/password registration and login
- 5 starting credits for each new account
- Server-side credit checks and history
- OpenAI script/storyboard generation when an API key is configured; local demo fallback otherwise
- Razorpay order creation and signature verification (requires merchant keys)
- Mobile-friendly dashboard and proposed credit packs

## Run locally
1. Install Node.js 20+.
2. Copy `.env.example` to `.env`.
3. Set a long random `SESSION_SECRET`.
4. Run `npm install`, then `npm start`.
5. Open `http://localhost:3000`.

## API setup
- Add `OPENAI_API_KEY` on the server to enable real AI script generation.
- Add Razorpay TEST `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` after your merchant account is approved for test credentials.
- Never expose secret keys in frontend code, chat, or a public repository.

## Important production work still required
This is a starter, not a finished commercial service. Before public launch:
- Deploy behind HTTPS; use a managed database and persistent session store.
- Add CSRF protection, rate limiting, email verification, password reset, account deletion, abuse prevention, logging, backups, and privacy/terms pages.
- Configure Razorpay webhooks and reconcile payments server-side; current signature verification is a basic checkout flow and should be extended with webhook idempotency and refund handling.
- Confirm business/KYC eligibility, payment gateway fees, taxes, refund policy, and consumer-law requirements.
- Integrate an actual video-generation provider and TTS/avatar service. `/api/render-video` intentionally returns “not configured”; it does not fake an MP4.
- Add storage/CDN and background jobs for long video renders.
- Review each provider's API availability, pricing, licensing and commercial-use terms.

## Pricing note
Displayed packs (10/30/100 credits at ₹99/₹249/₹599) are illustrative and editable in `public/index.html` and `server.js`. Check generation cost and gateway fees before selling.
