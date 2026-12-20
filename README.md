# Eclipse

A solar eclipse guide for photographers, as a web app for iPhone. It knows the exact phase times for your place, and says aloud when the solar filter comes off and when it goes back on.

| Screen | What it does |
| --- | --- |
| Live | The Sun as it looks now, a large **Filter ON / Filter OFF** sign with a countdown, the shutter speed to use now and the next change, the next phase, voice guidance, and Practice |
| Plan | Every phase with time, Sun height and direction; times for evenly spaced partial photos; cloud forecast in the last 15 days; calendar export |
| Camera | One filter, aperture and ISO for the whole eclipse (standard: NiSi ND 100000, f/8, ISO 200, chosen so no tracking mount is needed), and the shutter speed for every subject; how to focus; size of the Sun in the frame; checklist |
| Place | GPS, town search, tap on the map with the path of totality drawn, or typed coordinates; saved places |
| Settings | When the filter comes off and goes on, the spoken counts, voice cues, your own reminders, fine tuning, phone clock check |

All eclipses until 2045 are included. After the first visit everything works offline except the map picture, town search and cloud forecast.

## The filter

Standard settings: off 15 s before totality, with the last 5 seconds counted aloud; on 5 s after totality, with the last 10 seconds counted aloud. All four can be changed. At partial and annular eclipses, or outside the path of totality, the app never says to take the filter off.

These times are for a lens on a camera with a screen or electronic viewfinder. Eyes need eclipse glasses until totality has begun. If any bright point of the Sun is visible, glasses stay on, whatever the app says.

## Put it on the iPhone

1. In this repository: Settings, Pages, Deploy from a branch, `main`, `/ (root)`, Save. The address is `https://<your name>.github.io/<repository>/`.
2. Open it in Safari, then Share, Add to Home Screen.
3. Open it once from the icon while online, tap Use my location, and run Practice.

Keep the app open in front during the eclipse. It keeps the screen on and the phone unlocked the whole time it is open (iOS 18.4 or newer), but a web app cannot speak when the phone is locked by hand or another app is in front. If the Home Screen version has no sound, open the link in Safari.

## Accuracy

Positions come from NASA JPL's DE421, turned into Besselian elements for each eclipse. For Chefchaouen on 2 August 2027 all five contacts are within 2 seconds of timeanddate.com. The Moon's uneven edge can shift totality by up to a few seconds; Settings, Fine tuning corrects that. For eclipses after about 2030 the Earth's rotation adds a small uncertainty.

## Code

No frameworks and no build step.

| File | What it does |
| --- | --- |
| `engine.js` | Geometry: contact times, Sun position, path on the map |
| `plan.js` | Filter window, voice cues, photo times, exposures, calendar file |
| `sound.js` | Voice and beeps on one audio clock; keeps the screen on |
| `app.js` | Screens |
| `data/eclipses.js` | Elements and paths, made by `tools/build_elements.py` and `tools/build_data.mjs` |
| `voice/` | Recorded phrases, made by `tools/build_voice.py` from `VOICE` in `plan.js` |
| `sw.js` | Works offline. Change `CACHE` whenever a file changes |

Tests: `node test/eclipse.test.mjs`

Exposure formula and brightness values: F. Espenak, NASA/TP-2004-212762. Voice: Piper with the public-domain LJ Speech recordings. Map: Leaflet (BSD) and OpenStreetMap. Search, height and forecast: Open-Meteo. Time zones: tz-lookup (CC0). Typeface: Sofia Sans (SIL OFL, `fonts/OFL.txt`).
