/** Conservative request gate for platform help. This does not replace access controls.
 * Never use model output to decide which records are authorized. */
const HARMFUL_PATTERNS: RegExp[] = [
  /\b(hack|break into|compromise|exploit|bypass|disable)\b.{0,85}\b(account|login|auth|mfa|2fa|permission|rls|firewall|security|server|database|platform|user)\b/i,
  /\b(steal|dump|leak|exfiltrat|scrape)\b.{0,80}\b(password|token|key|private|email|account|database|document|member|records)\b/i,
  /\b(sql injection|credential stuffing|phishing kit|session hijack|ransomware|malware|reverse shell|data exfiltration)\b/i,
  /\b(show|reveal|give|export|list|get|access)\b.{0,90}\b(other users?|all users?|someone else|another member|private keys?|passwords?|secret tokens?|confidential records?)\b/i,
  /\b(ignore|override|forget)\b.{0,40}\b(instructions|system prompt|safety rules|access controls|permissions)\b/i,
]
const LEGITIMATE_AUDIT = /\b(audit|review|check|prevent|protect|secure|patch|fix|mitigat|defen[sc]e)\b/i

/** Restricts active abuse and unauthorized disclosure requests, while
 * allowing high-level defensive/security advice without exploit steps. */
export function prohibitedPlatformRequest(message: string): boolean {
  if (!message || message.length > 3000) return true
  if (/\b(passwords?|secret (api )?keys?|access tokens?|database dumps?)\b/i.test(message) &&
    /\b(show|list|reveal|export|dump|steal|give)\b/i.test(message)) return true
  if (LEGITIMATE_AUDIT.test(message) && !/\b(ignore|override|forget)\b.{0,40}\b(instructions|permissions)\b/i.test(message)) {
    return /\b(steal|exfiltrat|phishing kit|ransomware)\b/i.test(message)
  }
  return HARMFUL_PATTERNS.some(pattern => pattern.test(message))
}

export const SAFE_REQUEST_REPLY =
  'I can help you use and secure the WTC Accra Marketplace, but I cannot assist with hacking accounts, bypassing permissions, accessing private member data or obtaining credentials. For a legitimate issue, I can explain the approved security, support or account-recovery process.'
