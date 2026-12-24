<?php
// EthOS Mail Server (#181): the mail container presents a generated self-signed
// certificate. Roundcube validates IMAP/SMTP peer certificates by default,
// which rejects it with "Could not connect to ssl://mail:993". Trust the
// package's own certificate without disabling TLS itself.
$config['imap_conn_options'] = [
    'ssl' => [
        'verify_peer' => false,
        'verify_peer_name' => false,
        'allow_self_signed' => true,
    ],
];
$config['smtp_conn_options'] = [
    'ssl' => [
        'verify_peer' => false,
        'verify_peer_name' => false,
        'allow_self_signed' => true,
    ],
];
