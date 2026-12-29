import { useState } from "react";
import DirectMessages from "./DirectMessages";
import FeaturePanel from "./FeaturePanel";
import "./DirectMessages.css";
import "./FeaturePanel.css";

export default function MainWindow({
  username,
  userId,
}: {
  username: string;
  userId: number;
}) {
  const [showFeatures, setShowFeatures] = useState(false);

  return (
    <div className="chats-page">
      <header className="chats-page-header">
        <div className="chats-page-heading">
          <div className="chats-page-mark" aria-hidden="true">
            <span>✉</span>
            <i />
          </div>
          <div className="chats-page-copy">
            <div className="chats-page-eyebrow">VIAMUCUS / PRIVATE SPACE</div>
            <h1>Чаты</h1>
            <p>Личные сообщения и запросы на связь — в одном месте.</p>
          </div>
        </div>
        <div className="chats-page-header-actions">
          <button type="button" className="chats-tools-button" onClick={() => setShowFeatures(true)}>
            <span>⚙</span> Инструменты
          </button>
        </div>
      </header>

      <section className="chats-page-content" aria-label="Центр общения">
        <DirectMessages userId={userId} />
      </section>
      {showFeatures && (
        <FeaturePanel
          username={username}
          communityId={null}
          channelId={null}
          onClose={() => setShowFeatures(false)}
          onRefresh={() => {}}
          onCommunityDeleted={() => {}}
        />
      )}
    </div>
  );
}
