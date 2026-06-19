import { PublishChecklist } from "./PublishChecklist";
import { VersionPanel } from "./VersionPanel";
import { ProductInfoForm } from "./ProductInfoForm";

export function RightPanel({ adminApiKey }) {
  return (
    <div className="pe-right-panel">
      <VersionPanel adminApiKey={adminApiKey} />
      <PublishChecklist />
      <ProductInfoForm />
    </div>
  );
}
