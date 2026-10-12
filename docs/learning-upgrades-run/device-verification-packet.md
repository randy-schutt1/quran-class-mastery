# P05. Device, live-service and recovery verification packet

**Status: READY FOR REVIEW. None of these checks has been run.** They need the owner's iPhone, the owner's eyes and ears, or the owner's yes for a test against the live database. An emulated WebKit run on this Mac covers none of them.

Every step uses data that can be thrown away. No step asks for the passphrase to be typed anywhere but the app, and none adds to the owner's study history unless it says so.

## Before starting

- The build under test must be on a server the phone can reach. A branch is not. So these checks are run after a merge the owner has asked for (gate G05), or against a preview address if the owner sets one up.
- Note the build: Settings, bottom of the page, or `/health.json`.
- For checks that must not touch the owner's history, use a **private browsing window**: it has its own empty storage, no profile, and forgets everything when closed.

## A. iPhone, in Safari and from the Home Screen (gate G03)

| # | Do | Expect | Why it is here |
|---|---|---|---|
| A1 | Private window. Skip the set-up. Practice, Typed recall, include words not started. Type a wrong answer, tap Check, read the answer, then pull down to reload. | The same card, with what you typed, "Not the approved meaning", and the notice "Picked up where it was left". No box to type into. | The defect this run fixed, on the device it matters on |
| A2 | Same card. Tap Continue, then Leave, End it now. | Summary: Unaided correct 0, Missed or shown 1. | |
| A3 | New typed quiz. Take a hint. Switch to another app for a minute, come back. | The hint is still there; the note about a hint counting as assisted is still there. | Background and return |
| A4 | New typed quiz. Tap "Reveal" (called "I don't know, show me" up to 0.11.0). Close Safari from the app switcher. Open the site again, Resume session. | The card with "Here is the answer", not a blank card. | iOS can end the page at any time |
| A5 | Flashcards. Turn a card over. Lock the phone for two minutes. Unlock. | The card is still turned over, with its grade buttons. | |
| A6 | In a typed card, with the keyboard up, tap Check. | The feedback and Continue are reachable by scrolling; nothing is hidden behind the keyboard or the bottom bar. | The soft keyboard cannot be emulated |
| A7 | Settings, Arabic size to its largest. Open a lesson, a typed card, Words in ayahs. | Marks above and below the letters are whole. Nothing runs off the side. | Real font rendering |
| A8 | iPhone Settings, Display, Text Size to its largest (and Larger Accessibility Sizes). Open Today, Path, Progress. | Text is larger, nothing is cut off sideways, every button can be reached. | The 200% check in the browser tests is a stand-in for this |
| A9 | Add to Home Screen. Open it from there. Repeat A1. | The same as in Safari. | The Home Screen copy has separate storage from Safari |
| A10 | Home Screen copy open on Today. On the Mac, publish nothing; just leave the phone for a day and open it again. | It opens from the server and shows the current build. | Covered by the update tests in emulation only |
| A11 | Progress. Tap "By exercise", then tap it again. | It opens and closes. | Disclosures on touch |

## B. VoiceOver, on the same phone

| # | Do | Expect |
|---|---|---|
| B1 | Typed card. Type a wrong answer, double-tap Check. | VoiceOver reads the result ("Not the approved meaning") without being moved to it. |
| B2 | Swipe through a card that shows an Arabic word. | The word is announced by the Arabic voice, not spelled out as symbols. |
| B3 | Progress. Swipe to "By exercise". | Announced as a heading and as collapsed; double-tap opens it and it is announced as expanded. |
| B4 | A matching board. Make a wrong pair. | "Not a pair" is spoken. |
| B5 | Reload a card that has shown its feedback. | The "Picked up where it was left" notice is reachable, and the card's Continue button is. |
| B6 | Today, the week strip. | Each day is read with its state; a day before the start is read as "before you started", never as missed. |

Record, for each: pass, fail with what was heard, or not tried.

## C. The live database, with a throwaway profile

**This needs the owner's yes at the time.** A profile is the owner's database's one history. A second, throwaway profile cannot be made beside it: the database holds one. So a live test either reads only, or adds to the real history.

Read-only checks that add nothing:

| # | Do | Expect |
|---|---|---|
| C1 | On a device with the profile open: Settings, Your profile. | Four separate lines: saved on this device, confirmed in your profile, waiting to be sent, only ever on this device. |
| C2 | Same device, aeroplane mode on. Study one short session. Open the panel. Tap Sync now. | "The database could not be reached"; the session's answers are counted under waiting, not under confirmed. |
| C3 | Aeroplane mode off. Tap Sync now. | Waiting returns to nothing; confirmed rises by the same number. |

C2 and C3 add one real session to the owner's history. If that is not wanted, they are left to the stand-in tests, which cover the same states with a database that is silent, a database that stores and does not answer, and a database that answers again.

What cannot be tested without a second database: a stranger's key being refused by the live rules, and the live storage refusing a file without a code. `npm run files:check` reads every stored file back and confirms the second; it changes nothing and still needs the owner to run it.

## D. Recovery drill

To be done once, on paper, before it is ever needed.

| # | Question | Answer the owner should be able to give |
|---|---|---|
| D1 | The phone is lost. What is gone? | Nothing that had been confirmed in the profile. Gone: answers still waiting to be sent, an open session, the words typed in answers, PDFs added by hand on that phone. |
| D2 | A new phone. What brings it back? | Opening the site and typing the passphrase on the first screen. |
| D3 | The passphrase is forgotten, and no device has the profile open. | The profile cannot be opened. There is no reset: the database holds only a hash of a key made from it. A device that still has the profile open can set a new one (Settings, Your profile, Change the passphrase). |
| D4 | The passphrase is forgotten and one device is still open. | Change it there, now. Then note it somewhere the owner controls. |
| D5 | The database project itself is lost. | Every device that had the profile open still holds the whole history. A backup file from Settings, Your data carries it, with the typed answers and, if asked, the course and library. |
| D6 | Is there a backup file anywhere? | The app does not remind a device with the profile open, by the owner's choice. That makes this the owner's own check. |

A drill that proves D2: in a private window on any device, open the site, type the passphrase, and see the history arrive. It adds nothing, and the window forgets the key when it is closed.

## What each result would allow to be said

| If | Then it may be said that |
|---|---|
| A1 to A9 pass | First-response protection works on the owner's iPhone, in Safari and from the Home Screen |
| A6 to A8 pass | The exercise screens are usable with the soft keyboard and at the largest text sizes on that phone |
| B1 to B6 pass | The checked screens are usable with VoiceOver; not that the app conforms to WCAG |
| C1 to C3 pass | The profile panel tells saved, confirmed and waiting apart against the live database |
| D1 to D6 can be answered | The owner knows what a lost device or passphrase costs |
