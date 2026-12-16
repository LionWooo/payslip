# Demo video — 2 minutes, subtitle first

Judges read the subtitles. Record the screen at 1440×900, no narration needed, no
music louder than the clicks. Every shot below corresponds to a screenshot in
`evidence/screenshots/`, so the video can be cut even if the app will not start.

## Storyboard

| Time | Screen | Subtitle (English) |
| --- | --- | --- |
| 0:00–0:10 | Split: 22 rows of a public block explorer vs the Payslip roster | "Twenty-two contractors. Twenty-two public salary rows. Anyone can read this." |
| 0:10–0:20 | Click **Load sample roster** | "Payslip starts from the sheet the studio already keeps." |
| 0:20–0:32 | Hover a pay address, then the amount column | "Pay addresses are AnomaPay keys, checked before anything is signed. Amounts are in the token's real decimals — 18 on BNB Chain, not 6." |
| 0:32–0:50 | Plan tab; click the three shape cards | "One transaction for everyone, chunks of eight, or one at a time. Each card is priced in public events and proof seconds: twenty seconds per resource." |
| 0:50–1:12 | Type deposit `50000`, withdrawal `1950.5`; the two findings appear | "Here is what the transaction still publishes. A withdrawal that equals one person's pay identifies that person's salary. A deposit within 10% of the payout," |
| 1:12–1:18 | Scroll to the medium finding | "and a deposit that is nearly the payout, puts the batch one subtraction away from your wallet." |
| 1:18–1:38 | Click **Build payroll transaction**; run screen appears | "Three batches. Each is one signed AnomaPay action: one resource per payee, one change back. Ten resources, two and a half minutes of proving." |
| 1:38–1:47 | Expand **Payload** | "This is the payload the AnomaPay backend proves — built with the official SDK on this machine." |
| 1:47–2:00 | Receipts → select Amara → untick *Paid to* and *Payroll run* → Create link → open verify page | "Each payee gets a receipt. She shares amount, period and payer — not her pay address, not the rest of the roster. The verifier needs no wallet and sees only these four lines." |
| 2:00 | End card: repo URL + `npm start` | "Payslip. Private payroll, provable one line at a time." |

## Recording checklist

- [ ] Seed a fresh desk: `npm run seed` (balance 75,000 USDC, 22 people).
- [ ] Window 1440×900, zoom 100%, no browser chrome in frame.
- [ ] Cursor visible; do not scroll faster than one screen per second.
- [ ] The deposit/withdrawal values above are what make both findings appear —
      `50000` and `1950.5`. Rehearse once so the numbers land on cue.
- [ ] Burn in English subtitles; a Korean voice track is optional.
- [ ] Upload unlisted or public to YouTube; paste the link into HackQuest.

## 20-second vertical cut (for the X post)

0:00 roster → 0:06 leak findings → 0:12 run screen resource counts →
0:17 verify page. Subtitles: "22 salaries, one private transaction." /
"Here is what it still leaks." / "And here is what each person can prove."
