import wordmark from "url:./wordmark.svg"
import { extensionName } from "~lib/i18n"

// Tied to the viewBox in wordmark.svg (cap height 729, extending 11 above and 168 below)
const VIEW = { width: 4630, height: 908, cap: 729, top: 11, bottom: 168 }

export const Wordmark = ({ capHeight }: { capHeight: number }) => {
  const scale = capHeight / VIEW.cap
  return (
    <img
      src={wordmark}
      alt={extensionName()}
      width={VIEW.width * scale}
      height={VIEW.height * scale}
      // Negative margins make the box match the cap height and sit on the baseline
      style={{ marginTop: -VIEW.top * scale, marginBottom: -VIEW.bottom * scale }}
    />
  )
}
