import { Modal } from "../AdminCommon";

/**
 * Presentation-only shell for bounded, server-backed asset pickers.
 * Consumers own queries, pagination, upload, and what selecting an asset does.
 */
export function AssetPickerShell({ children, footer = null, onClose, open, title }) {
  if (!open) return null;
  return (
    <Modal
      title={title}
      size="wide"
      onClose={onClose}
      className="admin-asset-picker-shell"
      footer={footer}
    >
      {children}
    </Modal>
  );
}
