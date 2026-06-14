import { ENVIRONMENTS } from "../config/environmentConfig";
import { useShowroomStore } from "../stores/showroomStore";

export function EnvironmentSelector() {
  const cameraMode = useShowroomStore((state) => state.cameraMode);
  const isIntroActive = useShowroomStore((state) => state.isIntroActive);
  const isTourActive = useShowroomStore((state) => state.isTourActive);
  const selectedEnvironmentId = useShowroomStore(
    (state) => state.selectedEnvironmentId
  );
  const setSelectedEnvironment = useShowroomStore(
    (state) => state.setSelectedEnvironment
  );

  if (cameraMode === "walk" || isIntroActive || isTourActive) {
    return null;
  }

  return (
    <label className="environment-selector">
      <span>Showroom environment</span>
      <select
        aria-label="Showroom environment"
        value={selectedEnvironmentId ?? ""}
        onChange={(event) => setSelectedEnvironment(event.target.value)}
      >
        {ENVIRONMENTS.map((environment) => (
          <option key={environment.id} value={environment.id}>
            {environment.name}
          </option>
        ))}
      </select>
    </label>
  );
}
