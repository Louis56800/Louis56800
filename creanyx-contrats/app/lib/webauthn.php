<?php
// WebAuthn (passkeys : Face ID, Touch ID, Windows Hello…) – implémentation minimale sans dépendance.
// Algorithmes : ES256 (Apple, Android, la plupart) et RS256 (Windows Hello).

declare(strict_types=1);

function b64u_enc(string $bin): string { return rtrim(strtr(base64_encode($bin), '+/', '-_'), '='); }
function b64u_dec(string $s): string {
    $r = base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true);
    if ($r === false) throw new RuntimeException('Encodage invalide.');
    return $r;
}

/** Décodeur CBOR minimal (RFC 8949) : entiers, octets, textes, tableaux, maps, simples. */
final class Cbor {
    public static function decode(string $data, int &$off = 0) {
        if ($off >= strlen($data)) throw new RuntimeException('CBOR tronqué.');
        $ib = ord($data[$off++]);
        $major = $ib >> 5; $info = $ib & 0x1f;
        if ($major === 7) {
            if ($info === 20) return false;
            if ($info === 21) return true;
            if ($info === 22 || $info === 23) return null;
            throw new RuntimeException('CBOR : type simple non géré.');
        }
        $len = self::length($data, $off, $info);
        switch ($major) {
            case 0: return $len;
            case 1: return -1 - $len;
            case 2: case 3:
                if ($off + $len > strlen($data)) throw new RuntimeException('CBOR tronqué.');
                $s = substr($data, $off, $len); $off += $len; return $s;
            case 4:
                $a = []; for ($i = 0; $i < $len; $i++) $a[] = self::decode($data, $off); return $a;
            case 5:
                $m = []; for ($i = 0; $i < $len; $i++) { $k = self::decode($data, $off); $m[$k] = self::decode($data, $off); } return $m;
        }
        throw new RuntimeException('CBOR : type non géré.');
    }
    private static function length(string $d, int &$off, int $info): int {
        if ($info < 24) return $info;
        $n = [24 => 1, 25 => 2, 26 => 4, 27 => 8][$info] ?? null;
        if ($n === null) throw new RuntimeException('CBOR : longueur indéfinie non gérée.');
        $v = 0; for ($i = 0; $i < $n; $i++) $v = ($v << 8) | ord($d[$off++]);
        return $v;
    }
}

function der_len(int $n): string {
    if ($n < 0x80) return chr($n);
    $s = ''; while ($n > 0) { $s = chr($n & 0xff) . $s; $n >>= 8; }
    return chr(0x80 | strlen($s)) . $s;
}
function der(int $tag, string $content): string { return chr($tag) . der_len(strlen($content)) . $content; }
function der_uint(string $bytes): string {
    $bytes = ltrim($bytes, "\0");
    if ($bytes === '' || (ord($bytes[0]) & 0x80)) $bytes = "\0" . $bytes;
    return der(0x02, $bytes);
}
function pem(string $der): string {
    return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
}

/** Clé publique COSE -> PEM. */
function cose_to_pem(array $cose): string {
    $kty = $cose[1] ?? null; $alg = $cose[3] ?? null;
    if ($kty === 2 && $alg === -7 && ($cose[-1] ?? null) === 1) { // EC2 / P-256 / ES256
        $x = $cose[-2]; $y = $cose[-3];
        if (strlen($x) !== 32 || strlen($y) !== 32) throw new RuntimeException('Clé EC invalide.');
        $prefix = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200');
        return pem($prefix . "\x04" . $x . $y);
    }
    if ($kty === 3 && $alg === -257) { // RSA / RS256
        $rsa = der(0x30, der_uint($cose[-1]) . der_uint($cose[-2]));
        $algId = der(0x30, der(0x06, hex2bin('2a864886f70d010101')) . "\x05\x00");
        return pem(der(0x30, $algId . der(0x03, "\0" . $rsa)));
    }
    throw new RuntimeException('Type de clé non pris en charge.');
}

function parse_auth_data(string $ad): array {
    if (strlen($ad) < 37) throw new RuntimeException('authenticatorData trop court.');
    $r = [
        'rpIdHash' => substr($ad, 0, 32),
        'flags' => ord($ad[32]),
        'signCount' => unpack('N', substr($ad, 33, 4))[1],
    ];
    if ($r['flags'] & 0x40) {
        $credLen = unpack('n', substr($ad, 53, 2))[1];
        $r['credId'] = substr($ad, 55, $credLen);
        $off = 55 + $credLen;
        $r['cose'] = Cbor::decode($ad, $off);
    }
    return $r;
}

function check_client_data(string $cdj, string $type, string $challenge, array $origins): void {
    $c = json_decode($cdj, true);
    if (!is_array($c)) throw new RuntimeException('clientData invalide.');
    if (($c['type'] ?? '') !== $type) throw new RuntimeException('Type de cérémonie inattendu.');
    if (!hash_equals(b64u_enc($challenge), (string)($c['challenge'] ?? ''))) throw new RuntimeException('Défi invalide ou expiré.');
    if (!in_array($c['origin'] ?? '', $origins, true)) throw new RuntimeException('Origine non autorisée : ' . ($c['origin'] ?? '?'));
}

/** Vérifie une inscription. Renvoie [credId (b64u), pem, signCount]. */
function webauthn_register(array $resp, string $challenge, string $rpId, array $origins): array {
    $cdj = b64u_dec($resp['clientDataJSON'] ?? '');
    check_client_data($cdj, 'webauthn.create', $challenge, $origins);
    $off = 0;
    $att = Cbor::decode(b64u_dec($resp['attestationObject'] ?? ''), $off);
    if (!is_array($att) || !isset($att['authData'])) throw new RuntimeException('Attestation invalide.');
    $ad = parse_auth_data($att['authData']);
    if (!hash_equals(hash('sha256', $rpId, true), $ad['rpIdHash'])) throw new RuntimeException('Domaine (rpId) incorrect.');
    if (!($ad['flags'] & 0x01)) throw new RuntimeException('Présence utilisateur absente.');
    if (!($ad['flags'] & 0x04)) throw new RuntimeException('Vérification biométrique / code de l\'appareil requise.');
    if (empty($ad['credId']) || empty($ad['cose'])) throw new RuntimeException('Identifiant de clé absent.');
    return [b64u_enc($ad['credId']), cose_to_pem($ad['cose']), $ad['signCount']];
}

/** Vérifie une authentification. Renvoie le nouveau compteur. */
function webauthn_login(array $resp, string $challenge, string $rpId, array $origins, string $pem, int $storedCount): int {
    $cdj = b64u_dec($resp['clientDataJSON'] ?? '');
    check_client_data($cdj, 'webauthn.get', $challenge, $origins);
    $authData = b64u_dec($resp['authenticatorData'] ?? '');
    $ad = parse_auth_data($authData);
    if (!hash_equals(hash('sha256', $rpId, true), $ad['rpIdHash'])) throw new RuntimeException('Domaine (rpId) incorrect.');
    if (!($ad['flags'] & 0x01)) throw new RuntimeException('Présence utilisateur absente.');
    if (!($ad['flags'] & 0x04)) throw new RuntimeException('Vérification biométrique / code de l\'appareil requise.');
    $ok = openssl_verify($authData . hash('sha256', $cdj, true), b64u_dec($resp['signature'] ?? ''), $pem, OPENSSL_ALGO_SHA256);
    if ($ok !== 1) throw new RuntimeException('Signature de l\'appareil invalide.');
    if ($storedCount > 0 && $ad['signCount'] > 0 && $ad['signCount'] <= $storedCount) {
        throw new RuntimeException('Compteur de l\'appareil incohérent (clé possiblement clonée).');
    }
    return $ad['signCount'];
}
