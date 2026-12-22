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

type Section = "home" | "forum" | "news" | "articles" | "communities" | "users" | "profile" | "privacy" | "policy";

const navigation: { id: Section; label: string }[] = [
  { id: "home", label: "Главная" },
  { id: "forum", label: "Форум" },
  { id: "news", label: "Новости" },
  { id: "articles", label: "Статьи" },
  { id: "communities", label: "Сообщества" },
  { id: "users", label: "Пользователи" },
];


const SECTION_PATHS: Record<Section, string> = {
  home: "/",
  forum: "/forum",
  news: "/news",
  articles: "/articles",
  communities: "/communities",
  users: "/users",
  profile: "/profile",
  privacy: "/privacy",
  policy: "/privacy-policy",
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

  const routes: Record<string, Section> = {
    "/": "home",
    "/forum": "forum",
    "/news": "news",
    "/articles": "articles",
    "/communities": "communities",
    "/users": "users",
    "/profile": "profile",
    "/privacy": "privacy",
    "/privacy-policy": "policy",
  };

  return routes[path] || "home";
}

export default function AppWorkspace(props: Props) {
  const [section, setSection] = useState<Section>(() => sectionFromCurrentAddress());

  function navigateSection(nextSection: Section) {
    const url = new URL(window.location.href);
    url.searchParams.delete("topic");

    const target = usesHashRoutes()
      ? url.pathname + url.search + "#" + SECTION_PATHS[nextSection]
      : SECTION_PATHS[nextSection] + url.search;

    window.history.pushState(
      { viamucusSection: nextSection },
      "",
      target
    );

    setSection(nextSection);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  useEffect(() => {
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
  }, []);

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
          <button className={section === "profile" ? "workspace-user active" : "workspace-user"} onClick={() => navigateSection("profile")}>
            <span className="workspace-user-avatar">{props.username.slice(0, 1).toUpperCase()}</span>
            <span>{props.username}</span>
          </button>
          <button className="workspace-logout" onClick={props.onLogout} title="Выйти из аккаунта">↗</button>
        </div>
      </header>

      <div className="app-workspace-body">
        {section === "communities" ? (
          <div className="legacy-community-view">
            
            <MainWindow
              username={props.username}
              userId={props.userId}
              userIsAdmin={props.userIsAdmin}
              onLogout={props.onLogout}
            />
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
    </main>
  );
}

