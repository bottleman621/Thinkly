# Thinkly

Thinkly is a live meeting and interview assistant for macOS and Chrome. It can transcribe a shared conversation, read a slide and suggest a response in a floating glass panel. The app opens in a fictional interview demo. No meeting, microphone or screen capture starts at launch.

**First time here?** Follow [Build and test](#build-and-test) to build the Mac app from source. Once built, double-click **Thinkly.app** in the project folder. For the [browser version](#browser-version), run `npm ci`, `npm run build` and `npm start` from the repository root, then open [Thinkly locally](http://127.0.0.1:5173/).

[Overlay preview](docs/Overlay.png) · [Compact view](docs/Compact.png) · [Full browser preview](docs/Thinkly.png) · [Latest repair and test results](docs/repair-report.md) · [Earlier interview checks](docs/interview-check.md)

The [engineering handoff](HANDOFF.md) covers the architecture, build process, test boundaries, troubleshooting and outstanding work.

## Set up a call

1. Open **⋮ → Knowledge** to enter a short bio, role, projects and speaking preferences. You can import selectable text from a PDF, TXT or Markdown file. For a ChatGPT JSON export, choose one conversation and review your messages before saving. The app uses your saved context in new sessions. The demo has its own fictional profile.
2. Open **⋮** to check that **Interview** and **ChatGPT** are selected. This preset requests **GPT-6.3-Astra** with **Medium** reasoning and **Fast** service through your existing Codex sign-in. Fast increases plan usage. Settings shows available connections. Thinkly cannot read your account memory or other conversations automatically.
3. Get permission for AI help and capture. In Zoom, connect to computer audio. Click **Start → Meeting window with audio**, check the language and screen image settings, then **Choose screen**. On macOS 26, speech is transcribed on this Mac and needs no speech permission. On older versions, allow Speech Recognition when prompted and turn on Dictation or Siri. In the macOS picker, choose the Zoom meeting window. Window capture may include audio from other windows of that app. Display capture can include all system audio. Keep private material outside the selected area. Thinkly is visible and may appear in a screen share.
4. Check **Show transcript** to confirm speech is coming through. A question triggers an answer on the right, usually with the first words three to six seconds after they stop talking. When a line does not look like a question, the assistant quietly checks whether it needs a reply. Nothing appears unless it does. Ask AI opens a question box. Press **⌘ Enter** to send a question or answer the latest one directly. Click a transcript line to ask about it. Use **⋮ → View shared screen** to inspect the selected source and **Read screen** to send a frame explicitly.
5. Pause capture with the pause button. While paused, Thinkly ignores sound and keeps only the latest screen image in memory, so a still slide is there when you resume. If the meeting moves to a new window, pause and resume to choose it. Click the stop square to end capture. Use **Session notes**, **Export**, or **⋮ → History** to review completed sessions. A running session is saved every few seconds while saving is on. If the app is quit or crashes, the session is in History the next time you open it.

Before a real call, run a practice call. `npm run practice` opens a small window that asks interview questions out loud. Start a session, pick **Thinkly practice meeting** in the macOS picker, and check that the words appear under **Show transcript** and that answers follow. Then do the same with a friend in the meeting app you will use. Thinkly warns if it hears nothing when a session starts, and again after five minutes without any meeting sound.

If speech is unavailable, turn on Zoom captions and click **Read visible Zoom captions** in the audio warning. You can also choose **Screen or window** at setup and enable **Read visible questions locally on Mac**. Apple Vision looks at the lower part of the selected area for stable questions. Fast, small or obscured captions may be missed. Detected questions enter the transcript and can trigger an answer. To stop reading them, use **⋮ → Read visible questions**.

For spoken practice use **Microphone**. To enter your own text without capture use **Text only** and **Add a line**. Meeting capture never switches to your microphone automatically.

## Shape the answer

Thinkly now makes a case for a recommendation, gives a concrete reason and explains the impact on the listener. For a technical audience it uses precise terms and explains what they accomplish. If you ask about persuasion, it can illustrate credibility, reasoning and emotional appeal with a specific example.

Use **⋮ → Knowledge → Answer preferences** to adapt connected answers to your audience. Try “I’m speaking to a staff engineer. Lead with the architecture decision and its main tradeoff.” For a business audience, try “Use one sentence in plain English. Explain the risk to customers.” You can also change the style for a single question. Keep the field blank for the default.

This behavior comes from the instructions sent with each question. Saving Knowledge does not train the underlying model. Local coach uses fixed explanations and practice prompts, including examples of rhetoric and stakeholder persuasion.

## Move and adjust the glass

- Drag the **Thinkly** wordmark or either panel heading. Double-click a heading to reset its position. **⋮ → Reset layout** restores the split view.
- **⋮ → Compact view** centers a shorter bar and one translucent card. Answers replace the insights card until you close the answer. **Glass opacity** adjusts the tint.
- **Summary** toggles brief transcript highlights. **Show transcript** switches between raw dialogue and suggested actions. The lightning icon opens saved-answer controls, earlier answers, regeneration and a new chat. New chat keeps meeting context and previous answers in the session.
- **Hide** collapses the two panels. The toolbar stays visible. Hiding panels leaves capture running. Pause or stop to suspend capture.

| Shortcut | Action |
| --- | --- |
| ⌘ Enter | Send or answer the latest question |
| ⌘ \\ | Show or hide panels |
| ⌘ K | Focus Ask AI |
| ⌘ Shift Enter | Read the current shared screen once |
| ⌘ Shift P | Pause or resume |
| ⌘ R | Start a new chat in the session |
| Esc | Dismiss the question box, menu or dialog, or cancel an answer |
| ⌘ Q | Quit the Mac app. A running session is saved in History if saving is on |

While it is listening, the Mac application registers the first two shortcuts across apps when available. **Move to Next Display** is in the Thinkly menu, the Dock icon's menu and **⋮**. Other shortcuts require focus. In the browser, Control also works in place of Command. Use ⌘ Shift O for the browser floating window.

## Browser version

Double-click **Launch Thinkly Web.command** to open [Thinkly in Chrome](http://127.0.0.1:5173/). Chrome has a [separate wallpaper](docs/wallpaper.md). The desktop app uses your actual desktop. Browser and app storage are separate. The launcher rebuilds an outdated page. If an older Thinkly server is still running, it tells you which window to close.

For browser audio, open the Zoom meeting in a Chrome tab when the meeting supports joining from the browser. Choose **Meeting tab with audio**, select the tab and enable **Also share tab audio**. Turn on **Float answers over the call** for a separate picture-in-picture answer window. Chrome controls its starting position. Use **Bring back** to return it. **⋮ → Open on right edge** opens a standard browser popup, which other apps may cover.

## Privacy and timing

Thinkly stores knowledge and saved sessions in local app or browser storage. Anyone using that profile may be able to read them. To erase stored knowledge, clear the draft and save. Delete individual sessions in History. Turning saving off prevents newly ended sessions from being archived. Changes to previously saved sessions can still persist. Audio and images are excluded from saved history, though text derived from them may remain.

With History on, Thinkly keeps a recovery copy per live session. Reopening the same app or browser origin after a crash can recover saved transcript lines and replies. If storage fills up, use **Export** before closing or free space by deleting old sessions in **History**. **Keep open** lets you return to the Mac app to save your work. **Quit anyway** can discard unsaved changes. After a forced shutdown, only data that reached storage can be recovered.

The demo uses a fictional profile. Questions you type in it can still reach the selected provider, and saving can retain demo replies. The demo has no History delete button. In Text only mode, a line added as **Other person** can trigger a reply if **⋮ → Auto-answer** is enabled.

Apple or Chrome may process speech online. PDF extraction and screen text recognition use a local Swift helper. With a connected provider, requests include the question, saved knowledge, recent transcript, previous answer context and an optional current screen image. Screen images are enabled by default for shared sources with a connected model. Turn off **Include a screen image with each request** before capture to omit them. **Read screen** always sends one frame. The Codex adapter briefly stores the image in a private temporary directory for the request. Provider policies and usage limits apply.

Answers appear as they are written. Thinkly waits up to 18 seconds for the first words and up to 15 more for the rest. If ChatGPT cannot answer, a labeled local tip appears instead, and Thinkly keeps trying to reconnect. Local coaching cannot see images. ChatGPT accounts limit how many requests they accept in a short time. If the provider reports a usage limit, wait before trying again. If your selected connection goes offline, Thinkly uses Local coach and checks for reconnection. Using the separately billed OpenAI API requires selecting it. Recognition, network and provider delays vary. The automated interview tests use generated speech or transcript events, fictional data and synthetic slides. The separate Zoom preview test checks the real pre-join page without joining a meeting.

## Build and test

Both versions require Node.js 22.18 or newer and npm to build. The Mac app targets macOS 14.4 or newer and requires Xcode Command Line Tools with the macOS 26 SDK or newer to compile the on-device transcriber. It was tested on Apple Silicon. The build uses an ad-hoc signature for local use, so macOS may ask for permissions again after a rebuild. Set `THINKLY_SIGN_IDENTITY` to sign with your own certificate. Quit Thinkly before rebuilding. The app embeds Node and a local server listening at 127.0.0.1 on port 5186. The separate browser server uses port 5173. Settings and history remain separate. Optional browser server overrides are listed in [`.env.example`](.env.example). Keep keys in an untracked `.env` file.

```sh
npm ci
npm run build:mac
open Thinkly.app
```

| Command | Coverage |
| --- | --- |
| npm test | Offline adapters, question detection, coaching, imports, speech handling and synthetic Swift capture buffers |
| npm run test:e2e | Isolated Chrome flows, simulated Mac bridge, permissions, layout and session controls |
| npm run test:mac | Native transparent window, panel geometry, pointer routing and show/hide with temporary data |
| npm run test:windows | Browser tab focus, PiP size and popup fallback |
| npm run test:visual | Inspect seven window sizes against the supplied layout with the browser server running |
| npm run test:capture | Generated speech in an isolated Chrome tab, a synthetic microphone track, pause, release and missing audio |
| npm run test:mac:speech | Local synthesized speech through on-device transcription. A skip is printed and counts as a failure |
| npm run test:mac:call | A spoken six-turn interview through the Mac app's transcription, overlay and real ChatGPT answers |
| npm run test:mac:window | The same interview spoken by a separate window that macOS captures, including reading its slide. Needs Screen Recording permission for the terminal |
| npm run practice | Opens that window for you to practice with |
| npm run test:zoom:preview | Zoom's test pre-join page, in-memory preview comparison and audio track handoff to a stub |
| npm run test:call | Two local WebRTC peers, generated speech and slides, Chrome transcription, stubbed answers and pause recovery |
| npm run test:call:live | The same call with three real ChatGPT requests, slide checks and a 20-second response target |
| npm run test:call:hard | Four harder spoken interviews: small talk, split questions, follow-ups and unusual prompts, with real transcription and ChatGPT answers. Starts its own server |
| npm run test:live | One signed-in ChatGPT request from a synthetic spoken question and slide with the browser server running |
| npm run test:voice:live | Six fictional text prompts through the signed-in ChatGPT adapter. Uses account allowance. Runs without a browser server or meeting. |
| npm run test:mac:live | Two real ChatGPT answers in the packaged app, with simulated transcript events, changed slides, pause and stop checks |

Run `npm start` in a separate terminal for the browser preview, call, visual and live checks. Chrome recognition may send synthesized speech to its speech service. The commands ending in `:live`, `:hard`, `test:mac:call` and `test:mac:window` use real ChatGPT account capacity. Run them one or two at a time. The Mac smoke and interview checks use temporary localhost ports and separate WebKit storage. To build a separate candidate, use `THINKLY_BUILD_DIR=.archive/candidate npm run build:mac`.
