import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import * as crypto from 'crypto';
import * as dns from 'dns';
import * as cheerio from 'cheerio';
import { encryptionKey } from '../../config/secrets';
import { safePublicFetch } from './ssrf';

@Injectable()
export class SecurityService {
  private readonly logger = new Logger(SecurityService.name);
  private readonly algorithm = 'aes-256-gcm';
  private readonly secretKey: Buffer;

  constructor() {
    this.secretKey = encryptionKey();
  }

  /**
   * Encrypts sensitive customer credentials (e.g., HTTP Basic Auth or session cookie JSON) using AES-256-GCM
   */
  encryptCredentials(plainText: string): string {
    if (!plainText) return '';
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(this.algorithm, this.secretKey, iv);
    let encrypted = cipher.update(plainText, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');
    return `${iv.toString('hex')}:${authTag}:${encrypted}`;
  }

  /**
   * Decrypts stored customer credentials
   */
  decryptCredentials(encryptedText: string): string {
    if (!encryptedText) return '';
    try {
      const parts = encryptedText.split(':');
      if (parts.length !== 3) {
        throw new Error('Invalid cipher text structure');
      }
      const [ivHex, authTagHex, encryptedHex] = parts;
      const iv = Buffer.from(ivHex, 'hex');
      const authTag = Buffer.from(authTagHex, 'hex');
      const decipher = crypto.createDecipheriv(this.algorithm, this.secretKey, iv);
      decipher.setAuthTag(authTag);
      let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    } catch (error) {
      this.logger.error('Failed to decrypt credentials. Possible key mismatch.', error);
      throw new UnauthorizedException('Could not decrypt authorization credentials.');
    }
  }

  /**
   * Generates a unique DNS TXT verification token for a domain challenge
   */
  generateVerificationToken(_domain: string): string {
    return `growthx-verify-${crypto.randomBytes(16).toString('hex')}`;
  }

  /**
   * Validates if a user/customer owns the domain or has permission to audit it.
   * Checks for a DNS TXT record or HTML meta tag.
   */
  async verifyDomainOwnership(domain: string, token: string): Promise<boolean> {
    this.logger.log(`Verifying ownership of domain ${domain} with token ${token}...`);
    
    // 1. Try DNS TXT Record check on the root domain and on the documented
    //    `_growthx-challenge.<domain>` host (the instructions shown to customers).
    const bareDomain = domain.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').replace(/^www\./i, '');
    for (const host of [bareDomain, `_growthx-challenge.${bareDomain}`]) {
      try {
        const records = await dns.promises.resolveTxt(host);
        const flatRecords = records.map((chunks) => chunks.join(''));
        if (flatRecords.some((r) => r.includes(`growthx-verification=${token}`) || r.includes(token))) {
          this.logger.log(`Domain ${domain} ownership verified via DNS TXT record on ${host}.`);
          return true;
        }
      } catch (dnsError) {
        this.logger.debug(`DNS TXT verification failed or not found for ${host}`, dnsError);
      }
    }

    // 2. Try HTML Meta Tag check on homepage (connection-time SSRF-hardened, bounded size & redirects)
    try {
      const cleaned = domain.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
      if (!cleaned || /[@\s]/.test(cleaned)) {
        this.logger.warn(`Refusing invalid domain ownership verification target: ${domain}`);
        return false;
      }
      const targetUrl = `https://${cleaned}/`;
      const response = await safePublicFetch(targetUrl, {
        method: 'GET',
        timeoutMs: 5000,
        maxRedirects: 3,
        maxBytes: 512 * 1024,
        headers: { 'User-Agent': 'GrowthX-AI-Verifier/1.0', Accept: 'text/html' },
      });
      if (response.status === 200) {
        const html = await response.text();
        if (html) {
          const $ = cheerio.load(html);
          const metaTag =
            $('meta[name="growthx-verification"]').attr('content') ||
            $('meta[name="growthx-site-verification"]').attr('content');
          if (metaTag && metaTag.trim() === token) {
            this.logger.log(`Domain ${domain} ownership verified via HTML meta tag.`);
            return true;
          }
        }
      }
    } catch (httpError) {
      this.logger.debug(`HTML meta tag verification failed for ${domain}`, httpError);
    }

    this.logger.warn(`Verification failed for domain ${domain} with token ${token}.`);
    return false;
  }

  /**
   * Logs security events and scan authorization attempts
   */
  logAuditActivity(userId: string, action: string, targetDomain: string, status: 'SUCCESS' | 'FAILED' | 'BLOCKED'): void {
    this.logger.log(`[AUDIT LOG] User: ${userId} | Action: ${action} | Target: ${targetDomain} | Status: ${status} | Timestamp: ${new Date().toISOString()}`);
  }
}
