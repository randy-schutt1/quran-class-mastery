# User acceptance test plan

App: Quran Class Mastery 0.1.0. URL: http://localhost:3036. Date of agent walkthroughs: 2026-10-09/10. Device: this Mac; browsers: Playwright Chromium (1440px and 390px) and Playwright WebKit 27.2 (iPhone 14 profile).

"Agent: pass" means an automated browser walkthrough did the steps and saw the expected result. **Owner acceptance is a separate column and is not inferred from it.**

| ID | Scenario | Expected result | Agent result | Owner |
|---|---|---|---|---|
| U01 | Fresh launch, choose 5 min and default skills, import pack | Real Today plan, sourced counts, no prior progress | Pass (`core.spec` first launch; `real-pack.spec` with the real pack) | Not yet tested |
| U02 | Study correct, incorrect and hinted words; leave; reload and resume | Exact history and position; correct schedule | Pass (`core.spec` session test) | Not yet tested |
| U03 | Open path, complete lesson work, jump to a class unit | Coverage changes; retention pending; jump invents no mastery | Pass (`features.spec` path and lesson) | Not yet tested |
| U04 | Quiz: recognition, recall, context; exam results | Distinct records, accurate feedback, only eligible examples | Pass (`features.spec` practice and context tests) | Not yet tested |
| U05 | Choose 15 min, weekdays and assignment with a date | Saved plan, workload preview, old history kept | Pass (`features.spec` study plan) | Not yet tested |
| U06 | Study across midnight; hide tab; rest day and return | Honest time, date and streak handling | Pass in unit tests with fixed clocks; not observed live | Not yet tested |
| U07 | Search Arabic and English; filters, sorts, no results | Correct counts, navigation and recovery | Pass (`features.spec` words, global search) | Not yet tested |
| U08 | Change theme, font size, hints; add note and favourite | Visible effects survive reload; hints are not mastery | Pass (`features.spec` settings, global search) | Not yet tested |
| U09 | Import PDF, open a source page; invalid pack, then a correction | Source opens; invalid import safe; history kept | Pass in Chromium (inline page shown). In WebKit the inline frame is blank; the new-tab fallback is offered | Not yet tested |
| U10 | Export backup; restore to a fresh profile; corrupt file | Correct recovery; corrupt file changes nothing | Pass (`features.spec` backup; `real-pack.spec` full backup) | Not yet tested |
| U11 | No offline shell; a newer build published during a session | Nothing kept in the browser; an open copy studies through a dropped connection; the update waits for the session and keeps every answer | Pass in Chromium and WebKit (`updates.spec`, `scripts/check-updates.mjs`) | Not yet tested |
| U12 | Weekly report with sparse history | Real counts, denominators, "not tested yet" labels | Pass (`features.spec` weekly report; `core.spec` progress on day one) | Not yet tested |
| U13 | Phone widths, WebKit navigation and keyboard | Usable layout, accessible controls | Pass for layout and touch targets; keyboard test skipped in WebKit | Not yet tested |
| U14 | Physical iPhone: https install, private import, airplane-mode study | Real device launch, offline, persistence, restore | **Not tested** | Pending owner and device |
| U15 | Hosted owner sign-in and sync across two devices | Owner boundaries, conflict handling | **Not built** | Pending decision |

## Bugs found

| ID | Description | Severity | Status |
|---|---|---|---|
| B1 | Reloading the tab lost ownership of the open session | High | Fixed |
| B2 | Exam corrections lagged behind the checkbox | Low | Fixed |
| B3 | "Update now" did nothing on the visit that first installed the shell | Medium | Fixed |
| B4 | Selects rendered 23px tall in WebKit | Medium | Fixed |
| B5 | PDFs could not be stored in WebKit | High for Library on Safari | Fixed for files up to 100 MB; see L2 |
| B6 | Inline PDF frame blank in WebKit | Medium | Open (L1) |

## Final decision

- [ ] Approved
- [ ] Approved with minor issues
- [ ] Not approved
- [ ] Needs rework

Not yet decided. The owner has not tested.

## 0.7.0: the Path in steps (owner, about 30 minutes over two days)

Download a backup first.

**Day one**

1. Open the Path. Every lesson you had reached is still open, and its words are listed as "Introduced earlier", marked "Not checked yet". Open one such lesson and take its placement check: the words you recall are confirmed in one go, and only a word you miss is shown again.
2. Continue. Meet the words of the next step; get one choice wrong on purpose and see it come back a few cards later.
3. Recall: type the meanings. Miss one on purpose; it returns as a choice, then typed again.
4. Arabic from meaning: where two words share a meaning, the card asks you to tap both.
5. Stop there. Close the app and reopen it: Today offers the next stage of the same step.

**Day two**

6. Start today's session. It opens with one recall of each word of the step. Progress → "First recall on a later day" now has numbers.
7. In the Qur'an: tap the word in the ayah; then choose the word missing from the same ayah. The ayah is shown whole afterwards, with its reference and the Tanzil credit.
8. Mixed practice, then the step check. Miss one word. The summary offers another look, then a re-check, then says the step is ready and opens the next. (If you also miss two of the questions that ask for the Arabic, the check falls under 80% and the re-check asks those from the meaning as well.)
9. On the phone, with sync on: the Path shows the same step and stage as the Mac.

**Things that should never happen.** Tell me if one does: a choice marked wrong that your course also lists for that word; the same Arabic asked twice in one stage as separate cards; a lesson you had open now locked; a word's review pushed days away after a session in which you only met it.

