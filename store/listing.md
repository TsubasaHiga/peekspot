# Chrome Web Store listing

## Name

PeekSpot – Set the Spot & Delay to Peek at Previews for YouTube™

## Summary

Rest on a small circle to peek at a YouTube video. Choose the spot and delay, and stop hover previews from playing by accident.

## Description

Moving your mouse across YouTube shouldn’t start a video on every thumbnail you pass.

PeekSpot adds a small circle to each thumbnail. Rest on the circle for a moment to peek at the video. Hover anywhere else and the thumbnail stays still.

MAKE IT YOURS
• Spot: put the circle in any corner or in the center.
• Delay: choose how long to rest, from 0.3 to 2.0 seconds.
• Size: choose a small, medium, or large circle.
• Visibility: show the circle, or hide it once you know where it is.

While the popup is open, you can see your changes right on the YouTube page.

NO SURPRISES
• Previews don’t start just because a thumbnail scrolled under your mouse.
• If YouTube changes and PeekSpot can’t play a preview, it steps aside and previews work the standard YouTube way.
• Turn it off at any time with one switch.

PRIVATE BY DESIGN
PeekSpot has no ads, no accounts, and no tracking. It runs only on www.youtube.com, and your settings are saved in Chrome.

Requires “Inline playback” to be on in YouTube’s settings (it is on by default).

PeekSpot is open source under GPL-3.0: https://github.com/TsubasaHiga/peekspot

PeekSpot is an independent project. It is not affiliated with or endorsed by YouTube or Google.

YouTube is a trademark of Google LLC. Use of this trademark is subject to Google Permissions.

## Privacy tab

**Single purpose**

Control when YouTube hover previews play. A preview starts only after the user rests the pointer on a small circle on the thumbnail.

**storage**

Saves the user's preferences (on or off, position, delay, circle size, circle visibility, and what happens after scrolling) in chrome.storage.sync, and custom detection settings and the self-check result in chrome.storage.local.

**Host permission: https://www.youtube.com/\***

Runs the content script that finds the thumbnail under the pointer, draws the circle, and holds back YouTube's hover events until the user rests on the circle. It also lets the extension mark open YouTube tabs that need a reload after an install or update, and lets the popup find open YouTube tabs, so it can show changes live, offer a reload, and resume after a failure. Page content is not collected or sent.

**Remote code**

No, I am not using remote code.

**Data usage**

Leave every data type unchecked, then check the three certifications.

**Privacy policy URL**

https://github.com/TsubasaHiga/peekspot/blob/main/PRIVACY.md

## Test instructions

No account is needed.

1. Open a YouTube search results page.
2. Hover over the middle of a video thumbnail. No preview plays.
3. Rest on the circle at the top left of the thumbnail for 0.7 seconds. The preview plays.
4. Open the popup and change the position or delay. The page updates at once.
5. Turn off the switch. YouTube's standard hover previews return.

Ads at the top of the search results may play by themselves. PeekSpot doesn't affect them.
