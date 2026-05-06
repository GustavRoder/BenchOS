import { ArrowUp, LogOut, MessageCircle, PanelRightClose, PanelRightOpen } from "lucide-react";
import { useState, type FormEvent } from "react";

import type { HomeUpgrade } from "../../api";
import type { DashboardView } from "../../components/DashboardNav";
import LabbookLogo from "../../components/LabbookLogo";
import { buildHomeShortcutCards } from "../../profile";

type HomeShortcutCard = ReturnType<typeof buildHomeShortcutCards>[number];

type HomeViewProps = {
  productName: string;
  signedInFirstName: string;
  homeShortcutCards: HomeShortcutCard[];
  homeChangelogRecent: HomeUpgrade[];
  homeChangelogRefreshLabel: string;
  onSelectView: (viewId: DashboardView) => void;
  onOpenChat: (prompt: string) => void;
  onLogout: () => void;
  normalizeHomeUpgradeLine: (raw: string) => string;
};

export default function HomeView({
  productName,
  signedInFirstName,
  homeShortcutCards,
  homeChangelogRecent,
  homeChangelogRefreshLabel,
  onSelectView,
  onOpenChat,
  onLogout,
  normalizeHomeUpgradeLine
}: HomeViewProps) {
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [chatDraft, setChatDraft] = useState("");

  const handleChatSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = chatDraft.trim();
    if (!trimmed) return;
    onOpenChat(trimmed);
    setChatDraft("");
  };

  return (
    <section className="home-view full home-macos-view">
      <div className="home-stage-shell">
        <aside
          className={`home-changelog-panel${changelogOpen ? " open" : ""}`}
          aria-label={`Latest ${productName} upgrades`}
          aria-hidden={!changelogOpen}
        >
          <div className="home-changelog-header">
            <div className="home-changelog-heading">
              <h3>Changelog</h3>
              <p className="home-changelog-refresh">{homeChangelogRefreshLabel}</p>
            </div>
            <button
              className="home-changelog-inline-toggle"
              type="button"
              onClick={() => setChangelogOpen(false)}
              aria-label="Hide changelog"
              title="Hide changelog"
            >
              <PanelRightClose size={15} strokeWidth={1.9} />
            </button>
          </div>
          <ol className="home-changelog-list">
            {homeChangelogRecent.map((item: HomeUpgrade) => (
              <li key={`${item.date}-${item.title}`} className="home-changelog-item">
                <span className="home-changelog-date">{item.date}</span>
                <strong className="home-changelog-title">{item.title}</strong>
                <ul className="home-changelog-bullets">
                  {(item.bullets && item.bullets.length > 0 ? item.bullets : [item.detail]).map((line, index) => (
                    <li key={`${item.date}-${item.title}-line-${index}`}>{normalizeHomeUpgradeLine(line)}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </aside>

        <div className="home-main-column">
          <div className="home-brand-lockup">
            <LabbookLogo size={84} className="home-brand-mark" />
            <div className="home-heading">
              <h1 className="home-title">{productName}</h1>
            </div>
          </div>

          <div className="home-control-stack">
            <form className="home-chat-bar" onSubmit={handleChatSubmit}>
              <div className="home-chat-bar-copy">
                <strong>Hello, {signedInFirstName}. What shall we do today?</strong>
              </div>
              <div className="home-chat-bar-input-row">
                <span className="home-chat-bar-input-icon" aria-hidden="true">
                  <MessageCircle size={15} strokeWidth={1.9} />
                </span>
                <input
                  type="text"
                  value={chatDraft}
                  onChange={(event) => setChatDraft(event.target.value)}
                  placeholder=""
                  aria-label="Start a new BenchOS task"
                />
                <button
                  className="home-chat-bar-submit"
                  type="submit"
                  aria-label="Submit task"
                  title="Submit task"
                  disabled={!chatDraft.trim()}
                >
                  <ArrowUp size={15} strokeWidth={2} />
                </button>
              </div>
            </form>

            <div className="home-dock-wrap">
              <div className="home-dock" role="toolbar" aria-label={`${productName} dock`}>
                {homeShortcutCards.map(({ id, label, detail, Icon }) => (
                  <button
                    key={id}
                    className="home-dock-item"
                    type="button"
                    data-tooltip={label}
                    title={label}
                    aria-label={`${label}: ${detail}`}
                    onClick={() => onSelectView(id)}
                  >
                    <Icon size={20} strokeWidth={1.9} />
                  </button>
                ))}

                <span className="home-dock-divider" aria-hidden="true" />

                <button
                  className="home-dock-item home-dock-item-utility"
                  type="button"
                  data-tooltip="Sign out"
                  title="Sign out"
                  aria-label={`Sign out ${signedInFirstName}`}
                  onClick={onLogout}
                >
                  <LogOut size={20} strokeWidth={1.9} />
                </button>

                <button
                  className={`home-dock-item home-dock-item-utility${changelogOpen ? " active" : ""}`}
                  type="button"
                  data-tooltip={changelogOpen ? "Hide changelog" : "Show changelog"}
                  title={changelogOpen ? "Hide changelog" : "Show changelog"}
                  aria-label={changelogOpen ? "Hide changelog" : "Show changelog"}
                  aria-pressed={changelogOpen}
                  onClick={() => setChangelogOpen((current) => !current)}
                >
                  {changelogOpen ? <PanelRightClose size={20} strokeWidth={1.9} /> : <PanelRightOpen size={20} strokeWidth={1.9} />}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
