import { useEffect, useState } from "react";

type FeedbackModalProps = {
  open: boolean;
  submitting: boolean;
  status: string | null;
  defaultCategory?: string | null;
  onClose: () => void;
  onSubmit: (payload: { subject: string; message: string; category?: string; anonymous: boolean }) => Promise<void>;
};

const FEEDBACK_CATEGORIES = ["Bug report", "Feature request", "Documentation", "General feedback"];

export default function FeedbackModal({
  open,
  submitting,
  status,
  defaultCategory,
  onClose,
  onSubmit
}: FeedbackModalProps) {
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState(FEEDBACK_CATEGORIES[0]);
  const [message, setMessage] = useState("");
  const [anonymous, setAnonymous] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSubject("");
    setCategory(
      defaultCategory && FEEDBACK_CATEGORIES.includes(defaultCategory)
        ? defaultCategory
        : FEEDBACK_CATEGORIES[0]
    );
    setMessage("");
    setAnonymous(false);
  }, [defaultCategory, open]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={() => (submitting ? undefined : onClose())}>
      <div className="modal feedback-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Send feedback</h3>
            <p>Email BenchOS admins directly from the app.</p>
          </div>
          <button className="ghost" type="button" onClick={onClose} disabled={submitting}>
            Close
          </button>
        </div>
        <form
          className="feedback-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (submitting) return;
            void onSubmit({
              subject: subject.trim(),
              message: message.trim(),
              category: category.trim(),
              anonymous
            });
          }}
        >
          <label className="feedback-field">
            <span>Subject</span>
            <input
              type="text"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder="Short summary"
              maxLength={160}
              required
            />
          </label>
          <label className="feedback-field">
            <span>Category</span>
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              {FEEDBACK_CATEGORIES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label className="feedback-field">
            <span>Message</span>
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Describe the issue, suggestion, or missing workflow."
              rows={8}
              maxLength={4000}
              required
            />
          </label>
          <label className="feedback-anonymous-toggle">
            <input type="checkbox" checked={anonymous} onChange={(event) => setAnonymous(event.target.checked)} />
            <span>Report anonymously</span>
          </label>
          <p className="feedback-note">
            Anonymous reporting hides your name and email from the message sent to admins, but the server still receives the authenticated request.
          </p>
          {status ? <p className="status">{status}</p> : null}
          <div className="feedback-actions">
            <button className="ghost" type="button" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button className="primary" type="submit" disabled={submitting || !subject.trim() || !message.trim()}>
              {submitting ? "Sending..." : "Send feedback"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
