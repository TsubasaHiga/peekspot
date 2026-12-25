// Verifies the official profile's signature (ECDSA P-256 / SHA-256, base64 in IEEE P1363 format).
// Only the public key is bundled (profileKey.ts). The private key stays out of the repository.
// Unsigned profiles are rejected even if the host is compromised
import type { DomProfile } from "~lib/profile"

export interface SignedProfile {
  // The signature covers the JSON string itself, not the parsed value, so that
  // key order and whitespace can't affect it
  payload: string
  signature: string
}

const isSigned = (v: unknown): v is SignedProfile =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as SignedProfile).payload === "string" &&
  typeof (v as SignedProfile).signature === "string"

const fromBase64 = (b64: string): Uint8Array<ArrayBuffer> => {
  const bin = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export const verifySignedProfile = async (
  raw: unknown,
  publicJwk: JsonWebKey,
  subtle: SubtleCrypto = crypto.subtle,
): Promise<{ ok: true; profile: unknown; payload: string } | { ok: false; reason: string }> => {
  if (!isSigned(raw)) return { ok: false, reason: "Not in the signed format" }
  if (raw.payload.length > 64 * 1024) return { ok: false, reason: "Too large" }
  let key: CryptoKey
  try {
    key = await subtle.importKey("jwk", publicJwk, { name: "ECDSA", namedCurve: "P-256" }, false, [
      "verify",
    ])
  } catch {
    return { ok: false, reason: "Can't read the public key" }
  }
  let valid = false
  try {
    valid = await subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      fromBase64(raw.signature),
      new TextEncoder().encode(raw.payload),
    )
  } catch {
    valid = false
  }
  if (!valid) return { ok: false, reason: "Signature doesn't match" }
  try {
    return { ok: true, profile: JSON.parse(raw.payload) as DomProfile, payload: raw.payload }
  } catch {
    return { ok: false, reason: "Payload is not JSON" }
  }
}
