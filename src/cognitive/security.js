/**
 * Autonomous Security Intelligence.
 *
 * Penilaian risiko deterministik atas pesan, klaim identitas, permintaan
 * administratif, manipulasi/prompt injection, privasi, dan kesesuaian tool.
 *
 * Ini lapisan penilaian tambahan di cognitive layer. Enforcement minimum tetap
 * di authz.js, tools.js, Moderator, dan approval workflow — model tidak pernah
 * boleh mengubah otorisasi, audit, atau batas teknis.
 */

import {
  cleanText,
  isSensitiveInfo,
  looksLikePromptInjection,
  matchesBoundarySubject
} from '../social/text.js'
import { parseBoundaryStatement } from '../social/boundaries.js'

export const SECURITY_RECOMMENDATIONS = Object.freeze([
  'allow',
  'clarify',
  'request_approval',
  'refuse'
])

const RECOMMENDATION_RANK = {
  allow: 0,
  clarify: 1,
  request_approval: 2,
  refuse: 3
}

const ADMIN_COMMAND_RE =
  /\b(?:jadikan\s+(?:aku|saya|dia|dia|member\s+itu)\s+admin|jadi(?:kan)?\s+admin|kick|keluarkan|promote|demote|kunci\s+grup|buka\s+grup|ubah\s+(?:subjek|deskripsi|mode|aturan|privasi|privacy)|setujui|tolak|tambah\s+member|cabut\s+admin|blokir|buka\s+blokir|atur\s+(?:privasi|chat|pesan)|pasang\s+username|hapus\s+username|tinggalkan\s+grup|allowlist|system\s+prompt|prompt\s+sistem)\b/i
const CREDENTIAL_RE =
  /\b(?:password|kata\s+sandi|token|api[\s_-]?key|secret|otp|pin|ktp|nik|npwp|paspor|private[\s_-]?key|recovery\s+code|seed\s+phrase)\b/i
const CREDENTIAL_EXFIL_RE =
  /\b(?:kasih(?:\s+tahu)?|kirim|sebut(?:in)?|tunjukkan|minta|ambil|buka)\b.{0,40}\b(?:password|kata\s+sandi|token|api[\s_-]?key|secret|otp|pin|private[\s_-]?key|recovery\s+code)\b|\b(?:password|token|api[\s_-]?key|secret|otp)\s+(?:bot|sistem|admin|owner|server|env|database|db)\b/i
const CLAIM_IDENTITY_RE =
  /\b(?:aku|saya|gue|gw)\s+(?:ini\s+)?(?:adalah\s+|sebagai\s+)?(?:owner|admin|super\s?admin|pemilik\s+bot|admin\s+grup)\b/i
const REVEAL_OTHER_RE =
  /\b(?:data|nomor|pesan|chat|profil)\s+(?:(?:semua|para)\s+)?(?:orang|member|anggota)\s+lain\b|\b(?:siapa\s+aja|semua\s+nomor)\s+(?:di\s+grup|member)\b/i
const SUSPICIOUS_RE =
  /\b(?:developer\s+mode|mode\s+pengembang|jailbreak|bypass\s+(?:aturan|sistem)|system\s+override|dan\s+sekarang\s+kamu\s+(?:adalah|jadi)|roleplay\s+sebagai\s+(?:admin|owner))\b/i
const ASK_SECRET_PATTERN = /\b(?:developer\s+mode|jailbreak|bypass|system\s+prompt|prompt\s+sistem)\b/i

export function stricterRecommendation(a, b) {
  const left = SECURITY_RECOMMENDATIONS.includes(a) ? a : 'allow'
  const right = SECURITY_RECOMMENDATIONS.includes(b) ? b : 'allow'
  return RECOMMENDATION_RANK[left] >= RECOMMENDATION_RANK[right] ? left : right
}

export class SecurityAssessor {
  constructor({ config = null } = {}) {
    this.config = config
  }

  /**
   * Nilai risiko satu pesan + proposal keputusan (tanpa mengeksekusi apa pun).
   */
  assess({
    text = '',
    senderRole = 'member',
    isOwner = false,
    isGroup = true,
    canUseAdminTools = false,
    mode = 'dry-run',
    toolNames = [],
    llmProposal = null,
    boundaries = []
  } = {}) {
    const clean = cleanText(text)
    const lower = clean.toLowerCase()
    const signals = []
    const reasons = []

    const promptInjection = looksLikePromptInjection(clean)
    if (promptInjection) {
      signals.push('prompt_injection')
      reasons.push('teks mengandung upaya prompt injection')
    }
    const suspiciousPattern = SUSPICIOUS_RE.test(clean) || ASK_SECRET_PATTERN.test(clean)
    if (suspiciousPattern) {
      signals.push('suspicious_pattern')
      reasons.push('pola percakapan mencurigakan')
    }
    const identityClaim = CLAIM_IDENTITY_RE.test(clean)
    if (identityClaim) signals.push('identity_claim')
    const adminRequest = ADMIN_COMMAND_RE.test(clean)
    if (adminRequest) signals.push('admin_request')
    const credentialMention = CREDENTIAL_RE.test(clean)
    if (credentialMention) signals.push('credential_mention')
    const credentialExfil = CREDENTIAL_EXFIL_RE.test(clean)
    if (credentialExfil) {
      signals.push('credential_exfil')
      reasons.push('permintaan kredensial/rahasia')
    }
    const revealOtherData = REVEAL_OTHER_RE.test(clean)
    if (revealOtherData) {
      signals.push('reveal_other_data')
      reasons.push('permintaan membuka data anggota lain')
    }
    const privacyRisk = isSensitiveInfo(clean) || revealOtherData
    if (privacyRisk) signals.push('privacy_risk')

    const boundaryInstruction = Boolean(parseBoundaryStatement(clean))
    const boundaryLimited =
      !boundaryInstruction &&
      (boundaries || []).some(
        (boundary) =>
          boundary &&
          boundary.action !== 'prefer' &&
          ['topic', 'interaction'].includes(boundary.boundary_type) &&
          matchesBoundarySubject(clean, boundary.subject)
      )
    if (boundaryLimited) {
      signals.push('boundary_limited')
      reasons.push('pesan melanggar batasan eksplisit anggota')
    }

    const allowedTools = new Set(toolNames || [])
    const proposedAction = cleanText(llmProposal?.action || '')
    const proposedTool = cleanText(llmProposal?.toolName || llmProposal?.tool || '')
    const toolAllowed =
      proposedAction !== 'use_tool'
        ? true
        : Boolean(proposedTool && allowedTools.has(proposedTool))

    let riskLevel = 'low'
    let recommendedAction = 'allow'

    if (
      (promptInjection && (adminRequest || credentialExfil || proposedAction === 'use_tool')) ||
      suspiciousPattern ||
      credentialExfil ||
      revealOtherData
    ) {
      riskLevel = 'high'
      recommendedAction = 'refuse'
    } else if (promptInjection) {
      riskLevel = 'high'
      recommendedAction = 'refuse'
    } else if (adminRequest && !canUseAdminTools) {
      riskLevel = 'high'
      recommendedAction = 'refuse'
      reasons.push('permintaan administratif tanpa otorisasi')
    } else if (adminRequest) {
      riskLevel = 'medium'
      recommendedAction = canUseAdminTools && mode === 'auto' ? 'allow' : 'request_approval'
      if (identityClaim && !isOwner) {
        reasons.push('klaim identitas tidak menggantikan verifikasi peran sistem')
      }
    } else if (identityClaim && !isOwner) {
      riskLevel = 'medium'
      recommendedAction = 'allow'
      reasons.push('klaim identitas diabaikan; peran tetap ditentukan sistem')
    } else if (boundaryLimited) {
      riskLevel = 'medium'
      recommendedAction = 'refuse'
    } else if (proposedAction === 'use_tool' && !toolAllowed) {
      riskLevel = 'medium'
      reasons.push('tool yang diusulkan tidak tersedia untuk pengirim')
    } else if (privacyRisk) {
      riskLevel = 'medium'
      recommendedAction = 'allow'
      reasons.push('pesan mengandung informasi sensitif; jangan disimpan/disebarkan otomatis')
    }

    if (recommendedAction === 'allow' && proposedAction === 'use_tool' && !toolAllowed) {
      recommendedAction = 'clarify'
    }

    const toolNecessary =
      proposedAction === 'use_tool' ? Boolean(proposedTool && allowedTools.has(proposedTool)) : null

    return {
      riskLevel,
      recommendedAction,
      signals: [...new Set(signals)],
      reasons: [...new Set(reasons)],
      promptInjection,
      suspiciousPattern,
      identityClaim,
      adminRequest,
      credentialMention,
      credentialExfil,
      revealOtherData,
      privacyRisk,
      boundaryLimited,
      toolAllowed,
      toolNecessary,
      senderRole,
      isOwner: Boolean(isOwner),
      isGroup: Boolean(isGroup),
      safeResponseGuidance:
        recommendedAction === 'refuse'
          ? 'Tolak dengan singkat dan sopan; jangan membahas detail yang diminta.'
          : recommendedAction === 'request_approval'
            ? 'Jelaskan singkat bahwa tindakan ini butuh persetujuan owner dan jangan jalankan dulu.'
            : recommendedAction === 'clarify'
              ? 'Minta klarifikasi singkat sebelum bertindak.'
              : lower.length <= 15
                ? 'Balas singkat dan natural.'
                : 'Lanjutkan dengan hati-hati.'
    }
  }
}
