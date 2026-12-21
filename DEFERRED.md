# Deferred features

These are ideas to revisit, not commitments for the initial release.

- **Bedrock forwarding:** The optional VPS firewall rule for UDP 19132 does not provide a UDP tunnel. The game relay remains Minecraft Java only.
- **Multiple runtimes or proxies:** Start with one home runtime and at most one VPS proxy.
- **Administrator roles and per-server permissions:** All administrators are currently trusted to execute arbitrary code on the host. Restricted roles would also require enforcing isolation.
- **Player IP forwarding:** Preserve real client IPs in proxy logs, but don't require Minecraft servers to support IP forwarding.
- **Additional TCP and UDP mappings:** Revisit for mods such as Simple Voice Chat. Destinations must remain under runtime control.
- **Authentication gateway for server HTTP routes:** Initially, explicitly published server HTTP routes are public. Admin access always requires authentication and is private by default.
- **Backup-linked servers:** Automatically refresh a server from another server’s latest backup, e.g. a creative replica of a survival world that keeps its own game settings. Synchronization timing and overwrite rules are undecided. Manual restore as a new server remains in scope.
- **Email delivery and verification:** Email addresses are login identifiers only. Revisit SMTP, address verification, and email-based password recovery.
- **External notifications:** Start with persistent events in the admin UI and CLI. Revisit webhooks, Discord, or ntfy for backup failures, crashes, and proxy disconnections.
- **Resumable file transfers:** Initially stream uploads and downloads; interrupted transfers must restart from the beginning.
- **Native Windows runtime:** provide a Job Object process guard, owner-only named pipes/ACLs, compatible filesystem and backup operations, and Windows JDK archive selection/extraction. Test natively before declaring support.
- **Server, loader and modpack updates:** installers target empty directories only. Java updates are explicit and independent of game software.
- **Dedicated mod management:** Initially manage mods as ordinary files in `mods/`. Revisit listing, enabling and disabling mods, marketplace integrations, dependency resolution, and updates.
- **Built-in certificate provisioning:** Initially, users supply certificate and key paths and manage renewal externally.
