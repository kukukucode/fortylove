import { AdminNav } from "@/components/admin-nav";
import { ChatbotWidget } from "@/components/chatbot-widget";
import { ThemePicker } from "@/components/theme-picker";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/server/action-context";
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  const { data: settings } = await db()
    .from("app_settings").select("chatbot_admin_enabled").eq("id", 1).maybeSingle();
  return (
    <div className="admin-shell">
      <AdminNav role={user.role as "admin" | "super_admin"} />
      <main className="admin-main">
        <header className="admin-top">
          <span className="admin-top-title">早大Fortylove</span>
          <div className="header-controls">
            <ThemePicker />
            <span className="admin-user">
              {user.name} <small>{user.role === "super_admin" ? "最高情報責任者" : "管理者"}</small>
            </span>
          </div>
        </header>
        {children}
      </main>
      {(user.role === "super_admin" || settings?.chatbot_admin_enabled === true) && (
        <ChatbotWidget mode={user.role === "super_admin" ? "preview" : "admin"} />
      )}
    </div>
  );
}
