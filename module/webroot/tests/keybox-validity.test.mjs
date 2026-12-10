import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyKeyboxValidity } from "../js/domain/keybox-validity.js";

const validKey = () => ({
  rootAuthority: "google", chainVerified: true, algorithmRecognized: true,
  chainLength: 2, revocationChecked: true,
  privateKey: { present: true, algorithmAgrees: true, matchesLeaf: true },
  certs: [{ expired: false, notYetValid: false, revoked: false, revocationChecked: true }],
});

test("keybox validity is Valid only when all checks pass", () => {
  assert.deepEqual(classifyKeyboxValidity({ ok: true, revocationListAvailable: true, keys: [validKey()] }), { status: "valid", label: "Valid" });
});

test("keybox validity prioritizes a Google-revoked chain", () => {
  const key = validKey(); key.certs[0].revoked = true;
  assert.equal(classifyKeyboxValidity({ ok: true, keys: [key] }).status, "revoked");
});

test("keybox validity identifies expired certificates", () => {
  const key = validKey(); key.certs[0].expired = true;
  assert.equal(classifyKeyboxValidity({ ok: true, keys: [key] }).status, "expired");
});

test("keybox validity does not claim Valid when revocation checking is unavailable", () => {
  assert.equal(classifyKeyboxValidity({ ok: true, revocationListAvailable: false, keys: [validKey()] }).status, "unknown");
});

test("keybox validity rejects structurally unusable key material", () => {
  const key = validKey(); key.privateKey.matchesLeaf = false;
  assert.equal(classifyKeyboxValidity({ ok: true, keys: [key] }).status, "invalid");
});
