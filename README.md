# PeekSpot – Set the Spot & Delay to Peek at Previews for YouTube™

![PeekSpot: rest on the circle to peek](store/promo-marquee-1400x560.png)

A Chrome extension that keeps YouTube hover previews from playing by accident. Each thumbnail gets a small circle (top left by default). A preview plays only after you rest on the circle for a moment (0.7 seconds by default). If scrolling leaves a thumbnail under your cursor, nothing happens until you actually move the mouse.

**[Get PeekSpot on the Chrome Web Store](https://chromewebstore.google.com/detail/nefokpejfdfoghlahlikombhmmaknnmp)**

- Works in Chromium-based browsers (`minimum_chrome_version: 120`)
- Permissions: `storage` and access to `https://www.youtube.com/*`
- No data collection ([privacy policy](PRIVACY.md))
- Requires "Inline playback" to be on in YouTube's settings (it is on by default)

## Get involved

YouTube can change at any time. Every report and shared fix helps get previews working again sooner.

- [Report a problem](https://github.com/TsubasaHiga/peekspot/issues/new?template=problem.yml)
- [Share settings that worked for you](https://github.com/TsubasaHiga/peekspot/issues/new?template=shared-settings.yml)

## Development

```bash
pnpm install
pnpm dev          # then load build/chrome-mv3-dev from chrome://extensions ("Load unpacked")
pnpm test         # Vitest
pnpm lint         # Biome
pnpm typecheck
pnpm test:e2e     # Playwright against a mock YouTube page (run pnpm build first)
pnpm test:youtube # Playwright against the real YouTube, signed out (run pnpm build first)
pnpm package      # build, run every test, zip, then check the packaged files
```

The Playwright tests load the production build. Run `pnpm exec playwright install chromium` once to get the browser. `pnpm test:e2e` also covers Chrome, Edge, and Brave if they are installed, and shows them as skipped if they aren't.

`pnpm test:youtube` opens search, channel, hashtag, and home pages. On each one, it finds a thumbnail that plays a preview without PeekSpot, then checks that the same thumbnail plays only from the circle with PeekSpot. It also fails if YouTube shows a card type that isn't in the DOM profile.

### Branches

`main` always matches the released version. Work happens on `develop`, so open pull requests against `develop`.

### Releasing

`pnpm package` stops before it makes a zip if any of these tests fail. They run signed out, so check your own signed-in home and subscriptions pages by hand too.

1. On `develop`, set `version` in `package.json`, then commit.
2. Run `pnpm lint`, `pnpm typecheck`, and `pnpm package`.
3. Merge `develop` into `main` with `git merge --ff-only develop`, tag that commit as `v<version>`, and push both branches and the tag.
4. Create a GitHub release from the tag, and upload `build/chrome-mv3-prod.zip` to the Chrome Web Store. The listing text and review answers are in `store/listing.md`.

## How it works

1. A capture listener on `window` stops **trusted** pointer and mouse events on thumbnails with `stopImmediatePropagation()`. YouTube never sees the hover, so it neither plays a preview nor requests one.
2. After you rest on the circle for `dwellMs`, the extension sends synthetic events (pointerover, mouseover, mouseenter, mousemove, and so on) to the element under the pointer. YouTube responds only while the pointer really is over that element.
3. While a preview plays, the extension stops blocking and leaves everything to YouTube. Blocking resumes when you leave the item. Events for leaving (out and leave) are never blocked, because the preview couldn't end without them.
4. If no preview covers the thumbnail after a trigger, that counts as a failure, except on pages where YouTube itself may show none. After several failures in a row, the extension stops blocking in that tab and shows "!" on its badge, so previews work the standard YouTube way.

### Out of scope

- Ads that play by themselves at the top of search results. They start without any mouse events.
- Shorts outside the home page, search results, and subscriptions. YouTube doesn't preview those on hover.

## Project layout

```
src/
  contents/cheetah.ts     content script (listens on window from document_start)
  background/index.ts     fetches the official profile, updates the badge
  popup/                  position, delay, and size settings, plus help
  options/                Customize detection: edit and share detection settings
  lib/
    controller.ts         state machine (idle / armed / dwelling / previewing / suppressed), no DOM access
    domAdapter.ts         the only place that touches YouTube's DOM; every selector comes from the profile
    profile.ts            DOM profile schema, validation, and layering
profiles/
  stable.json             source of the official profile, also bundled as the default
  stable.signed.json      signed copy for distribution
e2e/                      Playwright tests: a mock YouTube page and the real one
scripts/                  packaging, release checks, profile key and signing
store/                    Chrome Web Store images and listing text
```

## DOM profile

Every value that depends on YouTube's DOM lives in `profiles/stable.json`, not in the code.

| Key | Purpose |
| --- | --- |
| `selectors.thumbnail` | The thumbnail. The circle is placed within this box |
| `selectors.hoverRoot` | The area where YouTube detects a hover. In the current layout this is the whole card, including the title |
| `selectors.preview` | Elements that appear as a preview: the shared inline player and animated thumbnails. Used for the self-check |
| `selectors.previewOptional` | Areas where YouTube itself may show no preview. A missing preview there isn't counted as a failure |
| `selectors.hiddenUntilTriggered` | Previews that appear together with those buttons. Hidden until the circle is triggered |
| `selectors.exclude` | Areas to leave alone (the main player, and Shorts on pages where YouTube doesn't preview them) |
| `events.block` / `events.synthesize` | Events to block, and events to send when triggering. Chosen from a fixed list |
| `controls.mouseover` / `controls.mouseenter` | Elements that show the "Watch later" and "Add to queue" buttons. Each gets only that event when the mouse enters a card |
| `strategy` | How to trigger a preview (v1 supports only `synthetic`) |
| `timings.*` | Self-check wait time and failure limit, and how far the mouse must move after scrolling |
| `excludePaths` | Paths where the extension does nothing (prefix match) |
| `notice` | A message to show in the popup |

Profiles are layered key by key: bundled, then official (remote), then your local edits. If a value is invalid, only that key falls back to the layer below. Profiles hold data only. To follow Chrome Web Store rules for Manifest V3, they can't contain expressions, scripts, regular expressions, or nested conditions.

### When YouTube's DOM changes

1. On a YouTube tab, open the popup and choose Copy report details (under More settings, Not working?, unless the popup already shows it). The report shows how many elements each selector matches.
2. Edit the current settings in Customize detection and try them. Only the keys you change are saved.
3. Once it works, update `profiles/stable.json`, increase `revision`, and sign it with `pnpm profile:sign`.

### Signing keys

`pnpm profile:keygen` creates `.keys/profile-private.jwk` (ignored by Git) and `src/lib/profileKey.ts` (the public key). **Never commit the private key.** To sign in CI, store the private JWK in a secret named `CHEETAH_PROFILE_KEY`.

### Remote updates

Not enabled yet. While `PROFILE_URL` in `src/lib/remoteProfile.ts` is empty, the extension uses only the bundled profile and your local edits.

## License

The code is licensed under the [GNU General Public License v3.0](LICENSE). If you distribute a modified version, you must share its source code under the same license.

The PeekSpot name, the logo and icons (`assets/icon*.png`), and the images and text in `store/` are not covered by that license. All rights to them are reserved, so please use your own name and artwork for a modified version.

## Trademarks

PeekSpot is an independent project. It is not affiliated with or endorsed by YouTube or Google. YouTube is a trademark of Google LLC.
