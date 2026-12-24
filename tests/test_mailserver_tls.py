#!/usr/bin/env python3
"""mail-server TLS wiring and certificate generation (#181).

docker-mailserver v17 starts with SSL_TYPE empty unless the package configures
it: Postfix answered plaintext on 465/587 and Dovecot never listened on
993/995, so Roundcube (tls://mail:993, tls://mail:465) could not connect.
mail-init now generates a self-signed certificate for MAIL_HOSTNAME in the
shared mail-config volume before its idempotency exit (so upgrades of an
existing install also get it and a hostname/domain change regenerates it).
"""

import json
import os
import shutil
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PKG = ROOT / "mail-server"


class MailServerTlsWiringTest(unittest.TestCase):
    def test_compose_enables_manual_tls_with_generated_paths(self):
        compose = (PKG / "docker-compose.yml").read_text(encoding="utf-8")
        self.assertIn("MAIL_HOSTNAME: ${MAIL_HOSTNAME:-mail.ethos.lan}", compose)
        self.assertIn("SSL_TYPE: manual", compose)
        self.assertIn("SSL_CERT_PATH: /tmp/docker-mailserver/tls/cert.pem", compose)
        self.assertIn("SSL_KEY_PATH: /tmp/docker-mailserver/tls/key.pem", compose)
        # mail-init must generate into the same shared mail-config volume.
        self.assertIn("mail-config:/tmp/docker-mailserver", compose)

    def test_webmail_uses_ssl_scheme_and_trusts_self_signed_cert(self):
        compose = (PKG / "docker-compose.yml").read_text(encoding="utf-8")
        self.assertIn("ROUNDCUBEMAIL_DEFAULT_HOST: ssl://mail", compose)
        self.assertIn('ROUNDCUBEMAIL_DEFAULT_PORT: "993"', compose)
        self.assertIn("ROUNDCUBEMAIL_SMTP_SERVER: ssl://mail", compose)
        self.assertIn('ROUNDCUBEMAIL_SMTP_PORT: "465"', compose)
        self.assertNotIn("ROUNDCUBEMAIL_DEFAULT_HOST: tls://", compose)
        self.assertNotIn("ROUNDCUBEMAIL_SMTP_SERVER: tls://", compose)
        self.assertIn("./files/roundcube-selfsigned.php:/var/roundcube/config/99-ethos-selfsigned.php:ro", compose)
        tls_config = (PKG / "files" / "roundcube-selfsigned.php").read_text(encoding="utf-8")
        self.assertIn("imap_conn_options", tls_config)
        self.assertIn("smtp_conn_options", tls_config)
        self.assertIn("'allow_self_signed' => true", tls_config)
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        self.assertIn("files/roundcube-selfsigned.php", {item["path"] for item in manifest["files"]})

    def test_mail_init_generates_cert_before_idempotency_exit(self):
        script = (PKG / "files" / "first-account.sh").read_text(encoding="utf-8")
        cert_pos = script.index("TLS_DIR=")
        idempotency_pos = script.index("Idempotency: v17 stores accounts")
        self.assertLess(cert_pos, idempotency_pos, "TLS generation must run before the early exit")
        self.assertIn("DNS:${HOSTNAME},DNS:${DOMAIN},DNS:mail.${DOMAIN},DNS:localhost", script)
        self.assertIn("-subj \"/CN=${HOSTNAME}\"", script)
        self.assertIn("chmod 600", script)
        self.assertIn("${TLS_DIR}/names", script)
        proc = subprocess.run(["bash", "-n", str(PKG / "files" / "first-account.sh")], capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)

    def test_manifest_is_bumped_to_1_3_0(self):
        manifest = json.loads((PKG / "manifest.json").read_text(encoding="utf-8"))
        self.assertGreaterEqual(tuple(int(x) for x in manifest["version"].split(".")), (1, 3, 0))
        self.assertIn("1.3.0:", manifest["changelog"])
        self.assertIn("TLS", manifest["changelog"])

    @unittest.skipUnless(shutil.which("bash") and shutil.which("openssl"), "bash/openssl required")
    def test_certificate_is_generated_and_regenerated_on_hostname_change(self):
        with tempfile.TemporaryDirectory(prefix="mail-tls-test-") as tmp:
            tmp_path = Path(tmp)
            cfg = tmp_path / "cfg"
            cfg.mkdir()
            bin_dir = tmp_path / "bin"
            bin_dir.mkdir()
            setup = bin_dir / "setup"
            setup.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
            setup.chmod(0o755)
            env = dict(os.environ)
            env.update(
                {
                    "PATH": f"{bin_dir}:{env.get('PATH', '')}",
                    "MAIL_CONFIG_DIR": str(cfg),
                    "MAIL_DOMAIN": "jedra.org",
                    "MAIL_HOSTNAME": "nas.myserver.pl",
                    "MAIL_ADMIN_EMAIL": "admin@jedra.org",
                    "MAIL_ADMIN_PASSWORD": "test-only-password",
                }
            )
            proc = subprocess.run(
                ["bash", str(PKG / "files" / "first-account.sh")], env=env, capture_output=True, text=True
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            cert = cfg / "tls" / "cert.pem"
            key = cfg / "tls" / "key.pem"
            names = cfg / "tls" / "names"
            self.assertTrue(cert.is_file())
            self.assertTrue(key.is_file())
            self.assertEqual(stat.S_IMODE(key.stat().st_mode), 0o600)
            self.assertEqual(names.read_text(encoding="utf-8").strip(), "nas.myserver.pl jedra.org")
            details = subprocess.run(
                ["openssl", "x509", "-in", str(cert), "-noout", "-subject", "-ext", "subjectAltName"],
                capture_output=True,
                text=True,
                check=True,
            ).stdout
            # OpenSSL 3.x renders "CN = value" (spaced), older builds "CN=value".
            self.assertRegex(details, r"CN\s*=\s*nas\.myserver\.pl")
            self.assertIn("DNS:nas.myserver.pl", details)
            self.assertIn("DNS:jedra.org", details)
            self.assertIn("DNS:mail.jedra.org", details)
            old_cert = cert.read_bytes()

            env["MAIL_HOSTNAME"] = "mail.jedra.org"
            proc = subprocess.run(
                ["bash", str(PKG / "files" / "first-account.sh")], env=env, capture_output=True, text=True
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertNotEqual(cert.read_bytes(), old_cert, "hostname change must regenerate the certificate")
            details = subprocess.run(
                ["openssl", "x509", "-in", str(cert), "-noout", "-subject"],
                capture_output=True,
                text=True,
                check=True,
            ).stdout
            self.assertRegex(details, r"CN\s*=\s*mail\.jedra\.org")
            self.assertEqual(names.read_text(encoding="utf-8").strip(), "mail.jedra.org jedra.org")


if __name__ == "__main__":
    unittest.main()
