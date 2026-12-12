import crypto from "crypto"
import { sendEmail } from "@/lib/email"
import { getAppOrigin } from "@/lib/domains"

const NAVY = "#0B1E36"
const AMBER = "#D97706"
const CANVAS = "#F7F4EE"

function escapeHtml(s: string) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/** Readable temporary password for partner welcome emails.
 * Alphanumeric only (no ambiguous 0/O/1/l/I, no symbols) so copy-paste from email works reliably.
 */
export function generatePartnerTempPassword(length = 12): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
  const bytes = crypto.randomBytes(length)
  let out = ""
  for (let i = 0; i < length; i++) out += alphabet[bytes[i] % alphabet.length]
  return out
}

/** Strip whitespace / zero-width / NBSP that email clients often add when copying. */
export function sanitizePartnerPasswordInput(raw: string): string {
  return String(raw || "")
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, "")
    .trim()
}

export async function sendPartnerWelcomeEmail(opts: {
  to: string
  firstName?: string | null
  type: "MARKETER" | "INVESTOR"
  temporaryPassword: string
  referralCode?: string | null
  commissionPercent?: number | null
}) {
  const app = getAppOrigin().replace(/\/+$/, "")
  const loginUrl = `${app}/partner/login`
  const name = escapeHtml((opts.firstName || "").trim() || "there")
  const role = opts.type === "INVESTOR" ? "Investor" : "Marketer"
  const roleLower = role.toLowerCase()
  const password = escapeHtml(opts.temporaryPassword)
  const email = escapeHtml(opts.to)

  const referralBlock =
    opts.type === "MARKETER" && opts.referralCode
      ? `
      <tr>
        <td style="padding:14px 0 0;">
          <div style="background:#FFF8EB;border:1px solid #F3E0B5;border-radius:14px;padding:14px 16px;">
            <div style="font-size:11px;font-weight:800;letter-spacing:0.12em;text-transform:uppercase;color:${AMBER};">Your referral code</div>
            <div style="margin-top:6px;font-size:20px;font-weight:800;letter-spacing:0.04em;color:${NAVY};">${escapeHtml(opts.referralCode)}</div>
            <div style="margin-top:6px;font-size:13px;color:#4A5D73;line-height:1.45;">
              Share: <a href="${app}/account/login?ref=${encodeURIComponent(opts.referralCode)}" style="color:${NAVY};font-weight:700;">${app}/account/login?ref=${escapeHtml(opts.referralCode)}</a>
              ${
                opts.commissionPercent != null
                  ? `<br/>Commission: <strong>${Number(opts.commissionPercent)}%</strong> of collected subscription revenue.`
                  : ""
              }
            </div>
          </div>
        </td>
      </tr>`
      : ""

  const html = `
<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:${CANVAS};font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CANVAS};padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:560px;background:#fff;border:1px solid #E6E0D6;border-radius:22px;overflow:hidden;box-shadow:0 18px 40px rgba(11,30,54,0.08);">
          <tr>
            <td style="background:linear-gradient(145deg,${NAVY},#132A45);padding:26px 24px;color:#fff;">
              <div style="font-size:11px;font-weight:800;letter-spacing:0.16em;color:${AMBER};">TIDYFLOW PARTNERS</div>
              <div style="margin-top:10px;font-size:26px;font-weight:800;letter-spacing:-0.03em;line-height:1.15;">Welcome aboard, ${name}</div>
              <div style="margin-top:8px;font-size:14px;line-height:1.5;color:rgba(255,255,255,0.78);">
                Your ${roleLower} portal account is ready. Sign in with the details below and change your password after first login if you prefer.
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:22px 24px 8px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F2;border:1px solid #E6E0D6;border-radius:16px;">
                <tr>
                  <td style="padding:16px 18px;">
                    <div style="font-size:11px;font-weight:800;letter-spacing:0.1em;text-transform:uppercase;color:#4A5D73;">Sign-in details</div>
                    <div style="margin-top:12px;font-size:13px;color:#4A5D73;">Email</div>
                    <div style="font-size:15px;font-weight:800;color:${NAVY};">${email}</div>
                    <div style="margin-top:12px;font-size:13px;color:#4A5D73;">Temporary password</div>
                    <div style="margin-top:4px;display:inline-block;font-size:18px;font-weight:800;letter-spacing:0.08em;color:${NAVY};font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#fff;border:1px solid #E6E0D6;border-radius:10px;padding:8px 12px;-webkit-user-select:all;user-select:all;">${password}</div>
                    <div style="margin-top:6px;font-size:11px;color:#8A9BB0;">Tip: triple-click to select, then copy. No symbols — letters &amp; numbers only.</div>
                    <div style="margin-top:12px;font-size:13px;color:#4A5D73;">Role</div>
                    <div style="font-size:15px;font-weight:800;color:${NAVY};">${role}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          ${referralBlock}
          <tr>
            <td style="padding:18px 24px 26px;">
              <a href="${loginUrl}" style="display:inline-block;background:linear-gradient(90deg,#F59E0B,${AMBER});color:${NAVY};text-decoration:none;font-weight:800;font-size:14px;padding:13px 18px;border-radius:14px;box-shadow:0 10px 24px rgba(217,119,6,0.25);">
                Open partner portal
              </a>
              <p style="margin:14px 0 0;font-size:12px;line-height:1.45;color:#8A9BB0;">
                Portal: <a href="${loginUrl}" style="color:${NAVY};font-weight:700;">${loginUrl}</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  return sendEmail({
    to: opts.to,
    subject: `Your TidyFlow ${roleLower} portal access`,
    html,
  })
}
