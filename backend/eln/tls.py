"""연구실 LAN용 HTTPS 인증서: 이 서버 전용 사설 인증기관(CA)과 서버 인증서를 만든다.

tls/ca.crt      연구원 PC에 '신뢰할 수 있는 루트'로 한 번 설치하는 파일(공개해도 됨)
tls/ca-key.pem  인증기관 개인키 — 서버 밖으로 옮기지 않는다
tls/cert.pem    서버 인증서(이름·IP 목록)
tls/key.pem     서버 개인키
회사에서 발급한 인증서가 있으면 cert.pem·key.pem만 그 파일로 바꾸면 된다.
"""
import datetime as dt
import ipaddress
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

from eln.config import Config


def _write_key(path: Path, key) -> None:
    path.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))


def _san(name: str):
    try:
        return x509.IPAddress(ipaddress.ip_address(name))
    except ValueError:
        return x509.DNSName(name)


def _ca(tls: Path):
    key_path, crt_path = tls / "ca-key.pem", tls / "ca.crt"
    if key_path.exists() and crt_path.exists():
        return (serialization.load_pem_private_key(key_path.read_bytes(), None),
                x509.load_pem_x509_certificate(crt_path.read_bytes()))
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Chemizone ELN Local CA"),
                      x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Chemizone ELN")])
    now = dt.datetime.now(dt.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(now - dt.timedelta(minutes=5))
            .not_valid_after(now + dt.timedelta(days=3650))
            .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
            .add_extension(x509.KeyUsage(digital_signature=True, key_cert_sign=True, crl_sign=True, content_commitment=False,
                                         key_encipherment=False, data_encipherment=False, key_agreement=False,
                                         encipher_only=False, decipher_only=False), critical=True)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .sign(key, hashes.SHA256()))
    _write_key(key_path, key)
    crt_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    return key, cert


def issue(cfg: Config, names: list) -> list:
    """서버 인증서를 (다시) 발급한다. 이름이 바뀌어도 CA는 그대로라 연구원 PC는 다시 설치할 필요가 없다."""
    names = list(dict.fromkeys(n.strip() for n in names if n.strip()))
    if not names:
        raise ValueError("서버 주소(IP 또는 이름)를 하나 이상 주세요.")
    tls = cfg.data_dir / "tls"
    tls.mkdir(parents=True, exist_ok=True)
    ca_key, ca_cert = _ca(tls)
    key = ec.generate_private_key(ec.SECP256R1())
    now = dt.datetime.now(dt.timezone.utc)
    sans = [_san(n) for n in [*names, "localhost", "127.0.0.1"]]
    cert = (x509.CertificateBuilder().subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, names[0])]))
            .issuer_name(ca_cert.subject).public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(now - dt.timedelta(minutes=5)).not_valid_after(now + dt.timedelta(days=825))
            .add_extension(x509.SubjectAlternativeName(list(dict.fromkeys(sans))), critical=False)
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
            .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), critical=False)
            .sign(ca_key, hashes.SHA256()))
    _write_key(cfg.tls_key, key)
    cfg.tls_cert.write_bytes(cert.public_bytes(serialization.Encoding.PEM) + ca_cert.public_bytes(serialization.Encoding.PEM))
    return names
