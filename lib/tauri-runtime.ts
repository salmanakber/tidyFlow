/**
 * Optional Tauri APIs for the remote web app running inside the desktop shell.
 *
 * Uses window globals (withGlobalTauri) so Next.js does not need to resolve
 * @tauri-apps/* packages at build time on the VPS.
 */

type ListenFn = <T>(
  event: string,
  handler: (event: { payload: T }) => void
) => Promise<() => void>

function tauriGlobal(): any {
  if (typeof window === "undefined") return null
  return (window as any).__TAURI__ || (window as any).__TAURI_INTERNALS__ || null
}

/** Listen for desktop bridge events (menus / deep links). */
export async function tauriListen<T>(
  event: string,
  handler: (event: { payload: T }) => void
): Promise<() => void> {
  const g = tauriGlobal()
  const listen: ListenFn | undefined = g?.event?.listen
  if (typeof listen === "function") {
    return listen(event, handler)
  }
  throw new Error("Tauri event API unavailable")
}

/** Native OS notification via Tauri notification plugin (if present). */
export async function tauriNotify(input: {
  title: string
  body: string
  extra?: Record<string, unknown>
}): Promise<void> {
  // Injected by desktop shell init script
  const desk = typeof window !== "undefined" ? (window as any).__TIDYFLOW_DESKTOP__ : null
  if (desk && typeof desk.notify === "function") {
    await desk.notify(input.title, input.body)
    return
  }

  const g = tauriGlobal()
  const notification = g?.notification
  if (notification) {
    let granted = true
    if (typeof notification.isPermissionGranted === "function") {
      granted = await notification.isPermissionGranted()
    }
    if (!granted && typeof notification.requestPermission === "function") {
      const perm = await notification.requestPermission()
      granted = perm === "granted"
    }
    if (!granted) return
    if (typeof notification.sendNotification === "function") {
      notification.sendNotification({
        title: input.title,
        body: input.body,
        ...(input.extra ? { extra: input.extra } : {}),
      })
      return
    }
  }

  const invoke = g?.core?.invoke
  if (typeof invoke === "function") {
    await invoke("plugin:notification|notify", {
      title: input.title,
      body: input.body,
    })
    return
  }

  throw new Error("Tauri notification API unavailable")
}
