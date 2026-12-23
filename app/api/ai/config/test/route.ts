import { NextRequest, NextResponse } from "next/server"
import { UserRole } from "@prisma/client"
import { requireAuth } from "@/lib/rbac"
import { getAIConfig, type AIProviderId } from "@/lib/ai"

export const dynamic = "force-dynamic"

type TestResult = {
  provider: AIProviderId
  ok: boolean
  model: string
  latencyMs: number
  message: string
  sample?: string
}

async function probeGroq(apiKey: string, model: string): Promise<Omit<TestResult, "provider">> {
  const started = Date.now()
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: "Reply with exactly: OK" }],
      temperature: 0,
      max_tokens: 8,
    }),
  })
  const latencyMs = Date.now() - started
  const body = await res.text()
  if (!res.ok) {
    return {
      ok: false,
      model,
      latencyMs,
      message: trimErr(`Groq ${res.status}`, body),
    }
  }
  let sample = ""
  try {
    sample = String(JSON.parse(body)?.choices?.[0]?.message?.content || "").slice(0, 80)
  } catch {
    /* ignore */
  }
  return { ok: true, model, latencyMs, message: "Groq key works", sample }
}

async function probeOpenAI(apiKey: string, model: string): Promise<Omit<TestResult, "provider">> {
  const started = Date.now()
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: "Reply with exactly: OK" }],
      temperature: 0,
      max_tokens: 8,
    }),
  })
  const latencyMs = Date.now() - started
  const body = await res.text()
  if (!res.ok) {
    return {
      ok: false,
      model,
      latencyMs,
      message: trimErr(`OpenAI ${res.status}`, body),
    }
  }
  let sample = ""
  try {
    sample = String(JSON.parse(body)?.choices?.[0]?.message?.content || "").slice(0, 80)
  } catch {
    /* ignore */
  }
  return { ok: true, model, latencyMs, message: "OpenAI key works", sample }
}

async function probeGoogle(apiKey: string, model: string): Promise<Omit<TestResult, "provider">> {
  const started = Date.now()
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: "Reply with exactly: OK" }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 8 },
    }),
  })
  const latencyMs = Date.now() - started
  const body = await res.text()
  if (!res.ok) {
    return {
      ok: false,
      model,
      latencyMs,
      message: trimErr(`Google ${res.status}`, body),
    }
  }
  let sample = ""
  try {
    const json = JSON.parse(body)
    sample = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || "").slice(0, 80)
  } catch {
    /* ignore */
  }
  return { ok: true, model, latencyMs, message: "Google AI key works", sample }
}

function trimErr(prefix: string, body: string) {
  const short = String(body || "")
    .replace(/\s+/g, " ")
    .slice(0, 180)
  return short ? `${prefix}: ${short}` : prefix
}

/**
 * Live-test one AI provider key (saved/env, or optional unsaved draft from the admin form).
 * Body: { provider: 'openai'|'groq'|'google', apiKey?: string }
 */
export async function POST(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }

  const role = auth.tokenUser.role as UserRole
  const allowed = [UserRole.SUPER_ADMIN, UserRole.DEVELOPER, UserRole.ADMIN_UNIQUE].includes(role)
  if (!allowed) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
  }

  const body = await request.json().catch(() => ({}))
  const provider = String(body.provider || "") as AIProviderId
  if (!["openai", "groq", "google"].includes(provider)) {
    return NextResponse.json(
      { success: false, message: "provider must be openai, groq, or google" },
      { status: 400 }
    )
  }

  const config = await getAIConfig()
  const draftKey = typeof body.apiKey === "string" ? body.apiKey.trim() : ""

  try {
    let result: Omit<TestResult, "provider">

    if (provider === "groq") {
      const apiKey = draftKey || config.apiKey || ""
      const model = String(body.model || config.model || "llama-3.3-70b-versatile")
      if (!apiKey) {
        return NextResponse.json(
          {
            success: false,
            data: {
              provider,
              ok: false,
              model,
              latencyMs: 0,
              message: "No Groq key saved or entered",
            } satisfies TestResult,
          },
          { status: 400 }
        )
      }
      result = await probeGroq(apiKey, model)
    } else if (provider === "openai") {
      const apiKey = draftKey || config.openaiApiKey || ""
      const model = String(body.model || config.openaiModel || "gpt-4o-mini")
      if (!apiKey) {
        return NextResponse.json(
          {
            success: false,
            data: {
              provider,
              ok: false,
              model,
              latencyMs: 0,
              message: "No OpenAI key saved or entered",
            } satisfies TestResult,
          },
          { status: 400 }
        )
      }
      result = await probeOpenAI(apiKey, model)
    } else {
      const apiKey = draftKey || config.googleApiKey || ""
      const model = String(body.model || config.googleModel || "gemini-3.5-flash-lite")
      if (!apiKey) {
        return NextResponse.json(
          {
            success: false,
            data: {
              provider,
              ok: false,
              model,
              latencyMs: 0,
              message: "No Google AI key saved or entered",
            } satisfies TestResult,
          },
          { status: 400 }
        )
      }
      result = await probeGoogle(apiKey, model)
    }

    const data: TestResult = { provider, ...result }
    return NextResponse.json(
      {
        success: data.ok,
        message: data.message,
        data,
      },
      { status: data.ok ? 200 : 400 }
    )
  } catch (e: any) {
    return NextResponse.json(
      {
        success: false,
        message: e?.message || "Test failed",
        data: {
          provider,
          ok: false,
          model: "",
          latencyMs: 0,
          message: e?.message || "Test failed",
        } satisfies TestResult,
      },
      { status: 400 }
    )
  }
}
