import {
  createHash,
  createPublicKey,
  X509Certificate,
  verify as verifySignature,
} from 'node:crypto';

export type AppleAppAttestResult =
  | {
      isValid: true;
      verdict: 'APP_ATTEST_VERIFIED' | 'APP_ATTEST_REGISTERED';
      reasons: [];
      keyId: string;
      publicKeyPem?: string;
      counter: number;
    }
  | {
      isValid: false;
      verdict: string;
      reasons: string[];
    };

type CborValue =
  | number
  | string
  | Buffer
  | boolean
  | null
  | CborValue[]
  | Map<CborValue, CborValue>;

interface CborResult {
  value: CborValue;
  bytesRead: number;
}

interface DerElement {
  tag: number;
  content: Buffer;
  end: number;
}

const APPLE_ATTEST_NONCE_OID = Buffer.from(
  '2a864886f763640802',
  'hex',
);

export class AppleAppAttestVerifier {
  verifyAttestation(
    encodedObject: string,
    keyId: string,
    nonce: string,
  ): AppleAppAttestResult {
    const appId = process.env.APPLE_APP_ATTEST_APP_ID;
    const rootPem = process.env.APPLE_APP_ATTEST_ROOT_CA_PEM?.replace(
      /\\n/g,
      '\n',
    );
    if (!appId || !rootPem) {
      return this.invalid('PROVIDER_NOT_CONFIGURED');
    }

    try {
      const object = this.map(
        this.decode(this.decodeBase64(encodedObject)).value,
      );
      if (object.get('fmt') !== 'apple-appattest') {
        return this.invalid('ATTESTATION_FORMAT_INVALID');
      }

      const attStmt = this.map(object.get('attStmt'));
      const certificates = attStmt.get('x5c');
      const authData = this.buffer(object.get('authData'));
      if (
        !Array.isArray(certificates) ||
        certificates.length < 2 ||
        !certificates.every((certificate) => Buffer.isBuffer(certificate))
      ) {
        return this.invalid('CERTIFICATE_CHAIN_INVALID');
      }

      const chain = certificates.map(
        (certificate) => new X509Certificate(certificate as Buffer),
      );
      const root = new X509Certificate(rootPem);
      if (!this.verifyCertificateChain(chain, root)) {
        return this.invalid('CERTIFICATE_CHAIN_INVALID');
      }

      const authFields = this.parseAttestationAuthData(authData);
      const configuredEnvironment =
        process.env.APPLE_APP_ATTEST_ENVIRONMENT ?? 'production';
      const expectedAaguid =
        configuredEnvironment === 'production'
          ? Buffer.concat([Buffer.from('appattest'), Buffer.alloc(7)])
          : configuredEnvironment === 'development'
            ? Buffer.from('appattestdevelop')
            : null;
      if (
        !expectedAaguid ||
        !authFields.aaguid.equals(expectedAaguid) ||
        !authFields.credentialId.equals(this.decodeBase64(keyId))
      ) {
        return this.invalid('APP_ID_OR_KEY_ID_MISMATCH');
      }

      const expectedRpIdHash = this.sha256(Buffer.from(appId, 'utf8'));
      if (!authFields.rpIdHash.equals(expectedRpIdHash)) {
        return this.invalid('APP_ID_HASH_MISMATCH');
      }

      const expectedNonce = this.sha256(
        Buffer.concat([
          authData,
          this.sha256(Buffer.from(nonce, 'utf8')),
        ]),
      );
      const certificateNonce = this.getAttestationNonce(chain[0].raw);
      if (!certificateNonce.equals(expectedNonce)) {
        return this.invalid('ATTESTATION_NONCE_MISMATCH');
      }

      const publicKey = this.cosePublicKey(authFields.coseKey);
      const certificateKey = createPublicKey(chain[0].publicKey).export({
        type: 'spki',
        format: 'der',
      });
      const attestedKey = publicKey.export({ type: 'spki', format: 'der' });
      if (!certificateKey.equals(attestedKey)) {
        return this.invalid('ATTESTED_PUBLIC_KEY_MISMATCH');
      }

      return {
        isValid: true,
        verdict: 'APP_ATTEST_REGISTERED',
        reasons: [],
        keyId,
        publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
        counter: authFields.counter,
      };
    } catch {
      return this.invalid('ATTESTATION_OBJECT_INVALID');
    }
  }

  verifyAssertion(
    encodedAssertion: string,
    keyId: string,
    publicKeyPem: string,
    storedCounter: number,
    nonce: string,
    registeredKeyId?: string | null,
  ): AppleAppAttestResult {
    const appId = process.env.APPLE_APP_ATTEST_APP_ID;
    if (!appId) return this.invalid('PROVIDER_NOT_CONFIGURED');
    if (!registeredKeyId || keyId !== registeredKeyId) {
      return this.invalid('APP_ATTEST_KEY_ID_MISMATCH');
    }

    try {
      const assertion = this.map(
        this.decode(this.decodeBase64(encodedAssertion)).value,
      );
      const authData = this.buffer(assertion.get('authenticatorData'));
      const signature = this.buffer(assertion.get('signature'));
      if (authData.length < 37) {
        return this.invalid('ASSERTION_AUTHENTICATOR_DATA_INVALID');
      }

      const rpIdHash = authData.subarray(0, 32);
      const counter = authData.readUInt32BE(33);
      if (
        !rpIdHash.equals(this.sha256(Buffer.from(appId, 'utf8'))) ||
        counter <= storedCounter
      ) {
        return this.invalid('ASSERTION_COUNTER_OR_APP_ID_INVALID');
      }

      const clientDataHash = this.sha256(Buffer.from(nonce, 'utf8'));
      const signedData = Buffer.concat([authData, clientDataHash]);
      if (
        !verifySignature(
          'sha256',
          signedData,
          createPublicKey(publicKeyPem),
          signature,
        )
      ) {
        return this.invalid('ASSERTION_SIGNATURE_INVALID');
      }

      return {
        isValid: true,
        verdict: 'APP_ATTEST_VERIFIED',
        reasons: [],
        keyId,
        counter,
      };
    } catch {
      return this.invalid('ASSERTION_INVALID');
    }
  }

  private verifyCertificateChain(
    chain: X509Certificate[],
    root: X509Certificate,
  ): boolean {
    const now = Date.now();
    const trustedChain = [...chain];
    if (trustedChain[trustedChain.length - 1].fingerprint256 === root.fingerprint256) {
      trustedChain.pop();
    }
    if (trustedChain.length === 0) return false;

    for (let index = 0; index < trustedChain.length; index += 1) {
      const certificate = trustedChain[index];
      const issuer = trustedChain[index + 1] ?? root;
      if (
        Date.parse(certificate.validFrom) > now ||
        Date.parse(certificate.validTo) < now ||
        !certificate.checkIssued(issuer) ||
        !certificate.verify(issuer.publicKey)
      ) {
        return false;
      }
    }

    return (
      Date.parse(root.validFrom) <= now &&
      Date.parse(root.validTo) >= now &&
      root.checkIssued(root) &&
      root.verify(root.publicKey)
    );
  }

  private parseAttestationAuthData(authData: Buffer): {
    rpIdHash: Buffer;
    counter: number;
    aaguid: Buffer;
    credentialId: Buffer;
    coseKey: Map<CborValue, CborValue>;
  } {
    if (authData.length < 55) {
      throw new Error('Attestation authenticator data is too short');
    }
    const rpIdHash = authData.subarray(0, 32);
    const counter = authData.readUInt32BE(33);
    const aaguid = authData.subarray(37, 53);
    const credentialIdLength = authData.readUInt16BE(53);
    const credentialIdEnd = 55 + credentialIdLength;
    if (credentialIdLength === 0 || credentialIdEnd >= authData.length) {
      throw new Error('Attestation credential id is invalid');
    }
    const credentialId = authData.subarray(55, credentialIdEnd);
    const cose = this.decode(authData.subarray(credentialIdEnd));
    return {
      rpIdHash,
      counter,
      aaguid,
      credentialId,
      coseKey: this.map(cose.value),
    };
  }

  private cosePublicKey(coseKey: Map<CborValue, CborValue>) {
    if (
      coseKey.get(1) !== 2 ||
      coseKey.get(3) !== -7 ||
      coseKey.get(-1) !== 1
    ) {
      throw new Error('Unsupported App Attest COSE key');
    }
    const x = this.buffer(coseKey.get(-2));
    const y = this.buffer(coseKey.get(-3));
    if (x.length !== 32 || y.length !== 32) {
      throw new Error('Invalid P-256 COSE key');
    }
    return createPublicKey({
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: x.toString('base64url'),
        y: y.toString('base64url'),
      },
      format: 'jwk',
    });
  }

  private getAttestationNonce(certificate: Buffer): Buffer {
    const outer = this.readDer(certificate, 0);
    const certificateFields = this.derChildren(outer);
    const tbsCertificate = certificateFields[0];
    const tbsFields = this.derChildren(tbsCertificate);
    const extensions = tbsFields.find((field) => field.tag === 0xa3);
    if (!extensions) throw new Error('Certificate extensions are missing');

    const extensionSequence = this.derChildren(extensions)[0];
    for (const extension of this.derChildren(extensionSequence)) {
      const fields = this.derChildren(extension);
      if (!fields[0].content.equals(APPLE_ATTEST_NONCE_OID)) continue;
      const extensionValue = fields[fields.length - 1];
      if (extensionValue.tag !== 0x04) {
        throw new Error('App Attest nonce extension is invalid');
      }
      const nonceSequence = this.readDer(extensionValue.content, 0);
      const taggedNonce = this.derChildren(nonceSequence).find(
        (field) => field.tag === 0xa1,
      );
      if (!taggedNonce) throw new Error('App Attest nonce is missing');
      const nonceOctet = this.derChildren(taggedNonce)[0];
      if (nonceOctet.tag !== 0x04) {
        throw new Error('App Attest nonce value is invalid');
      }
      return nonceOctet.content;
    }
    throw new Error('App Attest nonce extension is missing');
  }

  private derChildren(parent: DerElement): DerElement[] {
    const children: DerElement[] = [];
    let offset = 0;
    while (offset < parent.content.length) {
      const child = this.readDer(parent.content, offset);
      children.push(child);
      offset = child.end;
    }
    if (offset !== parent.content.length) {
      throw new Error('Malformed DER sequence');
    }
    return children;
  }

  private readDer(source: Buffer, offset: number): DerElement {
    const tag = source[offset];
    const firstLength = source[offset + 1];
    if (tag === undefined || firstLength === undefined) {
      throw new Error('Truncated DER value');
    }
    let length = firstLength;
    let headerLength = 2;
    if (firstLength & 0x80) {
      const lengthBytes = firstLength & 0x7f;
      if (lengthBytes === 0 || lengthBytes > 4) {
        throw new Error('Unsupported DER length');
      }
      length = 0;
      for (let index = 0; index < lengthBytes; index += 1) {
        length = (length << 8) | source[offset + 2 + index];
      }
      headerLength += lengthBytes;
    }
    const end = offset + headerLength + length;
    if (end > source.length) throw new Error('Truncated DER content');
    return {
      tag,
      content: source.subarray(offset + headerLength, end),
      end,
    };
  }

  private decode(source: Buffer): CborResult {
    const decodeAt = (offset: number): CborResult => {
      const initial = source[offset];
      if (initial === undefined) throw new Error('Truncated CBOR value');
      const major = initial >> 5;
      const additional = initial & 31;
      let cursor = offset + 1;
      let length: number;
      if (additional < 24) {
        length = additional;
      } else if (additional === 24) {
        length = source.readUInt8(cursor);
        cursor += 1;
      } else if (additional === 25) {
        length = source.readUInt16BE(cursor);
        cursor += 2;
      } else if (additional === 26) {
        length = source.readUInt32BE(cursor);
        cursor += 4;
      } else {
        throw new Error('Unsupported or indefinite CBOR value');
      }

      if (major === 0) return { value: length, bytesRead: cursor - offset };
      if (major === 1) {
        return { value: -1 - length, bytesRead: cursor - offset };
      }
      if (major === 2 || major === 3) {
        const end = cursor + length;
        if (end > source.length) throw new Error('Truncated CBOR string');
        const bytes = source.subarray(cursor, end);
        return {
          value: major === 2 ? bytes : bytes.toString('utf8'),
          bytesRead: end - offset,
        };
      }
      if (major === 4) {
        const values: CborValue[] = [];
        for (let index = 0; index < length; index += 1) {
          const item = decodeAt(cursor);
          values.push(item.value);
          cursor += item.bytesRead;
        }
        return { value: values, bytesRead: cursor - offset };
      }
      if (major === 5) {
        const values = new Map<CborValue, CborValue>();
        for (let index = 0; index < length; index += 1) {
          const key = decodeAt(cursor);
          cursor += key.bytesRead;
          const value = decodeAt(cursor);
          cursor += value.bytesRead;
          values.set(key.value, value.value);
        }
        return { value: values, bytesRead: cursor - offset };
      }
      if (major === 7) {
        if (additional === 20) return { value: false, bytesRead: 1 };
        if (additional === 21) return { value: true, bytesRead: 1 };
        if (additional === 22) return { value: null, bytesRead: 1 };
      }
      throw new Error('Unsupported CBOR type');
    };

    return decodeAt(0);
  }

  private map(value: CborValue | undefined): Map<CborValue, CborValue> {
    if (!(value instanceof Map)) throw new Error('Expected a CBOR map');
    return value;
  }

  private buffer(value: CborValue | undefined): Buffer {
    if (!Buffer.isBuffer(value)) throw new Error('Expected a CBOR byte string');
    return value;
  }

  private decodeBase64(value: string): Buffer {
    const decoded = Buffer.from(value, 'base64url');
    if (!decoded.length || decoded.toString('base64url') !== value.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')) {
      throw new Error('Invalid base64url value');
    }
    return decoded;
  }

  private sha256(value: Buffer): Buffer {
    return createHash('sha256').update(value).digest();
  }

  private invalid(verdict: string): AppleAppAttestResult {
    return { isValid: false, verdict, reasons: [verdict] };
  }
}
