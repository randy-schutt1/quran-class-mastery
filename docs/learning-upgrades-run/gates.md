# External gates: learning upgrades run

These need a named review, a decision or evidence that this run cannot produce. None was closed in the run. On 2026-10-12 the owner said "Merge and publish", and then "Yes, update the copy on port 3036", which between them closed G05; see the note at the end. Each has a prepared packet or a stated next action; the packets are listed in `acceptance.md` under the preparation rows.

| Gate | What would close it | State in this run |
|---|---|---|
| G01 Content authority | A qualified reviewer's approval of new grammatical explanations, examples, contextual senses, answer variants and rubrics | Open. No new instructional content is active. |
| G02 Rights | The owner's or rights-holder's decision on wider distribution of the course, the translation and data derived from the morphology file | Open. Nothing new is exposed or published. |
| G03 Physical device | Tests on an actual iPhone: Home Screen, VoiceOver, soft keyboard, background and return | Open. An emulated WebKit run does not close it. |
| G04 Learner outcomes | Natural delayed retention and qualified unseen-context scoring over weeks | Open. No results exist and none are claimed. |
| G05 Live activation | The owner's yes for a merge and publication, for replacing the copy on port 3036, and for any migration, upload or key change | Merge and publication: closed 2026-10-12 (0.11.0). Port 3036: closed 2026-10-12 on a separate yes (0.11.0, build `mv530095`). No migration, upload or key change was needed or made. |
| G06 Optional expansion | A decision and verified data for audio, frequency data, personal scheduler fitting or a different sign-in | Deferred. Not needed for anything built here. |

## What would close each, and who does it

| Gate | The next step | Whose |
|---|---|---|
| G01 | Name a qualified reader of Arabic and of the Qur'an, and give them queue A of [content-review-packet.md](content-review-packet.md) | Owner |
| G02 | Answer the five questions in queue B of the same packet | Owner |
| G03 | After a merge, sections A and B of [device-verification-packet.md](device-verification-packet.md) on the iPhone | Owner |
| G04 | Pick a day 0 for [evaluation-protocol.md](evaluation-protocol.md); the unseen-context part waits on G01 | Owner |
| G05 | Say "merge and publish". The version is then set to 0.11.0 on the branch, it is pushed and merged, Vercel publishes, and `npm run scan:hosted` and `npm run e2e:hosted` are run. Bringing port 3036 up to it is a second yes | Owner, then an agent |
| G06 | Nothing now | n/a |

No step above was taken in the run.

## After the run

2026-10-12: the owner, shown the completion report, said "Merge and publish". The version was set to 0.11.0, the checks were run again on that commit, [pull request 11](https://github.com/randy-schutt1/quran-class-mastery/pull/11) was squash-merged as `eaaed67`, and the live site was checked. The figures are in section 9 of [validation.md](validation.md). Asked separately, the owner then said "Yes, update the copy on port 3036": the published `main` was built in a scratch folder and copied over `./out`, and port 3036 answers as 0.11.0. G01 to G04 are as they were. G03 can now be done: the device packet's sections A and B need the published version, which the phone now gets.
