# Thinkly repair and verification · 27 December 2026

## Later update to speaking style

The [answer style update](../README.md#shape-the-answer) passed 109 offline tests, 64 Chrome tests and six fictional prompts through signed-in ChatGPT. The live checks covered a technical recommendation, a one-sentence plain-language preference, a pitch using ethos, logos and pathos, an unsupported personal metric, a factual recap and a greeting that required silence. Complete text responses took 2.2–5.6 seconds from the adapter call. This timing excludes speech and screen capture.

The Mac and Chrome call timings below refer to the earlier repair build. The update changes the instructions sent to connected models and adds offline coaching examples. It does not change model weights.

The repair started from `.archive/work-final-20261227.tar.gz`. The source in the project matched the pre-swarm backup before work began. The review is in `.archive/open-findings-20261227.md`. The previous app and source are preserved in `.archive`.

## What changed

| Review finding | Change and coverage |
| --- | --- |
| A scrolled panel showed an older reply as the current one | New questions reset the scroll and display progress. The previous answer is collapsed separately. Both the main and floating panels have tests in `tests/session.spec.ts`. |
| Chrome said sharing was still on after the tab ended | The terminal notice reports that listening stopped, including when audio ends just before video. See `tests/notices.spec.ts`. |
| Provider rate limits looked like timeouts | Terminal rate-limit events report a usage limit. Transient retry notices have a six-second grace period. Tests with simulated provider events cover stream errors, malformed events, disconnects, bounded retries and avoiding duplicate submissions. |
| An aside restarted an answer | Follow-on remarks and reassurance no longer extend the question in the reported cases. A separate question can wait for the current answer. |
| Two-part questions dropped their opening | Detection keeps related clauses in one request. |
| Conditions disappeared or a changed question was dropped | Qualifying context stays attached and changed constraints can trigger another reply. |
| Wrap-up remarks hid actions and decisions | Recaps retain substantive decisions and tasks alongside closing language. |
| Common interview questions looked like chatter | Tests cover recruiter, personal, technical and follow-up questions, including sponsorship. |
| Interviewer narration triggered answers | Speech about explaining the interview process is filtered. |
| Reassurance displaced the current question | The detector recognizes remarks about wanting to see how a candidate thinks. |
| Quitting after a failed save lost a session | The Mac overlay offers export, retry, keep open and explicit discard. The native app asks before leaving when it cannot confirm the save. The browser requests confirmation while work is pending. |

`tests/coach.test.mjs`, `tests/captions.test.mjs` and `tests/session.spec.ts` cover the detection and recap changes. Further fixes include indented code, narrow-window warnings, visible setup errors, released capture frames, failed-build cleanup, Dock reopen handling and a safer WebKit context menu. A disconnected selected assistant falls back to Local coach. Switching to the separately billed OpenAI API requires selecting it.

## Storage checks

The tests exercise an actual Chrome renderer crash, reload, overlapping tabs, simultaneous browser saves, cross-tab edits, legacy records without IDs, two successive deletions under a quota, export of the right recovered call, and quit during and after a failed save. Some cases use a genuinely full Chrome origin. Others force specific storage writes to fail. The quit tests mock the Mac bridge in Chrome. They exercise the page’s quit decision and saved data. They do not physically click the Dock or fill the Mac’s disk. The native bundle was compiled and run separately.

With History enabled, a saved recovery copy can survive a renderer crash. Unsaved changes held only in memory can still be lost on forced shutdown, power loss or explicit discard. If storage fills, keep the app open until you have exported your work or freed space and verified it in History.

## Mac practice meeting

`npm run test:mac:window` ran a separate practice application with a synthetic voice and a slide. Thinkly captured that window’s audio and pixels, transcribed on device, and used the existing ChatGPT connection. The setup requested the Interview preset with GPT-6.3-Astra, Medium and Fast. This check uses real account capacity.

The first run caught an extra background request when the speech recognizer split the greeting. The detector now handles the two lines individually and together. Both repeats passed **6 of 6 turns**. The table shows the final packaged app running on its own. Timing starts when the practice voice finishes each turn.

| Turn | First text | Complete | Observed result |
| --- | ---: | ---: | --- |
| Greeting | — | — | No request |
| Introduction | 3.95 s | 5.10 s | ChatGPT reply |
| Conflicting deadlines | 2.86 s | 4.26 s | Both the setup and the question reached the model |
| Screen question | 3.25 s | 3.70 s | Correctly read Project LANTERN and 87% |
| Paused question | — | — | No request |
| Nontechnical follow-up | 3.93 s | 5.30 s | ChatGPT explained the project status |

The final run made four requests and displayed four replies. An earlier repeat under concurrent test load took 5.04–14.23 seconds for first words and 5.97–14.37 seconds for complete replies. In that run a pause after the deadline setup triggered an extra background check before the follow-up, for a total of five requests. Ambiguous turns can consume allowance even when no answer appears. The test checks routing, the active provider, retained context and slide facts. It does not grade the accuracy of every open-ended answer or promise a response time.

## Chrome and other checks

| Check | Result |
| --- | --- |
| `npm test` | 103 passed, no skips. Includes provider simulations, recognition, session data, native audio and question processing. |
| `npm run test:e2e` | 64 passed in Chrome. Includes Picture-in-Picture, native bridge simulation, quota failures, overlay geometry, main browser speech and the split greeting. |
| `npm run test:visual` and `npm run test:windows` | Passed seven viewport sizes from 320 px to 1528 px, the overlay reference geometry, floating and right-side windows, and popup fallback. |
| `npm run test:capture` | Chrome recognized synthetic shared-tab and microphone tracks. Pause, resume, missing audio, release and stopped sharing passed. |
| `npm run test:call` | Three synthetic questions passed with a scripted assistant and real local WebRTC transport. |
| `npm run test:call:live` | Three spoken questions passed through ChatGPT in the floating browser panel. The second slide changed from 73% to 91%. The answer to the follow-up correctly gave 9% remaining. A question during pause triggered no request. Media tracks were released. |
| `npm run test:zoom:preview` | The public Zoom test pre-join page matched the captured frame. Its tab audio track reached a simulated speech adapter. The test stopped both tracks without entering a name or joining. |
| `npm run test:mac` and `npm run test:mac:speech` | The transparent overlay, panel placement, hide and restore, simulated pointer routing and on-device speech checks passed. |
| Build | The TypeScript and Vite build, native compilation, signature verification, launcher syntax checks and Prettier check passed. |

| Chrome signed-in call | First text | Complete |
| --- | ---: | ---: |
| Project Marigold at 73% | 3.50 s | 3.55 s |
| Updated slide at 91% | 3.25 s | 3.31 s |
| Follow-up about remaining work | 4.24 s | 4.49 s |

The Chrome call used two local peers with synthetic audio and video. Timing starts at the end of speech. The browser checks used temporary profiles. No participant audio, real interview, personal microphone or general desktop was used. The account-backed runs consumed ChatGPT allowance. Chrome may process synthetic speech online.

## Scope and next use

The Mac meeting test selects a known practice window by its process ID and title. It bypasses the manual picker. No live Zoom or Meet conversation with a second person was tested. The overlay may be visible in full-display sharing. Get permission for capture and AI assistance before use. Run `npm run practice` and select **Thinkly practice meeting** to exercise the manual picker and confirm Mac permissions before a call. The [engineering handoff](../HANDOFF.md#first-real-call-check) has a consent-based call checklist.

For local rollback, `.archive/Thinkly-before-repair-20261227.app` holds the prior application and `.archive/source-before-swarm-20261227T152955.tar.gz` holds the input source. The repaired source snapshot is `.archive/source-repaired-20261227.tar.gz`. These files do not back up your live History. Export any sessions you want to retain before switching builds.
