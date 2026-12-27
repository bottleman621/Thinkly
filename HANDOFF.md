# Thinkly engineering handoff

**Updated 27 December 2026 · See the [current test record](docs/repair-report.md) · Local Mac project**

Thinkly is a working local interview and meeting assistant with two front ends sharing one React application. The Mac build uses a transparent AppKit panel over the desktop. The browser build runs in Chrome and can detach its answer panel. The project owner wants a small floating toolbar, readable answers beside the call, and reliable responses within roughly 15–20 seconds of the interviewer finishing a question.

**A real call with another person is still unverified.** Use the [current test record](docs/repair-report.md) for results and boundaries. The practice window uses synthetic speech and automatic window selection. The manual sharing picker, remote audio from a participant and screen sharing during a real interview still need a permitted rehearsal.

| Start here | Contents |
| --- | --- |
| [State of the project](#state-of-the-project) | What exists, what was checked and which artifacts matter |
| [First real-call check](#first-real-call-check) | A short, consent-based acceptance run and evidence to collect |
| [Build and launch](#build-and-launch) | Local commands, ports, packaging and rollback considerations |
| [Interface and interaction](#interface-and-interaction) | Design references, setup, layout, controls and shortcuts |
| [Code map](#code-map) | Entry points and owners of each behavior |
| [From a question to an answer](#from-a-question-to-an-answer) | State, timing, automatic triggers, cancellation and context |
| [Audio and screen capture](#audio-and-screen-capture) | Apple, Chrome and visible caption paths |
| [Local server and providers](#local-server-and-providers) | Requests, limits, provider behavior and failures |
| [Personal context and storage](#personal-context-and-storage) | Imports, persistence, export and privacy |
| [Verification record](#verification-record) | Prior test results, timing data and exactly what each check covers |
| [Failure isolation](#failure-isolation) | Where to look for symptoms reported during a session |
| [Outstanding work](#outstanding-work) | Evidence gaps, concrete risks and suggested next tasks |

## State of the project

- Run commands from the repository root. The source and lockfile are versioned. To identify the current revision, use `git rev-parse HEAD`.
- `npm run build:mac` creates `Thinkly.app` for local use. The executable is `Thinkly.app/Contents/MacOS/Thinkly`. The bundle identifier is `app.thinkly.desktop`. The deployment target is macOS 14.4. The checked-in version strings are 1.0 and build 1, while the npm package says 1.0.0. A version string alone cannot distinguish these builds.
- Verify a local build with `codesign --verify --deep --strict Thinkly.app`. Compare its packaged UI and server files against the working tree using the [build instructions](#build-and-launch). Generated asset names vary by revision.
- The original development machine keeps backups in the ignored `.archive` directory. A fresh clone contains source and build instructions. Avoid opening two builds against the same native storage during a session.
- If the owner still has the old app open, finish and export or end any session before quitting and reopening the root `Thinkly.app`. Merely opening the app again can bring an existing instance forward. A running session is saved every five seconds while saving is on, and appears in History after a quit or crash.
- The browser server defaults to `http://127.0.0.1:5173/`. The browser and Mac app can run together. They use different origins and separate storage.
- [README.md](./README.md) is the user guide. [Interview checks](./docs/interview-check.md) records the previous measurements. [Overlay](./docs/Overlay.png), [compact view](./docs/Compact.png) and [browser preview](./docs/Thinkly.png) show the delivered design. They are project previews, separate from the owner's original comparison images.
- The code has a signed-in ChatGPT adapter, a separate OpenAI API adapter and a local rule-based coach. There is no second vendor adapter, account-memory synchronization, hosted service, user directory, subscriber system, cloud sync, or production load-test result. The server is designed for one local user.
- No direct Zoom SDK or bot joins calls. Thinkly uses the source the user selects, reads its screen and listens to the selected audio when supported. The overlay can appear in screen shares. It does not speak into the meeting, control Zoom, or identify individual people by voice.

## First real-call check

Use a private practice meeting with a consenting partner and fictional material. Confirm the meeting permits AI assistance and capture. Keep unrelated conversations out of the shared application. Avoid a whole-display capture when the meeting window is sufficient.

1. **Establish the build.** Reopen the updated app when the current session is finished. Record which build and host OS are in use. Check **⋮ → Settings** and the selected assistant. For the tested path, the mode is **Interview** and the assistant is **ChatGPT**. The setup hint should read **Interview · GPT-6.3-Astra · Medium · Fast**. Local coach can still produce plausible text when the connected provider is unavailable.
2. **Check the starting state.** In the Mac app, start with **Meeting window with audio**, **English (US)**, **Auto-answer questions** on, **Include a screen image with each request** on, and **Read visible questions locally on Mac** off. Keep captions off for the first audio check so OCR cannot conceal a broken speech path.
3. **Verify the source.** Connect Zoom to computer audio. Choose **Start → Meeting window with audio → Choose screen**. Respond to the normal macOS permission prompts if appropriate. Select the actual Zoom meeting window. In **⋮ → View shared screen**, verify that the relevant slide is visible. Confirm that the native picker was used.
4. **Verify speech independently.** Use headphones to reduce ambiguity. Have the other participant ask a question. Check **Show transcript** for their words. Record whether interim text appears and then settles into one final line. A timer, an animated meter, or the word “Listening” alone is insufficient evidence.
5. **Verify screen context.** Have the partner show a slide labeled “Project Marigold” and “Completion 73%”. Ask “What is the project name and completion percentage on this slide?” Do not say the name or number aloud. Check that the response names both and that its source is ChatGPT. If the preview or transcript is wrong, isolate that first.
6. **Verify pause and freshness.** Pause, ask a clearly different question and change the slide to 91%. While paused, verify that the new question creates neither a transcript line nor an automatic request. Resume, wait for the updated preview, then ask “What is the new completion percentage on the screen?” Check for 91%, exactly one answer, and no leftover paused content.
7. **Check natural follow-ups.** Try one prompt split across a short pause, a short follow-up, a repeated question and a normal statement. Check that the app avoids unnecessary replies and preserves the question's meaning. Try a second person speaking during the answer. All shared speech uses the same speaker label.
8. **Check recovery separately.** If speech is unavailable, enable visible captions in Zoom and press **Read visible Zoom captions** on the warning, or use **⋮ → Read visible questions**. Keep the question in the lower part of the window long enough for two reads. Record this as a caption result. Repeat with image attachment off to check that caption text alone suffices.
9. **Check shutdown.** End the session with the stop square. Confirm that the capture indicator for Thinkly ends, the transcript stops changing, and history or export behaves as configured. Check that a subsequent session starts with clean context.
10. **Measure the right interval.** Track the end of the other person's speech, final transcript, request start, first visible text and completed answer. Record the provider and any fallback. The goal is a useful answer within 15–20 seconds of speech ending. The on-screen request timer excludes recognition and automatic-trigger delay.

For a failure report, retain the host and app versions, chosen source, language, model label, toggles, elapsed times, which stage first failed, and the exact non-sensitive warning. Reproduce with invented data. Avoid attaching a real interview recording, raw profile, access tokens or private screenshots.

## Build and launch

The host observed during this documentation pass was Apple Silicon running macOS 26.5.1 with Node 26.14.0, npm 11.21.3 and Apple Swift 6.3.3. The package requires Node 22.18 or newer. The Mac build invokes `swiftc` in Swift 5 language mode. It requires macOS and Xcode Command Line Tools. The browser tests use installed desktop Google Chrome via Playwright's `chrome` channel.

Run commands from the project root. A fresh dependency install is only needed for a clean workspace or out-of-date dependencies. `npm ci` replaces the installed dependency tree.

```sh
npm ci
npm run build
npm start
```

- `npm run dev` starts the same Node server with Vite middleware. HMR is disabled. Use a page refresh after source changes. `npm start` serves the existing `dist` and does not rebuild it.
- [Launch Thinkly Web.command](./Launch%20Thinkly%20Web.command) installs missing dependencies, rebuilds the page when any source is newer than `dist/index.html`, and opens Chrome when available. If a server is already on the port, it checks that the server started after the latest change to `server/*.mjs` or `.env` and runs from this folder. Otherwise it names the window to close. It never stops a server itself. The page also warns when `version` in `/api/status` does not match its own.
- `npm run build` runs the reader prebuild, TypeScript with no emit, then Vite. The web reader is compiled on Darwin if missing or older than [server/reader.swift](./server/reader.swift). Verify the reader separately if PDF or OCR is missing. Its availability flag is calculated when the server starts.
- `npm run build:mac` also builds the Swift app and its own reader, copies the current Node executable, licensing files, launcher, three server modules and `dist` into the app, signs locally and verifies the result. This is an ad-hoc signed build for the current architecture, so each rebuild has a new identity and macOS may ask for permissions again. `THINKLY_SIGN_IDENTITY` selects a certificate instead. There is no notarized distribution pipeline here.
- For an isolated candidate, use the following commands. The candidate gets a separate bundle path. An ordinary launch still uses port 5186. Only the dedicated test modes select temporary ports. The candidate build also refreshes the workspace's web `dist`.

```sh
THINKLY_BUILD_DIR=.archive/candidate npm run build:mac
codesign --verify --deep --strict --verbose=2 .archive/candidate/Thinkly.app
./.archive/candidate/Thinkly.app/Contents/MacOS/Thinkly --smoke-test
```

For the normal root bundle, prefer closing Thinkly after saving any active session, then run these commands.

```sh
npm run build:mac
codesign --verify --deep --strict --verbose=2 Thinkly.app
diff -qr dist Thinkly.app/Contents/Resources/dist
open Thinkly.app
```

[mac/build.sh](./mac/build.sh) stages under the destination directory. It checks an existing bundle's identifier, expected files and signature before replacement. It attempts to restore the previous bundle on a failed swap. If the previous executable or its Node child is running, or process inspection is uncertain, the script preserves the old app under `.archive`. An inactive old build can be removed. This is not a source backup system. Do not patch files inside the signed bundle directly.

### Runtime configuration

| Setting | Actual use |
| --- | --- |
| `PORT` | Browser server default 5173. The Mac child gets its port from Swift. |
| `CODEX_BIN` | Optional absolute executable override. Otherwise the adapter looks in conventional user, app and editor installation paths. |
| `CODEX_HOME` | Optional existing runtime configuration directory inherited by the adapter. Keep credentials out of the project. |
| `CODEX_MODEL` | Applies to non-interview modes of the ChatGPT adapter. Interview mode has a dedicated preset. |
| `OPENAI_API_KEY` | Optional server-side key for the separately billed API adapter. The client receives an availability flag. |
| `OPENAI_MODEL` | OpenAI API model override. Default in this code is `gpt-5.4-mini`. |

[.env.example](./.env.example) lists optional settings. Browser start and dev scripts load a local `.env` if present. The packaged launcher inherits a restricted set of environment variables from the parent app and does not load the project's `.env`. A Finder launch can see a different environment from Terminal. If web and native status disagree, compare the two status displays and the available runtime paths without logging any secrets.

## Interface and interaction

### Design intent

The default layout uses transparent gray glass over the current task, a logo at the far left of the floating toolbar, live insights on the left and answers on the right. A compact arrangement puts one smaller card below the bar. The product opens directly into a usable overlay with a fictional product-design interview.

Keep the name **Thinkly**, the original [mark](./public/thinkly.svg), the glass treatment and the small toolbar. The browser uses a generated [landscape](./public/dawn.png) described in [wallpaper notes](./docs/wallpaper.md). The Mac app lets the real desktop show through. There is no requirement to install a wallpaper, add a splash screen, add a subscription button or render a fake meeting underneath.

[tests/visual.mjs](./tests/visual.mjs) checks these default demo rectangles against the 1528 × 470 reference in CSS pixels. Live content, fonts and viewport size change the actual heights.

| Surface | Left | Top | Width | Height |
| --- | ---: | ---: | ---: | ---: |
| Toolbar | 671 | 20 | 596 | 50 |
| Live Insights | 16 | 89 | 496 | 221 |
| AI Response | 536 | 89 | 867 | 184 |

The test allows two pixels of variation, three for height. It checks horizontal overflow at seven sizes. It does not compare every pixel, inspect all modal states, or certify the look over every desktop background.

- Inter Variable, Lucide controls, white text and a blue primary action form the visual system. Dark translucent surfaces have fine borders and a 16 px backdrop blur in CSS. The native host supplies additional blur behind measured areas. Glass opacity starts at 60 and ranges from 24 to 90.
- Drag the wordmark or a card heading. Each surface clamps its own position on drag and on resize. Double-click a heading to restore that surface. **Reset layout** restores split view. Dragging is disabled at 750 CSS pixels or narrower, where the cards stack. Drag positions and compact mode are transient.
- **Live Insights** offers the latest line, local highlights, suggested actions, copy, full transcript and clickable transcript lines. **AI Response** has the current question, progress or answer, provider and timing, copy, earlier replies, bookmarks and regeneration. The composer accepts up to 6,000 characters. It renders line breaks and simple bold phrases as React text.
- **Summary** and the end-of-session notes are calculated locally. **⋮ → Recap** explicitly asks the selected assistant to summarize the conversation. **New chat** clears earlier answer context for subsequent requests while keeping the transcript and prior answers visible in the session.
- **Hide** collapses the panels, and can close a detached browser window. Capture continues. **Pause** temporarily blocks new captured content. **End session** releases capture and allows a completed session to be saved.

### Session choices

| Setup choice | Internal source | Input and expected behavior |
| --- | --- | --- |
| Meeting window with audio on Mac, meeting tab with audio on Chrome | `tab` | Selected source's screen and shared audio. Speech is labeled `Them`. Missing audio can leave screen-only sharing active. |
| Screen or window | `screen` | Video without requested audio. Selecting this option turns on visible-question reading if the local reader is available. Useful for visible captions or slides. |
| Microphone | `mic` | Explicit practice or room input. Speech is labeled `You` and can trigger automatic replies. No screen is requested. |
| Text only | `manual` | Neither audio nor screen. Type a question or add a speaker-labeled line through the menu. |

The setup dialog starts on the meeting option. It has an optional 80-character session name, selected spoken language, automatic answers, image attachment, optional local caption reading and, on the browser meeting option, a floating answer toggle. Image attachment and browser floating start enabled on each new setup when applicable. Meeting-mode OCR starts off. Language, automatic answers, engine choice, save preference, knowledge and opacity persist separately.

The language list includes US and UK English, Thai, Spanish, French, German, Mandarin, Japanese, Hindi, Brazilian Portuguese and Korean. Available recognizers and accuracy vary by device. The app has stronger question-detection coverage for English and Thai than for the other languages.

### Shortcuts and windows

| Input | Effect |
| --- | --- |
| `⌘ Enter` | Ask using the draft, otherwise the latest detected question or a generic prompt |
| `⌘ \` | Show or hide the panels |
| `⌘ K` | Focus the composer |
| `⌘ Shift Enter` | Request a screen analysis with one current image if available |
| `⌘ Shift P` | Pause or resume capture |
| `⌘ R` | New chat within the session |
| `⌘ Shift O` | Toggle the browser's detached answer window |
| `Enter` in the composer | Send the draft. Shift+Enter adds a line break. |
| `Esc` | Close the active menu or composer, dismiss a dialog, or cancel a pending answer depending on focus |
| `?` outside an input | Open keyboard shortcuts |
| `⌘ Q` | Quit the Mac app. A running session is saved in History if saving is on. |

The Mac host attempts to register only the first two commands globally through Carbon, and holds them only while capture is running. Another app can own a shortcut. Other app shortcuts require focus. The web handler also accepts Control. Composition events and open dialogs suppress regular key handling.

The browser prefers Document Picture-in-Picture, with a regular popup as fallback. **Open on right edge** requests the popup directly. The usual size is 406 × 640 CSS pixels, reduced for smaller screens. Chrome controls PiP placement. The separate window receives the answer panel through a React portal, preserving state and draft. **Bring back** returns the panel. Browser permission, popup blocking, lost user activation and window closure all matter. A standard popup can be covered by another app.

## Code map

| File | Responsibility |
| --- | --- |
| [index.html](./index.html), [src/main.tsx](./src/main.tsx) | App boot, React state, capture selection, user actions, answer orchestration, menus, storage, history and detached rendering |
| [src/Glass.tsx](./src/Glass.tsx) | `Glass`, `Toolbar`, `Insights`, `Response`, `Composer`, formatting, drag and resize |
| [src/Dialogs.tsx](./src/Dialogs.tsx), [src/controls.tsx](./src/controls.tsx) | Start, Knowledge, History, Settings and shortcut dialogs, mode and assistant selection, reusable controls |
| [src/styles.css](./src/styles.css), [src/dialogs.css](./src/dialogs.css) | Desktop and narrow layouts, glass, the native transparency overrides, detached panel, setup and dialogs. Check late rules in the cascade. |
| [src/mac.ts](./src/mac.ts) | Detect the WebKit bridge, report clickable and blurred surfaces, handle capture events and cache the latest JPEG |
| [mac/main.swift](./mac/main.swift) | App lifecycle, trusted WebKit navigation and bridge, file dialogs, exports, smoke and interview fixtures |
| [mac/Shell.swift](./mac/Shell.swift) | Local server process, readiness, floating panel, visual effects, pointer routing and global shortcuts |
| [mac/Capture.swift](./mac/Capture.swift), [mac/Transcriber.swift](./mac/Transcriber.swift) | Source selection, ScreenCaptureKit, recovery, AVFoundation, silence detection, turn handoff and frame generation. `Transcriber.swift` is the on-device macOS 26 transcriber. The older Apple Speech path remains for earlier systems |
| [mac/Rehearsal.swift](./mac/Rehearsal.swift) | The spoken interview behind `--test-call` and `--test-window` |
| [src/useCapture.ts](./src/useCapture.ts), [src/speech.ts](./src/speech.ts) | Browser media, audio meter, frame sampling, Web Speech, retries and lifecycle |
| [src/sideWindow.ts](./src/sideWindow.ts) | Browser capture focus, PiP, popup placement, stylesheet copying, pending-window cancellation |
| [src/coach.ts](./src/coach.ts) | Question recognition, fragments, follow-ups, basic local coaching and summaries |
| [src/captions.ts](./src/captions.ts) | Local visual question polling, removal of meeting chrome and duplicate filtering |
| [src/data.ts](./src/data.ts), [src/importContext.ts](./src/importContext.ts) | Types, sample data, context formatting, local storage, NDJSON parsing, Markdown export and import |
| [server/index.mjs](./server/index.mjs) | Local HTTP server, static files, origin checks, input validation, resource limits and reader invocation |
| [server/answers.mjs](./server/answers.mjs), [server/live.mjs](./server/live.mjs) | Provider discovery, model settings and instruction text. `live.mjs` keeps one warm Codex connection that streams answers. `answers.mjs` holds the one-process-per-answer fallback and the API adapter |
| [server/reader.swift](./server/reader.swift), [server/build-reader.mjs](./server/build-reader.mjs) | Apple Vision OCR, PDFKit extraction and standalone reader build |
| [mac/build.sh](./mac/build.sh), [mac/launcher.mjs](./mac/launcher.mjs), [mac/Info.plist](./mac/Info.plist) | Packaging, child lifetime, native identity and user-facing permission descriptions |
| [assets/Icon.swift](./assets/Icon.swift), [mac/Thinkly.icns](./mac/Thinkly.icns) | Mac icon generator source and packaged icon |
| [package.json](./package.json), [package-lock.json](./package-lock.json), [tsconfig.json](./tsconfig.json), [vite.config.ts](./vite.config.ts), [playwright.config.ts](./playwright.config.ts) | Commands, dependency versions, strict TypeScript, React bundling and browser test configuration |

The app uses React and React DOM 19.2.7, TypeScript 6.0.3, Vite 8.3.8 and Playwright 1.65.1 as declared in the package. There is no database or separate runtime framework for the desktop shell. Source is in `src`, `server` and `mac`. `dist`, `bin/reader`, `node_modules`, `test-results` and the application bundle are generated artifacts.

## From a question to an answer

1. `App` selects `useMacCapture` if the WebKit message handler is present, otherwise `useCapture`. The server's `native` flag means the Apple reader is available. Chrome on a Mac can have `native: true` while using browser capture.
2. The demo appears immediately. `refresh()` asks the local server about providers. Until it answers, the page trusts the chosen assistant, so a call started at once is not answered by Local coach. If the chosen connection is down, the page uses Local coach. While something stands in for the chosen one, the page says so and checks again every six seconds.
3. Starting capture waits for the picker or microphone. In Chrome the share request and optional floating window are initiated during the original click to retain user activation. A cancelled picker should close the waiting window and leave the previous session intact. A successful start creates a new UUID, clears prior turns, resets timers and starts a wall-clock duration counter. Paused time counts.
4. Interim speech appears as feedback. Final speech enters `speech.current`. Manually added lines pass through that routine too. Caption questions enter through the same function with a flag that prevents joining them to a speech fragment.
5. `detectQuestion` considers punctuation, interview prompts such as “Walk me through…”, coding and design tasks, follow-ups and language-specific forms. It filters common audio checks, greetings, quoted questions and incomplete fragments. It is heuristic. About 1.3 seconds after the other person stops, any turn it did not recognize goes to the model as `automatic: 'check'`. The model replies `NO_ANSWER` unless something of substance is expected, and nothing appears on screen until it does reply. Meeting mode and Local coach skip this check.
6. An unfinished prompt followed by the same speaker within three seconds is replaced by the joined text. The window is measured until speech resumes, not until the next final line. `joinSpeech` removes repeated multi-word prefixes and handles Thai boundaries. `speech.ts` also joins fragments finalized together in one browser result, and keeps a sentence that Chrome drops without finishing.
7. Repeats are checked per question, keeping `+` and `#`. A repeat within 18 seconds is dropped unless it adds something new. Pause and new sessions reset this short-term check. Caption reading keeps its own set of questions already asked and forgets one after about 20 seconds off screen.
8. With Auto-answer enabled, a detected question labeled `Them` or from the microphone is sent after 50 ms on the Mac or 150 ms in Chrome, because the recognizer has already waited out the pause. Questions that arrive together are combined. One that arrives while an answer is being written waits in a queue. A longer version of the same question replaces it.
9. The request takes at most one current frame, the selected mode, the saved profile or fictional demo profile, recent transcript and Q&A history. The frame is chosen when the request starts. A slide can change between speech and sending. If implicit attachment has no current frame, Thinkly can warn and answer from text. **Read screen** requires a current image and connected provider.
10. `streamReply` processes newline-delimited events. The response view shows text as it is written, and the previous answer stays visible until then. A finished reply is committed. A reply that stops after eight or more words is kept and marked “Stopped early”. Otherwise a failure produces a labeled local response. A cancelled request is discarded.
11. Pause clears the pending automatic timer and speech fragment, suspends caption monitoring and prevents fresh capture. It can leave an already submitted answer running. Manual text questions remain possible. If capture ends unexpectedly, a running answer finishes and the reason stays on screen. Ending stops capture, aborts pending work, closes detached windows, computes local notes if lines exist and saves according to the current preference.

### Request context boundaries

| Field | React payload policy | Server maximum |
| --- | --- | ---: |
| `question` | Trim and take the first 6,000 characters | 6,000 |
| `transcript` | Format speaker and text, keep the last 24,500 characters, or 120,000 for Recap | 125,000 |
| `history` | Up to six replies since New chat, then keep the final 7,500 characters | 8,000 |
| `profile` | Labeled nonempty saved fields or the sample profile | 42,000 |
| `mode` | Interview, Meeting, Technical or Sales | 100 |
| `image` | Optional JPEG data URL under 1,000,000 characters | 1,600,000 |

Character slicing can cut through a turn. `New chat` changes the in-memory history start index. The transcript still supplies meeting context. Reopening a saved session resets that index. Replies include the last engine label, time, optional warning and bookmark. The session model stores no media field.

## Audio and screen capture

### The Mac process and bridge

1. `Thinkly` creates a borderless, nonopaque floating `NSPanel` covering the current screen's visible frame. It can join spaces and be auxiliary in full screen. WebKit's background is cleared. Background scheduling stays active while another app has focus.
2. `LocalServer` starts the embedded Node executable in the bundle's Resources directory. It waits for the child's exact readiness line before loading the expected local URL. A port collision should fail startup. Closing the parent pipe causes the child launcher to exit. Native test modes use nonpersistent WebKit storage and a temporary local port.
3. The native delegate checks the expected frame and origin. The React bridge posts commands through `window.webkit.messageHandlers.thinkly`. Commands include `regions`, `start`, `pause`, `resume`, `stop`, `display`, `export` and `quit`. The host dispatches `thinkly-capture` and `thinkly-key` events back into the document.
4. `useGlassRegions` measures visible surfaces with DOM observers and reports CSS rectangles and radii. The host places visual effect views and routes pointer input using those regions. Dialogs add a full-window hit area. The host samples pointer position about 60 times per second. A misplaced menu or transparent area swallowing clicks can be a DOM measurement problem even when CSS looks right.
5. Each start creates a fresh capture session. Meeting capture requests Speech Recognition access and opens the macOS content picker for one window or one display. Screen-only goes straight to the picker. Practice microphone uses separate microphone authorization and AVFoundation. A denied meeting speech request or certain audio start failures can leave screen sharing usable.

| Event | Expected effect in React |
| --- | --- |
| `ready` with `audio` and `screen` | Resolve the pending start and establish capability flags. Sent again after a recovered interruption |
| `frame` with JPEG URL | Refresh the cached image used by preview, OCR and the next eligible answer |
| `frame` with an empty or unrecognized URL | Invalidate the previous cached image |
| `interim` | Update visible in-progress speech without committing the line |
| `final` | Clear interim text and pass the recognized turn to the question detector |
| `warning` | Surface the reason. Only an explicit `audio: false` disables the audio capability. |
| `error` | Cancel pending startup or capture and expose the failure |
| `ended` | Clear the capture hook and let the app conclude the active media session |

### Native audio and image handling

- ScreenCaptureKit requests mono audio at 16,000 Hz and BGRA video bounded by 1600 × 1100. The video interval is 2/3 second, about 1.5 frames per second. Actual delivered audio format and cadence depend on the source. A window can include other sound from the same application. A display can include wider system audio. There is no automatic switch from meeting audio to the physical microphone.
- `CaptureAudio` checks sample validity, readiness, PCM layout, channel and byte counts, finite float values and signal level. It accepts supported Float32 and signed Int16 or Int32 PCM. A meeting warns after 30 seconds if nothing was ever heard, and after five minutes of digital silence once sound was heard. A quiet but live line never warns. Microphone practice warns at 10 and 45 seconds. A new audio process, or ten seconds of initial silence, reapplies the window filter so macOS looks up the app's sound again. The native hook returns a fixed level value, so the icon is not a hardware signal meter.
- On macOS 26 `SpeechTranscriber` runs on the Mac, adds punctuation, has no one-minute limit and needs no Siri, Dictation or speech permission. It finalizes about a second after speech ends. If the language model is missing, Thinkly starts the call and fetches it once.
- Earlier systems, and languages without that model, use `SFSpeechRecognizer`. It needs Speech Recognition permission and either Siri or Dictation turned on, and prefers on-device processing. The current policy allows roughly 1.1 seconds for a stable punctuated partial in quiet, 1.3 seconds for a question on a noisy line, 1.8 seconds for unpunctuated quiet text and 3 seconds if audio remains active. A drain period of up to one second allows a corrected final to arrive.
- With the older recognizer, long tasks rotate near 52 seconds in quiet or 57 seconds during activity. A request without text rotates after 20 or 40 seconds. Audio arriving while the previous turn drains or retries feeds the next request. A generation ID prevents old callbacks from committing into a later turn. Errors are retried for as long as the session runs.
- `CaptureFrame` keeps the last good image on an idle static slide. Blank, suspended, stopped and unusable frames invalidate it. Valid frames are encoded with VideoToolbox, CoreGraphics and ImageIO. The encoder reduces quality and dimensions if necessary. A pending newer frame replaces another queued one while encoding is busy. This protects the final update before a slide becomes static.
- Pause cancels recognition and suspends audio. The newest screen frame stays in the native process and is not sent to the page. On resume, delayed frames from before are ignored. If nothing newer arrives within a second, the kept frame is used, because macOS sends nothing for a still slide.
- A stream stopped by macOS restarts by itself with the same selection. A closed window keeps the session and any remaining sound. Pause then Resume opens the picker again in the same session. Stop Sharing in the macOS menu bar ends it at once. Ten minutes with no window and no sound also ends it.

### Browser path

- `getDisplayMediaKeepingFocus` attempts to avoid moving focus to the selected source. The meeting option requests a browser surface with audio, preserving local playback. The screen option requests video without audio. Chrome controls what the chooser actually grants. For a browser meeting, choose the correct Zoom tab and enable sharing tab audio.
- The meeting recognizer uses the selected audio track. The code's user-agent heuristic checks desktop Chrome 135+ or Firefox 160+ for the track overload. It also checks API availability. This heuristic is not a cross-browser compatibility result. The recorded tests ran in desktop Chrome.
- `transcribe` checks for an available local language pack for up to 600 ms. It avoids initiating a language download mid-session. Chrome speech processing may be online. It processes cumulative recognition results without re-emitting old finals. A stable interim is committed after 1,450 ms with a recognition restart if the tab falls silent, or up to 3.5 seconds while it still carries sound. When Chrome starts over after a pause without finishing the previous sentence, the sentence is committed instead of lost. Network errors are retried for as long as the track is live, up to four seconds apart, with a warning from the fourth failure in a row. Permission and language failures have different paths from recoverable network or no-speech events.
- The browser samples the selected track for level and silence when Web Audio is available. It requests up to 5 fps for the screen, keeps a muted local video element and creates a JPEG on demand. The image is bounded by 1600 × 1200, with quality and scale reductions for busy frames. A stopped, disabled, muted, unready or paused track cannot supply a frame.
- A generation counter handles a picker that resolves after cancellation. Pause disables tracks and stops recognition, resume re-enables them with the original selected language, and stop releases all tracks. A missing or failed audio track on a shared source can leave its video live. End of screen sharing triggers session shutdown.

### Visible-question reading

`src/captions.ts` sends a JPEG of the selected frame to the **local** `/api/captions` endpoint. The Swift helper runs Apple Vision and filters recognized text by bounding-box midpoint in the lower 55% and confidence of at least 0.35. It sorts the results and returns text. Common meeting controls and speaker prefixes are filtered before question detection.

The monitor schedules the next pass 900 ms after a read finishes. Two successive matching detections are needed. Wrapped rows are joined into sentences, and up to eight rows that scrolled away are kept so a long question is read as a whole. A question already asked, or only the end of one, is suppressed while it stays on screen, including after pause or an OCR toggle. After about 20 seconds off screen it can be asked again. Captions labeled You, Me or the saved profile name are ignored. Three processing failures can turn reading off. A missing frame clears the pending match. Stable text, readable font size and caption placement matter.

Image attachment and caption reading are independent. Disabling image attachment still allows locally recognized text to enter the transcript and subsequent provider requests. The manual **Read screen** action explicitly sends a current image when supported. Local coach works from text and cannot interpret raw images.

## Local server and providers

### Loopback contract

`server/index.mjs` binds to `127.0.0.1`. It accepts `127.0.0.1` or `localhost` with the configured port in the Host header. API calls require `x-thinkly: 1`, same-origin Fetch Metadata when present and a matching HTTP Origin on POST. Production assets come from a path and extension allowlist under `dist` and have a content security policy. These controls limit browser-origin access. Local processes are not authenticated individually. Do not expose this service on a public interface.

| Method and route | Input and result | Limits and behavior |
| --- | --- | --- |
| `GET /api/status` | JSON with `version`, `providers` and `native` | CLI login probe and API key presence. No live model request. The UI adds Local coach. |
| `POST /api/answer` | JSON context and optional JPEG. Returns NDJSON. | 2,000,000-byte request, up to three concurrent answers in this process. Server deadline 34 seconds after reading input. |
| `POST /api/pdf` | PDF bytes to selectable text | 8,000,000 bytes, eight-second helper timeout, 12-second client timeout |
| `POST /api/captions` | JPEG bytes to recognized text | 1,200,000 bytes, 3.8-second helper timeout |

The two reader routes require Darwin and an available `bin/reader` at server startup. They share two concurrent reader slots and a 300,000-byte helper output cap. Format signatures are checked. Bad input can return 400, origin checks 403, unavailable routes 404, reader failures 422, and saturation 429. After the assistant stream opens, provider failures can arrive as error records inside HTTP 200. Closing the response signals cancellation.

A successful answer can look like this on the wire.

```json
{"delta":"The slide shows **91% completion**."}
{"done":true}
```

Each line is its own JSON object. The parser accumulates text across chunks and requires a completion record with output. A record such as `{"error":"Time limit reached."}` or a premature close can trigger fallback. The UI may give a generic error for a failed HTTP request, so inspect the status code without logging sensitive bodies.

### Provider distinctions

**ChatGPT through Codex.** The local adapter discovers an external executable and checks its login status on provider discovery and again on a request. The probe may take up to 20 seconds until an executable is known to be signed in, then three, and is skipped while the live connection is up. The desktop app embeds Node and the Swift reader. It still depends on that external executable and an active ChatGPT sign-in.

- In Interview mode the adapter requests `gpt-6.3-astra`, effort `medium`, tier `fast`. The model string and displayed hint are hardcoded in `server/answers.mjs`. Fast can increase account usage. Other modes use low effort with `CODEX_MODEL` or CLI defaults. A status label proves intended configuration only. Availability, quotas and supported options can change.
- Answers go through one warm `codex app-server` process that streams text as it is written. Each question gets its own ephemeral, read-only thread with project discovery, tools, web search and memory disabled. The connection is refused if the user's Codex configuration adds MCP servers, custom instructions or a notify command.
- If that connection is unavailable, `codex exec` answers with one restricted process per question and shows nothing until it is finished. Its instructions file and optional `frame.jpg` are written with mode `0600` into a temporary directory and removed afterwards. Quitting, SIGTERM and Control-C also remove them. Only a SIGKILL of Node can leave them behind.
- ChatGPT can limit requests. Terminal provider limits return a specific warning. A transient retry notice has a six-second grace period. A broken warm connection backs off. If a turn has been submitted, Thinkly avoids resending the same question through the command-line fallback.

**OpenAI API.** This is a separate adapter and billing path. The code uses the Responses endpoint with streaming enabled, `store: false`, up to 4,000 output tokens including hidden reasoning, and one retry after a brief failure. It accepts text and an optional image. It decodes server-sent events with a streaming text decoder and passes text deltas through the local NDJSON protocol. Key presence is not proof of valid credentials, quota or model access. The recorded live runs used the signed-in ChatGPT path. API adapter tests used simulated responses.

**Local coach.** `localAnswer` in `src/coach.ts` is deterministic. It handles local recaps, common questions, coaching and follow-up suggestions based on available text. It can be selected directly or invoked after an error. The fallback is labeled and can replace a partial remote reply. It cannot see the image or guarantee the accuracy of a specialist answer.

If the saved provider is unavailable, the UI uses Local coach while it checks for reconnection. Using the separately billed API requires selecting it. Check the engine trace and any warning under the answer before reporting success.

### Timing and answer quality

Recognition needs about a second after the last word, then the question is sent within 150 ms. The page waits 18 seconds for the first words and up to 15 more for the rest. The server stops at 34 seconds and the fallback process at 25. Judge end-to-end timing from the spoken question to a useful visible answer, with a separate measurement for completion and fallback.

The answer instructions favor a direct, speakable 25–65 word reply in the question's language. The interview framing uses first person and asks for honest hypotheticals when personal examples are missing. Meeting mode emphasizes decisions and next steps, Technical emphasizes reasoning and tradeoffs, and Sales emphasizes supported benefits and a discovery question. Screen content, transcript and profile are treated as supplied data. Instructions discourage made-up facts and tool actions. Users should still verify claims, especially personal outcomes and figures.

## Personal context and storage

The default speaking style lives in `voice` and `guidance()` in [server/answers.mjs](server/answers.mjs). ChatGPT streaming, the CLI fallback and the OpenAI API use the same instructions. They favor a defensible claim, evidence and a consequence for the listener. They also adapt technical depth, cover objections and give examples when the user asks about rhetorical techniques. A direct style request takes precedence over saved **Answer preferences**, which take precedence over the default. Keep the skip decision, factual grounding and confidentiality independent of style.

The offline coach handles related questions in `persuasionReply()` in [src/coach.ts](src/coach.ts). Run `npm run test:voice:live` for an opt-in wording check with six fictional inputs. This uses signed-in ChatGPT capacity. Inspect the replies for technical precision, natural speech and an appropriate level of detail. The automated assertions check selected properties and cannot grade persuasiveness on their own.

- Knowledge contains name up to 80 characters, role or goal up to 180, background up to 39,000 and answer preferences up to 1,800. The user can edit the draft. Adding content appends it to the background and can truncate at the limit. **Save knowledge** commits the draft. **Clear draft** must be followed by Save to remove previously stored details.
- TXT, Markdown and PDF imports accept up to 8 decimal MB per file. Plain text must be UTF-8. PDF bytes go to the local PDFKit reader. It extracts selectable text from an unlocked document, limited to the first 200 pages and 40,000 characters before the background limit. A longer PDF ends with a line saying so. Image-only PDFs have no OCR import path here.
- The ChatGPT export importer accepts extracted JSON up to 128 decimal MB. It reads user text on the selected conversation's active branch, excludes hidden and system-like messages and ignores tools, non-text attachments and assistant content. The conversation chooser displays up to 80 matching titles at a time. Imported text enters a draft. Account login alone supplies no previous chats, personal memory, résumé or background.
- Storage is plain JSON in the current origin's local storage. Keys use `thinkly.` followed by `profile`, `history`, `demo`, `save`, `engine`, `language`, `auto`, `opacity` or `mode`. `active.<session ID>` holds each running session for recovery. The older `active` key is still recognized, and `unreadable.*` keeps damaged data that could not be loaded. Older `sonora.` values can be read as a fallback except for the demo. Browser hostnames and ports matter. The Mac app and Chrome do not share this storage.
- `src/recovery.ts` checks ownership of recovery slots before reading them. Web Locks coordinate current Chrome tabs, with a BroadcastChannel owner check for older environments. Browser History updates use a separate Web Lock. The single Mac overlay writes synchronously before acknowledging a quit. Pending recovery copies can temporarily consume space, so a failed History write retries using space from this page’s own backups.
- Save failures keep sessions in memory for retry or export. Closing the Mac overlay through Quit checks `thinklyPrepareQuit()`. Dock and Command-Q pass through the native delegate too. Unconfirmed writes require explicit confirmation before quitting. The browser uses its own unload guard. A forced shutdown can still discard in-memory changes.
- A session contains ID, title, mode, start time, duration, timestamped speaker lines, replies and optional notes. End saves the completed session by default. Stored history excludes raw audio and image fields. Recognized text and model replies may still contain private content from speech or images. Export writes Markdown with notes, transcript, question/answer text and engine labels through a browser download or Mac save panel.
- **History off is not a global privacy switch.** The preference at session end controls whether a new session is archived. Turning it off does not erase stored sessions or knowledge. Asking another question in an already archived session can update that archive even with saving off. The app can continue with in-memory state after a storage error.
- **Demo interaction can use a real provider.** The sample uses a fictional profile, but a question typed into the demo can still be sent to the selected engine and saved with sample replies. The sample lacks the ordinary History delete control. Do not put private notes into the demo.
- **Text only can still trigger an automatic answer.** The setup hides the automatic-answer switch for this source. A manually added line labeled Other person can trigger the existing automatic-answer preference. Check **⋮ → Auto-answer** before adding a sensitive transcript. A line labeled You can still enter later transcript context.
- Connected requests can include saved knowledge, recent transcript, earlier replies, the question and an image. Apple or Chrome may process speech online. Audio-to-text, local OCR, provider inference and durable history are separate processing steps. An image-free history does not imply that no image was sent.

## Verification record

### What changed in the last development pass

- Fixed cases where an interrupted question was lost or its repeated opening words appeared twice. Added English and Thai tests for fragments, polite endings, follow-ups, greetings and device checks. Browser recognition now handles multiple chunks finalized in one event.
- The capture hooks keep the selected language across start and resume. The Mac bridge clears the cached screen on invalidation. A pause clears the speech fragment and short-term repeat guard so a repeated spoken question can be answered after resume.
- Native audio handling gained PCM checks, a silence warning, time-based recognition rotation and a handoff buffer. Native image encoding moved to VideoToolbox and CoreGraphics after a synthetic buffer check exposed an unreliable image conversion. The latest queued image is preserved when encoding is busy.
- The UI keeps permission and audio warnings visible after the toast disappears. When supported, the warning exposes a direct action to read visible Zoom captions. Local caption history survives pause and resume.
- New tests exercise an isolated WebRTC pair, a generated practice microphone, Zoom's official browser preview, a simulated Mac bridge, two native answer turns and long-session timing logic. Test app processes use separate temporary origins. Packaging now supports candidate output and preserves builds that might be running.

### Recorded results from 26 December

| Scenario | Timing starts at | First visible | Complete |
| --- | --- | ---: | ---: |
| WebRTC run 1, first slide | Generated speech end | 4.45 s | 4.96 s |
| WebRTC run 1, follow-up | Generated speech end | 4.59 s | 4.89 s |
| WebRTC final build, first slide | Generated speech end | 4.92 s | 5.24 s |
| WebRTC final build, follow-up | Generated speech end | 4.08 s | 4.42 s |
| Chrome flashcard question under parallel test load | Generated speech end | 9.80 s | 14.71 s |
| Packaged Mac app, first slide | Injected final transcript event | Unmeasured | 5.30 s |
| Packaged Mac app, follow-up | Injected final transcript event | Unmeasured | 3.47 s |

The browser tests used generated speech and real Chrome recognition. The WebRTC pair ran locally, so the test excluded normal wide-area call conditions. In the final run, the two requests began about 1.35 and 1.30 seconds after generated speech ended. The second slide changed during pause. The received media statistics included 398 audio packets with positive audio energy and 174 decoded video frames. These are single-run observations. They cannot establish percentiles or a service commitment.

The packaged Mac fixture injected ready, JPEG and transcript events into WebKit. The two images showed Project Lantern at 87% and Project Orchid at 64%. It checked the model preset, the new image, the previous answer as follow-up context, exactly two requests, pause, stop and no late turn. It bypassed the real speech and window input path. The smoke test checked AppKit pointer-routing decisions at representative coordinates and actual glass geometry without generating physical clicks.

The Zoom test reached the [official browser test page](https://zoom.us/test) and its pre-join form. It compared an in-memory 96 × 60 version of the selected tab and preview, requiring mean byte difference below 12. A speech stub checked the shared audio track's identity and live state. The test also checked release. It did not enter a name, join a meeting, recognize a participant or send Zoom images to a model.

### Test commands

The earlier run had 36 offline and 28 browser tests. The [current test record](docs/repair-report.md) documents the expanded suites and latest practice calls.

| Command | What it exercises | Dependencies or cautions |
| --- | --- | --- |
| `npm run build` | Strict app type-check, reader prebuild and browser bundle | TypeScript's include list covers `src` and Vite config. It does not type-check all tests. |
| `npm test` | Node tests for adapters, imports, coaching, speech, captions and synthetic Swift capture | No paid provider. Swift case skips off macOS. |
| `npm run test:e2e` | Playwright flows, layout, app state, simulated media, local reader, error handling and HTTP guards | Installed Chrome. Starts or reuses a server. Build first. Three cases can skip if the reader is absent. |
| `npm run test:visual` | Default rectangle and overflow checks at 1528, 1440, 1280, 1024, 850, 390 and 320 px widths | Running web server. Writes preview images under `/private/tmp`. |
| `npm run test:windows` | Browser focus, PiP, right-edge popup, style copying, reuse and close | Isolated Chrome with local synthetic pages |
| `npm run test:capture` | Browser hook with a generated tab, real Chrome speech, missing audio, pause, release and generated mic track | Mac system voice and audio conversion tools. Speech service may process synthesized audio. |
| `npm run test:call` | Two peer connections, changing slides, generated speech, transcript validation, lifecycle and floating window | Running web server, desktop Chrome and speech. Assistant replies are stubbed. |
| `npm run test:zoom:preview` | Real Zoom pre-join screen, track presence, preview similarity and shutdown | Running web server and external Zoom page. Speech and assistant are isolated. Zoom page wording or structure can change. |
| `npm run test:mac` | Temporary Mac overlay, panel geometry, synthetic pointer routing and visibility toggling | Requires a built root app and GUI. Does not open capture. |
| `npm run test:mac:speech` | In-memory synthetic local voice through Apple speech recognition | **Skipped in the recorded run.** Requires existing authorization, on-device US English recognition and a local voice. Read the printed result. A skip returns zero. |
| `npm run test:live` | One generated spoken question and slide, real ChatGPT, PiP UI and completion threshold | Running web server, installed Chrome, recognition and signed-in account. Uses real capacity. |
| `npm run test:call:live` | WebRTC run with two actual ChatGPT requests, transcript and screenshot checks | Same prerequisites. Uses real capacity. |
| `npm run test:mac:live` | Packaged WebKit app, two synthetic slide and transcript turns, real ChatGPT | Requires built root app and GUI. Uses real capacity. |

For repeatable timing, run the live checks one at a time. Use a clean browser context, confirm which server and build are active, and inspect the provider trace for a fallback. The UI label “Listening” and status endpoint alone do not certify transcription or provider response. A green process exit on the optional native speech script needs the accompanying `PASS` line.

### Where the tests live

- [answers.test.mjs](./tests/answers.test.mjs), [coach.test.mjs](./tests/coach.test.mjs), [speech.test.mjs](./tests/speech.test.mjs), [captions.test.mjs](./tests/captions.test.mjs) and [importContext.test.mjs](./tests/importContext.test.mjs) cover low-level behavior, including streaming boundaries, context extraction and multilingual speech.
- [native-capture.test.mjs](./tests/native-capture.test.mjs) compiles [native-capture.swift](./tests/native-capture.swift) with the production capture module. It uses generated PCM, artificial timestamps for 120 recognition rotations and a synthetic BGRA pixel buffer. The two simulated hours are logical time. This is neither a live endurance run nor a measurement of microphone quality.
- [flows.spec.ts](./tests/flows.spec.ts), [integration.spec.ts](./tests/integration.spec.ts), [overlay.spec.ts](./tests/overlay.spec.ts), [browser-audio.spec.ts](./tests/browser-audio.spec.ts) and [mac-bridge.spec.ts](./tests/mac-bridge.spec.ts) cover app behavior. The Mac-bridge caption recovery case injects an audio warning and a synthetic slide, runs real Apple Vision if available and stubs the assistant.
- [virtual-meeting.mjs](./tests/virtual-meeting.mjs) generates speech and limits Chrome's selection to an isolated test tab. [capture-smoke.mjs](./tests/capture-smoke.mjs), [live-check.mjs](./tests/live-check.mjs) and [interview-call.mjs](./tests/interview-call.mjs) reuse it. The WebRTC fixture renders the receiving stream and checks actual inbound media before finishing.
- [zoom-preview.mjs](./tests/zoom-preview.mjs), [side-window-smoke.mjs](./tests/side-window-smoke.mjs) and [visual.mjs](./tests/visual.mjs) cover narrower integration boundaries. Keep the pre-join test separate from any authorized real meeting check.

## Failure isolation

| Observed symptom | First check | Code path or next distinction |
| --- | --- | --- |
| Old interface after rebuilding | Which app instance or browser origin is open? | Relaunch the intended root app after saving. The native bundle has its own copy of `dist`. A dev server may serve newer source. |
| Mac app fails before the UI appears | Is another instance using 5186? Is the bundle intact? | `LocalServer.start` and the startup deadlines in `mac/main.swift`. Smoke tests use other ports. Avoid stopping unrelated processes. |
| Browser server responds but shows stale content | Open the launcher again | It rebuilds a stale page and reports an older server. `npm start` alone does neither. The page shows a notice when the server is older than it expects. |
| Assistant unexpectedly says Local coach | Check discovery, selected engine and the warning above the reply | Distinguish missing sign-in, absent CLI, timeout, unavailable model and intentional local choice. Check Finder versus Terminal environment. |
| Screen visible but no transcript | Check the selected source, speech permission, audio routing, silence warning and spoken language | Screen-only mode has no audio. The Mac path can keep video after audio failure. Chrome needs the selected tab's audio. |
| Transcript appears with no answer | Check Auto-answer, speaker label, punctuation, recent repeats and the current mode | Inspect `detectQuestion`, the fragment window, and the `automatic: 'check'` request about 1.3 seconds after the line. A manual ask helps isolate provider failure. |
| An answer arrives late after two quick questions | Check whether the second waited for the first | Questions that arrive during an answer are queued. Only a longer version of the same question replaces it. |
| Wrong slide or no image | Inspect the shared preview at request time | Verify selected window, attachment toggle, active connected model, pause state and frame invalidation. A text fallback cannot analyze a JPEG. |
| Visible captions are missed | Confirm local reader availability and a steady caption in the lower 55% | Check the Vision result, toolbar filter, two-read rule, already-seen set and three-failure shutdown. |
| PiP never appears | Check desktop Chrome, user gesture, floating toggle and popup permission | `sideWindow.ts` attempts a regular popup when needed. Try the explicit right-edge action. |
| Overlay blocks clicks outside a panel | Check open dialogs and the most recently reported rectangles | Inspect `useGlassRegions` and `OverlayPanel` coordinate conversion. A modal intentionally covers the window's hit area. |
| Personal details appear missing | Ensure a new session was started outside the demo, then inspect Knowledge in that specific app | Separate origins, unsaved drafts, import truncation and sample profile substitution are common causes. |
| History appears empty | Verify host, port, browser profile, preference and whether End was pressed | No cross-origin sync. A session that was running when the app quit is added on the next launch. Full or unavailable storage can also prevent saving. |
| A test passes quickly without doing speech work | Read the script output and skipped counts | Native speech can skip with exit code zero. Local WebRTC without `:live` stubs only the assistant. |

## Outstanding work

The following priorities are engineering recommendations derived from the code and previous checks. No changes in this section have been delivered as part of writing the handoff.

1. **Establish the real Mac baseline first.** Run the [first real-call check](#first-real-call-check) with permission. Record a pass or the first failing boundary. The previous run never exercised macOS Zoom meeting audio through Apple Speech and the model together.
2. **Verify an actual long session.** Exercise quiet periods, overlapping speakers, a slide that stays still, the first question immediately after resume, at least two recognition rotations and a meeting window that closes. Track dropped or repeated questions and time to first visible answer. The synthetic handoff loop does not check real memory growth or service availability.
3. **Make fallback and privacy behavior easier to predict.** Keep the separate API opt-in covered by tests. Check the visibility of the active engine, the effect of history-off on archived sessions, demo retention and the hidden Text only auto-answer preference. Agree on the behavior before changing defaults. Add regression coverage for those decisions.
4. **Collect broader timing evidence.** Use fictional material, include short and long questions, and record successful cloud responses separately from local fallback, cancellations, transcription misses and errors. Report sample counts and distributions when enough observations exist. Avoid promising a universal 15-second response.
5. **Resolve rapid-question behavior with the owner.** Decide whether a later question should always supersede an in-flight answer or whether unanswered questions should remain available. A change here affects the right panel, cancellation, saved history and the model's follow-up context.
6. **Check the real interface over a call.** Verify native contrast over light and dark meeting backgrounds, actual click-through, full-screen transitions, a second monitor, browser popup placement, and access to every warning and menu on a small screen. Preserve the current layout unless a specific problem is established.
7. **Improve release traceability.** Preserve current sources and the lockfile, distinguish builds with a version or recorded revision, and retain redacted test results. A distributable application would need separate signing, deployment, compatibility and update decisions.

### Completion criteria for the next verification report

State exactly which runtime, source and provider were exercised. Include what was real, what was generated, what was simulated and which checks skipped. Report independent results for speech, screen context, answering, pause/resume and shutdown. Distinguish failures from timeouts and local fallback. If any live path was unavailable, leave it explicitly unverified and describe the observed blocker. A successful demo or pre-join preview alone is insufficient evidence for a real interview.
