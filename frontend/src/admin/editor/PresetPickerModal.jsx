export function PresetPickerModal({ category, onClose }) {
  const label = CATEGORY_LABEL[category] ?? category;

  return (
    <div
      className="pe-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`${label} presets`}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="pe-modal pe-modal--notice">
        <div className="pe-modal__header">
          <h2 className="pe-modal__title">Browse {label} presets</h2>
          <button type="button" className="pe-modal__close" aria-label="Close" onClick={onClose}>x</button>
        </div>
        <div className="pe-modal__body">
          <div className="pe-preset-notice" role="status">
            <span>Tính năng preset đang được phát triển.</span>
          </div>
          <div className="pe-modal__footer">
            <button type="button" className="pe-btn pe-btn--primary pe-btn--sm" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const CATEGORY_LABEL = {
  lighting: "Lighting",
  floor: "Floor",
  environment: "Environment",
  camera_animation: "Camera Animation",
};
