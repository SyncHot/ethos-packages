# QA Evidence for issue #452

Backup-manager SSH keys migration (#447) QA verification.

Tests executed:
- backup-manager/tests/test_key_storage.py: 7 tests passed
- All backup-manager tests: 71/71 OK

Verification items:
- KEYS_DIR derived from STATE_DIR, no /var/lib live storage
- _store_key writes 0600 under ssh-keys/, dir 0700
- _migrate_legacy_keys moves files, removes source, returns count
- README documents <ETHOS_PACKAGE_DATA_DIR>/ssh-keys/<target>.pem and Backup-scope note
- Manifest version 1.2.6 with changelog for #447

No regressions detected. Fresh-install key save and legacy migration behavior verified via unit tests.