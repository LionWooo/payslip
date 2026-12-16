# Putting the app on a public URL

HackQuest asks for an "App website". The app is a Node server with no build step,
so any host that runs `npm start` works. Three options, cheapest first.

## 1. Render (free tier, no card)

1. Push this repo (done).
2. New → Web Service → connect the repo.
3. Build command `npm install`, start command `npm start`.
4. Environment: `PORT` is provided by Render; add `PAYSLIP_ANOMAPAY=sdk`.
5. After the first boot, run the seed once from the host's shell:
   `npm run seed` — the desk is regenerated with a synthetic balance, so the
   public demo always starts from 75,000 USDC and 22 payees.

Caveat: free instances sleep. The first request after sleep takes ~20s, and the
SDK's wasm load adds ~2s. Mention it in the X post.

## 2. A tunnel for a live demo (no account)

```bash
npm start &
ssh -R 80:localhost:4173 nokey@localhost.run
```

The printed URL is public while the tunnel is open. Good for a video session,
not for judging week.

## 3. Static snapshot (fallback)

If a Node host is unavailable, GitHub Pages can serve `docs/` with the screenshots
and the demo script, and the submission can point at the repo's README for the
one-command run. Honest, but weaker: the evaluator cannot click through the app.

## What must not be exposed

- `state/payslip.json` holds an employer keyring and a receipt signing key. It is
  gitignored and must never be served or committed. On a public host, seed a
  throwaway desk and treat the key as burned.
- No personal data belongs in the demo roster. The 22 names are invented and the
  pay addresses derive from fixed seeds — safe to publish.
