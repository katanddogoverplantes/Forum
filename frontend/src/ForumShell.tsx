import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { api, getForumTopicTags, getPopularForumTags, getForumTags, getForumTagTopics, setForumTopicTags, reportForumTag, type ForumTag, type ForumCategory, type ForumTopic, type ForumPost, type Profile, type PublicProfile, type PublicProfileFriend, type Notification, type SearchResults, type PrivacySettings, type AccountDeletionStatus, getForumUsers} from "./api";
import "./ForumShell.css";
import { ForumAttachmentPreview, TopicAttachmentPreview } from "./ForumAttachmentPreview";

function AttachmentList({
  attachments,
  onDownload,
}: {
  attachments?: import("./api").ForumAttachment[];
  onDownload: (id: number, name: string) => void;
}) {
  if (!attachments?.length) return null;
  const downloadable = attachments.filter((file) => {
    const mime = String(file.content_type || "").toLowerCase();
    const extension = file.original_name.split(".").pop()?.toLowerCase() || "";
    const mediaExtension = ["jpg", "jpeg", "png", "gif", "webp", "bmp", "mp4", "webm", "mov", "m4v", "ogv", "mp3", "wav", "ogg", "m4a", "aac", "flac"];
    return !(mime.startsWith("image/") || mime.startsWith("video/") || mime.startsWith("audio/") || mediaExtension.includes(extension));
  });
  if (!downloadable.length) return null;

  return (
    <div className="forum-attachments">
      <strong>Документы ({downloadable.length})</strong>
      {downloadable.map((file) => (
        <button
          type="button"
          className="forum-attachment"
          key={file.id}
          onClick={() => onDownload(file.id, file.original_name)}
          title="Скачать файл"
        >
          <span className="forum-attachment-icon">в†§</span>
          <span className="forum-attachment-name">{file.original_name}</span>
          <small>{(file.file_size / 1024 / 1024).toFixed(2)} МБ</small>
        </button>
      ))}
    </div>
  );
}


// VIAMUCUS_TOPIC_SLUG_FRONTEND_V6
const topicTransliteration: Record<number, string> = {
  0x430:"a", 0x431:"b", 0x432:"v", 0x433:"g", 0x434:"d",
  0x435:"e", 0x451:"yo", 0x436:"zh", 0x437:"z", 0x438:"i",
  0x439:"y", 0x43a:"k", 0x43b:"l", 0x43c:"m", 0x43d:"n",
  0x43e:"o", 0x43f:"p", 0x440:"r", 0x441:"s", 0x442:"t",
  0x443:"u", 0x444:"f", 0x445:"kh", 0x446:"ts", 0x447:"ch",
  0x448:"sh", 0x449:"shch", 0x44a:"", 0x44b:"y", 0x44c:"",
  0x44d:"e", 0x44e:"yu", 0x44f:"ya",
  0x4d9:"ae", 0x4e9:"oe", 0x4af:"ue", 0x4b1:"u",
  0x49b:"q", 0x493:"gh", 0x4a3:"ng", 0x4bb:"h", 0x456:"i"
};

function topicTitleToSlug(title: string): string {
  const raw = Array.from(title.normalize("NFC").toLowerCase())
    .map((character) => {
      const code = character.codePointAt(0) ?? 0;
      if (topicTransliteration[code] !== undefined) {
        return topicTransliteration[code];
      }
      if (
        (code >= 97 && code <= 122) ||
        (code >= 48 && code <= 57)
      ) {
        return character;
      }
      return "-";
    })
    .join("");

  const cleaned = raw
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100)
    .replace(/-+$/g, "");

  return cleaned || "publication";
}

type Page = "home" | "forum" | "news" | "articles" | "users" | "profile" | "privacy" | "policy";

type Props = {
  page: Page;
  username: string;
  userId: number;
  userIsAdmin: boolean;
  onNavigate: (section: Page) => void;
};

function usesHashBasedRoutes(): boolean {
  return window.location.protocol === "file:" ||
    window.location.protocol === "capacitor:" ||
    window.location.protocol === "ionic:" ||
    window.location.hash.startsWith("#/");
}

function topicRouteFromAddress(): { id: number; slug: string; section: "forum" | "news" | "articles" } | null {
  const url = new URL(window.location.href);
  const path = url.hash.startsWith("#/")
    ? url.hash.slice(1).split("?")[0]
    : url.pathname;
  const match = path.match(/^\/(forum|news|articles)\/(.+)-(\d+)\/?$/i);
  if (!match) return null;
  return { section: match[1].toLowerCase() as "forum" | "news" | "articles", slug: match[2], id: Number(match[3]) };
}

function createRouteFromAddress(): { section: "forum" | "news" | "articles" } | null {
  const url = new URL(window.location.href);
  const path = url.hash.startsWith("#/") ? url.hash.slice(1).split("?")[0] : url.pathname;
  const match = path.match(/^\/(forum|news|articles)\/new\/?$/i);
  return match ? { section: match[1].toLowerCase() as "forum" | "news" | "articles" } : null;
}

function topicPostIdFromAddress(): number | null {
  const url = new URL(window.location.href);
  if (usesHashBasedRoutes()) {
    const hashQuery = url.hash.includes("?") ? url.hash.slice(url.hash.indexOf("?") + 1) : "";
    const hashParams = new URLSearchParams(hashQuery);
    const value = Number(url.searchParams.get("post") || hashParams.get("post"));
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  const match = url.hash.match(/^#post-(\d+)$/);
  return match ? Number(match[1]) : null;
}

function topicRouteLocation(topic: Pick<ForumTopic, "id" | "title" | "category_slug">, page: Page, postId: number | null = null): string {
  const url = new URL(window.location.href);
  url.searchParams.delete("topic");
  const base = topic.category_slug === "gaming-news" || page === "news"
    ? "/news"
    : topic.category_slug === "guides" || page === "articles"
      ? "/articles"
      : "/forum";
  const route = `${base}/${topicTitleToSlug(topic.title)}-${topic.id}`;

  if (usesHashBasedRoutes()) {
    url.searchParams.delete("post");
    if (postId) url.searchParams.set("post", String(postId));
    url.hash = route;
  } else {
    url.pathname = route;
    url.hash = postId ? `post-${postId}` : "";
  }

  return url.pathname + url.search + url.hash;
}

function writeTopicRoute(topic: Pick<ForumTopic, "id" | "title" | "category_slug">, page: Page, postId: number | null = null, replace = false): void {
  const target = topicRouteLocation(topic, page, postId);
  const state = { ...(window.history.state || {}), viamucusTopicRoute: true };
  if (replace) window.history.replaceState(state, "", target);
  else window.history.pushState(state, "", target);
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDateOnly(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function escapeEditorHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeRichUrl(value: string, image = false): string | null {
  const candidate = value.trim();
  if (/^https?:\/\//i.test(candidate)) return candidate;
  if (!image && /^mailto:/i.test(candidate)) return candidate;
  if (!image && candidate.startsWith("/") && !candidate.startsWith("//")) return candidate;
  return null;
}

function sanitizeRichHtml(value: string): string {
  const parsed = new DOMParser().parseFromString(value, "text/html");
  const allowed = new Set([
    "p", "div", "br", "strong", "b", "em", "i", "u", "s", "del",
    "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "pre", "code",
    "a", "img", "hr"
  ]);
  const blocked = new Set(["script", "style", "iframe", "object", "embed", "svg", "math"]);

  const serialize = (node: Node): string => {
    if (node.nodeType === 3) return escapeEditorHtml(node.nodeValue || "");
    if (node.nodeType !== 1) return "";
    const element = node as HTMLElement;
    const tag = element.tagName.toLowerCase();
    if (blocked.has(tag)) return "";
    const children = Array.from(element.childNodes).map(serialize).join("");
    if (tag === "span") {
      const style = (element.getAttribute("style") || "").toLowerCase();
      let formatted = children;
      if (/font-weight\s*:\s*(bold|[6-9]00|[6-9]50)/i.test(style)) formatted = `<strong>${formatted}</strong>`;
      if (/font-style\s*:\s*italic/i.test(style)) formatted = `<em>${formatted}</em>`;
      const decoration = style.match(/text-decoration(?:-line)?\s*:\s*([^;]+)/i)?.[1] || "";
      if (/underline/i.test(decoration)) formatted = `<u>${formatted}</u>`;
      if (/line-through/i.test(decoration)) formatted = `<s>${formatted}</s>`;
      return formatted;
    }
    if (!allowed.has(tag)) return children;

    if (tag === "img") {
      const src = safeRichUrl(element.getAttribute("src") || "", true);
      if (!src) return "";
      const alt = escapeEditorHtml(element.getAttribute("alt") || "Иллюстрация к статье");
      return `<img src="${escapeEditorHtml(src)}" alt="${alt}">`;
    }
    if (tag === "a") {
      const href = safeRichUrl(element.getAttribute("href") || "");
      if (!href) return children;
      return `<a href="${escapeEditorHtml(href)}">${children}</a>`;
    }
    if (tag === "br" || tag === "hr") return `<${tag}>`;
    const normalizedTag = tag === "b" ? "strong" : tag === "i" ? "em" : tag === "del" ? "s" : tag;
    return `<${normalizedTag}>${children}</${normalizedTag}>`;
  };

  return Array.from(parsed.body.childNodes).map(serialize).join("");
}

function markdownInlineToEditorHtml(value: string): string {
  let html = escapeEditorHtml(value);
  html = html.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g,
    (_all, alt: string, url: string) => `<img src="${url}" alt="${alt}">`);
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
    (_all, label: string, url: string) => `<a href="${url}">${label}</a>`);
  html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__(.+?)__/g, "<u>$1</u>");
  html = html.replace(/~~(.+?)~~/g, "<s>$1</s>");
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*(.+?)\*/g, "<em>$1</em>");
  html = html.replace(/(^|\s)_(.+?)_(?=\s|$)/g, "$1<em>$2</em>");
  return html;
}

function markdownToEditorHtml(value: string): string {
  if (!value.trim()) return "";
  if (/<(?:p|div|strong|b|em|i|u|s|del|h[1-6]|ul|ol|li|blockquote|pre|code|a|img|br|hr)\b/i.test(value)) {
    return sanitizeRichHtml(value);
  }

  const lines = value.replace(/\r/g, "").split("\n");
  const blocks: string[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }

    if (line.startsWith("```")) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith("```")) code.push(lines[index++]);
      if (index < lines.length) index += 1;
      blocks.push(`<pre><code>${escapeEditorHtml(code.join("\n"))}</code></pre>`);
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length === 1 ? 2 : heading[1].length + 1;
      blocks.push(`<h${level}>${markdownInlineToEditorHtml(heading[2])}</h${level}>`);
      index += 1;
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) {
        items.push(`<li>${markdownInlineToEditorHtml(lines[index].replace(/^\s*[-*]\s+/, ""))}</li>`);
        index += 1;
      }
      blocks.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (index < lines.length && /^\s*\d+\.\s+/.test(lines[index])) {
        items.push(`<li>${markdownInlineToEditorHtml(lines[index].replace(/^\s*\d+\.\s+/, ""))}</li>`);
        index += 1;
      }
      blocks.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quote.push(`<p>${markdownInlineToEditorHtml(lines[index].replace(/^>\s?/, ""))}</p>`);
        index += 1;
      }
      blocks.push(`<blockquote>${quote.join("")}</blockquote>`);
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() &&
      !/^(#{1,3})\s+/.test(lines[index]) &&
      !/^\s*[-*]\s+/.test(lines[index]) &&
      !/^\s*\d+\.\s+/.test(lines[index]) &&
      !/^>\s?/.test(lines[index]) &&
      !lines[index].startsWith("```")) {
      paragraph.push(markdownInlineToEditorHtml(lines[index++]));
    }
    blocks.push(`<p>${paragraph.join("<br>")}</p>`);
  }
  return sanitizeRichHtml(blocks.join(""));
}

function normalizeRichText(value: string): string {
  const parsed = new DOMParser().parseFromString(sanitizeRichHtml(value), "text/html");
  const convertTextNodes = (node: Node, insideCode = false) => {
    if (node.nodeType === 3) {
      if (insideCode || !node.nodeValue || !/[*_~`]/.test(node.nodeValue)) return;
      const holder = document.createElement("span");
      holder.innerHTML = markdownInlineToEditorHtml(node.nodeValue);
      const fragment = document.createDocumentFragment();
      while (holder.firstChild) fragment.appendChild(holder.firstChild);
      node.parentNode?.replaceChild(fragment, node);
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = (node as HTMLElement).tagName.toLowerCase();
    const nestedCode = insideCode || tag === "code" || tag === "pre";
    Array.from(node.childNodes).forEach((child) => convertTextNodes(child, nestedCode));
  };
  Array.from(parsed.body.childNodes).forEach((node) => convertTextNodes(node));
  return sanitizeRichHtml(parsed.body.innerHTML);
}

function richTextPlainLength(value: string): number {
  const parsed = new DOMParser().parseFromString(normalizeRichText(value), "text/html");
  return (parsed.body.textContent || "").trim().length;
}

function RichTextEditor({
  value,
  onChange,
  articleMode = false,
  placeholder = "Введите текст публикации...",
  maxLength = 20000,
}: {
  value: string;
  onChange: (next: string) => void;
  articleMode?: boolean;
  placeholder?: string;
  maxLength?: number;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastValueRef = useRef<string | null>(null);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || lastValueRef.current === value) return;
    editor.innerHTML = markdownToEditorHtml(value);
    lastValueRef.current = value;
  }, [value]);

  const publishEditor = (normalize = false) => {
    const editor = editorRef.current;
    if (!editor) return;
    const html = normalize ? normalizeRichText(editor.innerHTML) : sanitizeRichHtml(editor.innerHTML);
    if (richTextPlainLength(html) > maxLength) {
      editor.innerHTML = markdownToEditorHtml(lastValueRef.current || "");
      return;
    }
    if (normalize) editor.innerHTML = html;
    lastValueRef.current = html;
    onChange(html);
  };

  const execute = (command: string, commandValue?: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    document.execCommand(command, false, commandValue);
    publishEditor();
  };

  const clearEditor = () => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.innerHTML = "";
    lastValueRef.current = "";
    onChange("");
    editor.focus();
  };

  const createLink = () => {
    const raw = window.prompt("Введите адрес ссылки (https://...):");
    if (!raw) return;
    const safe = safeRichUrl(raw);
    if (!safe) {
      window.alert("Введите корректную ссылку с http://, https:// или mailto:.");
      return;
    }
    execute("createLink", safe);
  };

  const insertPhotoTemplate = () => {
    const template = [
      "<h2>Разбор фотографии</h2>",
      "<p><strong>Что изображено:</strong> опишите главный объект и ситуацию.</p>",
      "<p><strong>Ключевые детали:</strong> перечислите важные элементы снимка.</p>",
      "<p><strong>Композиция и ракурс:</strong> объясните расположение объектов и точку съёмки.</p>",
      "<p><strong>Свет и цвет:</strong> разберите освещение, оттенки и контраст.</p>",
      "<p><strong>Контекст:</strong> добавьте важную информацию для читателя.</p>",
      "<p><strong>Вывод:</strong> сформулируйте результат разбора.</p>",
    ].join("");
    execute("insertHTML", template);
  };

  const button = (label: string, title: string, action: () => void) => (
    <button
      type="button"
      title={title}
      aria-label={title}
      onMouseDown={(event) => event.preventDefault()}
      onClick={action}
    >{label}</button>
  );

  return (
    <div className="viamucus-wysiwyg-editor">
      <div className="viamucus-rich-toolbar" role="toolbar" aria-label="Форматирование текста">
        {button("Жирный", "Жирный текст", () => execute("bold"))}
        {button("Курсив", "Курсивный текст", () => execute("italic"))}
        {button("Подчеркнуть", "Подчёркнутый текст", () => execute("underline"))}
        {button("Зачеркнуть", "Зачёркнутый текст", () => execute("strikeThrough"))}
        <span className="viamucus-rich-toolbar-divider" />
        {button("Заголовок", "Заголовок второго уровня", () => execute("formatBlock", "<h2>"))}
        {button("Список", "Маркированный список", () => execute("insertUnorderedList"))}
        {button("1. Список", "Нумерованный список", () => execute("insertOrderedList"))}
        {button("Цитата", "Блок цитаты", () => execute("formatBlock", "<blockquote>"))}
        {button("Код", "Блок кода", () => execute("formatBlock", "<pre>"))}
        {button("Ссылка", "Добавить ссылку", createLink)}
        {button("Очистить", "Очистить весь текст редактора", clearEditor)}
        {articleMode && <span className="viamucus-rich-toolbar-divider" />}
        {articleMode && button("Разбор фото", "Вставить структуру разбора фотографии", insertPhotoTemplate)}
      </div>
      <div
        ref={editorRef}
        className="viamucus-rich-textarea viamucus-wysiwyg-surface"
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        data-placeholder={placeholder}
        onInput={() => publishEditor()}
        onBlur={() => publishEditor(true)}
        onPaste={(event) => {
          event.preventDefault();
          const html = event.clipboardData.getData("text/html");
          const plain = event.clipboardData.getData("text/plain");
          const safe = html
            ? sanitizeRichHtml(html)
            : `<p>${escapeEditorHtml(plain).replace(/\r?\n/g, "<br>")}</p>`;
          editorRef.current?.focus();
          document.execCommand("insertHTML", false, safe);
          publishEditor();
        }}
      />
    </div>
  );
}

function SelectedImagePreviews({
  files,
  onRemove,
}: {
  files: File[];
  onRemove: (index: number) => void;
}) {
  const [items, setItems] = useState<{ file: File; url: string; kind: "image" | "video" }[]>([]);
  const [activePreview, setActivePreview] = useState<{ url: string; name: string; kind: "image" | "video" } | null>(null);
  const [previewZoom, setPreviewZoom] = useState(100);

  useEffect(() => {
    const created = files.map((file) => ({
      file,
      url: URL.createObjectURL(file),
      kind: file.type.startsWith("video/") ? "video" as const : "image" as const,
    }));
    setItems(created);
    setActivePreview(null);
    return () => created.forEach((item) => URL.revokeObjectURL(item.url));
  }, [files]);

  useEffect(() => {
    if (!activePreview) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActivePreview(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activePreview]);

  if (!files.length) return null;
  return (
    <>
      <div className="article-selected-previews" aria-label="Предпросмотр выбранных файлов">
        {items.map((item, index) => (
          <div className="article-selected-preview" key={`${item.file.name}-${item.file.lastModified}-${index}`}>
            {item.kind === "video" ? (
              <video className="article-selected-preview-media" src={item.url} controls preload="metadata" />
            ) : (
              <button
                type="button"
                className="article-selected-preview-open"
                onClick={() => { setPreviewZoom(100); setActivePreview({ url: item.url, name: item.file.name, kind: item.kind }); }}
                title="Открыть фотографию в полном размере"
              >
                <img src={item.url} alt={item.file.name} />
                <span>Предпросмотр</span>
              </button>
            )}
            <div className="article-selected-preview-meta">
              <span title={item.file.name}>{item.file.name}</span>
              <small>{(item.file.size / 1024 / 1024).toFixed(2)} МБ</small>
              <button type="button" onClick={() => onRemove(index)}>Убрать</button>
            </div>
          </div>
        ))}
      </div>
      {activePreview && (
        <div className="viamucus-preview-backdrop article-selected-preview-backdrop" role="dialog" aria-modal="true" aria-label="Предпросмотр фотографии" onClick={() => setActivePreview(null)}>
          <div className="viamucus-preview-dialog article-selected-preview-dialog" onClick={(event) => event.stopPropagation()}>
            <div className="viamucus-preview-header">
              <strong>{activePreview.name}</strong>
              <button type="button" onClick={() => setActivePreview(null)}>Закрыть</button>
            </div>
            <div className="viamucus-preview-zoom" aria-label="Масштаб фотографии">
              <button type="button" onClick={() => setPreviewZoom((value) => Math.max(25, value - 5))} aria-label="Уменьшить">−</button>
              <input type="range" min="25" max="150" step="5" value={previewZoom} onChange={(event) => setPreviewZoom(Number(event.target.value))} />
              <strong>{previewZoom}%</strong>
              <button type="button" onClick={() => setPreviewZoom((value) => Math.min(150, value + 5))} aria-label="Увеличить">+</button>
              <button type="button" onClick={() => setPreviewZoom(100)}>100%</button>
            </div>
            <div className="viamucus-preview-content" onWheel={(event) => { event.preventDefault(); setPreviewZoom((value) => Math.max(25, Math.min(150, value + (event.deltaY < 0 ? 5 : -5)))); }}>
              <img src={activePreview.url} alt={activePreview.name} style={{ width: `${previewZoom}%`, maxWidth: "none", height: "auto", maxHeight: "none", objectFit: "contain" }} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function renderInlineRichText(value: string, keyPrefix: string): ReactNode[] {
  const tokenPattern = /(!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\))|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|`([^`]+)`|\*(.+?)\*|_([^_]+)_/g;
  const output: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIndex = 0;

  while ((match = tokenPattern.exec(value)) !== null) {
    if (match.index > lastIndex) {
      output.push(value.slice(lastIndex, match.index));
    }
    const key = `${keyPrefix}-${tokenIndex++}`;
    if (match[1]) {
      output.push(<img key={key} className="article-inline-image" src={match[3]} alt={match[2] || "Иллюстрация к статье"} loading="lazy" />);
    } else if (match[4]) {
      output.push(<a key={key} href={match[5]} target="_blank" rel="noopener noreferrer">{match[4]}</a>);
    } else if (match[6]) {
      output.push(<strong key={key}>{match[6]}</strong>);
    } else if (match[7]) {
      output.push(<u key={key}>{match[7]}</u>);
    } else if (match[8]) {
      output.push(<s key={key}>{match[8]}</s>);
    } else if (match[9]) {
      output.push(<code key={key}>{match[9]}</code>);
    } else if (match[10]) {
      output.push(<em key={key}>{match[10]}</em>);
    } else if (match[11]) {
      output.push(<em key={key}>{match[11]}</em>);
    }
    lastIndex = tokenPattern.lastIndex;
  }

  if (lastIndex < value.length) output.push(value.slice(lastIndex));
  return output;
}

function renderSafeHtmlNode(node: Node, key: string): ReactNode {
  if (node.nodeType === 3) return node.nodeValue;
  if (node.nodeType !== 1) return null;
  const element = node as HTMLElement;
  const tag = element.tagName.toLowerCase();
  if (["script", "style", "iframe", "object", "embed", "svg", "math"].includes(tag)) return null;
  const children = Array.from(element.childNodes).map((child, index) => renderSafeHtmlNode(child, `${key}-${index}`));

  if (tag === "img") {
    const src = safeRichUrl(element.getAttribute("src") || "", true);
    if (!src) return null;
    return <img key={key} className="article-inline-image" src={src} alt={element.getAttribute("alt") || "Иллюстрация к статье"} loading="lazy" />;
  }
  if (tag === "a") {
    const href = safeRichUrl(element.getAttribute("href") || "");
    if (!href) return <>{children}</>;
    return <a key={key} href={href} target={href.startsWith("/") ? undefined : "_blank"} rel="noopener noreferrer">{children}</a>;
  }
  switch (tag) {
    case "p": return <p key={key}>{children}</p>;
    case "div": return <div key={key}>{children}</div>;
    case "br": return <br key={key} />;
    case "hr": return <hr key={key} />;
    case "strong": case "b": return <strong key={key}>{children}</strong>;
    case "em": case "i": return <em key={key}>{children}</em>;
    case "u": return <u key={key}>{children}</u>;
    case "s": case "del": return <s key={key}>{children}</s>;
    case "h1": case "h2": return <h2 key={key}>{children}</h2>;
    case "h3": return <h3 key={key}>{children}</h3>;
    case "h4": case "h5": case "h6": return <h4 key={key}>{children}</h4>;
    case "ul": return <ul key={key}>{children}</ul>;
    case "ol": return <ol key={key}>{children}</ol>;
    case "li": return <li key={key}>{children}</li>;
    case "blockquote": return <blockquote key={key}>{children}</blockquote>;
    case "pre": return <pre key={key}>{children}</pre>;
    case "code": return <code key={key}>{children}</code>;
    default: return <>{children}</>;
  }
}

function renderSafeHtml(value: string): ReactNode[] {
  const container = document.createElement("div");
  container.innerHTML = sanitizeRichHtml(value);
  return Array.from(container.childNodes).map((node, index) => renderSafeHtmlNode(node, `safe-html-${index}`));
}

function renderRichText(value: string): ReactNode {
  if (/<(?:p|div|strong|b|em|i|u|s|del|h[1-6]|ul|ol|li|blockquote|pre|code|a|img|br|hr)\b/i.test(value)) {
    return <div className="viamucus-rich-content">{renderSafeHtml(value)}</div>;
  }
  const lines = value.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }

    if (line.startsWith("```")) {
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].startsWith("```")) {
        codeLines.push(lines[index++]);
      }
      if (index < lines.length) index += 1;
      blocks.push(<pre key={`code-${index}`}><code>{codeLines.join("\n")}</code></pre>);
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      const content = renderInlineRichText(heading[2], `heading-${index}`);
      const key = `heading-block-${index++}`;
      if (heading[1].length === 1) blocks.push(<h2 key={key}>{content}</h2>);
      else if (heading[1].length === 2) blocks.push(<h3 key={key}>{content}</h3>);
      else blocks.push(<h4 key={key}>{content}</h4>);
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) {
        items.push(<li key={`ul-${index}`}>{renderInlineRichText(lines[index].replace(/^\s*[-*]\s+/, ""), `ul-line-${index}`)}</li>);
        index += 1;
      }
      blocks.push(<ul key={`ul-block-${index}`}>{items}</ul>);
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (index < lines.length && /^\s*\d+\.\s+/.test(lines[index])) {
        items.push(<li key={`ol-${index}`}>{renderInlineRichText(lines[index].replace(/^\s*\d+\.\s+/, ""), `ol-line-${index}`)}</li>);
        index += 1;
      }
      blocks.push(<ol key={`ol-block-${index}`}>{items}</ol>);
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index])) {
        quoteLines.push(lines[index].replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push(<blockquote key={`quote-${index}`}>{quoteLines.map((quoteLine, quoteIndex) => <p key={quoteIndex}>{renderInlineRichText(quoteLine, `quote-${index}-${quoteIndex}`)}</p>)}</blockquote>);
      continue;
    }

    if (/^\s*(---|\*\*\*)\s*$/.test(line)) {
      blocks.push(<hr key={`hr-${index++}`} />);
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length && lines[index].trim() &&
      !/^(#{1,3})\s+/.test(lines[index]) &&
      !/^\s*[-*]\s+/.test(lines[index]) &&
      !/^\s*\d+\.\s+/.test(lines[index]) &&
      !/^>\s?/.test(lines[index]) &&
      !/^\s*(---|\*\*\*)\s*$/.test(lines[index]) &&
      !lines[index].startsWith("```")) {
      paragraph.push(lines[index++]);
    }
    blocks.push(<p key={`paragraph-${index}`}>{renderInlineRichText(paragraph.join(" "), `paragraph-${index}`)}</p>);
  }

  return <div className="viamucus-rich-content">{blocks}</div>;
}

function stripArticleMarkup(value: string): string {
  return value
    .replace(/<img\b[^>]*alt=["']([^"']*)["'][^>]*>/gi, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;/gi, "'")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_~`>#]/g, "")
    .replace(/^\s*[-+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseForumHashtags(value: string): string[] {
  const matches = Array.from(value.matchAll(/#([\p{L}\p{N}_]{2,30})/gu));
  const result: string[] = [];
  const seen = new Set<string>();

  for (const match of matches) {
    const name = match[1].normalize("NFKC");
    const key = name.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(name);
    }
  }

  return result.slice(0, 8);
}

function HashtagChips({
  tags,
  onSelect,
}: {
  tags?: ForumTag[];
  onSelect: (name: string) => void;
}) {
  if (!tags?.length) return null;

  return (
    <div className="forum-hashtag-list">
      {tags.map((tag) => (
        <span className="forum-hashtag-item" key={tag.id}>
          <span
            className="forum-hashtag"
            role="button"
            tabIndex={0}
            onClick={(event) => {
              event.stopPropagation();
              onSelect(tag.name);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.stopPropagation();
                onSelect(tag.name);
              }
            }}
          >
            #{tag.name}
          </span>
          <span
            className="forum-hashtag-report"
            role="button"
            tabIndex={0}
            title="Пожаловаться на хештег"
            onClick={(event) => {
              event.stopPropagation();
              void reportForumTag(tag.id)
                .then(() => window.alert("Жалоба отправлена модераторам."))
                .catch((error) => window.alert(error instanceof Error ? error.message : "Не удалось отправить жалобу."));
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.stopPropagation();
                void reportForumTag(tag.id)
                  .then(() => window.alert("Жалоба отправлена модераторам."))
                  .catch((error) => window.alert(error instanceof Error ? error.message : "Не удалось отправить жалобу."));
              }
            }}
          >
            {"\u2691"}
          </span>
        </span>
      ))}
    </div>
  );
}

export default function ForumShell({
  page,
  userId,
  userIsAdmin,
  onNavigate,
}: Props) {
  const [categories, setCategories] = useState<ForumCategory[]>([]);
  const [topics, setTopics] = useState<ForumTopic[]>([]);
  const [totalTopics, setTotalTopics] = useState(0);
  const [query, setQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<number | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<ForumTopic | null>(null);
  const [posts, setPosts] = useState<ForumPost[]>([]);
  const [creating, setCreating] = useState(false);
  const [editingTopic, setEditingTopic] = useState(false);
  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState<number | "">("");
  const [newText, setNewText] = useState("");
  const [replyText, setReplyText] = useState("");
  const [replyTargetPostId, setReplyTargetPostId] = useState<number | null>(null);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const removePendingNewFile = (idx: number) => {
    setNewFiles((prev) => prev.filter((_, i) => i !== idx));
  };
  const [removedAttachmentIds, setRemovedAttachmentIds] = useState<number[]>([]);
  const toggleRemoveAttachment = (attachmentId: number) => {
    setRemovedAttachmentIds((prev) =>
      prev.includes(attachmentId) ? prev.filter((id) => id !== attachmentId) : [...prev, attachmentId]
    );
  };
  const deleteAttachmentNow = async (attachmentId: number) => {
    setSaving(true);
    setError("");
    try {
      await api.deleteForumAttachment(attachmentId);
      setRemovedAttachmentIds((prev) => prev.filter((id) => id !== attachmentId));
      if (activeTopicId) {
        await openTopic(activeTopicId);
      }
      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "?? ??????? ??????? ????????");
    } finally {
      setSaving(false);
    }
  };

  const [replyFiles, setReplyFiles] = useState<File[]>([]);
  const [editTitle, setEditTitle] = useState("");
  const [editContent, setEditContent] = useState("");
  const [editPostContent, setEditPostContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(""), 5000);
    return () => window.clearTimeout(timer);
  }, [error]);
  const [newTags, setNewTags] = useState("");
  const [editTags, setEditTags] = useState("");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [popularTags, setPopularTags] = useState<ForumTag[]>([]);
  const [tagSuggestions, setTagSuggestions] = useState<ForumTag[]>([]);
  const [showAllHashtags, setShowAllHashtags] = useState(false);
  const [allHashtags, setAllHashtags] = useState<ForumTag[]>([]);
  const [allHashtagsLoading, setAllHashtagsLoading] = useState(false);
  const [hashtagDirectoryQuery, setHashtagDirectoryQuery] = useState("");




  // VIAMUCUS_GOOGLE_STYLE_MEDIA_VIEWER
  useEffect(() => {
    let overlay: HTMLDivElement | null = null;
    let objectUrl: string | null = null;
    const closeViewer = () => {
      if (overlay) {
        overlay.remove();
        overlay = null;
      }

      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }

      document.removeEventListener("keydown", onKeyDown);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeViewer();
    };

    const openViewer = async (
      source: string,
      needsAuth: boolean,
      filename: string
    ) => {
      closeViewer();

      try {
        let mediaSource = source;

        if (needsAuth) {
          const token = localStorage.getItem("comind_access_token");

          const response = await fetch(source, {
            headers: token
              ? { Authorization: `Bearer ${token}` }
              : {}
          });

          if (!response.ok) {
            throw new Error("Не удалось загрузить вложение");
          }

          const blob = await response.blob();
          objectUrl = URL.createObjectURL(blob);
          mediaSource = objectUrl;
        }

        const backdrop = document.createElement("div");
        backdrop.className = "viamucus-media-lightbox";

        const panel = document.createElement("div");
        panel.className = "viamucus-media-lightbox-panel";

        const header = document.createElement("div");
        header.className = "viamucus-media-lightbox-header";

        const title = document.createElement("span");
        title.className = "viamucus-media-lightbox-title";
        title.textContent = filename || "Изображение";

        const closeButton = document.createElement("button");
        closeButton.type = "button";
        closeButton.className = "viamucus-media-lightbox-close";
        closeButton.textContent = "×";
        closeButton.setAttribute("aria-label", "Закрыть просмотр");
        closeButton.onclick = closeViewer;

        header.append(title, closeButton);

        const content = document.createElement("div");
        content.className = "viamucus-media-lightbox-content";
        content.style.overflow = "auto";

        const zoomBar = document.createElement("div");
        zoomBar.className = "viamucus-preview-zoom";
        const zoomOut = document.createElement("button");
        zoomOut.type = "button";
        zoomOut.textContent = "−";
        const zoomRange = document.createElement("input");
        zoomRange.type = "range";
        zoomRange.min = "25"; zoomRange.max = "150"; zoomRange.step = "5"; zoomRange.value = "100";
        const zoomValue = document.createElement("strong");
        zoomValue.textContent = "100%";
        const zoomIn = document.createElement("button");
        zoomIn.type = "button"; zoomIn.textContent = "+";
        const zoomReset = document.createElement("button");
        zoomReset.type = "button"; zoomReset.textContent = "100%";
        const image = document.createElement("img");
        image.src = mediaSource;
        image.alt = filename || "Изображение";
        image.className = "viamucus-media-lightbox-image";
        image.style.maxWidth = "none";
        image.style.maxHeight = "none";
        image.style.width = "auto";
        image.style.height = "auto";
        image.style.objectFit = "contain";
        let fitWidth = 0;
        const fitImage = () => {
          if (!image.naturalWidth || !image.naturalHeight) return;
          const availableWidth = Math.max(240, content.clientWidth - 24);
          const availableHeight = Math.max(240, window.innerHeight * 0.78);
          const fitScale = Math.min(1, availableWidth / image.naturalWidth, availableHeight / image.naturalHeight);
          fitWidth = image.naturalWidth * fitScale;
          setZoom(Number(zoomRange.value));
        };
        const setZoom = (value: number) => {
          const next = Math.max(25, Math.min(150, value));
          zoomRange.value = String(next);
          zoomValue.textContent = `${next}%`;
          if (fitWidth) image.style.width = `${Math.round(fitWidth * next / 100)}px`;
        };
        image.addEventListener("load", fitImage, { once: true });
        if (image.complete) fitImage();
        content.addEventListener("wheel", (event) => {
          event.preventDefault();
          setZoom(Number(zoomRange.value) + (event.deltaY < 0 ? 5 : -5));
        }, { passive: false });
        zoomOut.addEventListener("click", () => setZoom(Number(zoomRange.value) - 5));
        zoomIn.addEventListener("click", () => setZoom(Number(zoomRange.value) + 5));
        zoomReset.addEventListener("click", () => setZoom(100));
        zoomRange.addEventListener("input", () => setZoom(Number(zoomRange.value)));
        zoomBar.append(zoomOut, zoomRange, zoomValue, zoomIn, zoomReset);
        content.appendChild(image);

        panel.append(header, zoomBar, content);
        backdrop.appendChild(panel);

        backdrop.addEventListener("click", (event) => {
          if (event.target === backdrop) closeViewer();
        });

        document.body.appendChild(backdrop);
        overlay = backdrop;
        document.addEventListener("keydown", onKeyDown);
      } catch (error) {
        console.error("VIAMUCUS media viewer:", error);
        alert("Не удалось открыть изображение.");
        closeViewer();
      }
    };

    const onMediaClick = (event: MouseEvent) => {
      const target = event.target;

      if (!(target instanceof Element)) return;

      // Native media controls (including their shadow-DOM descendants) must stay local.
      const eventPath = typeof event.composedPath === "function" ? event.composedPath() : [];
      if (
        eventPath.some((node) => node instanceof HTMLVideoElement) ||
        target.closest("video, .viamucus-media-lightbox, .viamucus-preview-backdrop")
      ) return;

      const image = target.closest("img");
      const anchor = target.closest("a");

      // Attachment gallery images use the authenticated preview action directly.
      if (image instanceof HTMLImageElement && image.classList.contains("viamucus-gallery-image")) return;

      const excluded = target.closest(
        '.avatar, .user-avatar, .profile-avatar, [class*="avatar"]'
      );

      if (excluded) return;

      const href = anchor instanceof HTMLAnchorElement
        ? anchor.href
        : "";

      const attachmentRoute =
        /\/attachments\/\d+\/download(?:[?#]|$)/i.test(href);

      const mediaContainer = target.closest(
        '.forum-attachments, .forum-attachment, ' +
        '.topic-attachments, .topic-attachment, ' +
        '.forum-post, .forum-post-content, .topic-post, ' +
        '.attachment-preview, [data-attachment-id], [class*="attachment"]'
      );

      const filename = (
        (anchor instanceof HTMLAnchorElement
          ? anchor.download || anchor.title || anchor.textContent
          : "") ||
        (image instanceof HTMLImageElement ? image.alt : "") ||
        href ||
        "Вложение"
      ).trim();

      let isImage = false;
      let source = "";

      if (image instanceof HTMLImageElement && (mediaContainer || image.src)) {
        isImage = true;
        source = image.currentSrc || image.src || href;
      } else if (attachmentRoute || mediaContainer) {
        const extension = (
          filename.match(/\.([a-z0-9]{2,5})(?:[?#\s]|$)/i) ||
          href.match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i) ||
          []
        )[1]?.toLowerCase();

        if (["jpg", "jpeg", "png", "gif", "webp", "bmp"].includes(extension || "")) {
          isImage = true;
        }

        source = href;
      }

      if (!isImage || !source) return;

      event.preventDefault();
      event.stopPropagation();

      const needsAuth =
        /\/attachments\/\d+\/download(?:[?#]|$)/i.test(source);

      void openViewer(source, needsAuth, filename);
    };

    document.addEventListener("click", onMediaClick);

    return () => {
      document.removeEventListener("click", onMediaClick);
      closeViewer();
    };
  }, []);

  const [publicProfile, setPublicProfile] = useState<PublicProfile | null>(null);
  const [publicProfileLoading, setPublicProfileLoading] = useState(false);
  const [publicProfileError, setPublicProfileError] = useState("");
  const [publicProfileFriends, setPublicProfileFriends] = useState<PublicProfileFriend[]>([]);
  const [publicProfileFriendsVisible, setPublicProfileFriendsVisible] = useState(false);
  const [shareNoticePostId, setShareNoticePostId] = useState<number | null>(null);
  const [shareNotice, setShareNotice] = useState("");
  const shareNoticeTimerRef = useRef<number | null>(null);
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const routedProfileRef = useRef("");
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notificationsUnread, setNotificationsUnread] = useState(0);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [avatarProcessing, setAvatarProcessing] = useState(false);
  const [accountDeletion, setAccountDeletion] = useState<AccountDeletionStatus | null>(null);
  const [deletionDialog, setDeletionDialog] = useState<"request" | "cancel" | null>(null);
  const [deletionPassword, setDeletionPassword] = useState("");
  const [deletionConfirmation, setDeletionConfirmation] = useState("");
  const [deletionBusy, setDeletionBusy] = useState(false);
  const [deletionNotice, setDeletionNotice] = useState("");
  const [accountEmailBusy, setAccountEmailBusy] = useState(false);
  const [accountEmailPassword, setAccountEmailPassword] = useState("");
  const [accountEmailNew, setAccountEmailNew] = useState("");
  const [accountPasswordBusy, setAccountPasswordBusy] = useState(false);
  const [accountPasswordCurrent, setAccountPasswordCurrent] = useState("");
  const [accountPasswordNew, setAccountPasswordNew] = useState("");
  const [accountPasswordConfirm, setAccountPasswordConfirm] = useState("");
  const [accountSecurityNotice, setAccountSecurityNotice] = useState("");
  const [accountSecurityError, setAccountSecurityError] = useState("");
  const [privacySettings, setPrivacySettings] = useState<PrivacySettings | null>(null);
  const [privacyLoading, setPrivacyLoading] = useState(false);
  const [privacySaving, setPrivacySaving] = useState(false);
  const [privacyNotice, setPrivacyNotice] = useState("");

  const [userQuery, setUserQuery] = useState("");
  const [foundUsers, setFoundUsers] = useState<SearchResults["users"]>([]);
  const [allUsers, setAllUsers] = useState<SearchResults["users"]>([]);
  const [allUsersLoading, setAllUsersLoading] = useState(false);

  const [usersSearched, setUsersSearched] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);

  async function loadNotifications() {
    setNotificationsLoading(true);
    try {
      const result = await api.getNotifications(100);
      setNotifications(result.items || []);
      setNotificationsUnread(result.unread || 0);
    } catch {
      // Ошибка уведомлений не должна блокировать форум
    } finally {
      setNotificationsLoading(false);
    }
  }

  async function markNotificationRead(id: number) {
    try {
      await api.readNotification(id);
      setNotifications((items) =>
        items.map((item) => item.id === id ? { ...item, is_read: 1 } : item)
      );
      setNotificationsUnread((count) => Math.max(0, count - 1));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отметить уведомление");
    }
  }

  async function markAllNotificationsRead() {
    try {
      await api.readAllNotifications();
      setNotifications((items) => items.map((item) => ({ ...item, is_read: 1 })));
      setNotificationsUnread(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отметить уведомления");
    }
  }

  async function openNotification(item: Notification) {
    if (!item.is_read) await markNotificationRead(item.id);
    setNotificationsOpen(false);

    if (item.topic_id) {
      await openTopic(item.topic_id, true, item.post_id ?? null);
      if (item.post_id) {
        window.setTimeout(() => {
          document.getElementById(`post-${item.post_id}`)?.scrollIntoView({
            behavior: "smooth", block: "center"
          });
        }, 220);
      }
      return;
    }

    const content = `${item.title} ${item.body || ""}`.toLocaleLowerCase();
    const notificationUsername = (item as Notification & { username?: string }).username;
    if (notificationUsername) {
      const url = new URL(window.location.href);
      if (usesHashBasedRoutes()) url.hash = `/users?username=${encodeURIComponent(notificationUsername)}`;
      else { url.pathname = "/users"; url.search = `?username=${encodeURIComponent(notificationUsername)}`; url.hash = ""; }
      window.history.pushState({ viamucusNotificationProfile: true }, "", url.pathname + url.search + url.hash);
      window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
      return;
    }
    if (/(сообщени|диалог|переписк|чат|запрос в друзья|запрос на связь)/i.test(content)) onNavigate("chats" as Page);
    else if (/(стать|публикац|фотоистор)/i.test(content)) onNavigate("articles");
    else if (/(новост|анонс|обновлени)/i.test(content)) onNavigate("news");
    else if (/(форум|обсужден|упомин|коммент|тема)/i.test(content)) onNavigate("forum");
    else if (/(профил|аккаунт)/i.test(content)) onNavigate("profile");
    else setError("Для этого уведомления пока нет прямой ссылки на событие.");
  }

  useEffect(() => {
    void loadNotifications();
    const interval = window.setInterval(() => void loadNotifications(), 30000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!notificationsOpen) return;
    const autoCloseTimer = window.setTimeout(() => setNotificationsOpen(false), 5000);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !notificationsRef.current?.contains(target)) {
        setNotificationsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNotificationsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(autoCloseTimer);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [notificationsOpen]);

  async function openPublicProfile(username: string) {
    setPublicProfile(null);
    setPublicProfileError("");
    setPublicProfileFriends([]);
    setPublicProfileFriendsVisible(false);
    setPublicProfileLoading(true);

    try {
      const result = await api.getPublicProfile(username);
      setPublicProfile(result);
      if (result.friends_visible) {
        try {
          const friends = await api.getPublicProfileFriends(username);
          setPublicProfileFriendsVisible(friends.visible);
          setPublicProfileFriends(friends.items || []);
        } catch {
          setPublicProfileFriendsVisible(false);
          setPublicProfileFriends([]);
        }
      }
    } catch (err) {
      setPublicProfileError(
        err instanceof Error ? err.message : "Не удалось открыть профиль"
      );
    } finally {
      setPublicProfileLoading(false);
    }
  }

  function closePublicProfile() {
    setPublicProfile(null);
    setPublicProfileError("");
    setPublicProfileFriends([]);
    setPublicProfileFriendsVisible(false);
    routedProfileRef.current = "";
    const url = new URL(window.location.href);
    if (url.searchParams.has("username")) {
      url.searchParams.delete("username");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    } else if (url.hash.includes("?username=")) {
      const base = url.hash.slice(0, url.hash.indexOf("?"));
      url.hash = base;
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
  }

  useEffect(() => {
    const syncProfileFromAddress = () => {
      if (page !== "users") return;
      const url = new URL(window.location.href);
      const hashQuery = url.hash.includes("?") ? url.hash.slice(url.hash.indexOf("?") + 1) : "";
      const usernameFromUrl = url.searchParams.get("username") || new URLSearchParams(hashQuery).get("username") || "";
      const normalized = usernameFromUrl.trim();
      if (normalized && routedProfileRef.current !== normalized) {
        routedProfileRef.current = normalized;
        void openPublicProfile(normalized);
      }
      if (!normalized) routedProfileRef.current = "";
    };
    syncProfileFromAddress();
    window.addEventListener("popstate", syncProfileFromAddress);
    window.addEventListener("hashchange", syncProfileFromAddress);
    return () => {
      window.removeEventListener("popstate", syncProfileFromAddress);
      window.removeEventListener("hashchange", syncProfileFromAddress);
    };
  }, [page]);

  function showShareNotice(postId: number, text: string) {
    if (shareNoticeTimerRef.current !== null) window.clearTimeout(shareNoticeTimerRef.current);
    setShareNoticePostId(postId);
    setShareNotice(text);
    shareNoticeTimerRef.current = window.setTimeout(() => {
      setShareNoticePostId(null);
      setShareNotice("");
      shareNoticeTimerRef.current = null;
    }, 5000);
  }

  useEffect(() => () => {
    if (shareNoticeTimerRef.current !== null) window.clearTimeout(shareNoticeTimerRef.current);
  }, []);

  async function sharePost(postId: number) {
    if (!selectedTopic) return;
    const shareUrl = new URL(
      topicRouteLocation(selectedTopic, page, postId),
      window.location.href,
    ).toString();
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({
          title: selectedTopic.title,
          text: `Комментарий в обсуждении «${selectedTopic.title}» на VIAMUCUS`,
          url: shareUrl,
        });
        showShareNotice(postId, "Ссылка отправлена через меню обмена.");
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        showShareNotice(postId, "Ссылка на комментарий скопирована.");
      } else {
        const field = document.createElement("textarea");
        field.value = shareUrl;
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        if (!copied) throw new Error("Не удалось скопировать ссылку");
        showShareNotice(postId, "Ссылка на комментарий скопирована.");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : "Не удалось поделиться ссылкой");
    }
  }

  async function loadCategories() {
    try {
      const result = await api.getForumCategories();
      setCategories(result);
      setNewCategory((current) => current === "" ? (result[0]?.id ?? "") : current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить категории");
    }
  }

  function selectForumTag(name: string) {
    setSelectedTag(name);
    setSelectedCategory(null);
    setQuery("");
    setSelectedTopic(null);
    setPosts([]);
    setCreating(false);
    setEditingTopic(false);
  }

  async function loadTopics() {
    setLoading(true);
    setError("");
    try {
      const pageCategorySlug =
        page === "news" ? "gaming-news" :
        page === "articles" ? "guides" :
        null;

      const pageCategory = pageCategorySlug
        ? categories.find((item) => item.slug === pageCategorySlug)
        : null;

      if (pageCategorySlug && !pageCategory) {
        setTopics([]);
        setTotalTopics(0);
        return;
      }

      const topicOptions = {
        category_id: pageCategorySlug ? pageCategory!.id : selectedCategory ?? undefined,
        q: query.trim() || undefined,
        limit: 100,
        offset: 0,
      };
      const result = selectedTag
        ? await getForumTagTopics(selectedTag, topicOptions)
        : await api.getForumTopics(topicOptions);
      const visibleItems = page === "forum" && selectedCategory === null
        ? result.items.filter((item) =>
            !["guides", "gaming-news"].includes(item.category_slug)
          )
        : result.items;
      const tagsByTopic = await getForumTopicTags(visibleItems.map((item) => item.id));
      setTopics(visibleItems.map((item) => ({
        ...item,
        tags: tagsByTopic[String(item.id)] || [],
      })));
      setTotalTopics(
        page === "forum" && selectedCategory === null
          ? visibleItems.length
          : result.total
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить темы");
    } finally {
      setLoading(false);
    }
  }

  function startCreateTopic() {
    const routeSection = page === "home" ? "forum" : page;
    if (routeSection !== "forum" && routeSection !== "news" && routeSection !== "articles") return;

    const url = new URL(window.location.href);
    url.searchParams.delete("topic");
    url.searchParams.delete("post");
    if (usesHashBasedRoutes()) {
      url.hash = `/${routeSection}/new`;
    } else {
      url.pathname = `/${routeSection}/new`;
      url.hash = "";
    }
    window.history.pushState({ viamucusCreateRoute: true }, "", url.pathname + url.search + url.hash);
    setSelectedTopic(null);
    setPosts([]);
    setEditingTopic(false);
    setNewTitle("");
    setNewText("");
    setNewTags("");
    setNewFiles([]); setRemovedAttachmentIds([]);
    setCreating(true);
    window.dispatchEvent(new Event("popstate"));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeCreateTopic() {
    const routeSection = page === "home" ? "forum" : page;
    const url = new URL(window.location.href);
    url.searchParams.delete("topic");
    url.searchParams.delete("post");
    const basePath = routeSection === "news" || routeSection === "articles" ? `/${routeSection}` : "/forum";
    if (usesHashBasedRoutes()) url.hash = basePath;
    else { url.pathname = basePath; url.hash = ""; }
    window.history.replaceState({ viamucusSection: routeSection }, "", url.pathname + url.search + url.hash);
    setCreating(false);
    window.dispatchEvent(new Event("popstate"));
  }

  function clearTopicView() {
    setSelectedTopic(null);
    setPosts([]);
    setReplyText("");
      setReplyTargetPostId(null);
    setError("");
    setEditingTopic(false);
    setEditingPostId(null);
    setCreating(false);
  }

  function goBackToTopics() {
    if (window.history.state?.viamucusTopicRoute) {
      window.history.back();
      return;
    }

    const url = new URL(window.location.href);
    url.searchParams.delete("topic");
    url.searchParams.delete("post");
    const base = page === "home" ? "/" : `/${page}`;
    if (usesHashBasedRoutes()) url.hash = base;
    else { url.pathname = base; url.hash = ""; }

    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    clearTopicView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function openTopic(topicId: number, updateUrl = true, postId: number | null = null) {
    setLoading(true);
    setError("");
    setCreating(false);
    setEditingTopic(false);
    setEditingPostId(null);

    try {
      // Сначала открываем саму тему.
      const topic = await api.getForumTopic(topicId);

      const currentRoute = topicRouteFromAddress();
      const currentUrl = new URL(window.location.href);
      const hashQuery = currentUrl.hash.includes("?") ? currentUrl.hash.slice(currentUrl.hash.indexOf("?") + 1) : "";
      const hasLegacyTopic = currentUrl.searchParams.has("topic") || new URLSearchParams(hashQuery).has("topic");
      const targetSection: Page = topic.category_slug === "gaming-news" ? "news" : topic.category_slug === "guides" ? "articles" : "forum";
      if (targetSection !== page) onNavigate(targetSection);
      if (updateUrl) {
        writeTopicRoute(topic, targetSection, postId, false);
      } else if ((currentRoute && currentRoute.id === topic.id) || hasLegacyTopic) {
        writeTopicRoute(topic, targetSection, postId ?? topicPostIdFromAddress(), true);
      }

      window.scrollTo({ top: 0, behavior: "smooth" });
      const topicTagMap = await getForumTopicTags([topicId]);
      const loadedTopic = {
        ...topic,
        tags: topicTagMap[String(topicId)] || [],
      };
      setEditTags((loadedTopic.tags || []).map((tag) => `#${tag.name}`).join(" "));


      setSelectedTopic(loadedTopic);
      setPosts([]);
      setReplyText("");
      setReplyTargetPostId(null);

      // Ответы загружаются независимо от открытия темы.
      try {
        const result = await api.getForumPosts(topicId);
        setPosts(result.items);
      } catch (postsError) {
        setError(
          "Тема открыта, но ответы не загрузились: " +
          (postsError instanceof Error ? postsError.message : "ошибка сервера")
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Не удалось открыть тему"
      );
    } finally {
      setLoading(false);
    }
  }



  async function openTopicBySlug(slug: string) {
    setError("");
    try {
      const topic = await api.getForumTopicBySlug(slug);
      await openTopic(topic.id, false);
    } catch (err) {
      setSelectedTopic(null);
      setPosts([]);
      setError(
        err instanceof Error
          ? err.message
          : "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0437\u0430\u0433\u0440\u0443\u0437\u0438\u0442\u044c \u0442\u0435\u043c\u044b"
      );
    }
  }

  // VIAMUCUS_TOPIC_URL_NAVIGATION_V7
  useEffect(() => {
    const scrollToLinkedPost = (postId: number | null) => {
      if (!postId) return;
      window.setTimeout(() => {
        document.getElementById(`post-${postId}`)?.scrollIntoView({
          behavior: "smooth", block: "center",
        });
      }, 180);
    };

    const syncTopicFromUrl = () => {
      const url = new URL(window.location.href);
      const route = topicRouteFromAddress();
      const createRoute = createRouteFromAddress();
      const hashQuery = url.hash.includes("?") ? url.hash.slice(url.hash.indexOf("?") + 1) : "";
      const topicKey = url.searchParams.get("topic") || new URLSearchParams(hashQuery).get("topic") || "";
      const linkedPostId = topicPostIdFromAddress();

      if (createRoute) {
        if (createRoute.section !== page) return;
        setSelectedTopic(null);
        setPosts([]);
        setCreating(true);
        return;
      }

      if (route) {
        void openTopic(route.id, false).then(() => scrollToLinkedPost(linkedPostId));
      } else if (/^\d+$/.test(topicKey)) {
        void openTopic(Number(topicKey), false).then(() => scrollToLinkedPost(linkedPostId));
      } else if (topicKey) {
        void openTopicBySlug(topicKey);
      } else {
        clearTopicView();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };

    window.addEventListener("popstate", syncTopicFromUrl);
    window.addEventListener("hashchange", syncTopicFromUrl);
    syncTopicFromUrl();

    return () => {
      window.removeEventListener("popstate", syncTopicFromUrl);
      window.removeEventListener("hashchange", syncTopicFromUrl);
    };
  }, []);

  useEffect(() => {
    const route = topicRouteFromAddress();
    const createRoute = createRouteFromAddress();
    const currentUrl = new URL(window.location.href);
    const hashQuery = currentUrl.hash.includes("?") ? currentUrl.hash.slice(currentUrl.hash.indexOf("?") + 1) : "";
    const hasLegacyTopic = currentUrl.searchParams.has("topic") || new URLSearchParams(hashQuery).has("topic");
    if ((route && route.section === page) || (createRoute && createRoute.section === page) || hasLegacyTopic) return;
    clearTopicView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [page]);

  useEffect(() => {
    void loadCategories();
  }, []);

  useEffect(() => {
    let active = true;
    getPopularForumTags()
      .then((items) => {
        if (active) {
          setPopularTags(items);
          setTagSuggestions(items);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const source = editingTopic ? editTags : newTags;
    const match = source.match(/(?:^|\\s)#([\\p{L}\\p{N}_]{1,30})$/u);

    if (!match || !match[1]) {
      setTagSuggestions(popularTags);
      return;
    }

    const timer = window.setTimeout(() => {
      getForumTags(match[1])
        .then(setTagSuggestions)
        .catch(() => {});
    }, 180);

    return () => window.clearTimeout(timer);
  }, [newTags, editTags, editingTopic, popularTags]);


  useEffect(() => {
    const topicPages: Page[] = ["home", "forum", "news", "articles"];
    if (topicPages.includes(page) && !selectedTopic && !creating) void loadTopics();
  }, [selectedCategory, query, selectedTopic, creating, page, categories, selectedTag]);

  useEffect(() => {
    if (page !== "privacy") return;

    let active = true;
    setPrivacyLoading(true);
    setPrivacyNotice("");
    api.getPrivacySettings()
      .then((result) => { if (active) setPrivacySettings(result); })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Не удалось загрузить настройки конфиденциальности");
      })
      .finally(() => { if (active) setPrivacyLoading(false); });

    return () => { active = false; };
  }, [page]);

  useEffect(() => {
    if (page !== "profile") return;

    let active = true;
    setProfileLoading(true);
    setError("");

    api.getProfile()
      .then((result) => {
        if (active) setProfile(result);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Не удалось загрузить профиль");
        }
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page]);

  useEffect(() => {
    if (page !== "profile") return;
    let active = true;
    api.getAccountDeletionStatus()
      .then((result) => { if (active) setAccountDeletion(result); })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Не удалось проверить статус удаления профиля");
      });
    return () => { active = false; };
  }, [page]);

  // VIAMUCUS_LOAD_ALL_USERS_EFFECT
  useEffect(() => {
    if (page !== "users") return;

    let active = true;
    setAllUsersLoading(true);

    getForumUsers(500)
      .then((result) => {
        if (active) { console.log("[VIAMUCUS directory]", { total: result.total, received: result.items?.length }); setAllUsers(result.items); }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Не удалось загрузить участников");
        }
      })
      .finally(() => {
        if (active) setAllUsersLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page]);

  const heading: Record<Page, string> = {
    home: "Главная",
    forum: "Форум",
    news: "Новости",
    articles: "Статьи",
    users: "Пользователи",
    profile: "Мой профиль",
    privacy: "Настройки конфиденциальности",
    policy: "Политика конфиденциальности",
  };


  const pageHeroCopy: Record<Page, { kicker: string; description: string }> = {
    home: {
      kicker: "GAMING PLATFORM",
      description: "\u041e\u0431\u0441\u0443\u0436\u0434\u0430\u0439\u0442\u0435 \u0438\u0433\u0440\u044b, \u0434\u0435\u043b\u0438\u0442\u0435\u0441\u044c \u043e\u043f\u044b\u0442\u043e\u043c, \u043d\u0430\u0445\u043e\u0434\u0438\u0442\u0435 \u0435\u0434\u0438\u043d\u043e\u043c\u044b\u0448\u043b\u0435\u043d\u043d\u0438\u043a\u043e\u0432 \u0438 \u0441\u043e\u0437\u0434\u0430\u0432\u0430\u0439\u0442\u0435 \u0441\u043e\u0431\u0441\u0442\u0432\u0435\u043d\u043d\u044b\u0435 \u0442\u0435\u043c\u044b.",
    },
    forum: {
      kicker: "GAMING DISCUSSIONS",
      description: "\u0421\u043e\u0437\u0434\u0430\u0432\u0430\u0439\u0442\u0435 \u0442\u0435\u043c\u044b, \u0437\u0430\u0434\u0430\u0432\u0430\u0439\u0442\u0435 \u0432\u043e\u043f\u0440\u043e\u0441\u044b, \u0434\u0435\u043b\u0438\u0442\u0435\u0441\u044c \u043c\u043d\u0435\u043d\u0438\u044f\u043c\u0438 \u0438 \u0443\u0447\u0430\u0441\u0442\u0432\u0443\u0439\u0442\u0435 \u0432 \u0434\u0438\u0441\u043a\u0443\u0441\u0441\u0438\u044f\u0445 \u043e\u0431 \u0438\u0433\u0440\u0430\u0445.",
    },
    news: {
      kicker: "LATEST GAMING NEWS",
      description: "\u0421\u043b\u0435\u0434\u0438\u0442\u0435 \u0437\u0430 \u043e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u044f\u043c\u0438 \u0438\u0433\u0440, \u0430\u043d\u043e\u043d\u0441\u0430\u043c\u0438, \u0441\u043e\u0431\u044b\u0442\u0438\u044f\u043c\u0438, \u0440\u0435\u043b\u0438\u0437\u0430\u043c\u0438 \u0438 \u0432\u0430\u0436\u043d\u044b\u043c\u0438 \u043d\u043e\u0432\u043e\u0441\u0442\u044f\u043c\u0438 \u0438\u043d\u0434\u0443\u0441\u0442\u0440\u0438\u0438.",
    },
    articles: {
      kicker: "PHOTO ESSAYS AND DEEP DIVES",
      description: "Создавайте подробные материалы с фотографиями, подписями, структурированным разбором изображений, ссылками и форматированным текстом.",
    },
    users: {
      kicker: "VIAMUCUS MEMBERS",
      description: "\u041d\u0430\u0445\u043e\u0434\u0438\u0442\u0435 \u0434\u0440\u0443\u0433\u0438\u0445 \u0438\u0433\u0440\u043e\u043a\u043e\u0432, \u0437\u043d\u0430\u043a\u043e\u043c\u044c\u0442\u0435\u0441\u044c \u0441 \u0443\u0447\u0430\u0441\u0442\u043d\u0438\u043a\u0430\u043c\u0438 \u0438 \u043e\u0442\u043a\u0440\u044b\u0432\u0430\u0439\u0442\u0435 \u043d\u043e\u0432\u044b\u0435 \u0438\u0433\u0440\u043e\u0432\u044b\u0435 \u0437\u043d\u0430\u043a\u043e\u043c\u0441\u0442\u0432\u0430.",
    },
    profile: {
      kicker: "YOUR ACCOUNT",
      description: "\u0423\u043f\u0440\u0430\u0432\u043b\u044f\u0439\u0442\u0435 \u0441\u0432\u043e\u0438\u043c \u043f\u0440\u043e\u0444\u0438\u043b\u0435\u043c \u0438 \u043d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\u0430\u043c\u0438 \u0430\u043a\u043a\u0430\u0443\u043d\u0442\u0430.",
    },
    privacy: {
      kicker: "ACCOUNT PRIVACY",
      description: "Управляйте видимостью профиля, онлайн-статуса и запросами в друзья.",
    },
    policy: {
      kicker: "VIAMUCUS POLICY",
      description: "Информация о данных, которые используются в VIAMUCUS, и настройках их видимости.",
    },  };

  const canManageTopic = Boolean(
    selectedTopic && (selectedTopic.author_id === userId || userIsAdmin),
  );

  function startEditTopic() {
    if (!selectedTopic) return;
    setEditTitle(selectedTopic.title);
    setEditContent(selectedTopic.content);
    setEditingTopic(true);
  }

  async function createTopic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const requiredSlug =
      page === "news" ? "gaming-news" :
      page === "articles" ? "guides" :
      null;

    const requiredCategory = requiredSlug
      ? categories.find((item) => item.slug === requiredSlug)
      : null;

    if (requiredSlug && !requiredCategory) {
      setError("Не найдена категория для этого раздела. Обновите список категорий.");
      return;
    }

    const categoryId = requiredCategory?.id ?? newCategory;

    if (!newTitle.trim() || !richTextPlainLength(newText) || categoryId === "") return;
    if (richTextPlainLength(newText) < 10) { setError("Текст публикации должен содержать не менее 10 символов."); return; }

    setSaving(true);
    setError("");
    try {
      const topic = await api.createForumTopic({
        category_id: Number(categoryId),
        title: newTitle.trim(),
        content: normalizeRichText(newText).trim(),
      });
      if (!topic || typeof topic.id !== "number") {
        throw new Error("?????? ?? ?????? ID ????????? ????.");
      }
      await setForumTopicTags(topic.id, parseForumHashtags(newTags), false);
      setNewTags("");
      for (const file of newFiles) {
        for (const attId of removedAttachmentIds) { await api.deleteForumAttachment(attId); }
      setRemovedAttachmentIds([]);
      await api.uploadForumAttachment("topic", topic.id, file);
      }
      setNewFiles([]); setRemovedAttachmentIds([]);
      setNewTitle("");
      setNewText("");
      setCreating(false);
      setSelectedCategory(null);
      await openTopic(topic.id);
      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось создать тему");
    } finally {
      setSaving(false);
    }
  }


  async function saveForumTopicTags(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTopic) return;

    setSaving(true);
    setError("");
    try {
      const result = await setForumTopicTags(
        selectedTopic.id,
        parseForumHashtags(editTags)
      );
      setSelectedTopic({
        ...selectedTopic,
        tags: result.tags,
        edited_at: result.edited_at,
        updated_at: result.updated_at,
      });
      setEditTags(result.tags.map((tag) => `#${tag.name}`).join(" "));
      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить хештеги");
    } finally {
      setSaving(false);
    }
  }

  async function saveTopic(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTopic) return;
    if (richTextPlainLength(editContent) < 10) {
      setError("Текст публикации должен содержать не менее 10 символов.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      const updated = await api.updateForumTopic(selectedTopic.id, {
        title: editTitle.trim(),
        content: normalizeRichText(editContent).trim(),
      });
      setSelectedTopic(updated);
      setEditingTopic(false);

      const currentRoute = topicRouteFromAddress();
      const currentUrl = new URL(window.location.href);
      if ((currentRoute && currentRoute.id === updated.id) || currentUrl.searchParams.has("topic")) {
        writeTopicRoute(updated, page, topicPostIdFromAddress(), true);
      }

      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось изменить тему");
    } finally {
      setSaving(false);
    }
  }

  async function deleteTopic() {
    if (!selectedTopic || !window.confirm("Удалить эту тему и все её ответы?")) return;

    setSaving(true);
    setError("");
    try {
      await api.deleteForumTopic(selectedTopic.id);
      setSelectedTopic(null);
      setPosts([]);
      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось удалить тему");
    } finally {
      setSaving(false);
    }
  }

  async function createPost(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedTopic || !replyText.trim()) return;

    setSaving(true);
    setError("");
    try {
      const createdPost = await api.createForumPost(selectedTopic.id, replyText.trim(), replyTargetPostId !== null && replyTargetPostId > 0 ? replyTargetPostId : null);
      for (const file of replyFiles) {
        await api.uploadForumAttachment("post", createdPost.id, file);
      }
      setReplyFiles([]);
      setReplyText("");
      setReplyTargetPostId(null);
      const result = await api.getForumPosts(selectedTopic.id);
      setPosts(result.items);
      const updatedTopic = await api.getForumTopic(selectedTopic.id);
      setSelectedTopic(updatedTopic);
      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отправить ответ");
    } finally {
      setSaving(false);
    }
  }

  async function votePost(postId: number, vote: 1 | -1) {
    if (!selectedTopic) return;

    const currentPost = posts.find((item) => item.id === postId);
    const nextVote = currentPost?.my_vote === vote ? null : vote;

    try {
      await api.voteForumPost(postId, nextVote);
      const result = await api.getForumPosts(selectedTopic.id);
      setPosts(result.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u043e\u0442\u043f\u0440\u0430\u0432\u0438\u0442\u044c \u043e\u0442\u0432\u0435\u0442");
    }
  }

  async function savePost(postId: number) {
    if (!editPostContent.trim()) return;

    setSaving(true);
    setError("");
    try {
      await api.updateForumPost(postId, editPostContent.trim());
      setEditingPostId(null);
      const result = await api.getForumPosts(selectedTopic!.id);
      setPosts(result.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось изменить ответ");
    } finally {
      setSaving(false);
    }
  }

  async function deletePost(postId: number) {
    if (!window.confirm("Удалить этот ответ?")) return;

    setSaving(true);
    setError("");
    try {
      await api.deleteForumPost(postId);
      const result = await api.getForumPosts(selectedTopic!.id);
      setPosts(result.items);
      const updatedTopic = await api.getForumTopic(selectedTopic!.id);
      setSelectedTopic(updatedTopic);
      await loadTopics();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось удалить ответ");
    } finally {
      setSaving(false);
    }
  }


  async function openAllHashtags() {
    setShowAllHashtags(true);
    setAllHashtagsLoading(true);
    setHashtagDirectoryQuery("");

    try {
      const result = await getForumTags("", 5000);
      setAllHashtags(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось загрузить хештеги");
    } finally {
      setAllHashtagsLoading(false);
    }
  }

  async function searchUsers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const normalizedQuery = userQuery.trim();

    if (!normalizedQuery) {
      setFoundUsers([]);
      setUsersSearched(false);
      setError("");
      return;
    }

    if (normalizedQuery.length < 2) {
      setFoundUsers([]);
      setUsersSearched(false);
      setError("Введите минимум 2 символа для поиска.");
      return;
    }

    setSearchLoading(true);
    setError("");

    try {
      const result = await api.search(normalizedQuery);
      setFoundUsers(result.users ?? []);
      setUsersSearched(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось выполнить поиск");
    } finally {
      setSearchLoading(false);
    }
  }


  // VIAMUCUS_LOCAL_PROFILE_PHOTO_V2
  async function handleAvatarFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";

    if (!file) return;

    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

    if (!allowedTypes.includes(file.type)) {
      setError("\u0412\u044b\u0431\u0435\u0440\u0438 JPG, PNG \u0438\u043b\u0438 WebP.");
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setError("\u0424\u0430\u0439\u043b \u043d\u0435 \u0434\u043e\u043b\u0436\u0435\u043d \u043f\u0440\u0435\u0432\u044b\u0448\u0430\u0442\u044c 15 \u041c\u0411.");
      return;
    }

    setAvatarProcessing(true);
    setError("");

    let bitmap: ImageBitmap | undefined;

    try {
      bitmap = await createImageBitmap(file);

      const canvas = document.createElement("canvas");
      let scale = Math.min(
        1,
        512 / Math.max(bitmap.width, bitmap.height)
      );

      let finalDataUrl = "";

      for (let attempt = 0; attempt < 10; attempt++) {
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));

        canvas.width = width;
        canvas.height = height;

        const context = canvas.getContext("2d");
        if (!context) {
          throw new Error("Canvas is unavailable.");
        }

        context.drawImage(bitmap, 0, 0, width, height);

        const quality = Math.max(0.48, 0.86 - attempt * 0.05);
        const candidate = canvas.toDataURL("image/webp", quality);

        if (candidate.length <= 380000) {
          finalDataUrl = candidate;
          break;
        }

        scale *= 0.82;
      }

      if (!finalDataUrl) {
        throw new Error(
          "\u0424\u043e\u0442\u043e \u0441\u043b\u0438\u0448\u043a\u043e\u043c \u0431\u043e\u043b\u044c\u0448\u043e\u0435 \u0434\u0430\u0436\u0435 \u043f\u043e\u0441\u043b\u0435 \u0441\u0436\u0430\u0442\u0438\u044f."
        );
      }

      setProfile((current) =>
        current
          ? { ...current, avatar_url: finalDataUrl }
          : current
      );

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u043e\u0431\u0440\u0430\u0431\u043e\u0442\u0430\u0442\u044c \u0444\u043e\u0442\u043e."
      );
    } finally {
      bitmap?.close();
      setAvatarProcessing(false);
    }
  }

  async function savePrivacySettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!privacySettings) return;

    setPrivacySaving(true);
    setError("");
    setPrivacyNotice("");
    try {
      const updated = await api.updatePrivacySettings({
        profile_visibility: privacySettings.profile_visibility,
        show_status: privacySettings.show_status,
        show_friends: privacySettings.show_friends,
        allow_friend_requests: privacySettings.allow_friend_requests,
      });
      setPrivacySettings(updated);
      setPrivacyNotice("Настройки конфиденциальности сохранены.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить настройки конфиденциальности");
    } finally {
      setPrivacySaving(false);
    }
  }

  async function submitAccountDeletion() {
    if (!deletionPassword || deletionConfirmation.trim().toUpperCase() !== "УДАЛИТЬ") return;
    setDeletionBusy(true);
    setError("");
    setDeletionNotice("");
    try {
      const result = await api.requestAccountDeletion(deletionPassword, deletionConfirmation.trim());
      const status = await api.getAccountDeletionStatus();
      setAccountDeletion(status);
      setDeletionDialog(null);
      setDeletionPassword("");
      setDeletionConfirmation("");
      setDeletionNotice(
        "Запрос принят. Удаление профиля запланировано на " +
        (result.scheduled_for || status.scheduled_for || "") +
        ". До этой даты его можно отменить после подтверждения пароля."
      );
      await loadNotifications();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось запланировать удаление профиля");
    } finally {
      setDeletionBusy(false);
    }
  }

  async function restoreAccount() {
    if (!deletionPassword) return;
    setDeletionBusy(true);
    setError("");
    setDeletionNotice("");
    try {
      await api.cancelAccountDeletion(deletionPassword);
      const status = await api.getAccountDeletionStatus();
      setAccountDeletion(status);
      setDeletionDialog(null);
      setDeletionPassword("");
      setDeletionConfirmation("");
      setDeletionNotice("Запрос на удаление отменён. Профиль восстановлен.");
      await loadNotifications();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось отменить удаление профиля");
    } finally {
      setDeletionBusy(false);
    }
  }

  async function changeAccountEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accountEmailPassword || !accountEmailNew.trim()) return;

    setAccountEmailBusy(true);
    setAccountSecurityError("");
    setAccountSecurityNotice("");
    setError("");
    try {
      const result = await api.changeAccountEmail(accountEmailPassword, accountEmailNew.trim());
      setProfile((current) => current ? { ...current, email: result.email } : current);
      setAccountEmailPassword("");
      setAccountEmailNew("");
      setAccountSecurityNotice("Адрес электронной почты обновлён. Проверочное письмо не отправляется.");
    } catch (err) {
      setAccountSecurityError(err instanceof Error ? err.message : "Не удалось изменить адрес электронной почты.");
    } finally {
      setAccountEmailBusy(false);
    }
  }

  async function changeAccountPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accountPasswordCurrent || !accountPasswordNew) return;

    if (accountPasswordNew !== accountPasswordConfirm) {
      setAccountSecurityError("Новый пароль и его подтверждение не совпадают.");
      setAccountSecurityNotice("");
      return;
    }

    setAccountPasswordBusy(true);
    setAccountSecurityError("");
    setAccountSecurityNotice("");
    setError("");
    try {
      await api.changeAccountPassword(accountPasswordCurrent, accountPasswordNew);
      setAccountPasswordCurrent("");
      setAccountPasswordNew("");
      setAccountPasswordConfirm("");
      setAccountSecurityNotice("Пароль изменён. При следующем входе используйте новый пароль.");
    } catch (err) {
      setAccountSecurityError(err instanceof Error ? err.message : "Не удалось изменить пароль.");
    } finally {
      setAccountPasswordBusy(false);
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) return;

    setProfileSaving(true);
    setError("");

    try {
      const updated = await api.updateProfile({
        display_name: profile.display_name,
        bio: profile.bio,
        avatar_url: profile.avatar_url,
        status: profile.status,
      });

      setProfile(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сохранить профиль");
    } finally {
      setProfileSaving(false);
    }
  }

  return (
    <main className="forum-shell">
      <div className="forum-content">
        <nav className="forum-breadcrumb" aria-label={"Форум"}>
          <button
            type="button"
            className="forum-breadcrumb-link forum-breadcrumb-brand"
            onClick={() => { clearTopicView(); onNavigate("home"); }}
            title={"\u041d\u0430 \u0433\u043b\u0430\u0432\u043d\u0443\u044e"}
          >
            VIAMUCUS
          </button>

          <span className="forum-breadcrumb-separator">/</span>

          <button
            type="button"
            className="forum-breadcrumb-link"
            onClick={() => {
              if (page !== "forum") {
                clearTopicView();
                onNavigate("forum");
              } else {
                const url = new URL(window.location.href);
                url.searchParams.delete("topic");
                url.searchParams.delete("post");
                if (usesHashBasedRoutes()) url.hash = "/forum";
                else { url.pathname = "/forum"; url.hash = ""; }
                window.history.replaceState({ viamucusSection: "forum" }, "", url.pathname + url.search + url.hash);
                clearTopicView();
                window.dispatchEvent(new Event("popstate"));
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
            }}
            title={"\u0420\u0430\u0437\u0434\u0435\u043b: " + heading[page]}
          >
            {heading[page]}
          </button>

          {selectedTopic && (
            <>
              <span className="forum-breadcrumb-separator">/</span>
              <button
                type="button"
                className="forum-breadcrumb-link forum-breadcrumb-topic"
                onClick={() => void openTopic(selectedTopic.id)}
                title={"\u041e\u0442\u043a\u0440\u044b\u0442\u044c \u0442\u0435\u043c\u0443"}
              >
                {selectedTopic.title}
              </button>
            </>
          )}
        </nav>
        <div className="forum-notifications" ref={notificationsRef}>
          <button
            type="button"
            className="forum-notifications-toggle"
            onClick={() => {
              setNotificationsOpen((open) => !open);
              void loadNotifications();
            }}
            aria-expanded={notificationsOpen}
          >
            Уведомления
            {notificationsUnread > 0 && (
              <span className="forum-notifications-count">{notificationsUnread}</span>
            )}
          </button>

          {notificationsOpen && (
            <section className="forum-notifications-panel">
              <div className="forum-notifications-header">
                <strong>Уведомления</strong>
                <button type="button" onClick={() => void markAllNotificationsRead()}>
                  Прочитать все
                </button>
              </div>
              {notificationsLoading && <p>Загрузка...</p>}
              {!notificationsLoading && notifications.length === 0 && (
                <p>Пока нет уведомлений.</p>
              )}
              {notifications.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`forum-notification-item${item.is_read ? "" : " is-unread"}`}
                  onClick={() => void openNotification(item)}
                >
                  <strong>{item.title}</strong>
                  {item.body && <span>{item.body}</span>}
                  <small>{item.created_at}</small>
                </button>
              ))}
            </section>
          )}
        </div>

        {error && (
          <div className="forum-error">
            <span>{error}</span>
            <button onClick={() => setError("")}>Закрыть</button>
          </div>
        )}

        {selectedTopic ? (
          <section className="topic-detail">
            <div className="forum-topic-navigation">
  <button
    type="button"
    className="forum-back"
    onClick={goBackToTopics}
  >
    ← К списку тем
  </button>

  <div className="forum-topic-switcher">
    <button
      type="button"
      disabled={topics.findIndex((item) => item.id === selectedTopic?.id) <= 0}
      onClick={() => {
        const index = topics.findIndex((item) => item.id === selectedTopic?.id);
        if (index > 0) void openTopic(topics[index - 1].id);
      }}
    >
      ← Предыдущая
    </button>

    <button
      type="button"
      disabled={
        topics.findIndex((item) => item.id === selectedTopic?.id) < 0 ||
        topics.findIndex((item) => item.id === selectedTopic?.id) >= topics.length - 1
      }
      onClick={() => {
        const index = topics.findIndex((item) => item.id === selectedTopic?.id);
        if (index >= 0 && index < topics.length - 1) {
          void openTopic(topics[index + 1].id);
        }
      }}
    >
      Следующая →
    </button>
  </div>
</div>

            <div className="forum-kicker">
              {selectedTopic.is_locked ? "Тема закрыта" : "Обсуждение"}
            </div>

            {editingTopic ? (
              <form className="forum-edit-form" onSubmit={saveTopic}>
                <label>{page === "articles" ? "Название статьи" : "Заголовок"}
                  <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} minLength={5} maxLength={140} required />
                </label>
                <label>Текст публикации</label>
                <RichTextEditor
                  value={editContent}
                  onChange={setEditContent}
                  articleMode={page === "articles"}
                  placeholder="Отредактируйте текст публикации..."
                />
                {page === "articles" && (
                  <small className="article-editor-hint">Используйте форматирование и добавляйте подписи, факты и выводы к каждому фото. Предпросмотр появится после сохранения.</small>
                )}
                <div className="create-actions">
                  <button type="button" className="forum-secondary" onClick={() => setEditingTopic(false)}>Отмена</button>
                  <button type="submit" className="forum-primary" disabled={saving}>Сохранить</button>
                </div>
              </form>
            ) : (
              <>
                <h1>{selectedTopic.title}</h1>
                <div className="topic-author">
                  <div className="forum-avatar">{selectedTopic.author.slice(0, 1).toUpperCase()}</div>
                  <div>
                    <strong>{selectedTopic.author}</strong>
                    <small>{formatDate(selectedTopic.created_at)}</small>
                    {selectedTopic.edited_at && (
                      <small className="forum-edited-marker">Редактировано {formatDateOnly(selectedTopic.edited_at)}</small>
                    )}
                  </div>
                </div>
                <button type="button" className="forum-back-to-topics" onClick={goBackToTopics}>← К списку тем</button><article className={page === "articles" ? "topic-post article-detail-post" : "topic-post"}>
                  <div className={page === "articles" ? "article-detail-media" : undefined}>
                    <TopicAttachmentPreview topicId={selectedTopic.id} showVideoPreview />
                  </div>
                  {renderRichText(selectedTopic.content)}
                
                <HashtagChips tags={selectedTopic.tags || []} onSelect={selectForumTag} />
                {canManageTopic && (
                  <form className="forum-edit-hashtags" onSubmit={saveForumTopicTags}>
                    <label>Изменить хештеги публикации
                      <input
                        value={editTags}
                        onChange={(event) => setEditTags(event.target.value)}
                        placeholder="#PUBG #Тактика #Гайд"
                        list="viamucus-hashtag-suggestions"
                      />
                      <small>Чтобы удалить тег, уберите его из строки и сохраните.</small>
                    </label>
                    <datalist id="viamucus-hashtag-suggestions">
                      {tagSuggestions.map((tag) => <option key={tag.id} value={`#${tag.name}`} />)}
                    </datalist>
                    <button type="submit" disabled={saving}>Сохранить хештеги</button>
                  </form>
                )}
</article>
                <AttachmentList
                  attachments={selectedTopic.attachments}
                  onDownload={(id, name) => void api.downloadForumAttachment(id, name).catch((err) => setError(err.message))}
                />
                {canManageTopic && (
                  <div className="forum-manage-actions">
                    <button className="forum-secondary" onClick={startEditTopic}>Редактировать тему</button>
                    <button className="forum-danger" onClick={deleteTopic} disabled={saving}>Удалить тему</button>
                  </div>
                )}
              </>
            )}

            <div className="topic-actions">
              <span>◌ {selectedTopic.views} просмотров</span>
              <span>▤ {selectedTopic.replies} ответов</span>
            </div>

            <div className="forum-section-title">
              <h2>Обсуждение</h2>
              <span>{posts.length} ответов</span>
            </div>

            <div className="forum-post-list">
              {(() => {
                const childrenByParent = new Map<number, ForumPost[]>();

                posts.forEach((item) => {
                  if (item.parent_post_id != null) {
                    const siblings = childrenByParent.get(item.parent_post_id) ?? [];
                    siblings.push(item);
                    childrenByParent.set(item.parent_post_id, siblings);
                  }
                });

                const renderPost = (post: ForumPost, depth = 0) => {
                  const canManagePost = post.author_id === userId || userIsAdmin;

                  return (
                    <div className="forum-post-tree-item" key={post.id}>
                      <article className="forum-post-card" id={`post-${post.id}`}>
                        <div className="forum-post-heading">
                          <div className="forum-avatar">{post.author.slice(0, 1).toUpperCase()}</div>
                          <div>
                            <strong>{post.display_name || post.author}</strong>
                            <button
                              type="button"
                              className="forum-post-username forum-mention-link"
                              onClick={() => void openPublicProfile(post.author)}
                            >
                              @{post.author}
                            </button>
                            <small>{formatDate(post.created_at)}</small>
                            {post.edited_at && (
                              <small className="forum-edited-marker">Редактировано {formatDateOnly(post.edited_at)}</small>
                            )}
                          </div>
                        </div>

                        {editingPostId === post.id ? (
                          <div className="forum-edit-form">
                            <textarea value={editPostContent} onChange={(e) => setEditPostContent(e.target.value)} rows={5} maxLength={10000} />
                            <div className="create-actions">
                              <button className="forum-secondary" onClick={() => setEditingPostId(null)}>Отмена</button>
                              <button className="forum-primary" onClick={() => void savePost(post.id)} disabled={saving}>Сохранить</button>
                            </div>
                          </div>
                        ) : (
                          <div className="forum-post-content">
                            <ForumAttachmentPreview attachments={(post as any).attachments || []} />
                            {post.content.split("\n").map((line, index) => (
                              <p key={index}>
                                {line
                                  ? line.split(/(@[A-Za-z0-9_]{3,32})/g).map((part, partIndex) =>
                                      /^@[A-Za-z0-9_]{3,32}$/.test(part) ? (
                                        <button
                                          key={partIndex}
                                          type="button"
                                          className="forum-mention-link"
                                          onClick={() => void openPublicProfile(part.slice(1))}
                                        >
                                          {part}
                                        </button>
                                      ) : part
                                    )
                                  : "\u00a0"}
                              </p>
                            ))}
                          </div>
                        )}
                        <AttachmentList
                          attachments={post.attachments}
                          onDownload={(id, name) => void api.downloadForumAttachment(id, name).catch((err) => setError(err.message))}
                        />

                        <div className="forum-post-actions">
                          <div className="forum-vote-actions">
                            <button
                              type="button"
                              className={`forum-vote-button${post.my_vote === 1 ? " is-active" : ""}`}
                              aria-pressed={post.my_vote === 1}
                              onClick={() => void votePost(post.id, 1)}
                            >
                              {"\u{1F44D}"} {post.likes ?? 0}
                            </button>
                            <button
                              type="button"
                              className={`forum-vote-button${post.my_vote === -1 ? " is-active" : ""}`}
                              aria-pressed={post.my_vote === -1}
                              onClick={() => void votePost(post.id, -1)}
                            >
                              {"\u{1F44E}"} {post.dislikes ?? 0}
                            </button>
                          </div>
                          <button
                            type="button"
                            className="forum-share-button"
                            onClick={() => void sharePost(post.id)}
                            title="Поделиться прямой ссылкой на комментарий"
                            aria-label="Поделиться ссылкой на комментарий"
                          >
                            <span aria-hidden="true">↗</span>
                          </button>
                          {!selectedTopic.is_locked && (
                            <button
                              className="forum-secondary"
                              onClick={() => {
                                setReplyTargetPostId(post.id);
                                setReplyText(`@${post.author} `);
                                setReplyFiles([]);
                              }}
                            >
                              {"\u041e\u0442\u0432\u0435\u0442\u0438\u0442\u044c"}
                            </button>
                          )}

                          {canManagePost && editingPostId !== post.id && (
                            <div className="forum-manage-actions">
                              <button className="forum-secondary" onClick={() => {
                                setEditingPostId(post.id);
                                setEditPostContent(post.content);
                              }}>Изменить</button>
                              <button className="forum-danger" onClick={() => void deletePost(post.id)} disabled={saving}>Удалить</button>
                            </div>
                          )}
                        </div>
                        {shareNoticePostId === post.id && shareNotice && (
                          <small className="forum-share-notice">{shareNotice}</small>
                        )}
                      </article>

                      {replyTargetPostId === post.id && !selectedTopic.is_locked && (
                        <form className="forum-inline-reply-form" onSubmit={createPost}>
                          <h4>{"\u041e\u0442\u0432\u0435\u0442 \u043d\u0430 \u043a\u043e\u043c\u043c\u0435\u043d\u0442\u0430\u0440\u0438\u0439"}</h4>
                          <textarea
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder={"\u041d\u0430\u043f\u0438\u0448\u0438\u0442\u0435 \u043e\u0442\u0432\u0435\u0442..."}
                            rows={4}
                            maxLength={10000}
                            required
                          />
                          <label className="forum-file-picker">
                            {"\u041f\u0440\u0438\u043a\u0440\u0435\u043f\u0438\u0442\u044c \u0444\u0430\u0439\u043b\u044b"}
                            <input
                              type="file"
                              multiple
                              accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.mp3,.wav,.ogg,.mp4,.webm,.mov"
                              onChange={(e) => setReplyFiles(Array.from(e.target.files ?? []).slice(0, 5))}
                            />
                            {replyFiles.length > 0 && <small>Выбрано файлов: {replyFiles.length}</small>}
                          </label>
                          <div className="create-actions">
                            <button
                              className="forum-secondary"
                              type="button"
                              onClick={() => {
                                setReplyTargetPostId(null);
                                setReplyText("");
                                setReplyFiles([]);
                              }}
                            >
                              Отмена
                            </button>
                            <button className="forum-primary" type="submit" disabled={saving || !replyText.trim()}>
                              {saving ? "Отправка..." : "Отправить ответ"}
                            </button>
                          </div>
                        </form>
                      )}

                      {(childrenByParent.get(post.id) ?? []).map((child) => renderPost(child, depth + 1))}
                    </div>
                  );
                };

                const rootPosts = posts.filter(
                  (item) => item.parent_post_id == null || !posts.some((candidate) => candidate.id === item.parent_post_id)
                );

                return rootPosts.map((post) => renderPost(post));
              })()}              {!posts.length && <div className="forum-empty">Пока нет ответов. Начните обсуждение.</div>}
            </div>

            {selectedTopic.is_locked ? (
              <div className="forum-empty">Эта тема закрыта для новых ответов.</div>
            ) : replyTargetPostId === null ? (
              <button type="button" className="forum-primary forum-add-comment-button"
                onClick={() => { setReplyTargetPostId(-1); setReplyText(""); setReplyFiles([]); }}>
                Написать комментарий
              </button>
            ) : replyTargetPostId === -1 ? (
              <form className="forum-reply-form" onSubmit={createPost}>
                <h3>Новый комментарий</h3>
                <textarea value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Напишите комментарий..." rows={5} maxLength={10000} required />
                <label className="forum-file-picker">
                  Прикрепить файлы (до 5, максимум 15 МБ каждый)
                  <input type="file" multiple accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.mp3,.wav,.ogg,.mp4,.webm,.mov"
                    onChange={(e) => setReplyFiles(Array.from(e.target.files ?? []).slice(0, 5))} />
                  {replyFiles.length > 0 && <small>Выбрано файлов: {replyFiles.length}</small>}
                </label>
                <div className="create-actions">
                  <button type="button" className="forum-secondary" onClick={() => { setReplyTargetPostId(null); setReplyText(""); setReplyFiles([]); }}>Отмена</button>
                  <button className="forum-primary" type="submit" disabled={saving || !replyText.trim()}>{saving ? "Отправка..." : "Опубликовать комментарий"}</button>
                </div>
              </form>
            ) : null}
          </section>
        ) : creating ? (
          <section className="create-topic">
            <button className="forum-back" onClick={closeCreateTopic}>← Назад к темам</button>
            <div className="forum-kicker">{page === "articles" ? "VIAMUCUS EDITORIAL" : page === "news" ? "VIAMUCUS NEWSROOM" : "FORUM DISCUSSION"}</div>
            <h1>{page === "articles" ? "Новая статья" : "Создать тему"}</h1>
            <p className="forum-subtitle">{page === "articles" ? "Подготовьте материал с фотографиями, структурированным текстом и подробным разбором." : "Поделитесь идеей, задайте вопрос или начните обсуждение."}</p>
            <form onSubmit={createTopic}>
              <label>Заголовок темы
                <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Введите заголовок..." minLength={5} maxLength={140} required />
              </label>
              <label>{page === "articles" ? "Текст статьи" : "Текст публикации"}</label>
              <RichTextEditor
                value={newText}
                onChange={setNewText}
                articleMode={page === "articles"}
                placeholder={page === "articles" ? "Начните с краткого введения, затем добавьте разделы и разбор фотографий..." : "О чём хотите рассказать?"}
              />
              {page === "articles" && (
                <div className="article-editor-hint">
                  <strong>Как оформить фотоматериал</strong>
                  <span>Добавьте фотографии ниже. К каждой фотографии заполните блок «Разбор фото»: объект, детали, композиция, свет, контекст и вывод. Описание вводится автором — автоматический анализ изображения не выполняется.</span>
                </div>
              )}
              <label className="forum-hashtag-input-label">Хештеги
                <input
                  value={newTags}
                  onChange={(event) => setNewTags(event.target.value)}
                  placeholder="#PUBG #Тактика #Гайд"
                  list="viamucus-hashtag-suggestions"
                />
                <small>До 8 тегов. Новые хештеги создаются автоматически.</small>
                <datalist id="viamucus-hashtag-suggestions">
                  {tagSuggestions.map((tag) => <option key={tag.id} value={`#${tag.name}`} />)}
                </datalist>
              </label>

              <label className="forum-file-picker article-photo-picker">
                {page === "articles" ? "Фото и видео к статье (до 5 файлов, максимум 15 МБ каждый)" : "Прикрепить файлы (до 5, максимум 15 МБ каждый)"}
                <input
                  type="file"
                  multiple
                  accept={page === "articles" ? "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" : ".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip,.mp3,.wav,.ogg,.mp4,.webm,.mov"}
                  onChange={(e) => {
                    const chosen = Array.from(e.target.files ?? []);
                    e.currentTarget.value = "";
                    setNewFiles((page === "articles" ? chosen.filter((file) => file.type.startsWith("image/") || file.type.startsWith("video/")) : chosen).slice(0, 5));
                  }}
                />
                {newFiles.length > 0 && <small>Выбрано {newFiles.length} {page === "articles" ? "медиафайлов" : "файлов"}. Перед публикацией можно проверить фото и видео.</small>}
              </label>
              {page === "articles" && (
                <SelectedImagePreviews
                  files={newFiles}
                  onRemove={(index) => setNewFiles((current) => current.filter((_file, currentIndex) => currentIndex !== index))}
                />
              )}
              <div className="create-actions">
                <span>Публикация будет сохранена в базе VIAMUCUS.</span>
                <button type="submit" className="forum-primary" disabled={saving || !categories.length}>
                  {saving ? "Публикация..." : "Опубликовать тему"}
                </button>
              </div>
            </form>
          </section>
        ) : page === "privacy" ? (
          <section className="forum-section privacy-page-section">
            <div className="forum-section-title">
              <div><div className="forum-kicker">ACCOUNT PRIVACY</div><h2>Настройки конфиденциальности</h2></div>
              <button type="button" className="forum-secondary" onClick={() => onNavigate("profile")}>К профилю</button>
            </div>
            {privacyLoading && <div className="forum-empty">Загрузка настроек...</div>}
            {!privacyLoading && privacySettings && (
              <form className="privacy-settings-form" onSubmit={savePrivacySettings}>
                <div className="privacy-setting-card">
                  <label className="privacy-setting-control" htmlFor="privacy-profile-visibility">
                    <span>Видимость профиля</span>
                    <small>Кто может открыть твою публичную страницу.</small>
                  </label>
                  <select id="privacy-profile-visibility" value={privacySettings.profile_visibility}
                    onChange={(event) => setPrivacySettings({ ...privacySettings, profile_visibility: event.target.value as PrivacySettings["profile_visibility"] })}>
                    <option value="everyone">Все пользователи</option>
                    <option value="friends">Только друзья</option>
                    <option value="nobody">Никто, кроме меня</option>
                  </select>
                </div>
                <label className="privacy-setting-card privacy-setting-toggle">
                  <span><strong>Показывать онлайн-статус</strong><small>При отключении другие пользователи не увидят твой статус в профиле и списках друзей.</small></span>
                  <input type="checkbox" checked={privacySettings.show_status}
                    onChange={(event) => setPrivacySettings({ ...privacySettings, show_status: event.target.checked })} />
                </label>
                <label className="privacy-setting-card privacy-setting-toggle">
                  <span><strong>Показывать список друзей</strong><small>При отключении другие пользователи не увидят список твоих друзей в публичном профиле.</small></span>
                  <input type="checkbox" checked={privacySettings.show_friends}
                    onChange={(event) => setPrivacySettings({ ...privacySettings, show_friends: event.target.checked })} />
                </label>
                <label className="privacy-setting-card privacy-setting-toggle">
                  <span><strong>Разрешить запросы в друзья</strong><small>При отключении другие пользователи не смогут отправлять тебе новые запросы в друзья.</small></span>
                  <input type="checkbox" checked={privacySettings.allow_friend_requests}
                    onChange={(event) => setPrivacySettings({ ...privacySettings, allow_friend_requests: event.target.checked })} />
                </label>
                {privacyNotice && <p className="privacy-settings-notice">{privacyNotice}</p>}
                <div className="privacy-settings-actions">
                  <button type="submit" className="forum-primary" disabled={privacySaving}>{privacySaving ? "Сохранение..." : "Сохранить настройки"}</button>
                  <button type="button" className="forum-secondary" onClick={() => onNavigate("policy")}>Политика конфиденциальности</button>
                </div>
              </form>
            )}
            {!privacyLoading && !privacySettings && <div className="forum-empty">Не удалось загрузить настройки. Проверьте подключение к серверу.</div>}
          </section>
        ) : page === "policy" ? (
          <section className="forum-section privacy-policy-page">
            <div className="forum-section-title">
              <div><div className="forum-kicker">VIAMUCUS POLICY</div><h2>Политика конфиденциальности</h2></div>
              <button type="button" className="forum-secondary" onClick={() => onNavigate("privacy")}>Настройки конфиденциальности</button>
            </div>
            <p className="privacy-policy-updated">Описание обработки данных в текущей версии VIAMUCUS.</p>
            <article className="privacy-policy-content">
              <h3>1. Какие данные использует платформа</h3>
              <p>При регистрации VIAMUCUS использует имя пользователя, адрес электронной почты и пароль. Пароль сохраняется в виде хешированного значения. В профиле могут храниться отображаемое имя, фотография, описание и статус.</p>
              <p>При использовании платформы также обрабатываются созданные пользователем темы, публикации, комментарии, голоса, запросы в друзья, личные сообщения, уведомления и обращения к модерации.</p>
              <p>Прикреплённые к публикациям и ответам файлы хранятся в файловом хранилище приложения; сведения о вложениях связаны с записями форума.</p>

              <h3>2. Для чего используются данные</h3>
              <p>Данные аккаунта используются для регистрации, входа и определения пользователя. Информация профиля отображается с учётом выбранных настроек конфиденциальности. Данные форума нужны для публикации и отображения обсуждений, а сведения о друзьях и личных сообщениях — для работы соответствующих функций.</p>

              <h3>3. Настройки видимости</h3>
              <p>В разделе «Настройки конфиденциальности» можно выбрать видимость профиля: для всех пользователей, только для друзей или только для себя. Также можно скрыть онлайн-статус и отключить получение новых запросов в друзья.</p>

              <h3>4. Личные сообщения и доступ</h3>
              <p>Личные сообщения доступны участникам соответствующего диалога. Доступ к защищённым функциям платформы проверяется сервером с использованием авторизации и прав пользователя.</p>

              <h3>5. Хранение данных</h3>
              <p>Основные структурированные данные платформы хранятся в базе SQLite. Загруженные вложения хранятся отдельно на стороне приложения. Для авторизованной сессии используется токен доступа, который клиентское приложение сохраняет в локальном хранилище браузера или оболочки приложения.</p>

              <h3>6. Управление данными</h3>
              <p>Пользователь может изменить доступные сведения профиля и параметры конфиденциальности через интерфейс VIAMUCUS. Эта страница описывает функции, предусмотренные текущей версией приложения.</p>

              <h3>7. Сведения об операторе и сроках хранения</h3>
              <p>В текущей сборке не указаны юридические сведения об операторе платформы, контакт для обращений и отдельные сроки хранения данных. Эти сведения необходимо добавить владельцу платформы до её публичного запуска.</p>
            </article>
            <div className="privacy-settings-actions">
              <button type="button" className="forum-secondary" onClick={() => onNavigate("profile")}>Вернуться к профилю</button>
              <button type="button" className="forum-primary" onClick={() => onNavigate("privacy")}>Открыть настройки конфиденциальности</button>
            </div>
          </section>
        ) : (
          <>
            <section className="forum-hero">
              <div className="forum-hero-copy">
                <div className="forum-kicker">{pageHeroCopy[page].kicker}</div>
                <h1>{page === "home" ? <>Место, где <span>игры</span><br />объединяют людей.</> : heading[page]}</h1>
                <p>{pageHeroCopy[page].description}</p>
                <div className="forum-hero-actions">
                  <button className="forum-primary" onClick={startCreateTopic}>{page === "articles" ? "＋ Создать статью" : "＋ Создать тему"}</button>
                  <button className="forum-secondary" onClick={() => document.getElementById(page === "news" || page === "articles" ? "publication-list" : "forum-topics")?.scrollIntoView({ behavior: "smooth" })}>
                    {page === "forum" ? "Смотреть темы форума" : page === "news" ? "Смотреть новости" : page === "articles" ? "Смотреть статьи" : "Смотреть обсуждения"}
                  </button>
                </div>
              </div>
              <div className="forum-hero-art">
                <div className="orbit orbit-one" />
                <div className="orbit orbit-two" />
                <div className="hero-core">V<span>.</span></div>
                <div className="hero-floating hero-floating-one">GAMES</div>
                <div className="hero-floating hero-floating-two">DISCOVER</div>
              </div>
            </section>

            {/* The old demo statistics were removed: they were not live platform metrics. */}

            {(page === "home" || page === "forum") && (
              <>
                <section className="forum-section" id="forum-topics">
                  <div className="forum-section-title">
                    <div>
                      <div className="forum-kicker">FORUM DISCUSSIONS</div>
                      <h2>Темы форума</h2>
                    </div>
                    <button className="forum-link" onClick={() => {
                      setSelectedCategory(null);
                      setQuery("");
                    }}>Все темы →</button>
                  </div>

                  <div className="forum-toolbar">
                    <div className="forum-search">
                      <span>{"\u2315"}</span>
                      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Поиск по темам..." />
                    </div>
                    <button className="forum-primary" onClick={startCreateTopic}>＋ Новая тема</button>
                  </div>

                  <div className="forum-list-caption">
                    Последние темы · Найдено: {totalTopics}
                  </div>

                  
                  {selectedTag && (
                    <div className="forum-selected-hashtag">
                      <span>Фильтр: #{selectedTag}</span>
                      <button type="button" onClick={() => setSelectedTag(null)}>Сбросить</button>
                    </div>
                  )}
                  {popularTags.length > 0 && (
                    <div className="forum-popular-hashtags">
                      <strong>Популярные хештеги</strong>
                      <button
                        type="button"
                        className="forum-all-hashtags-button"
                        onClick={() => void openAllHashtags()}
                      >
                        Все хештеги
                      </button>
                      <HashtagChips tags={popularTags} onSelect={selectForumTag} />
                    </div>
                  )}

                  <div className="topic-list">
                    {loading && <div className="forum-empty">Загрузка...</div>}
                    {!loading && topics.map((topic) => (
                      <article className="topic-row" key={topic.id} role="link" tabIndex={0}
                        onClick={(event) => {
                          const target = event.target;
                          if (target instanceof Element && target.closest("button, a, input, video, audio, label")) return;
                          void openTopic(topic.id);
                        }}
                        onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void openTopic(topic.id); } }}>
                        <div className="topic-icon">{"\u25C6"}</div>
                        <div className="topic-main">
                          <button type="button" className="topic-row-title-button" onClick={() => void openTopic(topic.id)}>{topic.title}</button>
                          <TopicAttachmentPreview topicId={topic.id} showVideoPreview />
                          <span>{topic.author} <i>{"\u00B7"}</i> {formatDate(topic.created_at)}</span>
                          {topic.edited_at && <small className="forum-edited-marker">Редактировано {formatDateOnly(topic.edited_at)}</small>}
                          <HashtagChips tags={topic.tags || []} onSelect={selectForumTag} />
                        </div>
                        <div className="topic-metric"><strong>{topic.replies}</strong><span>ответов</span></div>
                        <div className="topic-metric"><strong>{topic.views.toLocaleString("ru-RU")}</strong><span>просмотров</span></div>
                        {topic.is_pinned ? <span className="forum-pin">Закреплено</span> : null}
                        <button type="button" className="topic-open-button" aria-label="Открыть тему" onClick={() => void openTopic(topic.id)}>›</button>
                      </article>
                    ))}
                    {!loading && !topics.length && <div className="forum-empty">Тем пока нет. Создайте первую публикацию.</div>}
                  </div>
                </section>


              </>
            )}

            {(page === "news" || page === "articles") && (
              <section className="forum-section" id="publication-list">
                <div className="forum-section-title">
                  <div>
                    <div className="forum-kicker">{page === "news" ? "LATEST UPDATES" : "EDITORIAL"}</div>
                    <h2>{page === "news" ? "Новости игровой индустрии" : "Новые статьи и фотоматериалы"}</h2>
                  </div>
                  <span>{totalTopics} публикаций</span>
                </div>

                
                  {selectedTag && (
                    <div className="forum-selected-hashtag">
                      <span>Фильтр: #{selectedTag}</span>
                      <button type="button" onClick={() => setSelectedTag(null)}>Сбросить</button>
                    </div>
                  )}
                  {popularTags.length > 0 && (
                    <div className="forum-popular-hashtags">
                      <strong>Популярные хештеги</strong>
                      <button
                        type="button"
                        className="forum-all-hashtags-button"
                        onClick={() => void openAllHashtags()}
                      >
                        Все хештеги
                      </button>
                      <HashtagChips tags={popularTags} onSelect={selectForumTag} />
                    </div>
                  )}

                  <div className={page === "articles" ? "article-grid" : "topic-list"}>
                  {loading && <div className="forum-empty">Загрузка публикаций...</div>}

                  {!loading && topics.map((topic) => page === "articles" ? (
                    <article className="article-card" key={topic.id}>
                      <div className="article-card-media">
                        <div className="article-cover-placeholder"><span>VIAMUCUS</span><strong>PHOTO STORY</strong></div>
                        <TopicAttachmentPreview topicId={topic.id} showVideoPreview />
                      </div>
                      <div className="article-card-body">
                        <div className="article-card-meta">
                          <span>{topic.author}</span>
                          <time>{formatDate(topic.created_at)}</time>
                        </div>
                        <button type="button" className="article-card-title" onClick={() => void openTopic(topic.id)}>{topic.title}</button>
                        <p className="article-card-excerpt">{stripArticleMarkup(topic.content).slice(0, 260) || "Откройте материал, чтобы прочитать полный разбор."}</p>
                        {topic.edited_at && <small className="forum-edited-marker">Редактировано {formatDateOnly(topic.edited_at)}</small>}
                        <HashtagChips tags={topic.tags || []} onSelect={selectForumTag} />
                        <div className="article-card-footer">
                          <span>Автор: {topic.author}</span>
                          <span>{topic.views.toLocaleString("ru-RU")} просмотров · {topic.replies} ответов</span>
                          <button type="button" onClick={() => void openTopic(topic.id)}>Читать статью →</button>
                        </div>
                      </div>
                    </article>
                  ) : (
                    <article className="topic-row" key={topic.id} role="link" tabIndex={0}
                      onClick={(event) => {
                        const target = event.target;
                        if (target instanceof Element && target.closest("button, a, input, video, audio, label")) return;
                        void openTopic(topic.id);
                      }}
                      onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void openTopic(topic.id); } }}>
                      <div className="topic-icon">{"\u25C6"}</div>
                      <div className="topic-main">
                        <button type="button" className="topic-row-title-button" onClick={() => void openTopic(topic.id)}>{topic.title}</button>
                        <TopicAttachmentPreview topicId={topic.id} showVideoPreview />
                        <span>{topic.author} <i>{"\u00B7"}</i> {formatDate(topic.created_at)}</span>
                        {topic.edited_at && <small className="forum-edited-marker">Редактировано {formatDateOnly(topic.edited_at)}</small>}
                        <HashtagChips tags={topic.tags || []} onSelect={selectForumTag} />
                      </div>
                      <div className="topic-metric"><strong>{topic.replies}</strong><span>ответов</span></div>
                      <div className="topic-metric"><strong>{topic.views.toLocaleString("ru-RU")}</strong><span>просмотров</span></div>
                      {topic.is_pinned ? <span className="forum-pin">Закреплено</span> : null}
                      <button type="button" className="topic-open-button" aria-label="Открыть публикацию" onClick={() => void openTopic(topic.id)}>›</button>
                    </article>
                  ))}

                  {!loading && !topics.length && (
                    <div className="forum-empty">Публикаций пока нет.</div>
                  )}
                </div>
              </section>
            )}

            {page === "users" && (
              <section className="forum-section">
                <div className="forum-section-title">
                  <div>
                    <div className="forum-kicker">УЧАСТНИКИ</div>
                    <h2>Участники VIAMUCUS</h2>
                  </div>
                </div>

                <form className="directory-search" onSubmit={searchUsers}>
                  <input
                    value={userQuery}
                    onChange={(e) => setUserQuery(e.target.value)}
                    placeholder="Введите имя пользователя..."
                    maxLength={100}
                  />
                  <button className="forum-primary" type="submit" disabled={searchLoading}>
                    {searchLoading ? "Поиск..." : "Найти"}
                  </button>
                </form>

                {allUsersLoading && (
                  <div className="forum-empty">Загрузка участников...</div>
                )}

                {(usersSearched || !allUsersLoading) && (
                  <div className="directory-results">
                    {(usersSearched ? foundUsers : allUsers).map((user) => (
                      <article className="directory-user" key={user.id} role="button" tabIndex={0} onClick={() => void openPublicProfile(user.username)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void openPublicProfile(user.username); } }}>
                        {user.avatar_url ? (
                          <img className="forum-avatar directory-avatar" src={user.avatar_url} alt="" />
                        ) : (
                          <div className="forum-avatar">
                            {(user.display_name || user.username).slice(0, 1).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="directory-user-identity"><strong>{user.display_name || user.username}</strong><button type="button" className="forum-mention-link directory-user-handle" onClick={(event) => { event.stopPropagation(); void openPublicProfile(user.username); }}>@{user.username}</button></div>
                          
                        </div>
                      </article>
                    ))}

                    {(usersSearched ? foundUsers : allUsers).length === 0 && (
                      <div className="forum-empty">
                        {usersSearched ? "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u0438 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u044B." : "\u041F\u043E\u043A\u0430 \u043D\u0435\u0442 \u0437\u0430\u0440\u0435\u0433\u0438\u0441\u0442\u0440\u0438\u0440\u043E\u0432\u0430\u043D\u043D\u044B\u0445 \u0443\u0447\u0430\u0441\u0442\u043D\u0438\u043A\u043E\u0432."}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}
            {page === "profile" && (
              <section className="forum-section">
                <div className="forum-section-title">
                  <div>
                    <div className="forum-kicker">ПРОФИЛЬ</div>
                    <h2>Профиль пользователя</h2>
                  </div>
                  <div className="profile-privacy-links">
                    <button type="button" className="forum-secondary" onClick={() => onNavigate("privacy")}>Конфиденциальность</button>
                    <button type="button" className="forum-secondary" onClick={() => onNavigate("policy")}>Политика</button>
                  </div>
                </div>

                {profileLoading && <div className="forum-empty">Загрузка профиля...</div>}

                {!profileLoading && profile && (
                  <form className="profile-editor" onSubmit={saveProfile}>
                    <div className="profile-editor-heading">
                      {profile.avatar_url ? (
                        <img className="forum-avatar profile-avatar-image" src={profile.avatar_url} alt="Аватар" />
                      ) : (
                        <div className="forum-avatar">
                          {(profile.display_name || profile.username).slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <strong>{profile.display_name || profile.username}</strong>
                        <p>@{profile.username}</p>
                        <small>{userIsAdmin ? "Администратор" : "Участник"} · ID {profile.id}</small>
                      </div>
                    </div>

                    <label>
                      Отображаемое имя
                      <input
                        value={profile.display_name}
                        maxLength={60}
                        onChange={(e) => setProfile({ ...profile, display_name: e.target.value })}
                      />
                    </label>

                    <label>
                      О себе
                      <textarea
                        value={profile.bio}
                        maxLength={500}
                        rows={5}
                        onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
                        placeholder="Расскажите о себе..."
                      />
                    </label>

                    <label className="profile-avatar-upload">
                      <span>{"\u0424\u043e\u0442\u043e \u043f\u0440\u043e\u0444\u0438\u043b\u044f \u0441 \u0443\u0441\u0442\u0440\u043e\u0439\u0441\u0442\u0432\u0430"}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={avatarProcessing || profileSaving}
                        onChange={(event) => void handleAvatarFile(event)}
                      />
                      <small>
                        {avatarProcessing
                          ? "\u041e\u0431\u0440\u0430\u0431\u043e\u0442\u043a\u0430 \u0444\u043e\u0442\u043e..."
                          : "\u0412\u044b\u0431\u0435\u0440\u0438 JPG, PNG \u0438\u043b\u0438 WebP. \u0424\u043e\u0442\u043e \u0441\u0436\u0438\u043c\u0430\u0435\u0442\u0441\u044f \u0430\u0432\u0442\u043e\u043c\u0430\u0442\u0438\u0447\u0435\u0441\u043a\u0438."}
                      </small>
                      <small>
                        {"\u041f\u043e\u0441\u043b\u0435 \u0432\u044b\u0431\u043e\u0440\u0430 \u0444\u043e\u0442\u043e \u043d\u0430\u0436\u043c\u0438 \u00ab\u0421\u043e\u0445\u0440\u0430\u043d\u0438\u0442\u044c \u043f\u0440\u043e\u0444\u0438\u043b\u044c\u00bb."}
                      </small>
                    </label>

                    <label>
                      {"\u0418\u043b\u0438 \u0438\u0441\u043f\u043e\u043b\u044c\u0437\u0443\u0439 \u0441\u0441\u044b\u043b\u043a\u0443 \u043d\u0430 \u0438\u0437\u043e\u0431\u0440\u0430\u0436\u0435\u043d\u0438\u0435"}
                      <input
                        value={profile.avatar_url.startsWith("data:image/") ? "" : profile.avatar_url}
                        maxLength={500000}
                        onChange={(e) => setProfile({ ...profile, avatar_url: e.target.value })}
                        placeholder="https://..."
                      />
                    </label>

                    <label>
                      Статус
                      <select
                        value={profile.status}
                        onChange={(e) => setProfile({
                          ...profile,
                          status: e.target.value as Profile["status"],
                        })}
                      >
                        <option value="online">В сети</option>
                        <option value="away">Отошёл</option>
                        <option value="busy">Не беспокоить</option>
                        <option value="offline">Не в сети</option>
                      </select>
                    </label>

                    <div className="profile-editor-footer">
                      <span>{profile.email}</span>
                      <button className="forum-primary" type="submit" disabled={profileSaving || avatarProcessing}>
                        {profileSaving ? "Сохранение..." : "Сохранить профиль"}
                      </button>
                    </div>
                  </form>
                )}

                {!profileLoading && profile && (
                  <section className="account-security-section">
                    <div className="account-security-heading">
                      <div>
                        <div className="forum-kicker">ACCOUNT SECURITY</div>
                        <h3>Безопасность аккаунта</h3>
                        <p>Изменение контактного адреса и пароля требует подтверждения текущим паролем.</p>
                      </div>
                    </div>

                    <div className="account-security-grid">
                      <form className="account-security-card" onSubmit={changeAccountEmail}>
                        <h4>Изменить email</h4>
                        <p className="account-security-description">Текущий адрес: <strong>{profile.email}</strong></p>
                        <label>
                          Новый адрес электронной почты
                          <input
                            type="email"
                            autoComplete="email"
                            required
                            maxLength={254}
                            value={accountEmailNew}
                            onChange={(event) => setAccountEmailNew(event.target.value)}
                            placeholder="name@example.com"
                          />
                        </label>
                        <label>
                          Текущий пароль
                          <input
                            type="password"
                            autoComplete="current-password"
                            required
                            value={accountEmailPassword}
                            onChange={(event) => setAccountEmailPassword(event.target.value)}
                          />
                        </label>
                        <p className="account-security-hint">Адрес изменится сразу. Отправка писем и проверка почты не используются.</p>
                        <button className="forum-secondary" type="submit" disabled={accountEmailBusy}>
                          {accountEmailBusy ? "Обновление..." : "Изменить email"}
                        </button>
                      </form>

                      <form className="account-security-card" onSubmit={changeAccountPassword}>
                        <h4>Изменить пароль</h4>
                        <p className="account-security-description">Используйте пароль длиной не менее 8 символов.</p>
                        <label>
                          Текущий пароль
                          <input
                            type="password"
                            autoComplete="current-password"
                            required
                            value={accountPasswordCurrent}
                            onChange={(event) => setAccountPasswordCurrent(event.target.value)}
                          />
                        </label>
                        <label>
                          Новый пароль
                          <input
                            type="password"
                            autoComplete="new-password"
                            minLength={8}
                            maxLength={128}
                            required
                            value={accountPasswordNew}
                            onChange={(event) => setAccountPasswordNew(event.target.value)}
                          />
                        </label>
                        <label>
                          Повторите новый пароль
                          <input
                            type="password"
                            autoComplete="new-password"
                            minLength={8}
                            maxLength={128}
                            required
                            value={accountPasswordConfirm}
                            onChange={(event) => setAccountPasswordConfirm(event.target.value)}
                          />
                        </label>
                        <button className="forum-secondary" type="submit" disabled={accountPasswordBusy}>
                          {accountPasswordBusy ? "Обновление..." : "Изменить пароль"}
                        </button>
                      </form>
                    </div>
                    {accountSecurityError && <div className="account-security-message is-error" role="alert">{accountSecurityError}</div>}
                    {accountSecurityNotice && <div className="account-security-message" role="status">{accountSecurityNotice}</div>}
                  </section>
                )}

                {!profileLoading && profile && (
                  <section className={`account-deletion-card${accountDeletion?.pending ? " is-pending" : ""}`}>
                    <div>
                      <div className="forum-kicker">ACCOUNT CONTROL</div>
                      <h3>{accountDeletion?.pending ? "Удаление профиля запланировано" : "Удаление профиля"}</h3>
                      {accountDeletion?.pending ? (
                        <p>
                          Запрос ожидает завершения. Плановая дата:{" "}
                          <strong>
                            {accountDeletion.scheduled_for
                              ? new Date(accountDeletion.scheduled_for.replace(" ", "T") + "Z").toLocaleString("ru-RU")
                              : "уточняется"}
                          </strong>.
                          До этой даты вы можете отменить запрос, подтвердив пароль.
                        </p>
                      ) : (
                        <p>
                          Вы можете запланировать удаление профиля. Предусмотрен 30-дневный период,
                          в течение которого запрос можно отменить после подтверждения пароля.
                        </p>
                      )}
                    </div>
                    {accountDeletion?.pending ? (
                      <button
                        type="button"
                        className="forum-secondary account-restore-button"
                        onClick={() => { setDeletionDialog("cancel"); setDeletionPassword(""); setDeletionConfirmation(""); }}
                      >
                        Отменить удаление
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="account-delete-button"
                        onClick={() => { setDeletionDialog("request"); setDeletionPassword(""); setDeletionConfirmation(""); }}
                      >
                        Запланировать удаление
                      </button>
                    )}
                  </section>
                )}

                {deletionNotice && <div className="account-deletion-notice" role="status">{deletionNotice}</div>}

                {deletionDialog && (
                  <div
                    className="account-deletion-overlay"
                    role="presentation"
                    onMouseDown={(event) => {
                      if (event.target === event.currentTarget && !deletionBusy) setDeletionDialog(null);
                    }}
                  >
                    <section className="account-deletion-dialog" role="dialog" aria-modal="true" aria-labelledby="account-deletion-title">
                      <div className="forum-kicker">ACCOUNT SECURITY</div>
                      <h3 id="account-deletion-title">
                        {deletionDialog === "request" ? "Подтверждение удаления профиля" : "Восстановление профиля"}
                      </h3>
                      {deletionDialog === "request" ? (
                        <>
                          <p>
                            Запрос будет отложен на 30 дней. В этот период вы сможете восстановить профиль.
                            После окончания срока личные данные аккаунта будут обезличены, а публичные публикации
                            и комментарии останутся с пометкой «Удалённый пользователь».
                          </p>
                          <label>
                            Пароль от аккаунта
                            <input
                              type="password"
                              autoComplete="current-password"
                              value={deletionPassword}
                              onChange={(event) => setDeletionPassword(event.target.value)}
                            />
                          </label>
                          <label>
                            Для подтверждения введите «УДАЛИТЬ»
                            <input
                              value={deletionConfirmation}
                              onChange={(event) => setDeletionConfirmation(event.target.value)}
                              autoComplete="off"
                            />
                          </label>
                        </>
                      ) : (
                        <>
                          <p>
                            Чтобы отменить запрос и сохранить профиль, подтвердите личность паролем от аккаунта.
                          </p>
                          <label>
                            Пароль от аккаунта
                            <input
                              type="password"
                              autoComplete="current-password"
                              value={deletionPassword}
                              onChange={(event) => setDeletionPassword(event.target.value)}
                            />
                          </label>
                        </>
                      )}
                      <div className="account-deletion-dialog-actions">
                        <button type="button" className="forum-secondary" disabled={deletionBusy} onClick={() => setDeletionDialog(null)}>
                          Отмена
                        </button>
                        <button
                          type="button"
                          className={deletionDialog === "request" ? "account-delete-button" : "forum-primary"}
                          disabled={
                            deletionBusy ||
                            !deletionPassword ||
                            (deletionDialog === "request" && deletionConfirmation.trim().toUpperCase() !== "УДАЛИТЬ")
                          }
                          onClick={() => void (deletionDialog === "request" ? submitAccountDeletion() : restoreAccount())}
                        >
                          {deletionBusy
                            ? "Обработка..."
                            : deletionDialog === "request"
                              ? "Подтвердить запрос"
                              : "Восстановить профиль"}
                        </button>
                      </div>
                    </section>
                  </div>
                )}

                {!profileLoading && !profile && (
                  <div className="forum-empty">Не удалось загрузить профиль. Проверьте авторизацию.</div>
                )}
              </section>
            )}
          </>
        )}


        {/* VIAMUCUS_ALL_HASHTAGS_MODAL */}
        {showAllHashtags && (
          <div
            className="forum-hashtag-modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setShowAllHashtags(false);
            }}
          >
            <section
              className="forum-hashtag-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="forum-hashtag-modal-title"
            >
              <header className="forum-hashtag-modal-header">
                <div>
                  <div className="forum-kicker">VIAMUCUS TAG DIRECTORY</div>
                  <h2 id="forum-hashtag-modal-title">Все хештеги</h2>
                  <p>Все существующие игровые и тематические хештеги</p>
                </div>
                <button
                  type="button"
                  className="forum-hashtag-modal-close"
                  onClick={() => setShowAllHashtags(false)}
                  aria-label="Закрыть"
                >
                  Г—
                </button>
              </header>

              <input
                className="forum-hashtag-directory-search"
                value={hashtagDirectoryQuery}
                onChange={(event) => setHashtagDirectoryQuery(event.target.value)}
                placeholder="Найти хештег..."
                autoFocus
              />

              {allHashtagsLoading && (
                <div className="forum-empty">Загрузка хештегов...</div>
              )}

              {!allHashtagsLoading && (
                <div className="forum-hashtag-directory-list">
                  {allHashtags
                    .filter((tag) =>
                      tag.name.toLocaleLowerCase().includes(
                        hashtagDirectoryQuery.trim().replace(/^#/, "").toLocaleLowerCase()
                      )
                    )
                    .map((tag) => (
                      <button
                        type="button"
                        className="forum-hashtag-directory-item"
                        key={tag.id}
                        onClick={() => {
                          setShowAllHashtags(false);
                          selectForumTag(tag.name);
                        }}
                      >
                        <strong>#{tag.name}</strong>
                        <small>{tag.usage_count} публикаций</small>
                      </button>
                    ))}

                  {!allHashtags.length && (
                    <div className="forum-empty">Хештегов пока нет.</div>
                  )}

                  {!!allHashtags.length && !allHashtags.some((tag) =>
                    tag.name.toLocaleLowerCase().includes(
                      hashtagDirectoryQuery.trim().replace(/^#/, "").toLocaleLowerCase()
                    )
                  ) && (
                    <div className="forum-empty">Ничего не найдено.</div>
                  )}
                </div>
              )}

              <div className="forum-hashtag-modal-footer">
                Всего хештегов: {allHashtags.length}
              </div>
            </section>
          </div>
        )}

        {(publicProfileLoading || publicProfile || publicProfileError) && (
          <div className="forum-profile-modal-backdrop" onClick={closePublicProfile} role="presentation">
            <section className="forum-profile-modal" role="dialog" aria-modal="true" aria-label="Профиль пользователя" onClick={(event) => event.stopPropagation()}>
              <button type="button" className="forum-public-profile-close" onClick={closePublicProfile}>Закрыть</button>
              {publicProfileLoading ? (
                <p>Загрузка профиля...</p>
              ) : publicProfileError ? (
                <p className="forum-profile-error">{publicProfileError}</p>
              ) : publicProfile ? (
                <>
                  <div className="forum-public-profile-heading">
                    {publicProfile.avatar_url ? (
                      <img className="forum-avatar profile-avatar-image" src={publicProfile.avatar_url} alt="" />
                    ) : (
                      <div className="forum-avatar">{(publicProfile.display_name || publicProfile.username).slice(0, 1).toUpperCase()}</div>
                    )}
                    <div className="forum-profile-heading-copy">
                      <strong>{publicProfile.display_name || publicProfile.username}</strong>
                      <div>@{publicProfile.username}</div>
                      {publicProfile.status ? (
                        <span className={`forum-profile-status status-${publicProfile.status}`}>
                          {publicProfile.status === "online" ? "В сети" : publicProfile.status === "away" ? "Отошёл" : publicProfile.status === "busy" ? "Занят" : "Не в сети"}
                        </span>
                      ) : (
                        <span className="forum-profile-status status-hidden">Статус скрыт настройками</span>
                      )}
                    </div>
                  </div>
                  {publicProfile.bio && <p className="forum-profile-bio">{publicProfile.bio}</p>}
                  {publicProfile.created_at && <small className="forum-profile-joined">На VIAMUCUS с {formatDateOnly(publicProfile.created_at)}</small>}
                  {!publicProfile.is_owner && !publicProfile.can_receive_friend_requests && (
                    <p className="forum-profile-private-note">Пользователь отключил запросы в друзья.</p>
                  )}
                  {publicProfileFriendsVisible ? (
                    <section className="forum-profile-friends">
                      <h3>Друзья</h3>
                      {publicProfileFriends.length ? (
                        <div className="forum-profile-friends-list">
                          {publicProfileFriends.map((friend) => (
                            <button type="button" key={friend.id} onClick={() => void openPublicProfile(friend.username)}>
                              {friend.avatar_url ? <img src={friend.avatar_url} alt="" /> : <span>{(friend.display_name || friend.username).slice(0, 1).toUpperCase()}</span>}
                              <span>{friend.display_name || friend.username}<small>@{friend.username}</small></span>
                            </button>
                          ))}
                        </div>
                      ) : <small>Пользователь пока не добавил друзей.</small>}
                    </section>
                  ) : (
                    <p className="forum-profile-private-note">Список друзей скрыт настройками пользователя.</p>
                  )}
                </>
              ) : null}
            </section>
          </div>
        )}

        <footer className="forum-footer">
          <span>VIAMUCUS</span>
          <span className="forum-footer-donate"><strong>Донат</strong><a href="https://ko-fi.com/" target="_blank" rel="noopener noreferrer">Поддержать проект</a></span>
          <span>© 2026</span>
        </footer>
      </div>
    </main>
  );
}




export async function deleteForumAttachment(attachmentId: number): Promise<void> {
  await requestJson(`/api/forum/attachments/${attachmentId}`, { method: "DELETE" });
}
