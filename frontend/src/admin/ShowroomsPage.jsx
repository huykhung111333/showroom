import { Monitor, Plus } from "lucide-react";
import { Button } from "../components/ui/Button";

export function ShowroomsPage() {
  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2>Showrooms</h2>
          <p>Manage multi-product showroom spaces.</p>
        </div>
        <Button type="button" disabled>
          <Plus aria-hidden="true" /> New Showroom
        </Button>
      </div>

      <div className="admin-empty-state">
        <Monitor size={40} aria-hidden="true" />
        <p>No showrooms yet.</p>
        <small>A showroom is a space that groups multiple products together.</small>
      </div>
    </section>
  );
}
