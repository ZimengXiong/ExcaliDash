---
title: Slides & Presenting
description: Turn Excalidraw frames into a slide deck in ExcaliDash. Reorder slides, add speaker notes, present full screen with a presenter view on a second screen, and export to PDF or PowerPoint.
---

# Present Excalidraw frames as slides

Every frame in a drawing is a slide. ExcaliDash lists the frames in a **Slides** panel, presents them full screen, opens a presenter view with your notes on a second screen, and exports the deck to PDF or PowerPoint, without leaving the drawing.

## Build a deck from frames

1. Open a drawing and add frames with the **Frame** tool (<kbd>F</kbd>). Each frame becomes one slide.
2. Select **Slides** in the top-right corner of the editor to open the panel.
3. Reorder slides by dragging a card or using the arrow buttons. A reorder is a single undo step.
4. Select the eye icon to leave a slide out of the presentation and exports without deleting it.
5. Type speaker notes under a slide. Notes are saved when the field loses focus.

<ThemeScreenshot light="/images/screenshots/slides-panel-light.png" dark="/images/screenshots/slides-panel.png" alt="Slides panel listing frames with thumbnails, speaker notes, and export buttons" />

Frames you have not ordered yet are appended in reading order: top to bottom, then left to right. Select the target icon on a card to zoom the canvas to that frame. The panel can be docked so it stays open while you draw, and resized by dragging its left edge.

Slide order, the include toggle, and notes are stored on the frame elements themselves, so they follow the drawing through saves, version history, collaboration, and `.excalidraw` export and import.

## Present full screen

Select **Present** in the Slides panel, or **Present** in the main menu, to start from the first included slide. The play icon on a card starts from that slide.

| Key                                                               | Action                  |
| ----------------------------------------------------------------- | ----------------------- |
| <kbd>→</kbd> <kbd>↓</kbd> <kbd>Space</kbd> <kbd>Page Down</kbd>   | Next slide              |
| <kbd>←</kbd> <kbd>↑</kbd> <kbd>Page Up</kbd> <kbd>Backspace</kbd> | Previous slide          |
| <kbd>Home</kbd> / <kbd>End</kbd>                                  | First / last slide      |
| <kbd>B</kbd>                                                      | Black screen            |
| <kbd>F</kbd>                                                      | Toggle full screen      |
| <kbd>P</kbd>                                                      | Open the presenter view |
| <kbd>Esc</kbd>                                                    | End the presentation    |

Presentation clickers that send <kbd>Page Up</kbd> / <kbd>Page Down</kbd> work out of the box. Slides use a 16:9 stage; each frame is fitted and centred on the drawing background, in light or dark theme. A short fade between slides can be enabled from the toolbar at the bottom of the screen.

<ThemeScreenshot light="/images/screenshots/slides-present-light.png" dark="/images/screenshots/slides-present.png" alt="Full-screen slide with the presentation toolbar" />

## Present from the canvas in zen mode

To present on a screen share while still moving around the drawing, turn on zen mode with <kbd>Alt</kbd>+<kbd>Z</kbd> (<kbd>Option</kbd>+<kbd>Z</kbd> on Mac). Along with its usual simplified controls, zen mode hides frame outlines and names; content is still cut off at the edge of its frame. Collaborators and the dashboard thumbnail still show them, but an image you export while zen mode is on does not. Press the shortcut again to bring them back.

## Presenter view

Press <kbd>P</kbd> during a presentation, or select the presenter icon next to the full-screen toggle, to open the presenter view in a separate window. It shows the current and next slide, your speaker notes (with adjustable text size), an elapsed timer you can pause and restart, and the clock. Navigating in either window moves both.

<ThemeScreenshot light="/images/screenshots/slides-presenter-view-light.png" dark="/images/screenshots/slides-presenter-view.png" alt="Presenter view with current and next slide, speaker notes, and timer" />

- **With a second screen** in Chrome or Edge, the presenter icon is highlighted and a hint suggests <kbd>P</kbd>. The first time, the browser asks permission to manage windows; once allowed, the slides go full screen on the external screen and the presenter view opens on your current screen. If the browser asks you to, press <kbd>P</kbd> once more after allowing.
- **With one screen**, or in Firefox and Safari, the presenter view opens as a regular window. Browsers leave full screen when a pop-up opens; click the slides and press <kbd>F</kbd> to return to full screen. This setup also works well for presenting over a screen share: share the slides window and keep the presenter view to yourself.

Closing the presenter view keeps the presentation running. Ending the presentation closes the presenter view.

::: tip HTTPS is required for two-screen placement
Browsers only expose multi-screen information on secure origins. Serve ExcaliDash over HTTPS (see [Reverse proxy & HTTPS](/guides/excalidraw-reverse-proxy)) or open it on `localhost`; on plain HTTP the presenter view still works, as a regular window.
:::

## Export to PDF or PowerPoint

In the Slides panel, choose **16:9** or **4:3** and select **PDF** or **PPTX**. ExcaliDash renders each included slide at twice the page resolution, fitted on the drawing background, and downloads a file named after the drawing.

- **PDF**: one page per slide, using PowerPoint page sizes (13.33 × 7.5 in for 16:9, 10 × 7.5 in for 4:3).
- **PPTX**: one picture slide per frame, with your speaker notes in the notes pane.

Exports run in the browser; the PDF and PowerPoint libraries are downloaded the first time you export.

## Read-only viewers

People with view access, or a view-only share link, can browse the Slides panel, present, open the presenter view, and export. Reordering, the include toggle, and notes are editable only with edit access.

## Troubleshoot slides

- **No slides listed**: the drawing has no frames. Add one with the Frame tool (<kbd>F</kbd>).
- **The presenter view does not open**: the browser blocked the pop-up. Allow pop-ups for your ExcaliDash origin and press <kbd>P</kbd> again.
- **Slides do not move to the second screen**: use Chrome or Edge over HTTPS, allow window management when asked, and check that the displays are extended, not mirrored.
- **A thumbnail shows "Preview not updated"**: the slide could not be re-rendered; the browser console logs a `[slides]` message with the reason.
