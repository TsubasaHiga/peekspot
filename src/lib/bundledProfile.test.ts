/// <reference types="node" />
import { webcrypto } from "node:crypto"
import { describe, expect, it } from "vitest"
import { BUNDLED_PROFILE } from "~lib/bundledProfile"
import { resolveProfile } from "~lib/profile"
import { PROFILE_PUBLIC_JWK } from "~lib/profileKey"
import { verifySignedProfile } from "~lib/signature"
import signed from "../../profiles/stable.signed.json"

describe("bundled profile", () => {
  it("passes its own checks", () => {
    expect(resolveProfile({ bundled: BUNDLED_PROFILE, remote: BUNDLED_PROFILE }).errors).toEqual([])
  })

  it("ships a signed copy that matches stable.json", async () => {
    const subtle = webcrypto.subtle as unknown as SubtleCrypto
    expect(
      await verifySignedProfile(signed, PROFILE_PUBLIC_JWK as JsonWebKey, subtle),
    ).toMatchObject({
      ok: true,
      profile: BUNDLED_PROFILE,
    })
  })
})
