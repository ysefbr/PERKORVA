import { createHash, generateKeyPairSync, X509Certificate } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import forge from 'node-forge';

/**
 * Test-only certificates, generated per run (no key material in the repository): a CA standing in
 * for Apple WWDR, a Pass Type ID signer issued by it, and a TLS server certificate for the fake APNs.
 */
export interface TestPki {
  caPem: string;
  signerCertPem: string;
  signerKeyPem: string;
  serverCertPem: string;
  serverKeyPem: string;
}

function keyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs1', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  return { privateKey, publicKey };
}

function cert(opts: {
  subjectCN: string;
  publicKey: string;
  issuer?: { cert: forge.pki.Certificate; key: string };
  selfKey?: string;
  ca?: boolean;
  notBefore?: Date;
  notAfter?: Date;
  serial: string;
  altNames?: { type: number; value?: string; ip?: string }[];
}): forge.pki.Certificate {
  const c = forge.pki.createCertificate();
  c.publicKey = forge.pki.publicKeyFromPem(opts.publicKey);
  c.serialNumber = opts.serial;
  c.validity.notBefore = opts.notBefore ?? new Date(Date.now() - 86_400_000);
  c.validity.notAfter = opts.notAfter ?? new Date(Date.now() + 365 * 86_400_000);
  const subject = [{ name: 'commonName', value: opts.subjectCN }, { name: 'organizationName', value: 'Loyalty Test' }];
  c.setSubject(subject);
  c.setIssuer(opts.issuer ? opts.issuer.cert.subject.attributes : subject);
  const ext: Record<string, unknown>[] = [{ name: 'basicConstraints', cA: !!opts.ca }, { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, keyCertSign: !!opts.ca }];
  if (opts.altNames) ext.push({ name: 'subjectAltName', altNames: opts.altNames });
  if (!opts.ca) ext.push({ name: 'extKeyUsage', serverAuth: true, clientAuth: true });
  c.setExtensions(ext);
  c.sign(forge.pki.privateKeyFromPem(opts.issuer?.key ?? opts.selfKey!), forge.md.sha256.create());
  return c;
}

export function makePki(opts: { signerNotAfter?: Date } = {}): TestPki {
  const ca = keyPair();
  const caCert = cert({ subjectCN: 'Test WWDR CA', publicKey: ca.publicKey, selfKey: ca.privateKey, ca: true, serial: '01' });
  const signer = keyPair();
  const signerCert = cert({
    subjectCN: 'Pass Type ID: pass.test.loyalty',
    publicKey: signer.publicKey,
    issuer: { cert: caCert, key: ca.privateKey },
    serial: '02',
    ...(opts.signerNotAfter ? { notAfter: opts.signerNotAfter, notBefore: new Date(opts.signerNotAfter.getTime() - 30 * 86_400_000) } : {}),
  });
  const server = keyPair();
  const serverCert = cert({ subjectCN: 'localhost', publicKey: server.publicKey, issuer: { cert: caCert, key: ca.privateKey }, serial: '03', altNames: [{ type: 2, value: 'localhost' }, { type: 7, ip: '127.0.0.1' }] });
  return {
    caPem: forge.pki.certificateToPem(caCert),
    signerCertPem: forge.pki.certificateToPem(signerCert),
    signerKeyPem: signer.privateKey,
    serverCertPem: forge.pki.certificateToPem(serverCert),
    serverKeyPem: server.privateKey,
  };
}

/** Minimal ZIP reader (stored and deflated entries) for `.pkpass` assertions. */
export function unzip(buf: Buffer): Map<string, Buffer> {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central directory');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    const lNameLen = buf.readUInt16LE(local + 26);
    const lExtraLen = buf.readUInt16LE(local + 28);
    const start = local + 30 + lNameLen + lExtraLen;
    const data = buf.subarray(start, start + size);
    out.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/**
 * Detached PKCS#7 verification of `signature` over `manifest.json`: the messageDigest attribute equals
 * the manifest digest, the signed attributes verify with the signer's key, and the signer certificate
 * was issued by the given CA.
 */
export function verifyPkcs7(signature: Buffer, manifest: Buffer, caPem: string): { ok: boolean; signerCN: string } {
  const msg = forge.pkcs7.messageFromAsn1(forge.asn1.fromDer(forge.util.createBuffer(signature.toString('binary')))) as forge.pkcs7.PkcsSignedData & {
    rawCapture: { authenticatedAttributes: forge.asn1.Asn1[]; signature: string; digestAlgorithm: string };
  };
  const signer = msg.certificates.find((c) => c.subject.getField('CN')?.value?.startsWith('Pass Type ID'))!;
  const attrs = msg.rawCapture.authenticatedAttributes;
  const MESSAGE_DIGEST = forge.pki.oids.messageDigest!;
  let digest: string | null = null;
  for (const a of attrs) {
    const seq = a.value as forge.asn1.Asn1[];
    if (forge.asn1.derToOid(forge.util.createBuffer(seq[0]!.value as string)) === MESSAGE_DIGEST) {
      digest = ((seq[1]!.value as forge.asn1.Asn1[])[0]!.value as string) ?? null;
    }
  }
  const algo = forge.asn1.derToOid(forge.util.createBuffer(msg.rawCapture.digestAlgorithm)) === forge.pki.oids.sha256 ? 'sha256' : 'sha1';
  const digestOk = digest !== null && Buffer.from(digest, 'binary').equals(createHash(algo).update(manifest).digest());
  const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, attrs);
  const md = algo === 'sha256' ? forge.md.sha256.create() : forge.md.sha1.create();
  md.update(forge.asn1.toDer(set).getBytes());
  const sigOk = (signer.publicKey as forge.pki.rsa.PublicKey).verify(md.digest().getBytes(), msg.rawCapture.signature);
  const chainOk = new X509Certificate(forge.pki.certificateToPem(signer)).verify(new X509Certificate(caPem).publicKey);
  return { ok: digestOk && sigOk && chainOk, signerCN: String(signer.subject.getField('CN')?.value) };
}
