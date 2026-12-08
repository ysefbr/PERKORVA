# UI/UX review of the dashboards: fixes (2026-12-08)

Branch `fix/ui-ux-review`. The review screenshotted the owner dashboard (apps/web) and the admin console
(apps/admin) with the demo accounts, at 1440 px and 390 px, in English and Arabic. Each finding below
was fixed. Rules that can be tested were moved into small pure modules, and each module got a test.

## Owner dashboard (apps/web)

| Finding | Fix | Proof |
| --- | --- | --- |
| A failed business load replaced the whole app with a bare "Something went wrong" | Error screen with Retry, "My businesses" and Sign out; the loading spinner is centred | Manual |
| The Subscription page hid the menu for every business | Only a business still being set up (pending) loses the menu there (`shellMode`) | `test/shell-mode.test.ts` |
| "1 visits"; the month tile and the chart tooltip repeated the visit count as "points" (for one point per visit); in Arabic the repeated unit stayed in English | Plural forms for "visit" in fr/ar/en. The overview API returns `pointsAreVisits` and `unitLabelSingular`, and the points line is hidden when it repeats the visit count | `analytics.test.ts` "overview says when points only count visits", `test/home-display.test.ts` |
| "Register your first customer" was shown when customers already existed | "Add a customer" once there is one | `test/home-display.test.ts` |
| Chart dates collided (last two) and the first was clipped; axis text scaled with the chart (tiny on phones) | One label a week, none close to the last one, edge labels anchored; axis text is HTML | `test/home-display.test.ts` |
| Analytics hints were formulas ("used ÷ (used + expired)"), and empty figures were dashes | Plain hints; "Not enough data yet"; empty Rewards/Reviews cards say so in one line; two columns of cards | Manual |
| Settings: a long page with five Save buttons, and theme chips cut off | Sticky "jump to a section" links; theme group chips wrap | Manual |
| "Void visit" was a full button next to every visit | Quiet red text action (the dialog still asks for a reason) | Manual |
| Top bar: "PERKORVA · slug" label, ☀/☾ glyphs, wide language select on phones | Label removed; SVG sun/moon; FR/AR/EN code on phones (`localeShortName`) | `packages/ui/test/i18n.test.ts` |
| Team activity table overflowed on phones | One block per member under 640 px | Manual |
| Trial banner was a full card | One slim line with "Choose a plan" | Manual |
| Invoice table: "Total TTC" and "Statut" ran together | Cell padding | Manual |

## Admin console (apps/admin)

| Finding | Fix | Proof |
| --- | --- | --- |
| Configuration: one long list; stale descriptions; tall fixed JSON boxes | Grouped by prefix with search (`groupConfig`); `billing.trial_notice_days` and `trial.default_days` (unused) described as they work today; JSON boxes sized to content | `apps/admin/test/config-groups.test.ts` |
| Dashboard: revenue chart had no values or dates; "Logo churn"; decorative dots; numbers at uneven heights | Top value, first and last dates, latest value; "Businesses lost" with a hint; dots removed; numbers aligned | Manual |
| Revenue trend dates were sent as "Tue Dec 08" (read as the year 2001) | The API formats the day in SQL (`YYYY-MM-DD`) | `platform.test.ts` "snapshots platform metrics…" |
| Plans table: numbers ran together ("14 2000") | Cell padding, no wrapping | Manual |
| Business detail: "0 / 0" usage without a plan, "step: plan", unlabelled dashes | "(no plan)" beside Usage, "not included in the plan" for a zero allowance; "Setup not finished: at the “Plan” step" or "Setup finished"; labelled phone and email, "not given" | Manual |
| "Businesses by category" overflowed on phones | Scrolls inside its card | Manual |
| Trial and archived businesses had the same grey badge | Trial is brand-coloured (`statusTone`) | `apps/admin/test/status-tone.test.ts` |

The admin app now has a `test` script (vitest), so `npm test` runs it.
