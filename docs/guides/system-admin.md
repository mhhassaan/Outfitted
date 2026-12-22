# System admin guide

**You can:** manage users and roles, configuration, the audit log and operations. See also `docs/ops/runbook.md`.

1. **Users**: Settings → Users → create, import by CSV, change roles, reset a password, unlock, deactivate, sign a user out. Changing a role to or from SYSTEM_ADMIN or SUPER_ADMIN needs a second administrator to confirm (Settings → Admin role changes).
2. **Configuration**: categories and custom fields, locations, departments, kits, request types, approval rules, tag prefixes, limits and approver positions. Nothing is hard-coded; changes take effect at once and are audited.
3. **Status**: Settings → Status (System status in the menu): backup age, chain status, disk, job results. Settings → Jobs: run a job now.
4. **Audit**: Audit log → search and export; Audit log → Verify checks the hash chain.
5. **Accounts**: locked accounts are unlocked here. Admins never hard-lock; they get an increasing delay instead.

At least one active SUPER_ADMIN must always exist.
