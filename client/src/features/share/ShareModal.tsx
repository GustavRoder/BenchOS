import type { ShareModalController } from "../../hooks/useShareModal";

type ShareModalProps = {
  share: ShareModalController;
};

export default function ShareModal({ share }: ShareModalProps) {
  if (!share.shareOpen || !share.shareTarget) return null;

  return (
    <div className="modal-backdrop" onClick={share.closeShareModal}>
      <div className="modal share-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Share {share.shareTarget.type}</h3>
            <p>{share.shareTarget.name}</p>
          </div>
          <button className="ghost" type="button" onClick={share.closeShareModal}>
            Close
          </button>
        </div>
        <div className="share-form">
          <div className="share-user-picker" ref={share.shareUserPickerRef}>
            <button className="share-user-toggle" type="button" onClick={share.toggleShareUserPicker}>
              <span>{share.sharePickerLabel}</span>
              <span aria-hidden="true">{share.shareUserPickerOpen ? "▴" : "▾"}</span>
            </button>
            {share.shareUserPickerOpen ? (
              <div className="share-user-menu">
                <label className="share-user-option share-user-option-all">
                  <input
                    type="checkbox"
                    checked={share.shareAllUsers}
                    onChange={(event) => share.handleShareAllUsersChange(event.target.checked)}
                  />
                  <div>
                    <strong>Share with all users</strong>
                    <span>Apply {share.sharePermission} access to every user except the owner.</span>
                  </div>
                </label>
                <div className="share-user-divider" />
                {share.shareCandidateUsers.length === 0 ? (
                  <div className="share-user-empty">No users available.</div>
                ) : (
                  share.shareCandidateUsers.map((candidate) => (
                    <label
                      key={candidate.id}
                      className={`share-user-option${share.shareAllUsers ? " disabled" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={share.shareAllUsers || share.shareSelectedUserIds.includes(candidate.id)}
                        disabled={share.shareAllUsers}
                        onChange={(event) => share.handleShareCandidateToggle(candidate.id, event.target.checked)}
                      />
                      <div>
                        <strong>{candidate.name}</strong>
                        <span>
                          {candidate.email}
                          {share.sharedUserIds.has(candidate.id) ? " · already shared" : ""}
                        </span>
                      </div>
                    </label>
                  ))
                )}
              </div>
            ) : null}
          </div>
          <select
            value={share.sharePermission}
            onChange={(event) => share.handleSharePermissionChange(event.target.value as "read" | "write")}
          >
            <option value="read">Read</option>
            <option value="write">Write</option>
          </select>
          <button className="primary" type="button" onClick={() => void share.handleShareSave()}>
            Share
          </button>
        </div>
        {share.shareItems.length === 0 ? (
          <div className="empty">No shares yet.</div>
        ) : (
          <div className="share-list">
            {share.shareItems.map((item) => (
              <div key={item.id} className="share-row">
                <div>
                  <strong>{item.userName ?? item.userEmail}</strong>
                  <span>{item.userEmail}</span>
                </div>
                <div className="share-actions">
                  <span>{item.permission}</span>
                  <button className="ghost small" type="button" onClick={() => void share.handleShareRemove(item.id)}>
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {share.shareStatus ? <p className="status">{share.shareStatus}</p> : null}
      </div>
    </div>
  );
}
