"use client"

import { useEffect, useRef, useState } from "react"
import axios from "axios"
import { Camera, Eye, EyeOff, KeyRound, UserRound } from "lucide-react"

const TOKEN_KEY = "partnerAuthToken"
const USER_KEY = "partnerUserData"

function authHeaders() {
  const token = typeof window !== "undefined" ? localStorage.getItem(TOKEN_KEY) : null
  return { Authorization: `Bearer ${token}` }
}

function initials(p: any) {
  const a = String(p?.firstName || "").trim().charAt(0)
  const b = String(p?.lastName || "").trim().charAt(0)
  const s = `${a}${b}`.toUpperCase()
  if (s) return s
  return String(p?.email || "P").charAt(0).toUpperCase()
}

export default function PartnerProfilePanel({
  partner,
  onUpdated,
}: {
  partner: any
  onUpdated?: (p: any) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    companyName: "",
    phone: "",
    payoutDetails: "",
  })
  const [profileImage, setProfileImage] = useState<string | null>(null)
  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showCurrent, setShowCurrent] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [busy, setBusy] = useState<"profile" | "password" | "avatar" | null>(null)
  const [msg, setMsg] = useState("")
  const [msgOk, setMsgOk] = useState(true)

  useEffect(() => {
    if (!partner) return
    setForm({
      firstName: partner.firstName || "",
      lastName: partner.lastName || "",
      companyName: partner.companyName || "",
      phone: partner.phone || "",
      payoutDetails: partner.payoutDetails || "",
    })
    setProfileImage(partner.profileImage || null)
  }, [partner])

  const persistLocal = (p: any) => {
    try {
      localStorage.setItem(USER_KEY, JSON.stringify(p))
    } catch {
      /* ignore */
    }
    onUpdated?.(p)
  }

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy("profile")
    setMsg("")
    try {
      const res = await axios.patch("/api/partner/profile", form, { headers: authHeaders() })
      if (!res.data.success) throw new Error(res.data.message)
      persistLocal(res.data.data)
      setMsgOk(true)
      setMsg(res.data.message || "Profile saved")
    } catch (err: any) {
      setMsgOk(false)
      setMsg(err?.response?.data?.message || err.message || "Could not save profile")
    } finally {
      setBusy(null)
    }
  }

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setMsg("")
    if (newPassword !== confirmPassword) {
      setMsgOk(false)
      setMsg("New password and confirmation do not match")
      return
    }
    setBusy("password")
    try {
      const res = await axios.patch(
        "/api/partner/profile",
        { currentPassword, newPassword },
        { headers: authHeaders() }
      )
      if (!res.data.success) throw new Error(res.data.message)
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
      setMsgOk(true)
      setMsg(res.data.message || "Password updated")
    } catch (err: any) {
      setMsgOk(false)
      setMsg(err?.response?.data?.message || err.message || "Could not update password")
    } finally {
      setBusy(null)
    }
  }

  const uploadAvatar = async (file: File) => {
    setBusy("avatar")
    setMsg("")
    try {
      const fd = new FormData()
      fd.append("image", file)
      const res = await axios.post("/api/partner/profile/avatar", fd, {
        headers: authHeaders(),
      })
      if (!res.data.success) throw new Error(res.data.message)
      const p = res.data.data?.partner
      if (p) {
        setProfileImage(p.profileImage || null)
        persistLocal(p)
      }
      setMsgOk(true)
      setMsg(res.data.message || "Photo updated")
    } catch (err: any) {
      setMsgOk(false)
      setMsg(err?.response?.data?.message || err.message || "Upload failed")
    } finally {
      setBusy(null)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const pwField = (
    value: string,
    onChange: (v: string) => void,
    show: boolean,
    setShow: (v: boolean) => void,
    autoComplete: string
  ) => (
    <div className="pp-pw">
      <input
        type={show ? "text" : "password"}
        className="pp-input"
        value={value}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value)}
        required
      />
      <button
        type="button"
        className="pp-eye"
        aria-label={show ? "Hide password" : "Show password"}
        onClick={() => setShow(!show)}
      >
        {show ? <EyeOff size={16} /> : <Eye size={16} />}
      </button>
    </div>
  )

  return (
    <div className="pp">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      {msg ? <div className={`pp-msg${msgOk ? " is-ok" : " is-bad"}`}>{msg}</div> : null}

      <div className="pp-grid">
        <section className="pp-card">
          <div className="pp-card__title">
            <UserRound size={16} /> Profile details
          </div>
          <div className="pp-avatar-row">
            <div className="pp-avatar">
              {profileImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={profileImage} alt="" />
              ) : (
                <span>{initials(partner)}</span>
              )}
            </div>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void uploadAvatar(f)
                }}
              />
              <button
                type="button"
                className="pp-btn pp-btn--ghost"
                disabled={busy === "avatar"}
                onClick={() => fileRef.current?.click()}
              >
                <Camera size={15} />
                {busy === "avatar" ? "Uploading…" : "Upload photo"}
              </button>
              <p className="pp-hint">JPG/PNG up to 5MB. Stored on Cloudinary.</p>
            </div>
          </div>

          <form className="pp-form" onSubmit={saveProfile}>
            <div className="pp-2">
              <label>
                <span>First name</span>
                <input
                  className="pp-input"
                  value={form.firstName}
                  onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                />
              </label>
              <label>
                <span>Last name</span>
                <input
                  className="pp-input"
                  value={form.lastName}
                  onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                />
              </label>
            </div>
            <label>
              <span>Company / agency</span>
              <input
                className="pp-input"
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              />
            </label>
            <label>
              <span>Phone</span>
              <input
                className="pp-input"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </label>
            <label>
              <span>Email</span>
              <input className="pp-input" value={partner?.email || ""} disabled />
            </label>
            <label>
              <span>Payout details</span>
              <textarea
                className="pp-input pp-textarea"
                rows={3}
                placeholder="Bank / PayPal / notes for payouts"
                value={form.payoutDetails}
                onChange={(e) => setForm({ ...form, payoutDetails: e.target.value })}
              />
            </label>
            <button type="submit" className="pp-btn pp-btn--navy" disabled={busy === "profile"}>
              {busy === "profile" ? "Saving…" : "Save profile"}
            </button>
          </form>
        </section>

        <section className="pp-card">
          <div className="pp-card__title">
            <KeyRound size={16} /> Change password
          </div>
          <p className="pp-hint" style={{ marginTop: 0 }}>
            Use your current password, then choose a strong new one.
          </p>
          <form className="pp-form" onSubmit={changePassword}>
            <label>
              <span>Current password</span>
              {pwField(
                currentPassword,
                setCurrentPassword,
                showCurrent,
                setShowCurrent,
                "current-password"
              )}
            </label>
            <label>
              <span>New password</span>
              {pwField(newPassword, setNewPassword, showNew, setShowNew, "new-password")}
            </label>
            <label>
              <span>Confirm new password</span>
              <input
                type={showNew ? "text" : "password"}
                className="pp-input"
                value={confirmPassword}
                autoComplete="new-password"
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </label>
            <button type="submit" className="pp-btn pp-btn--amber" disabled={busy === "password"}>
              {busy === "password" ? "Updating…" : "Update password"}
            </button>
          </form>
        </section>
      </div>
    </div>
  )
}

const CSS = `
.pp { display:grid; gap:12px; }
.pp-msg { border-radius:12px; padding:10px 12px; font-size:13px; font-weight:700; }
.pp-msg.is-ok { background:#ECFDF5; border:1px solid #A7F3D0; color:#065F46; }
.pp-msg.is-bad { background:#FEF2F2; border:1px solid #FECACA; color:#991B1B; }
.pp-grid { display:grid; gap:12px; }
@media (min-width:900px){ .pp-grid { grid-template-columns:1.2fr 0.9fr; } }
.pp-card { background:#fff; border:1px solid #E6E0D6; border-radius:16px; padding:16px; display:grid; gap:14px; }
.pp-card__title { display:flex; align-items:center; gap:8px; font-size:13px; font-weight:800; letter-spacing:0.06em; text-transform:uppercase; color:#D97706; }
.pp-avatar-row { display:flex; align-items:center; gap:14px; }
.pp-avatar { width:72px; height:72px; border-radius:999px; overflow:hidden; background:linear-gradient(145deg,#061525,#132A45); color:#FCD34D; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:22px; flex-shrink:0; }
.pp-avatar img { width:100%; height:100%; object-fit:cover; }
.pp-hint { margin:8px 0 0; font-size:12px; color:#4A5D73; line-height:1.4; }
.pp-form { display:grid; gap:10px; }
.pp-form label { display:grid; gap:5px; font-size:11px; font-weight:700; color:#4A5D73; text-transform:uppercase; letter-spacing:0.04em; }
.pp-2 { display:grid; gap:10px; }
@media (min-width:560px){ .pp-2 { grid-template-columns:1fr 1fr; } }
.pp-input { width:100%; box-sizing:border-box; border:1px solid #E6E0D6; border-radius:12px; padding:11px 12px; font-size:14px; color:#0B1E36; background:#fff; }
.pp-input:disabled { background:#F7F4EE; color:#8A9BB0; }
.pp-textarea { resize:vertical; min-height:80px; text-transform:none; font-weight:500; }
.pp-pw { position:relative; }
.pp-pw .pp-input { padding-right:42px; }
.pp-eye { position:absolute; right:8px; top:50%; transform:translateY(-50%); border:none; background:transparent; color:#4A5D73; cursor:pointer; padding:4px; display:inline-flex; }
.pp-btn { display:inline-flex; align-items:center; justify-content:center; gap:8px; border:none; border-radius:12px; padding:11px 14px; font-size:13px; font-weight:800; cursor:pointer; }
.pp-btn:disabled { opacity:0.6; cursor:not-allowed; }
.pp-btn--navy { background:#061525; color:#fff; }
.pp-btn--amber { background:linear-gradient(90deg,#F59E0B,#D97706); color:#061525; }
.pp-btn--ghost { background:#fff; color:#0B1E36; border:1px solid #E6E0D6; }
`
