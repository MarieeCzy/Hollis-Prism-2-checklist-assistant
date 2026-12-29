# Prism 2 checklist

Polish-language web app that walks a diver through the Hollis Prism 2 level 2 checklist, one point per screen.
It shows the text of one manual page (p. 87). It does not replace the manual or training and does not judge whether a dive is safe.

## What it does

- 48 cards: 20 steps, 39 lettered points, the "dive now or later" branch in between. Points with checkboxes or readings (2, 3A, 4, 5B, 9C, 10D, 12B) unlock "Wykonane" only after the boxes are ticked or all values are given. Any point can be skipped and revisited; skipped points are flagged in the list.
- Optional stopwatches on 5B, 6D, 7C, 12B (counting down the printed minimum) and 14C (counting up, no printed time). They never block the next step. A short or unused one is listed in the summary.
- Pause, or just close the app: progress is saved on the device after every change.
- A paused checklist can be deleted for good, without an entry in the history.
- Entering a step with lettered points opens a window with the whole step, laid out like the original page. It opens by itself once per step in each checklist. The "i" button above the bottom panel opens it again.
- Optional values, typed or read from a photo on the device. Only values the diver ticks as matching are saved. Photos are never stored or sent.
- Settings (gear icon): the diver's own maximum scrubber time, asked for on first launch and used in every checklist. The app never suggests a value.
- Picker wheels click quietly while turning and vibrate where the system allows it. Choosing a new scrubber sets its used time to 0 and greys the field out.
- The dive location is filled in from the phone's position, or typed. To get a name, the app sends the position, rounded to about 100 m, to [BigDataCloud](https://www.bigdatacloud.com/docs/api/free-reverse-geocode-to-city-api) from the phone. This is the only data that leaves the device. Offline, the app writes the coordinates instead.
- Favourite locations are saved in Settings and picked from a list in the checklist details. Settings also has a reset that deletes every checklist and setting, after a confirmation.
- The last 20 checklists, stored on the device only. Swipe an entry left to delete it, or open it to resume it. A resumed checklist leaves the history until it is finished again. Deleting the home screen icon can delete them.
- Dark colours by default, with a sun/moon button for light.
- Every checklist card fits an iPhone screen without scrolling (checked at SE, mini and standard sizes with three sensors). Warnings and notes can add some scrolling on the smallest ones.
- Works offline after the first load. The screen stays on while the app is open, with a switch to turn that off (Home Screen apps need iOS 18.4 or newer).

## Safety rules for changes

- `src/checklist.ts` holds the source wording verbatim. Never fix, shorten or complete it from memory.
- What the page leaves open goes in `gap` and is shown as "Nieokreślone w źródle".
- After any change to the wording, run `npm run verify-source -- path/to/checklist.pdf` (needs `pdftotext`). The PDF is not in the repository. `public/oryginal.png` is a picture of its page, shown in the app as the original.

## Choices made by the app, not by the page

- Where each stopwatch sits, bar for pressure, three sensors by default (adjustable).
- The checkboxes at 2, 3A, 4, 5B, 9C, 10D and 12B. Their labels are not part of the page.
- The name field asks for a first name only, although the page prints "Imię i nazwisko".
- Being in the background for 60 seconds or more counts as a pause.
- Steps 15–20 are optional. After step 14 the diver either ends the checklist or goes on to them. A list ended there counts as complete, and the summary and history say that steps 15–20 were left out. The page's instruction for not diving right away is shown next to that choice, without a confirmation of its own.

## Development

Node 22 or newer.

    npm ci
    npm run dev
    npm test
    npm run build    # static site in dist/, works under any subpath

`.github/workflows/pages.yml` deploys to GitHub Pages. It runs only when started by hand, and only after Pages is turned on in the repository settings.
