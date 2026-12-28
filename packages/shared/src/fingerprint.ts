/**
 * A short fingerprint of the cards a player is looking at. The kill switch (ADR 0015) can
 * replace a live round while someone has the old one open; the browser sends this with each
 * answer so the server never grades old cards against a new round. It's made only from public
 * text, so it says nothing about the lie. Not cryptographic: it spots a change, not an attack.
 */
export function roundFingerprint(round: { statements: readonly { text: string }[] }): string {
  // FNV-1a, 32-bit.
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(round.statements.map((s) => s.text).join('\n'))) {
    h = Math.imul(h ^ byte, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
