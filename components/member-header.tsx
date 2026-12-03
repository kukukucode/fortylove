import { Brand } from "./brand";
import { MemberNav } from "./member-nav";
import { ThemePicker } from "./theme-picker";
import { UserMenu } from "./user-menu";

export function MemberHeader({
  active,
  name,
  avatarUrl,
}: {
  active: "home" | "events" | "faq" | "profile";
  name: string;
  avatarUrl?: string | null;
}) {
  return (
    <>
      <header className="member-header">
        <Brand />
        <div className="header-controls">
          <ThemePicker />
          <UserMenu name={name} avatarUrl={avatarUrl} />
        </div>
      </header>
      <MemberNav active={active} />
    </>
  );
}
