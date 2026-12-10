// A concise keybox-level status derived from the same daemon inspection payload used by
// the detailed certificate-chain inspector. No UI or transport dependencies.
export function classifyKeyboxValidity(data) {
  if (!data || data.ok === false) return { status: "unknown", label: "Unverified" };

  const keys = Array.isArray(data.keys) ? data.keys : [];
  if (!keys.length) return { status: "invalid", label: "Invalid" };

  const certs = keys.flatMap((key) => Array.isArray(key.certs) ? key.certs : []);
  if (keys.some((key) => key.revoked) || certs.some((cert) => cert.revoked)) {
    return { status: "revoked", label: "Revoked" };
  }
  if (certs.some((cert) => cert.expired)) return { status: "expired", label: "Expired" };
  if (certs.some((cert) => cert.notYetValid)) return { status: "invalid", label: "Not yet valid" };

  // Structural/key failures are conclusive even when Google's revocation service is offline.
  const structurallyUsable = keys.every((key) => {
    const privateKey = key.privateKey || {};
    return key.chainVerified !== false
      && key.algorithmRecognized !== false
      && privateKey.present === true
      && !privateKey.error
      && privateKey.algorithmAgrees !== false
      && privateKey.matchesLeaf !== false
      && !privateKey.taProblem
      && Number(key.chainLength || 0) >= 2
      && (key.rootAuthority === "google" || key.rootAuthority === "knox");
  });
  if (!structurallyUsable) return { status: "invalid", label: "Invalid" };

  if (data.revocationListAvailable === false
      || keys.some((key) => key.revocationChecked === false)
      || certs.some((cert) => cert.revocationChecked === false)) {
    return { status: "unknown", label: "Unverified" };
  }
  return { status: "valid", label: "Valid" };
}
