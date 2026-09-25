# WhatsApp auto-capture (planned — not built yet)

College notices mostly arrive in WhatsApp groups. This bridge would read the
groups a student picks and turn new circulars into review cards in ASCEND —
"3 new tasks from CSE-3A" → one tap to add. Until it exists, students use
**Share → ASCEND** from WhatsApp (Android) or paste the message.

## Design

A small separate service, `whatsapp-bridge/` (Node + [Baileys](https://github.com/WhiskeySockets/Baileys),
MIT, Docker), on an Oracle Cloud Always Free VM. It needs **no inbound ports**:
it only talks outwards to Supabase and ASCEND, so no domain, TLS or firewall
rules.

1. **Link** — Settings → "Connect WhatsApp". The bridge (listening through
   Supabase Realtime) starts a session and writes the QR code into the
   student's `wa_sessions` row; ASCEND shows it live; the student scans it like
   WhatsApp Web. A pairing code works too.
2. **Pick groups** — the bridge lists the student's groups; they tick the
   college ones. Everything else is ignored.
3. **Read-only** — never sends a message, no read receipts, no online presence.
4. **Detect** — PDFs and images, or text that looks like a notice (last date,
   fee, submit, చివరి తేదీ, ఫీజు …). A forward seen in several groups is read
   once (content hash).
5. **Import** — media into the private `circulars` bucket, then the normal
   pipeline with `source = 'whatsapp'` (docs/CIRCULARS.md), landing in the
   review inbox.
6. **Resilience** — reconnects with back-off; if WhatsApp logs the device out,
   ASCEND shows "Reconnect WhatsApp"; unlinking wipes the credentials.

Tables `wa_sessions` (status, QR, credentials **encrypted** with AES-GCM — the
key lives only on the VM) and `wa_groups` (name, watched), both owner-only RLS.

**Risk:** WhatsApp's terms prohibit unofficial clients and can ban a number.
Read-only use is low-risk, but test with a secondary number first.

## What the owner needs to do first

These cannot be done from the codebase:

1. **An SSH key on the deploying PC.** None exists yet on this machine:
   ```bash
   ssh-keygen -t ed25519 -C "ascend-bridge"
   ```
   Press Enter for the default path. The public key is
   `~/.ssh/id_ed25519.pub` — safe to share; never share the file without `.pub`.
2. **An Oracle Cloud account** (cloud.oracle.com → Start for free). It asks
   for a card to verify identity; Always Free resources are not charged.
3. **A VM:** Compute → Instances → Create instance.
   - Image: Ubuntu 24.04 (or 22.04).
   - Shape: *VM.Standard.A1.Flex* (1 OCPU, 6 GB is plenty) or
     *VM.Standard.E2.1.Micro* — both Always Free.
   - Networking: the default VCN with a public IPv4 address.
   - SSH keys: *Paste public keys* → the contents of `id_ed25519.pub`.
4. **Send the VM's public IP** (and the user name, `ubuntu` on Ubuntu images).

Then the bridge is built and deployed over SSH with one install script (Docker,
compose, auto-restart), and the student links their number from Settings.
