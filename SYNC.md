# Sync two devices

Sync starts off. The Windows desktop reader, network-enabled Android reader and browsers with a secure context can use your own HTTPS relay. The offline Android reader and browser extension retain local vocabulary backup and import. There is no bundled public relay, account or background sync.

## Pair

1. Open **Settings → Data & privacy → Sync → Pair device**. Enter the HTTPS origin of your relay, such as `https://sync.example.org`. Select **Get pairing code**.
2. On the second device choose **Pair device → Enter code**. Enter the same relay address, transfer the code privately and choose **Confirm pairing**. The invitation expires after 15 minutes.
3. On the first device choose **Check for device**. Compare both device IDs on the two screens. If they match, choose **Confirm pairing**. If they differ, disconnect and start over.
4. If the relay accepted a request but the reply was lost, choose **Retry** or reopen **Manage sync → Retry pairing**. The reader reuses its original device ID. An expired code requires a new pairing.
5. Press **Sync now** on the first device, then on the second. Press it again on the first device to pick up edits from the second. Sync checks for newer records and transmits local changes only when requested. The settings screen shows the last successful sync and the number of changed records.

Treat the code as a private encryption key even after the invitation expires. The devices retain it in local app storage. Keep both app profiles private. A person with the code and a copy of the relay data could read the records.

## What changes

Both devices can read and edit offline. A sync shares saved meaning IDs and forms, named collections and membership, wishlist terms, lookup counts, review dates, Too easy marks and restorations. This uses the same validated records as a vocabulary backup. Passages, URLs, media, positions, sentence counters, app permissions, preferences, model data and provider credentials stay on the device.

- Each device compares its current records and the relay copy with its last acknowledged version. A restored mark or deleted collection stays removed when an unchanged older copy reconnects. Conflicting edits, such as two different renames, require a choice. If one device removes a bookmark while the other changes its saved forms or collections, choose **Keep** to retain the edited bookmark, its forms and its memberships, or **Remove** to delete it. Compatible edits merge together.
- The reader takes a local snapshot when pairing begins. **Matching history records from before pairing count once.** Independent lookups and reviews made after pairing add together, even if both happened at the same time. A removed mark or collection from a shared backup stays removed even if you made the change before the first sync.
- For differing totals on overlapping older records, choose **Shared backup** to keep the higher pre-pair counts per item or **Separate histories** to add both pre-pair totals. New activity is added in either case. Old backups store aggregate counts, so the app cannot reconstruct precisely which earlier events overlapped if both copies changed after the backup. These choices apply to the ambiguous records together.
- For a backup imported **after pairing**, sync the device that made the backup first. If the import increased any counters, the receiving device will ask about the source. Choose **Paired device** to count the imported activity once or **Separate history** to add it to the other device’s activity. Independent local lookups and reviews still count. The choice covers all increases since the last sync, so sync before importing a backup from a different source. The receiving device keeps the affected counter ranges with its local pairing until sync succeeds. Backups and relay snapshots omit those ranges.
- The first device to send changes includes its starting lookup and review totals, bookmark and mark identities, and collection IDs in the encrypted snapshot. Two whole-list checksums let the devices recognize identical starting wishlists and phrasebooks. This preserves removals made after pairing and before the first sync. If the starting wishlists differ or the first writer uses an older version without checksums, sync combines the lists. Delete unwanted terms after the first sync. Deleted collection names and earlier wishlist terms are omitted from this metadata. Once both devices have sent changes, new snapshots omit the starting metadata.
- An interrupted sync leaves the local learning records in place. Use **Retry** after checking the connection and free storage. The relay accepts a write only against the revision the sender read and its latest attempt for that device. Retrying invalidates delayed requests from an earlier attempt. Each encrypted snapshot keeps the latest operation ID per device so a retry after a lost acknowledgement can recognize a completed write.
- **Disconnect** drops this device’s access and keeps its local copy. The remaining device can erase the shared copy. **Revoke other device** blocks the peer and keeps your ability to erase the shared copy. The relay ends sharing in either case.
- If pairing settings are malformed or local records needed repair, sync blocks requests. **Forget pairing** clears the local pairing only, preserving learning records. This option is also available after a failed disconnect. Use the other device to revoke access or erase the shared copy.
- **Erase shared learning data** requires a separate confirmation. It deletes the relay record and ends the pairing. Both devices retain local records. A previously offline device checks its authorization before uploading. Once access has ended, its queued edits cannot recreate the erased record. Revocation and shared erasure require contact with the relay.
- **Erase learning data** clears this installation, including the local pairing credentials. If you also need to remove the relay copy, use **Erase shared learning data** first.

## Run the relay

The optional [relay](scripts/sync-relay.mjs) uses Node.js 24 and its built-in SQLite support. Run it on a machine you administer. No package install is necessary.

```sh
node scripts/sync-relay.mjs
```

It listens on `127.0.0.1:3954` and stores the database at `artifacts/yomix-sync.sqlite`. Set `YOMIX_PORT` or `YOMIX_DB` to override those defaults. Keep the database outside the served web root. Only the server account needs access. The relay supports 16 simultaneous rooms, each with two device slots and one current encrypted snapshot. The reader limits learning records to 4 MiB and may reach local storage limits earlier.

Expose only the `/yomix/sync` endpoint through a trusted HTTPS reverse proxy. For example, this Caddy configuration forwards HTTPS requests to the loopback listener.

```caddy
sync.example.org {
    reverse_proxy /yomix/sync 127.0.0.1:3954
}
```

The default browser origin allowlist contains `https://yomu.local` and `https://appassets.androidplatform.net`. For a hosted reader set `YOMIX_ORIGINS` to a comma-separated list including its exact origin and the native origins you use. File-based readers may send the opaque origin `null`. Prefer the desktop or hosted reader to authorizing all opaque origins. Android requires HTTPS and a domain name.

Keep this service private and apply network access controls and rate limits at the proxy. The origin list controls browser access. It cannot authenticate arbitrary HTTP clients. Room creation is open to clients reaching the endpoint. Avoid logging request bodies, which include device access tokens. The relay sees connection metadata, random identifiers, revision numbers, timing and ciphertext sizes. It stores token hashes and ciphertext. An erase removes the active database record. The relay keeps the retired random room ID alone so delayed enrollment requests cannot recreate that pairing. Operators must separately handle any external backups.

The clients generate a random 256-bit pairing code and use Web Crypto HKDF-SHA-256 to derive separate room, invitation and encryption values. AES-256-GCM uses a fresh random 96-bit IV and authenticates the room and revision. Devices send individual bearer tokens over HTTPS. The relay enforces pairing, revocation, version checks and deletion. It must be trusted to enforce availability and deletion. This development implementation has not undergone an independent security audit.

## Verify

```sh
node --import tsx test/sync.test.ts
npm run build
node test/sync.mjs
```

The tests cover interrupted enrollment and writes, replayed requests, first-sync history overlap, imported counters, bookmark removal conflicts, wishlist removals, damaged settings, stale revisions and shared erasure. They exercise the SQLite handler with real Web Crypto, then run the portable reader in separate headless Chromium profiles with simulated desktop and Android origins. The browser test sends all relay requests to the in-process test handler. Verify TLS, origin rules, WebView permissions, offline interruption and storage limits on actual target devices before distribution.
