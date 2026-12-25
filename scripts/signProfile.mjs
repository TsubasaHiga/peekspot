// Signs the official profile: profiles/<channel>.json → profiles/<channel>.signed.json
// Reads the private key from the CHEETAH_PROFILE_KEY environment variable (a JWK as a JSON string,
// for CI secrets) or from .keys/profile-private.jwk
//
// Usage: pnpm profile:sign [stable|beta]

import { webcrypto } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export const signPayload = async (payload, privateJwk) => {
  const key = await webcrypto.subtle.importKey(
    "jwk",
    privateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  )
  const sig = await webcrypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(payload),
  )
  return Buffer.from(sig).toString("base64")
}

const main = async () => {
  const channel = process.argv[2] ?? "stable"
  if (!/^(stable|beta)$/.test(channel))
    throw new Error(`channel must be stable or beta: ${channel}`)
  const raw =
    process.env.CHEETAH_PROFILE_KEY ?? readFileSync(join(".keys", "profile-private.jwk"), "utf8")
  const privateJwk = JSON.parse(raw)
  // Sign a consistently formatted string. The verifier checks this exact string
  const payload = JSON.stringify(
    JSON.parse(readFileSync(join("profiles", `${channel}.json`), "utf8")),
  )
  const signature = await signPayload(payload, privateJwk)
  const out = join("profiles", `${channel}.signed.json`)
  writeFileSync(out, `${JSON.stringify({ payload, signature }, null, 2)}\n`)
  console.log(`✔ ${out}`)
}

if (process.argv[1]?.endsWith("signProfile.mjs")) {
  main().catch((e) => {
    console.error(`✖ ${e instanceof Error ? e.message : String(e)}`)
    process.exit(1)
  })
}
