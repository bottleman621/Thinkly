# Thinkly interview checks from 26 December 2026

See the [27 December repair and test record](repair-report.md) for the latest build.

Tested on Apple Silicon on 26 December 2026. The packaged Mac overlay and Chrome were checked separately. Tests used fictional interview material. No personal microphone, desktop or real meeting was recorded.

See the [engineering handoff](../HANDOFF.md) for reproduction commands, the capture paths and a real-call acceptance checklist.

## What passed

- **Two-party browser call.** Local WebRTC peers transmitted synthetic speech and slides as audio and video tracks. Thinkly shared the receiving tab. Chrome transcribed the spoken questions, and the floating answer window displayed real ChatGPT replies using the Interview preset with GPT-6.3-Astra, Medium and Fast. The first answer identified Project Marigold and 73%. The second answer identified 91% on the changed slide. Speech while paused produced no request. The test also checked inbound packets, previous-answer context, window closure and track release.
- **Zoom browser pre-join.** The [Zoom test page](https://zoom.us/test) opened its meeting preview. Thinkly's decoded screen preview matched the Zoom tab in memory. The audio track reached a test speech adapter. Both tracks stopped at session end. The test left the name field empty and stopped before meeting entry.
- **Packaged Thinkly.app.** The signed local app passed verification. The smoke test checked panel geometry, transparency, hiding and restoring panels, and pointer routing at simulated coordinates. It generated no physical clicks. A separate temporary session used simulated transcript events and two different slide images. ChatGPT answered both questions, received the first response as follow-up context, and used the new slide. The app ignored input while paused and after stopping.
- **Capture and recovery.** Generated tab audio and a synthetic mic track reached Chrome speech recognition. A browser test injected a Mac audio warning and a simulated Zoom caption. Apple Vision recognized the caption, and a stub supplied the answer. The same caption did not produce another answer on resume. Tests also checked missing audio, speech permission errors, screen-only mode, typed questions, selected stale-frame cases, speech split into fragments, language selection, and track cleanup.
- **Regression coverage.** 36 offline tests and 28 browser tests passed. Swift tests covered invalid and silent PCM, JPEG generation, blank and delayed frames, and 120 simulated recognition handoffs. Browser checks included a 406-pixel floating window, the right-side popup and seven layout sizes from 320 to 1528 pixels.

## Observed response times

| Scenario | Start of timing | First visible answer | Completed answer |
| --- | --- | ---: | ---: |
| WebRTC, initial slide | End of generated speech | 4.45 s | 4.96 s |
| WebRTC, changed slide after resume | End of generated speech | 4.59 s | 4.89 s |
| WebRTC, initial slide on final build | End of generated speech | 4.92 s | 5.24 s |
| WebRTC, changed slide on final build | End of generated speech | 4.08 s | 4.42 s |
| Chrome, longer flashcard question during parallel tests | End of generated speech | 9.80 s | 14.71 s |
| Mac app, initial slide | Final transcript event | — | 5.30 s |
| Mac app, follow-up slide | Final transcript event | — | 3.47 s |

These are individual observations. A Mac transcript event starts after speech recognition, so its timing excludes that step. The 15-second model timeout begins when Thinkly requests an answer. Network delays, recognition time, system load and account limits can affect the total time. A timeout shows labeled local coaching.

## What remains unverified

Apple Speech Recognition permission was unavailable for this build. The optional native speech test reported a skip and left permissions unchanged. No live Zoom conversation or native Zoom window audio was tested. The WebRTC test used real media transport and generated inputs. No physical microphone was used. Long-call checks simulated time.

## Before the first call

1. After ending any current session, quit and reopen the updated Thinkly.app. Confirm that AI assistance and capture are allowed.
2. Choose **Start → Meeting window with audio**, select the spoken language and choose the meeting window. Allow Speech Recognition when macOS asks.
3. Ask a practice partner a question and have them ask one back. Confirm that their words appear under **Show transcript**, inspect **⋮ → View shared screen**, and check that the answer responds to the current question.
4. If transcription is unavailable, enable Zoom captions and select **Read visible Zoom captions** in Thinkly's warning. Keep the captions visible near the bottom. Questions detected locally enter the transcript and can trigger model requests.
