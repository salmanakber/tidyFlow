import AdminSectionGate from "@/components/AdminSectionGate"

export const dynamic = "force-dynamic"
export const revalidate = 0
export const fetchCache = "force-no-store"

export default function AdminSectionLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <AdminSectionGate>{children}</AdminSectionGate>
}
