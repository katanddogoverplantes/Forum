import { useEffect, useState } from "react";
import MainWindow from "./MainWindow";
import ForumShell from "./ForumShell";
import "./AppWorkspace.css";

type Props = {
  username: string;
  userId: number;
  userIsAdmin: boolean;
  onLogout: () => void;
};

type Section = "home" | "forum" | "news" | "articles" | "chats" | "users" | "profile" | "privacy" | "policy";

const navigation: { id: Section; label: string }[] = [
  { id: "home", label: "Главная" },
  { id: "forum", label: "Форум" },
  { id: "news", label: "Новости" },
  { id: "articles", label: "Статьи" },
  { id: "chats", label: "Чаты" },
  { id: "users", label: "Пользователи" },
];

const SECTION_PATHS: Record<Section, string> = {
  home: "/",
  forum: "/forum",
  news: "/news",
  articles: "/articles",
  chats: "/chats",
  users: "/users",
  profile: "/profile",
  privacy: "/privacy",
  policy: "/policy",
};

function usesHashRoutes(): boolean {
  return (
    window.location.protocol === "file:" ||
    window.location.protocol === "capacitor:" ||
    window.location.protocol === "ionic:"
  );
}

function sectionFromCurrentAddress(): Section {
  const hashPath = window.location.hash.startsWith("#/")
    ? window.location.hash.slice(1).split("?")[0]
    : "";

  let path = hashPath || window.location.pathname;
  path = path.replace(/\/+$/, "") || "/";
  if (path === "/index.html") path = "/";

  const topicRoute = path.match(/^\/(forum|news|articles)\/(?:[^/]+-\d+|new)(?:\/.*)?$/i);
  if (topicRoute) return topicRoute[1].toLowerCase() as Section;

  const routes: Record<string, Section> = {
    "/": "home",
    "/forum": "forum",
    "/news": "news",
    "/articles": "articles",
    "/chats": "chats",
    // Keep old bookmarks and external links working.
    "/communities": "chats",
    "/users": "users",
    "/profile": "profile",
    "/settings": "profile",
    "/account/settings": "profile",
    "/privacy": "privacy",
    "/policy": "policy",
    "/privacy-policy": "policy",
  };

  return routes[path] || "home";
}

export default function AppWorkspace(props: Props) {
  const [forceHomeOnMount] = useState(() => {
    const afterLogout = sessionStorage.getItem("viamucus-open-home-after-login") === "1";
    if (afterLogout) sessionStorage.removeItem("viamucus-open-home-after-login");

    // Preserve the current route on refresh. Only an explicit logout returns to Home.
    return afterLogout;
  });
  const [section, setSection] = useState<Section>(() =>
    forceHomeOnMount ? "home" : sectionFromCurrentAddress()
  );
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  function completeLogout() {
    sessionStorage.setItem("viamucus-open-home-after-login", "1");
    setLogoutConfirmOpen(false);
    props.onLogout();
  }

  function navigateSection(nextSection: Section) {
    setAccountMenuOpen(false);
    const url = new URL(window.location.href);
    url.searchParams.delete("topic");
    url.searchParams.delete("post");

    const target = usesHashRoutes()
      ? url.pathname + url.search + "#" + SECTION_PATHS[nextSection]
      : SECTION_PATHS[nextSection] + url.search;
    // The section route is authoritative; never keep an old topic hash when navigating home.

    const nextState = { viamucusSection: nextSection };
    if (nextSection === "home") {
      window.history.replaceState(nextState, "", target);
    } else {
      window.history.pushState(nextState, "", target);
    }

    setSection(nextSection);
    // pushState does not notify child route listeners; sync them explicitly.
    window.dispatchEvent(new Event("popstate"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  useEffect(() => {
    if (forceHomeOnMount) {
      const homeAddress = usesHashRoutes()
        ? `${window.location.pathname}#/`
        : "/";
      window.history.replaceState({ viamucusSection: "home" }, "", homeAddress);
      setSection("home");
    }

    const syncSectionFromAddress = () => {
      setSection(sectionFromCurrentAddress());
      window.scrollTo({ top: 0, behavior: "smooth" });
    };

    window.addEventListener("popstate", syncSectionFromAddress);
    window.addEventListener("hashchange", syncSectionFromAddress);

    return () => {
      window.removeEventListener("popstate", syncSectionFromAddress);
      window.removeEventListener("hashchange", syncSectionFromAddress);
    };
  }, [forceHomeOnMount]);

  return (
    <main className="app-workspace">
      <header className="app-topbar">
        <button className="workspace-brand" onClick={() => navigateSection("home")} aria-label="На главную">
          <span className="workspace-brand-mark">V<span>.</span></span>
          <span>VIAMUCUS</span>
        </button>
        <nav className="workspace-navigation">
          {navigation.map((item) => (
            <button
              key={item.id}
              className={section === item.id ? "workspace-nav-item active" : "workspace-nav-item"}
              title={SECTION_PATHS[item.id]}
              onClick={() => navigateSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="workspace-account">
          <div className="workspace-account-menu">
            <button
              type="button"
              className="workspace-account-menu-toggle"
              aria-label="Открыть настройки аккаунта"
              aria-expanded={accountMenuOpen}
              onClick={() => setAccountMenuOpen((value) => !value)}
            >
              <span aria-hidden="true">⚙</span>
              <span className="workspace-account-menu-label">Настройки</span>
            </button>
            {accountMenuOpen && (
              <div className="workspace-account-dropdown" role="menu">
                <div className="workspace-account-dropdown-title">Управление аккаунтом</div>
                <button type="button" role="menuitem" onClick={() => navigateSection("profile")}>
                  Профиль пользователя
                </button>
                <button type="button" role="menuitem" onClick={() => navigateSection("privacy")}>
                  Конфиденциальность
                </button>
                <button type="button" role="menuitem" onClick={() => navigateSection("policy")}>
                  Политика конфиденциальности
                </button>
                <div className="workspace-account-dropdown-divider" />
                <button
                  type="button"
                  role="menuitem"
                  className="workspace-account-dropdown-logout"
                  onClick={() => { setAccountMenuOpen(false); setLogoutConfirmOpen(true); }}
                >
                  Завершить сеанс
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="app-workspace-body">
        {section === "chats" ? (
          <div className="chats-page-view">
            <MainWindow username={props.username} userId={props.userId} />
          </div>
        ) : (
          <ForumShell
            page={section}
            username={props.username}
            userId={props.userId}
            userIsAdmin={props.userIsAdmin}
            onNavigate={navigateSection}
          />
        )}
      </div>
      {logoutConfirmOpen && (
        <div
          className="workspace-confirm-backdrop"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setLogoutConfirmOpen(false); }}
        >
          <section className="workspace-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="workspace-logout-title">
            <div className="workspace-confirm-icon" aria-hidden="true">↗</div>
            <h2 id="workspace-logout-title">Завершить сеанс?</h2>
            <p>Вы выйдете из своей учётной записи на этом устройстве. Для продолжения работы потребуется войти снова.</p>
            <div className="workspace-confirm-actions">
              <button type="button" className="workspace-confirm-cancel" onClick={() => setLogoutConfirmOpen(false)}>Остаться</button>
              <button type="button" className="workspace-confirm-accept" onClick={completeLogout}>Завершить сеанс</button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
